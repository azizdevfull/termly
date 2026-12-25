//! Port forwarding: a local port whose connections go through SSH, to one
//! fixed target (`ssh -L`) or wherever a SOCKS5 client asks (`ssh -D`).
//!
//! Ports open on 127.0.0.1 only, so other machines on the network cannot use
//! them. The local port stays open when the SSH connection drops; the next
//! client brings the connection back.

use std::future::Future;
use std::io;
use std::net::{Ipv4Addr, SocketAddr};
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use russh::ChannelStream;
use tokio::net::{TcpListener, TcpStream};
use tokio::task::{JoinHandle, JoinSet};

use crate::host::Target;
use crate::ssh::{Connection, TcpOpenError};

const SOCKS_HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
/// Pause after a failed reconnect; doubles up to the maximum. Without it a
/// client that retries in a loop could get this computer banned by the server.
const FIRST_PAUSE: Duration = Duration::from_secs(5);
const MAX_PAUSE: Duration = Duration::from_secs(300);

type Stream = ChannelStream<russh::client::Msg>;
type BoxFuture<T> = Pin<Box<dyn Future<Output = T> + Send>>;
/// Makes a new SSH connection after the first one dropped.
pub type Reconnect = Box<dyn Fn() -> BoxFuture<Result<Connection, String>> + Send + Sync>;

/// Opens `port` on 127.0.0.1.
pub async fn listen(port: u16) -> io::Result<TcpListener> {
    TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await
}

/// A free local port: one of the next after `near`, or any.
pub fn free_port(near: u16) -> Option<u16> {
    let bind = |port| std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port));
    let start = near.max(1023).saturating_add(1);
    (start..=start.saturating_add(50))
        .find(|p| bind(*p).is_ok())
        .or_else(|| Some(bind(0).ok()?.local_addr().ok()?.port()))
}

struct Failure {
    at: Instant,
    pause: Duration,
    why: String,
}

struct Link {
    conn: Arc<Connection>,
    failure: Option<Failure>,
}

struct Shared {
    /// `None`: the client names the target over SOCKS5.
    target: Option<Target>,
    link: tokio::sync::Mutex<Link>,
    reconnect: Reconnect,
    error: Mutex<Option<String>>,
    on_change: Box<dyn Fn() + Send + Sync>,
}

/// A running forward. Dropping it closes the port and its connections.
pub struct Tunnel {
    shared: Arc<Shared>,
    task: JoinHandle<()>,
}

impl Drop for Tunnel {
    fn drop(&mut self) {
        self.task.abort();
    }
}

impl Tunnel {
    /// Serves clients of `listener`. `on_change` runs when `error` changes.
    pub fn start(
        listener: TcpListener,
        target: Option<Target>,
        conn: Connection,
        reconnect: Reconnect,
        on_change: Box<dyn Fn() + Send + Sync>,
    ) -> Self {
        let shared = Arc::new(Shared {
            target,
            link: tokio::sync::Mutex::new(Link {
                conn: Arc::new(conn),
                failure: None,
            }),
            reconnect,
            error: Mutex::default(),
            on_change,
        });
        let task = tokio::spawn(accept_loop(listener, shared.clone()));
        Self { shared, task }
    }

    /// Why the last client could not be served, if it could not.
    pub fn error(&self) -> Option<String> {
        self.shared
            .error
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
}

async fn accept_loop(listener: TcpListener, shared: Arc<Shared>) {
    // Dropped with this task, which ends every client.
    let mut clients = JoinSet::new();
    loop {
        tokio::select! {
            accepted = listener.accept() => match accepted {
                Ok((tcp, from)) => {
                    clients.spawn(serve(shared.clone(), tcp, from));
                }
                // E.g. out of file handles: give it a moment.
                Err(_) => tokio::time::sleep(Duration::from_millis(200)).await,
            },
            Some(_) = clients.join_next() => {}
        }
    }
}

async fn serve(shared: Arc<Shared>, mut tcp: TcpStream, from: SocketAddr) {
    let _ = tcp.set_nodelay(true);
    let socks = shared.target.is_none();
    let target = match &shared.target {
        Some(t) => t.clone(),
        None => {
            match tokio::time::timeout(SOCKS_HANDSHAKE_TIMEOUT, socks::request(&mut tcp)).await {
                Ok(Ok(t)) => t,
                _ => return,
            }
        }
    };
    let opened = shared.dial(&target, from).await;
    match opened {
        Ok((_conn, mut stream)) => {
            shared.set_error(None);
            if socks && socks::reply(&mut tcp, socks::SUCCEEDED).await.is_err() {
                return;
            }
            let _ = tokio::io::copy_bidirectional(&mut tcp, &mut stream).await;
        }
        Err((why, code)) => {
            if !why.is_empty() {
                shared.set_error(Some(why));
            }
            if socks {
                let _ = socks::reply(&mut tcp, code).await;
            }
        }
    }
}

impl Shared {
    fn set_error(&self, error: Option<String>) {
        {
            let mut current = self.error.lock().unwrap_or_else(|e| e.into_inner());
            if *current == error {
                return;
            }
            *current = error;
        }
        (self.on_change)();
    }

    /// Connects a client to `target`, or says why not and the SOCKS code.
    async fn dial(
        &self,
        target: &Target,
        from: SocketAddr,
    ) -> Result<(Arc<Connection>, Stream), (String, u8)> {
        let mut retried = false;
        loop {
            let conn = self
                .connection()
                .await
                .map_err(|why| (why, socks::GENERAL_FAILURE))?;
            match conn.open_tcp(target, from).await {
                // `conn` goes along: the stream only lives as long as it does.
                Ok(stream) => return Ok((conn, stream)),
                // It was dead already, e.g. after the computer slept.
                Err(TcpOpenError::Lost(_)) if conn.is_closed() && !retried => retried = true,
                // One unreachable site says nothing about a SOCKS tunnel.
                Err(TcpOpenError::Refused(why)) if self.target.is_none() => {
                    return Err((String::new(), socks::code(&why)));
                }
                Err(e) => return Err((e.message(target), socks::GENERAL_FAILURE)),
            }
        }
    }

    /// The live connection, reconnecting when it dropped.
    async fn connection(&self) -> Result<Arc<Connection>, String> {
        let mut link = self.link.lock().await;
        if !link.conn.is_closed() {
            return Ok(link.conn.clone());
        }
        let pause = match &link.failure {
            Some(f) if f.at.elapsed() < f.pause => return Err(f.why.clone()),
            Some(f) => (f.pause * 2).min(MAX_PAUSE),
            None => FIRST_PAUSE,
        };
        match (self.reconnect)().await {
            Ok(conn) => {
                link.conn = Arc::new(conn);
                link.failure = None;
                Ok(link.conn.clone())
            }
            Err(why) => {
                link.failure = Some(Failure {
                    at: Instant::now(),
                    pause,
                    why: why.clone(),
                });
                Err(why)
            }
        }
    }
}

/// The server side of SOCKS5 (RFC 1928): no login, CONNECT only.
mod socks {
    use std::io;
    use std::net::{Ipv4Addr, Ipv6Addr};

    use russh::ChannelOpenFailure;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    use crate::host::Target;

    pub const SUCCEEDED: u8 = 0;
    pub const GENERAL_FAILURE: u8 = 1;
    const NOT_ALLOWED: u8 = 2;
    const HOST_UNREACHABLE: u8 = 4;
    const COMMAND_NOT_SUPPORTED: u8 = 7;
    const ADDRESS_NOT_SUPPORTED: u8 = 8;

    pub fn code(why: &ChannelOpenFailure) -> u8 {
        match why {
            ChannelOpenFailure::AdministrativelyProhibited => NOT_ALLOWED,
            ChannelOpenFailure::ConnectFailed => HOST_UNREACHABLE,
            _ => GENERAL_FAILURE,
        }
    }

    pub async fn reply(tcp: &mut TcpStream, code: u8) -> io::Result<()> {
        // The bound address is not known; clients ignore it for CONNECT.
        tcp.write_all(&[5, code, 0, 1, 0, 0, 0, 0, 0, 0]).await
    }

    fn invalid(why: &str) -> io::Error {
        io::Error::new(io::ErrorKind::InvalidData, why)
    }

    /// Reads the greeting and the request; answers only when refusing.
    pub async fn request(tcp: &mut TcpStream) -> io::Result<Target> {
        if tcp.read_u8().await? != 5 {
            return Err(invalid("not SOCKS5"));
        }
        let mut methods = vec![0; usize::from(tcp.read_u8().await?)];
        tcp.read_exact(&mut methods).await?;
        if !methods.contains(&0) {
            tcp.write_all(&[5, 0xff]).await?;
            return Err(invalid("the client insists on a login"));
        }
        tcp.write_all(&[5, 0]).await?;

        let mut head = [0; 4];
        tcp.read_exact(&mut head).await?;
        let [version, command, _, kind] = head;
        if version != 5 {
            return Err(invalid("not SOCKS5"));
        }
        let host = match kind {
            1 => Ipv4Addr::from(tcp.read_u32().await?).to_string(),
            4 => Ipv6Addr::from(tcp.read_u128().await?).to_string(),
            3 => {
                let mut name = vec![0; usize::from(tcp.read_u8().await?)];
                tcp.read_exact(&mut name).await?;
                String::from_utf8(name).map_err(|_| invalid("bad host name"))?
            }
            _ => {
                reply(tcp, ADDRESS_NOT_SUPPORTED).await?;
                return Err(invalid("unknown address type"));
            }
        };
        let port = tcp.read_u16().await?;
        if command != 1 {
            reply(tcp, COMMAND_NOT_SUPPORTED).await?;
            return Err(invalid("only CONNECT is supported"));
        }
        let target = Target { host, port };
        if !target.is_valid() {
            reply(tcp, ADDRESS_NOT_SUPPORTED).await?;
            return Err(invalid("bad target"));
        }
        Ok(target)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ssh::shell_loopback::{connect_to, listen as ssh_server, serve as ssh};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// Answers each connection with `hi ` plus what it was sent.
    async fn service() -> u16 {
        let listener = listen(0).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut tcp, _)) = listener.accept().await {
                tokio::spawn(async move {
                    let mut got = Vec::new();
                    tcp.read_to_end(&mut got).await.unwrap();
                    tcp.write_all(b"hi ").await.unwrap();
                    tcp.write_all(&got).await.unwrap();
                });
            }
        });
        port
    }

    fn target(port: u16) -> Target {
        Target {
            host: "127.0.0.1".into(),
            port,
        }
    }

    fn never() -> Reconnect {
        Box::new(|| Box::pin(async { Err("no reconnect".into()) }))
    }

    async fn start(target: Option<Target>, conn: Connection, re: Reconnect) -> (Tunnel, u16) {
        let listener = listen(0).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let tunnel = Tunnel::start(listener, target, conn, re, Box::new(|| {}));
        (tunnel, port)
    }

    async fn dial(port: u16) -> TcpStream {
        TcpStream::connect((Ipv4Addr::LOCALHOST, port))
            .await
            .unwrap()
    }

    /// Sends `text`, closes the sending side and returns the whole answer.
    async fn talk(mut tcp: TcpStream, text: &str) -> String {
        let _ = tcp.write_all(text.as_bytes()).await;
        let _ = tcp.shutdown().await;
        let mut answer = Vec::new();
        let read = tcp.read_to_end(&mut answer);
        let _ = tokio::time::timeout(Duration::from_secs(5), read)
            .await
            .expect("an answer");
        String::from_utf8(answer).unwrap()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn forwards_to_a_fixed_target_and_closes() {
        let dir = tempfile::tempdir().unwrap();
        let conn = ssh(Default::default(), dir.path()).await;
        let (tunnel, port) = start(Some(target(service().await)), conn, never()).await;

        let (a, b) = tokio::join!(async { talk(dial(port).await, "one").await }, async {
            talk(dial(port).await, "two").await
        });
        assert_eq!((a.as_str(), b.as_str()), ("hi one", "hi two"));
        assert_eq!(tunnel.error(), None);

        let mut open = dial(port).await;
        open.write_all(b"x").await.unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
        drop(tunnel);
        let mut rest = Vec::new();
        let ended = tokio::time::timeout(Duration::from_secs(5), open.read_to_end(&mut rest));
        let _ = ended.await.expect("the client is disconnected");
        assert!(rest.is_empty());
        assert!(
            TcpStream::connect((Ipv4Addr::LOCALHOST, port))
                .await
                .is_err()
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reports_an_unreachable_target_and_recovers() {
        let dir = tempfile::tempdir().unwrap();
        let conn = ssh(Default::default(), dir.path()).await;
        let closed = free_port(20000).unwrap();
        let (tunnel, port) = start(Some(target(closed)), conn, never()).await;
        assert_eq!(talk(dial(port).await, "x").await, "");
        let error = tunnel.error().unwrap();
        assert!(error.contains(&format!("127.0.0.1:{closed}")), "{error}");

        let back = listen(closed).await.unwrap();
        tokio::spawn(async move {
            let (mut tcp, _) = back.accept().await.unwrap();
            tcp.write_all(b"back").await.unwrap();
        });
        assert_eq!(talk(dial(port).await, "").await, "back");
        assert_eq!(tunnel.error(), None);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn socks_reaches_the_target_the_client_names() {
        let dir = tempfile::tempdir().unwrap();
        let conn = ssh(Default::default(), dir.path()).await;
        let service = service().await;
        let (tunnel, port) = start(None, conn, never()).await;

        let ask = |kind_and_address: Vec<u8>, command: u8, to: u16| async move {
            let mut tcp = dial(port).await;
            tcp.write_all(&[5, 1, 0]).await.unwrap();
            let mut hello = [0; 2];
            tcp.read_exact(&mut hello).await.unwrap();
            assert_eq!(hello, [5, 0]);
            let mut request = vec![5, command, 0];
            request.extend(kind_and_address);
            request.extend(to.to_be_bytes());
            tcp.write_all(&request).await.unwrap();
            let mut reply = [0; 10];
            tcp.read_exact(&mut reply).await.unwrap();
            (tcp, reply[1])
        };
        let mut name = vec![3, 9];
        name.extend(b"127.0.0.1");
        for address in [vec![1, 127, 0, 0, 1], name] {
            let (tcp, code) = ask(address, 1, service).await;
            assert_eq!(code, 0);
            assert_eq!(talk(tcp, "socks").await, "hi socks");
        }
        let (_, code) = ask(vec![1, 127, 0, 0, 1], 1, free_port(21000).unwrap()).await;
        assert_eq!(code, 4);
        let (_, code) = ask(vec![1, 127, 0, 0, 1], 2, service).await;
        assert_eq!(code, 7);
        assert_eq!(tunnel.error(), None);

        // Something else than SOCKS is just disconnected.
        assert_eq!(talk(dial(port).await, "GET / HTTP/1.1\r\n\r\n").await, "");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reconnects_when_a_client_comes() {
        let dir = tempfile::tempdir().unwrap();
        let conn = ssh(Default::default(), dir.path()).await;
        conn.disconnect().await;
        let (ssh_port, fp) = ssh_server(Default::default()).await;
        let path = dir.path().to_owned();
        let re: Reconnect = Box::new(move || {
            let (fp, path) = (fp.clone(), path.clone());
            Box::pin(async move { Ok(connect_to(ssh_port, fp, &path).await) })
        });
        let (tunnel, port) = start(Some(target(service().await)), conn, re).await;
        assert_eq!(talk(dial(port).await, "again").await, "hi again");
        assert_eq!(tunnel.error(), None);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn failed_reconnects_are_not_repeated_at_once() {
        let dir = tempfile::tempdir().unwrap();
        let conn = ssh(Default::default(), dir.path()).await;
        conn.disconnect().await;
        let tries = Arc::new(AtomicUsize::new(0));
        let counter = tries.clone();
        let re: Reconnect = Box::new(move || {
            counter.fetch_add(1, Ordering::SeqCst);
            Box::pin(async { Err("server is down".into()) })
        });
        let (tunnel, port) = start(Some(target(1)), conn, re).await;
        for _ in 0..3 {
            assert_eq!(talk(dial(port).await, "").await, "");
        }
        assert_eq!(tries.load(Ordering::SeqCst), 1);
        assert_eq!(tunnel.error().as_deref(), Some("server is down"));
    }

    #[tokio::test(flavor = "current_thread")]
    async fn free_port_skips_a_used_one() {
        let used = listen(0).await.unwrap().local_addr().unwrap().port();
        let _held = listen(used).await.unwrap();
        let free = free_port(used - 1).unwrap();
        assert_ne!(free, used);
        assert!(listen(free).await.is_ok());
    }
}
