//! SFTP file browsing and transfers, plus the matching local file operations
//! for the two-pane file manager.
//!
//! Callers pass a folder and plain names; paths are joined here, and a name
//! that could climb out of its folder (`..`, a separator) is refused. Remote
//! paths are POSIX; local ones use the OS's own rules.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::UNIX_EPOCH;

use russh_sftp::client::SftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::{FileAttributes, FileType, OpenFlags, StatusCode};
use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::ssh::Connection;

mod text;
pub use text::{SaveOutcome, TextFile, local_read_text, local_write_text};

/// Bytes read or written per step; progress is reported after each.
const CHUNK: usize = 256 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind {
    Dir,
    File,
    Other,
}

/// One row of a folder listing.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    /// For a symlink, the kind of what it points at.
    pub kind: EntryKind,
    pub link: bool,
    pub size: u64,
    /// Seconds since the Unix epoch.
    pub modified: Option<u64>,
    /// Unix mode bits (`0o755`), when known.
    pub mode: Option<u32>,
}

/// A folder's canonical path, its parent and its entries (folders first).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    pub path: String,
    pub parent: Option<String>,
    pub entries: Vec<Entry>,
}

fn sort(entries: &mut [Entry]) {
    entries.sort_by(|a, b| {
        (a.kind != EntryKind::Dir)
            .cmp(&(b.kind != EntryKind::Dir))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
}

/// A plain file name: not empty, no separators, not `.` or `..`.
pub fn check_name(name: &str) -> Result<&str, String> {
    if name.is_empty()
        || name == "."
        || name == ".."
        || name.contains(['/', '\\', '\0'])
        || name.trim().is_empty()
    {
        return Err(format!("“{name}” is not a valid name"));
    }
    Ok(name)
}

/// Joins a remote folder and a checked name.
pub fn remote_join(dir: &str, name: &str) -> Result<String, String> {
    let name = check_name(name)?;
    Ok(if dir.ends_with('/') {
        format!("{dir}{name}")
    } else {
        format!("{dir}/{name}")
    })
}

fn remote_parent(path: &str) -> Option<String> {
    if path == "/" || path.is_empty() {
        return None;
    }
    let trimmed = path.trim_end_matches('/');
    match trimmed.rfind('/') {
        Some(0) => Some("/".into()),
        Some(i) => Some(trimmed[..i].into()),
        None => None,
    }
}

fn sftp_error(e: SftpError) -> String {
    match e {
        SftpError::Status(s) => match s.status_code {
            StatusCode::NoSuchFile => "no such file or folder".into(),
            StatusCode::PermissionDenied => "permission denied".into(),
            _ if !s.error_message.is_empty() => s.error_message,
            code => code.to_string(),
        },
        SftpError::Timeout => "the server did not answer in time".into(),
        other => other.to_string(),
    }
}

fn io_error(e: &std::io::Error) -> String {
    match e.kind() {
        std::io::ErrorKind::NotFound => "no such file or folder".into(),
        std::io::ErrorKind::PermissionDenied => "permission denied".into(),
        std::io::ErrorKind::AlreadyExists => "it already exists".into(),
        _ => e.to_string(),
    }
}

fn remote_kind(t: FileType) -> EntryKind {
    match t {
        FileType::Dir => EntryKind::Dir,
        FileType::File => EntryKind::File,
        _ => EntryKind::Other,
    }
}

/// Progress of one transfer, shared with whoever shows it.
pub struct Progress<'a> {
    /// Set to stop the transfer; checked between chunks.
    pub cancel: &'a AtomicBool,
    /// Called with (bytes done, bytes in all, file being copied).
    pub report: &'a (dyn Fn(u64, u64, &str) + Send + Sync),
}

struct Counter<'a> {
    progress: &'a Progress<'a>,
    done: u64,
    total: u64,
}

impl Counter<'_> {
    fn add(&mut self, n: u64, current: &str) -> Result<(), String> {
        self.done += n;
        (self.progress.report)(self.done, self.total, current);
        self.check()
    }

    fn check(&self) -> Result<(), String> {
        if self.progress.cancel.load(Ordering::Relaxed) {
            Err(CANCELLED.into())
        } else {
            Ok(())
        }
    }
}

/// The error text of a cancelled transfer.
pub const CANCELLED: &str = "cancelled";

/// An SFTP session on its own channel. Calls may run concurrently.
pub struct Sftp {
    session: SftpSession,
    // Keeps the connection open for as long as the session lives.
    conn: Connection,
}

impl Sftp {
    pub async fn open(conn: Connection) -> Result<Self, String> {
        let channel = conn
            .handle
            .channel_open_session()
            .await
            .map_err(|e| format!("could not open a channel: {e}"))?;
        channel
            .request_subsystem(true, "sftp")
            .await
            .map_err(|e| format!("the server refused SFTP: {e}"))?;
        let session = SftpSession::new(channel.into_stream())
            .await
            .map_err(|e| format!("could not start SFTP: {}", sftp_error(e)))?;
        session.set_timeout(30);
        Ok(Self { session, conn })
    }

    pub fn is_closed(&self) -> bool {
        self.conn.is_closed()
    }

    pub async fn close(&self) {
        let _ = self.session.close().await;
    }

    /// The login folder, as an absolute path.
    pub async fn home(&self) -> Result<String, String> {
        self.session.canonicalize(".").await.map_err(sftp_error)
    }

    pub async fn list(&self, path: &str) -> Result<Listing, String> {
        let path = self.session.canonicalize(path).await.map_err(sftp_error)?;
        let dir = self.session.read_dir(&path).await.map_err(sftp_error)?;
        let mut entries = Vec::new();
        for e in dir {
            let meta = e.metadata();
            let link = e.file_type() == FileType::Symlink;
            let (kind, size) = if link {
                // A dangling link stays `Other`.
                match self.session.metadata(e.path()).await {
                    Ok(target) => (remote_kind(target.file_type()), target.len()),
                    Err(_) => (EntryKind::Other, 0),
                }
            } else {
                (remote_kind(e.file_type()), meta.len())
            };
            entries.push(Entry {
                name: e.file_name(),
                kind,
                link,
                size,
                modified: meta.mtime.map(u64::from),
                mode: meta.permissions.map(|p| p & 0o7777),
            });
        }
        sort(&mut entries);
        Ok(Listing {
            parent: remote_parent(&path),
            path,
            entries,
        })
    }

    pub async fn mkdir(&self, dir: &str, name: &str) -> Result<(), String> {
        let path = remote_join(dir, name)?;
        self.session.create_dir(path).await.map_err(sftp_error)
    }

    pub async fn rename(&self, dir: &str, from: &str, to: &str) -> Result<(), String> {
        let (from, to) = (remote_join(dir, from)?, remote_join(dir, to)?);
        if self.exists(&to).await {
            return Err(format!("{} already exists", to));
        }
        self.session.rename(from, to).await.map_err(sftp_error)
    }

    async fn exists(&self, path: &str) -> bool {
        self.session.symlink_metadata(path).await.is_ok()
    }

    /// Removes files and folders (with everything inside) from `dir`.
    pub async fn remove(&self, dir: &str, names: &[String]) -> Result<(), String> {
        for name in names {
            let path = remote_join(dir, name)?;
            self.remove_path(&path)
                .await
                .map_err(|e| format!("{name}: {e}"))?;
        }
        Ok(())
    }

    async fn remove_path(&self, path: &str) -> Result<(), String> {
        let meta = self
            .session
            .symlink_metadata(path)
            .await
            .map_err(sftp_error)?;
        if meta.file_type() != FileType::Dir {
            return self.session.remove_file(path).await.map_err(sftp_error);
        }
        let entries: Vec<_> = self
            .session
            .read_dir(path)
            .await
            .map_err(sftp_error)?
            .collect();
        for e in entries {
            Box::pin(self.remove_path(&e.path())).await?;
        }
        self.session.remove_dir(path).await.map_err(sftp_error)
    }

    /// Bytes under `path` (following no links), for progress totals.
    async fn remote_size(&self, path: &str) -> Result<u64, String> {
        let meta = self
            .session
            .symlink_metadata(path)
            .await
            .map_err(sftp_error)?;
        match meta.file_type() {
            FileType::Dir => {
                let mut total = 0;
                let entries: Vec<_> = self
                    .session
                    .read_dir(path)
                    .await
                    .map_err(sftp_error)?
                    .collect();
                for e in entries {
                    total += Box::pin(self.remote_size(&e.path())).await?;
                }
                Ok(total)
            }
            FileType::File => Ok(meta.len()),
            _ => Ok(0),
        }
    }

    /// Copies `names` from the remote `remote_dir` into the local `local_dir`.
    /// Folders are copied with everything inside; existing files are replaced.
    pub async fn download(
        &self,
        remote_dir: &str,
        names: &[String],
        local_dir: &Path,
        progress: &Progress<'_>,
    ) -> Result<u64, String> {
        let mut total = 0;
        for name in names {
            total += self.remote_size(&remote_join(remote_dir, name)?).await?;
        }
        let mut count = Counter {
            progress,
            done: 0,
            total,
        };
        (progress.report)(0, total, "");
        for name in names {
            let from = remote_join(remote_dir, name)?;
            let to = local_join(local_dir, name)?;
            self.download_path(&from, &to, &mut count).await?;
        }
        Ok(count.done)
    }

    async fn download_path(
        &self,
        from: &str,
        to: &Path,
        count: &mut Counter<'_>,
    ) -> Result<(), String> {
        count.check()?;
        let meta = self
            .session
            .symlink_metadata(from)
            .await
            .map_err(|e| format!("{from}: {}", sftp_error(e)))?;
        match meta.file_type() {
            FileType::Dir => {
                match tokio::fs::create_dir(to).await {
                    Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => {
                        return Err(format!("{}: {}", to.display(), io_error(&e)));
                    }
                    _ => {}
                }
                let entries: Vec<_> = self
                    .session
                    .read_dir(from)
                    .await
                    .map_err(|e| format!("{from}: {}", sftp_error(e)))?
                    .collect();
                for e in entries {
                    let child = local_join(to, &e.file_name())?;
                    Box::pin(self.download_path(&e.path(), &child, count)).await?;
                }
                Ok(())
            }
            FileType::File => self.download_file(from, to, &meta, count).await,
            // Links and special files are skipped, like `scp -r` does for sockets.
            _ => Ok(()),
        }
    }

    async fn download_file(
        &self,
        from: &str,
        to: &Path,
        meta: &FileAttributes,
        count: &mut Counter<'_>,
    ) -> Result<(), String> {
        let mut src = self
            .session
            .open(from)
            .await
            .map_err(|e| format!("{from}: {}", sftp_error(e)))?;
        // Written next to the target and renamed at the end, so a failed or
        // cancelled download never leaves half a file under the real name.
        let part = partial_path(to);
        let result = async {
            let mut dst = tokio::fs::File::create(&part)
                .await
                .map_err(|e| format!("{}: {}", to.display(), io_error(&e)))?;
            let mut buf = vec![0; CHUNK];
            loop {
                let n = src
                    .read(&mut buf)
                    .await
                    .map_err(|e| format!("{from}: {e}"))?;
                if n == 0 {
                    break;
                }
                dst.write_all(&buf[..n])
                    .await
                    .map_err(|e| format!("{}: {}", to.display(), io_error(&e)))?;
                count.add(n as u64, from)?;
            }
            dst.flush()
                .await
                .map_err(|e| format!("{}: {}", to.display(), io_error(&e)))?;
            drop(dst);
            set_local_mode(&part, meta.permissions);
            tokio::fs::rename(&part, to)
                .await
                .map_err(|e| format!("{}: {}", to.display(), io_error(&e)))
        }
        .await;
        if result.is_err() {
            let _ = tokio::fs::remove_file(&part).await;
        }
        result
    }

    /// Copies `names` from the local `local_dir` into the remote `remote_dir`.
    /// Folders are copied with everything inside; existing files are replaced.
    pub async fn upload(
        &self,
        local_dir: &Path,
        names: &[String],
        remote_dir: &str,
        progress: &Progress<'_>,
    ) -> Result<u64, String> {
        let mut total = 0;
        for name in names {
            total += local_size(&local_join(local_dir, name)?);
        }
        let mut count = Counter {
            progress,
            done: 0,
            total,
        };
        (progress.report)(0, total, "");
        for name in names {
            let from = local_join(local_dir, name)?;
            let to = remote_join(remote_dir, name)?;
            self.upload_path(&from, &to, &mut count).await?;
        }
        Ok(count.done)
    }

    async fn upload_path(
        &self,
        from: &Path,
        to: &str,
        count: &mut Counter<'_>,
    ) -> Result<(), String> {
        count.check()?;
        let meta = tokio::fs::symlink_metadata(from)
            .await
            .map_err(|e| format!("{}: {}", from.display(), io_error(&e)))?;
        if meta.is_dir() {
            if !self.exists(to).await {
                self.session
                    .create_dir(to)
                    .await
                    .map_err(|e| format!("{to}: {}", sftp_error(e)))?;
            }
            let mut dir = tokio::fs::read_dir(from)
                .await
                .map_err(|e| format!("{}: {}", from.display(), io_error(&e)))?;
            while let Some(e) = dir
                .next_entry()
                .await
                .map_err(|e| format!("{}: {}", from.display(), io_error(&e)))?
            {
                let name = e.file_name().to_string_lossy().into_owned();
                let child = remote_join(to, &name)?;
                Box::pin(self.upload_path(&e.path(), &child, count)).await?;
            }
            Ok(())
        } else if meta.is_file() {
            self.upload_file(from, to, &meta, count).await
        } else {
            Ok(())
        }
    }

    async fn upload_file(
        &self,
        from: &Path,
        to: &str,
        meta: &std::fs::Metadata,
        count: &mut Counter<'_>,
    ) -> Result<(), String> {
        let mut src = tokio::fs::File::open(from)
            .await
            .map_err(|e| format!("{}: {}", from.display(), io_error(&e)))?;
        let mut attrs = FileAttributes::empty();
        attrs.permissions = local_mode(meta);
        let mut dst = self
            .session
            .open_with_flags_and_attributes(
                to,
                OpenFlags::CREATE | OpenFlags::TRUNCATE | OpenFlags::WRITE,
                attrs,
            )
            .await
            .map_err(|e| format!("{to}: {}", sftp_error(e)))?;
        let shown = from.display().to_string();
        let mut buf = vec![0; CHUNK];
        loop {
            let n = src
                .read(&mut buf)
                .await
                .map_err(|e| format!("{shown}: {}", io_error(&e)))?;
            if n == 0 {
                break;
            }
            dst.write_all(&buf[..n])
                .await
                .map_err(|e| format!("{to}: {e}"))?;
            count.add(n as u64, &shown)?;
        }
        // Waits for every write to be acknowledged.
        dst.shutdown().await.map_err(|e| format!("{to}: {e}"))
    }
}

fn partial_path(to: &Path) -> PathBuf {
    let mut name = to.file_name().unwrap_or_default().to_os_string();
    name.push(".termly-part");
    to.with_file_name(name)
}

#[cfg(unix)]
fn local_mode(meta: &std::fs::Metadata) -> Option<u32> {
    use std::os::unix::fs::PermissionsExt;
    Some(meta.permissions().mode() & 0o777)
}

#[cfg(not(unix))]
fn local_mode(_meta: &std::fs::Metadata) -> Option<u32> {
    None
}

#[cfg(unix)]
fn set_local_mode(path: &Path, mode: Option<u32>) {
    use std::os::unix::fs::PermissionsExt;
    if let Some(mode) = mode {
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode & 0o777));
    }
}

#[cfg(not(unix))]
fn set_local_mode(_path: &Path, _mode: Option<u32>) {}

// ---- Local side ------------------------------------------------------------

/// Joins a local folder and a checked name.
pub fn local_join(dir: &Path, name: &str) -> Result<PathBuf, String> {
    Ok(dir.join(check_name(name)?))
}

fn local_size(path: &Path) -> u64 {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return 0;
    };
    if meta.is_dir() {
        std::fs::read_dir(path)
            .map(|d| d.flatten().map(|e| local_size(&e.path())).sum())
            .unwrap_or(0)
    } else if meta.is_file() {
        meta.len()
    } else {
        0
    }
}

fn local_entry(e: &std::fs::DirEntry) -> Option<Entry> {
    let name = e.file_name().to_string_lossy().into_owned();
    let own = e.metadata().ok()?;
    let link = own.file_type().is_symlink();
    // Follows links; a dangling one keeps its own metadata.
    let meta = if link {
        std::fs::metadata(e.path()).unwrap_or(own)
    } else {
        own
    };
    let kind = if meta.is_dir() {
        EntryKind::Dir
    } else if meta.is_file() {
        EntryKind::File
    } else {
        EntryKind::Other
    };
    Some(Entry {
        name,
        kind,
        link,
        size: if kind == EntryKind::File {
            meta.len()
        } else {
            0
        },
        modified: meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs()),
        mode: local_mode(&meta),
    })
}

/// Lists a local folder.
pub fn local_list(path: &Path) -> Result<Listing, String> {
    let path = std::fs::canonicalize(path).map_err(|e| io_error(&e))?;
    let mut entries: Vec<Entry> = std::fs::read_dir(&path)
        .map_err(|e| io_error(&e))?
        .flatten()
        .filter_map(|e| local_entry(&e))
        .collect();
    sort(&mut entries);
    let shown = display_local(&path);
    Ok(Listing {
        parent: path.parent().map(display_local),
        path: shown,
        entries,
    })
}

/// A local path as the user would type it (no `\\?\` prefix on Windows).
fn display_local(path: &Path) -> String {
    let text = path.to_string_lossy();
    text.strip_prefix(r"\\?\UNC\")
        .map(|rest| format!(r"\\{rest}"))
        .or_else(|| text.strip_prefix(r"\\?\").map(str::to_owned))
        .unwrap_or_else(|| text.into_owned())
}

pub fn local_mkdir(dir: &Path, name: &str) -> Result<(), String> {
    std::fs::create_dir(local_join(dir, name)?).map_err(|e| io_error(&e))
}

pub fn local_rename(dir: &Path, from: &str, to: &str) -> Result<(), String> {
    let (from, to) = (local_join(dir, from)?, local_join(dir, to)?);
    if to.symlink_metadata().is_ok() {
        return Err(format!("{} already exists", to.display()));
    }
    std::fs::rename(from, to).map_err(|e| io_error(&e))
}

/// Removes files and folders (with everything inside) from `dir`.
/// A link is removed, never what it points at.
pub fn local_remove(dir: &Path, names: &[String]) -> Result<(), String> {
    for name in names {
        let path = local_join(dir, name)?;
        let meta = path
            .symlink_metadata()
            .map_err(|e| format!("{name}: {}", io_error(&e)))?;
        let result = if meta.is_dir() {
            std::fs::remove_dir_all(&path)
        } else {
            std::fs::remove_file(&path)
        };
        result.map_err(|e| format!("{name}: {}", io_error(&e)))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_cannot_escape_their_folder() {
        for bad in ["", ".", "..", "a/b", "a\\b", "  ", "x\0y"] {
            assert!(check_name(bad).is_err(), "{bad:?}");
        }
        assert_eq!(check_name("..hidden").unwrap(), "..hidden");
        assert_eq!(check_name("file name.txt").unwrap(), "file name.txt");
    }

    #[test]
    fn remote_paths_join_and_climb() {
        assert_eq!(remote_join("/", "etc").unwrap(), "/etc");
        assert_eq!(remote_join("/etc", "nginx").unwrap(), "/etc/nginx");
        assert_eq!(remote_join("/etc/", "nginx").unwrap(), "/etc/nginx");
        assert!(remote_join("/etc", "../root").is_err());
        assert_eq!(remote_parent("/etc/nginx").as_deref(), Some("/etc"));
        assert_eq!(remote_parent("/etc").as_deref(), Some("/"));
        assert_eq!(remote_parent("/"), None);
    }

    #[test]
    fn folders_come_first_then_by_name() {
        let e = |name: &str, kind| Entry {
            name: name.into(),
            kind,
            link: false,
            size: 0,
            modified: None,
            mode: None,
        };
        let mut v = vec![
            e("b.txt", EntryKind::File),
            e("Zeta", EntryKind::Dir),
            e("a.txt", EntryKind::File),
            e("alpha", EntryKind::Dir),
        ];
        sort(&mut v);
        let names: Vec<_> = v.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["alpha", "Zeta", "a.txt", "b.txt"]);
    }

    #[test]
    fn local_operations() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        local_mkdir(dir, "sub").unwrap();
        std::fs::write(dir.join("sub").join("f.txt"), b"hello").unwrap();
        std::fs::write(dir.join("top.txt"), b"x").unwrap();

        let listing = local_list(dir).unwrap();
        let names: Vec<_> = listing.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["sub", "top.txt"]);
        assert_eq!(listing.entries[1].size, 1);
        assert!(listing.parent.is_some());
        assert_eq!(local_size(dir), 6);

        assert!(local_rename(dir, "top.txt", "sub").is_err());
        local_rename(dir, "top.txt", "moved.txt").unwrap();
        assert!(dir.join("moved.txt").exists());
        assert!(local_mkdir(dir, "../escape").is_err());

        local_remove(dir, &["sub".into(), "moved.txt".into()]).unwrap();
        assert!(local_list(dir).unwrap().entries.is_empty());
    }

    #[test]
    fn partial_files_sit_next_to_the_target() {
        let p = partial_path(Path::new("/tmp/a/report.pdf"));
        assert_eq!(p, Path::new("/tmp/a/report.pdf.termly-part"));
    }
}

/// Browsing and transfers against an in-process SSH server whose SFTP
/// subsystem serves a temporary folder.
#[cfg(test)]
mod loopback {
    use std::collections::HashMap;
    use std::io::{Read, Seek, SeekFrom, Write};
    use std::sync::atomic::AtomicBool;
    use std::sync::{Arc, Mutex};

    use russh::keys;
    use russh::server::{self, Auth, Msg, Session};
    use russh::{Channel, ChannelId};
    use russh_sftp::extensions;
    use russh_sftp::protocol::{
        Attrs, Data, File as NameEntry, FileAttributes, Handle, Name, OpenFlags, Packet,
        SftpHandle, Status, StatusCode, Version,
    };

    use super::*;
    use crate::ssh::shell_loopback::HOST_KEY;
    use crate::ssh::{self, ConnectRequest, Credentials, KnownHosts};

    enum Open {
        File(std::fs::File),
        Dir(Option<Vec<NameEntry>>),
    }

    /// SFTP over a real folder; client paths are absolute from `root`.
    struct FsSftp {
        root: PathBuf,
        handles: HashMap<String, Open>,
        next: u32,
        /// Offers `posix-rename@openssh.com`, like OpenSSH does.
        posix_rename: bool,
    }

    fn ok(id: u32) -> Status {
        Status {
            id,
            status_code: StatusCode::Ok,
            error_message: "Ok".into(),
            language_tag: "en-US".into(),
        }
    }

    fn code(e: std::io::Error) -> StatusCode {
        match e.kind() {
            std::io::ErrorKind::NotFound => StatusCode::NoSuchFile,
            std::io::ErrorKind::PermissionDenied => StatusCode::PermissionDenied,
            _ => StatusCode::Failure,
        }
    }

    /// `/a/./b/../c` → `/a/c`; never above `/`.
    fn normalize(path: &str) -> String {
        let mut parts: Vec<&str> = Vec::new();
        for p in path.split('/') {
            match p {
                "" | "." => {}
                ".." => {
                    parts.pop();
                }
                p => parts.push(p),
            }
        }
        format!("/{}", parts.join("/"))
    }

    impl FsSftp {
        fn real(&self, path: &str) -> PathBuf {
            self.root.join(normalize(path).trim_start_matches('/'))
        }

        fn handle(&mut self, open: Open) -> String {
            self.next += 1;
            let h = self.next.to_string();
            self.handles.insert(h.clone(), open);
            h
        }
    }

    impl russh_sftp::server::Handler for FsSftp {
        type Error = StatusCode;

        fn unimplemented(&self) -> Self::Error {
            StatusCode::OpUnsupported
        }

        async fn init(
            &mut self,
            _: u32,
            _: HashMap<String, String>,
        ) -> Result<Version, Self::Error> {
            let mut version = Version::new();
            if self.posix_rename {
                version
                    .extensions
                    .insert(extensions::POSIX_RENAME.into(), "1".into());
            }
            Ok(version)
        }

        async fn realpath(&mut self, id: u32, path: String) -> Result<Name, Self::Error> {
            let path = if path == "." {
                "/".into()
            } else {
                normalize(&path)
            };
            if !self.real(&path).exists() {
                return Err(StatusCode::NoSuchFile);
            }
            Ok(Name {
                id,
                files: vec![NameEntry::dummy(path)],
            })
        }

        async fn open(
            &mut self,
            id: u32,
            path: String,
            flags: OpenFlags,
            _: FileAttributes,
        ) -> Result<Handle, Self::Error> {
            let opts: std::fs::OpenOptions = flags.into();
            let f = opts.open(self.real(&path)).map_err(code)?;
            Ok(Handle {
                id,
                handle: self.handle(Open::File(f)).into(),
            })
        }

        async fn close(&mut self, id: u32, handle: SftpHandle) -> Result<Status, Self::Error> {
            let key = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            self.handles.remove(&key);
            Ok(ok(id))
        }

        async fn read(
            &mut self,
            id: u32,
            handle: SftpHandle,
            offset: u64,
            len: u32,
        ) -> Result<Data, Self::Error> {
            let key = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            let Some(Open::File(f)) = self.handles.get_mut(&key) else {
                return Err(StatusCode::Failure);
            };
            f.seek(SeekFrom::Start(offset)).map_err(code)?;
            let mut buf = vec![0; len as usize];
            let n = f.read(&mut buf).map_err(code)?;
            if n == 0 {
                return Err(StatusCode::Eof);
            }
            buf.truncate(n);
            Ok(Data { id, data: buf })
        }

        async fn write(
            &mut self,
            id: u32,
            handle: SftpHandle,
            offset: u64,
            data: Vec<u8>,
        ) -> Result<Status, Self::Error> {
            let key = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            let Some(Open::File(f)) = self.handles.get_mut(&key) else {
                return Err(StatusCode::Failure);
            };
            f.seek(SeekFrom::Start(offset)).map_err(code)?;
            f.write_all(&data).map_err(code)?;
            Ok(ok(id))
        }

        async fn lstat(&mut self, id: u32, path: String) -> Result<Attrs, Self::Error> {
            let meta = std::fs::symlink_metadata(self.real(&path)).map_err(code)?;
            Ok(Attrs {
                id,
                attrs: (&meta).into(),
            })
        }

        async fn stat(&mut self, id: u32, path: String) -> Result<Attrs, Self::Error> {
            let meta = std::fs::metadata(self.real(&path)).map_err(code)?;
            Ok(Attrs {
                id,
                attrs: (&meta).into(),
            })
        }

        async fn fstat(&mut self, id: u32, handle: SftpHandle) -> Result<Attrs, Self::Error> {
            let key = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            let Some(Open::File(f)) = self.handles.get(&key) else {
                return Err(StatusCode::Failure);
            };
            let meta = f.metadata().map_err(code)?;
            Ok(Attrs {
                id,
                attrs: (&meta).into(),
            })
        }

        async fn fsetstat(
            &mut self,
            id: u32,
            handle: SftpHandle,
            attrs: FileAttributes,
        ) -> Result<Status, Self::Error> {
            let key = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            let Some(Open::File(f)) = self.handles.get(&key) else {
                return Err(StatusCode::Failure);
            };
            #[cfg(unix)]
            if let Some(mode) = attrs.permissions {
                use std::os::unix::fs::PermissionsExt;
                f.set_permissions(std::fs::Permissions::from_mode(mode))
                    .map_err(code)?;
            }
            let _ = (f, attrs);
            Ok(ok(id))
        }

        async fn extended(
            &mut self,
            id: u32,
            request: String,
            data: Vec<u8>,
        ) -> Result<Packet, Self::Error> {
            if request != extensions::POSIX_RENAME {
                return Err(StatusCode::OpUnsupported);
            }
            let r: extensions::PosixRenameExtension =
                russh_sftp::de::from_bytes(&mut data.into()).map_err(|_| StatusCode::BadMessage)?;
            std::fs::rename(self.real(&r.oldpath), self.real(&r.newpath)).map_err(code)?;
            Ok(Packet::Status(ok(id)))
        }

        async fn opendir(&mut self, id: u32, path: String) -> Result<Handle, Self::Error> {
            let mut files = Vec::new();
            for e in std::fs::read_dir(self.real(&path)).map_err(code)?.flatten() {
                let meta = e.metadata().map_err(code)?;
                files.push(NameEntry::new(
                    e.file_name().to_string_lossy().into_owned(),
                    (&meta).into(),
                ));
            }
            Ok(Handle {
                id,
                handle: self.handle(Open::Dir(Some(files))).into(),
            })
        }

        async fn readdir(&mut self, id: u32, handle: SftpHandle) -> Result<Name, Self::Error> {
            let key = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            let Some(Open::Dir(files)) = self.handles.get_mut(&key) else {
                return Err(StatusCode::Failure);
            };
            match files.take() {
                Some(files) => Ok(Name { id, files }),
                None => Err(StatusCode::Eof),
            }
        }

        async fn mkdir(
            &mut self,
            id: u32,
            path: String,
            _: FileAttributes,
        ) -> Result<Status, Self::Error> {
            std::fs::create_dir(self.real(&path)).map_err(code)?;
            Ok(ok(id))
        }

        async fn rmdir(&mut self, id: u32, path: String) -> Result<Status, Self::Error> {
            std::fs::remove_dir(self.real(&path)).map_err(code)?;
            Ok(ok(id))
        }

        async fn remove(&mut self, id: u32, path: String) -> Result<Status, Self::Error> {
            std::fs::remove_file(self.real(&path)).map_err(code)?;
            Ok(ok(id))
        }

        async fn rename(
            &mut self,
            id: u32,
            from: String,
            to: String,
        ) -> Result<Status, Self::Error> {
            std::fs::rename(self.real(&from), self.real(&to)).map_err(code)?;
            Ok(ok(id))
        }
    }

    #[derive(Clone)]
    struct Server {
        root: PathBuf,
        posix_rename: bool,
        channels: Arc<Mutex<HashMap<ChannelId, Channel<Msg>>>>,
    }

    impl server::Handler for Server {
        type Error = russh::Error;

        async fn auth_password(&mut self, _: &str, _: &str) -> Result<Auth, Self::Error> {
            Ok(Auth::Accept)
        }

        async fn channel_open_session(
            &mut self,
            channel: Channel<Msg>,
            reply: server::ChannelOpenHandle,
            _: &mut Session,
        ) -> Result<(), Self::Error> {
            self.channels.lock().unwrap().insert(channel.id(), channel);
            reply.accept().await;
            Ok(())
        }

        async fn subsystem_request(
            &mut self,
            id: ChannelId,
            name: &str,
            session: &mut Session,
        ) -> Result<(), Self::Error> {
            let channel = self.channels.lock().unwrap().remove(&id);
            match (name, channel) {
                ("sftp", Some(channel)) => {
                    session.channel_success(id)?;
                    let fs = FsSftp {
                        root: self.root.clone(),
                        handles: HashMap::new(),
                        next: 0,
                        posix_rename: self.posix_rename,
                    };
                    tokio::spawn(russh_sftp::server::run(channel.into_stream(), fs));
                }
                _ => session.channel_failure(id)?,
            }
            Ok(())
        }
    }

    async fn open(root: &Path, known_dir: &Path, posix_rename: bool) -> Sftp {
        let host_key = keys::decode_secret_key(HOST_KEY, None).unwrap();
        let fp = ssh::fingerprint(host_key.public_key());
        let config = Arc::new(server::Config {
            keys: vec![host_key],
            ..Default::default()
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let handler = Server {
            root: root.to_owned(),
            posix_rename,
            channels: Arc::default(),
        };
        tokio::spawn(async move {
            let (socket, _) = listener.accept().await.unwrap();
            let running = server::run_stream(config, socket, handler).await.unwrap();
            let _ = running.await;
        });
        let req = ConnectRequest {
            address: "127.0.0.1".into(),
            port,
            user: "me".into(),
            credentials: Credentials::Password("pw".into()),
            known: Arc::new(KnownHosts {
                user_file: None,
                termly_file: known_dir.join("known_hosts"),
            }),
            key_dirs: vec![],
            fallback_key_dirs: None,
            accept_fingerprint: Some(fp),
            replace_key: false,
            jump: None,
        };
        let conn = ssh::connect(req, true)
            .await
            .unwrap_or_else(|o| panic!("{o:?}"));
        Sftp::open(conn).await.unwrap()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn browse_transfer_and_clean_up() {
        let remote = tempfile::tempdir().unwrap();
        let local = tempfile::tempdir().unwrap();
        let state = tempfile::tempdir().unwrap();
        std::fs::create_dir(remote.path().join("logs")).unwrap();
        std::fs::write(remote.path().join("logs").join("a.log"), b"alpha").unwrap();
        let big: Vec<u8> = (0..700_000u32).map(|i| (i % 251) as u8).collect();
        std::fs::write(remote.path().join("big.bin"), &big).unwrap();

        let sftp = open(remote.path(), state.path(), true).await;
        assert_eq!(sftp.home().await.unwrap(), "/");
        let listing = sftp.list("/").await.unwrap();
        assert_eq!(listing.path, "/");
        assert_eq!(listing.parent, None);
        let names: Vec<_> = listing.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["logs", "big.bin"]);
        assert_eq!(listing.entries[1].size, 700_000);
        assert_eq!(sftp.list("/logs/..").await.unwrap().path, "/");

        // Download a folder and a big file, with progress.
        let cancel = AtomicBool::new(false);
        let seen = Mutex::new(Vec::new());
        let report = |done, total, _: &str| seen.lock().unwrap().push((done, total));
        let progress = Progress {
            cancel: &cancel,
            report: &report,
        };
        let names = vec!["logs".to_owned(), "big.bin".to_owned()];
        let done = sftp
            .download("/", &names, local.path(), &progress)
            .await
            .unwrap();
        assert_eq!(done, 700_005);
        assert_eq!(std::fs::read(local.path().join("big.bin")).unwrap(), big);
        assert_eq!(
            std::fs::read(local.path().join("logs").join("a.log")).unwrap(),
            b"alpha"
        );
        let seen_now = seen.lock().unwrap().clone();
        assert_eq!(seen_now.first(), Some(&(0, 700_005)));
        assert_eq!(seen_now.last(), Some(&(700_005, 700_005)));
        assert!(seen_now.len() > 3, "progress in steps: {seen_now:?}");

        // Upload it back under a new folder.
        sftp.mkdir("/", "copy").await.unwrap();
        sftp.upload(local.path(), &names, "/copy", &progress)
            .await
            .unwrap();
        assert_eq!(
            std::fs::read(remote.path().join("copy").join("big.bin")).unwrap(),
            big
        );
        assert_eq!(
            std::fs::read(remote.path().join("copy/logs/a.log")).unwrap(),
            b"alpha"
        );

        // Rename refuses to overwrite; remove takes folders with their contents.
        assert!(sftp.rename("/", "copy", "logs").await.is_err());
        sftp.rename("/", "copy", "copy2").await.unwrap();
        sftp.remove("/", &["copy2".into()]).await.unwrap();
        assert!(!remote.path().join("copy2").exists());
        assert!(sftp.list("/nope").await.is_err());
        assert!(sftp.mkdir("/", "../x").await.is_err());

        // A cancelled download leaves nothing behind.
        cancel.store(true, Ordering::Relaxed);
        let fresh = tempfile::tempdir().unwrap();
        let err = sftp
            .download("/", &["big.bin".into()], fresh.path(), &progress)
            .await
            .unwrap_err();
        assert_eq!(err, CANCELLED);
        assert_eq!(std::fs::read_dir(fresh.path()).unwrap().count(), 0);
        sftp.close().await;
    }

    async fn edit_text(posix_rename: bool) {
        let remote = tempfile::tempdir().unwrap();
        let state = tempfile::tempdir().unwrap();
        let real = remote.path().join("app.conf");
        std::fs::write(&real, "port = 1\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&real, std::fs::Permissions::from_mode(0o640)).unwrap();
        }
        let sftp = open(remote.path(), state.path(), posix_rename).await;

        let file = sftp.read_text("/app.conf").await.unwrap();
        assert_eq!(
            (file.path.as_str(), file.text.as_str()),
            ("/app.conf", "port = 1\n")
        );
        let long = "x".repeat(700_000);
        let saved = sftp
            .write_text(&file.path, &long, Some(&file.version))
            .await
            .unwrap();
        let SaveOutcome::Saved { version } = saved else {
            panic!("{saved:?}");
        };
        assert_eq!(std::fs::read_to_string(&real).unwrap(), long);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&real).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o640);
        }
        // Shorter content leaves nothing of the old one.
        let SaveOutcome::Saved { version } = sftp
            .write_text("/app.conf", "short", Some(&version))
            .await
            .unwrap()
        else {
            panic!("expected a save");
        };
        assert_eq!(std::fs::read_to_string(&real).unwrap(), "short");

        // Someone else's change is reported, not overwritten.
        std::fs::write(&real, "theirs").unwrap();
        let SaveOutcome::Conflict { current: Some(now) } = sftp
            .write_text("/app.conf", "mine", Some(&version))
            .await
            .unwrap()
        else {
            panic!("expected a conflict");
        };
        assert_eq!(now.text, "theirs");
        assert_eq!(std::fs::read_to_string(&real).unwrap(), "theirs");

        // So is a deletion; saving again brings the file back.
        std::fs::remove_file(&real).unwrap();
        let gone = sftp
            .write_text("/app.conf", "mine", Some(&now.version))
            .await
            .unwrap();
        assert_eq!(gone, SaveOutcome::Conflict { current: None });
        sftp.write_text("/app.conf", "mine", None).await.unwrap();
        assert_eq!(std::fs::read_to_string(&real).unwrap(), "mine");

        assert!(sftp.read_text("/").await.is_err());
        std::fs::write(remote.path().join("bin"), [0, 1, 2]).unwrap();
        assert!(sftp.read_text("/bin").await.is_err());
        // No temporary files stay behind.
        assert_eq!(std::fs::read_dir(remote.path()).unwrap().count(), 2);
        sftp.close().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn edit_text_by_replacing() {
        edit_text(true).await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn edit_text_in_place() {
        edit_text(false).await;
    }
}
