//! Reads concrete hosts out of an OpenSSH client config (`~/.ssh/config`).
//!
//! Supported: `Host` blocks with `HostName`, `User`, `Port`, `IdentityFile`,
//! `LocalForward`, `DynamicForward`, `ProxyJump` to another imported alias, and
//! defaults from a `Host *` block. Wildcard patterns, negations and `Match`
//! blocks are skipped; `Include` is not followed.

use std::path::Path;

use crate::host::{AuthMethod, Forward, Host, PermissionLevel, Target};

#[derive(Debug, Default, Clone, PartialEq, Eq)]
struct Options {
    host_name: Option<String>,
    user: Option<String>,
    port: Option<String>,
    identity_file: Option<String>,
    proxy_jump: Option<String>,
    /// Local port and target of each forward; no target for SOCKS.
    forwards: Vec<(u16, Option<Target>)>,
}

impl Options {
    /// OpenSSH keeps the first value it sees for each option.
    fn set_once(&mut self, key: &str, value: &str) {
        let slot = match key {
            "hostname" => &mut self.host_name,
            "user" => &mut self.user,
            "port" => &mut self.port,
            "identityfile" => &mut self.identity_file,
            "proxyjump" => &mut self.proxy_jump,
            // These add up instead.
            "localforward" => {
                self.forwards.extend(local_forward(value));
                return;
            }
            "dynamicforward" => {
                self.forwards.extend(listen_port(value).map(|p| (p, None)));
                return;
            }
            _ => return,
        };
        if slot.is_none() {
            *slot = Some(value.to_owned());
        }
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct ParsedConfig {
    pub hosts: Vec<Host>,
    /// Human-readable reasons for entries that could not be imported.
    pub skipped: Vec<String>,
}

/// Parses `text` into hosts. `home` expands `~/` in `IdentityFile`;
/// `default_user` fills hosts without a `User`; `new_id` mints host ids.
pub fn parse(
    text: &str,
    home: &Path,
    default_user: &str,
    mut new_id: impl FnMut() -> String,
) -> ParsedConfig {
    let mut blocks: Vec<(Vec<String>, Options)> = Vec::new();
    let mut defaults = Options::default();
    // None = outside any block, or inside a block we ignore (Match).
    let mut current: Option<usize> = None;
    let mut in_star = false;

    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((key, value)) = split_kv(line) else {
            continue;
        };
        let key = key.to_ascii_lowercase();
        match key.as_str() {
            "host" => {
                let patterns: Vec<&str> = value.split_whitespace().collect();
                in_star = patterns == ["*"];
                let concrete: Vec<String> = patterns
                    .iter()
                    .filter(|p| !p.contains(['*', '?', '!']))
                    .map(|p| (*p).to_owned())
                    .collect();
                if concrete.is_empty() {
                    current = None;
                } else {
                    blocks.push((concrete, Options::default()));
                    current = Some(blocks.len() - 1);
                }
            }
            "match" => {
                current = None;
                in_star = false;
            }
            _ if in_star => defaults.set_once(&key, value),
            _ => {
                if let Some(i) = current {
                    blocks[i].1.set_once(&key, value);
                }
            }
        }
    }

    let mut out = ParsedConfig::default();
    let mut jumps: Vec<Option<String>> = Vec::new();
    for (aliases, opts) in blocks {
        for alias in aliases {
            match to_host(&alias, &opts, &defaults, home, default_user, &mut new_id) {
                Ok(h) => {
                    out.hosts.push(h);
                    jumps.push(
                        opts.proxy_jump
                            .clone()
                            .or_else(|| defaults.proxy_jump.clone()),
                    );
                }
                Err(reason) => out.skipped.push(format!("{alias}: {reason}")),
            }
        }
    }
    // `ProxyJump bastion` (first hop of a chain) → that imported host's id.
    let ids: Vec<(String, String)> = out
        .hosts
        .iter()
        .map(|h| (h.alias.clone(), h.id.clone()))
        .collect();
    for (host, jump) in out.hosts.iter_mut().zip(jumps) {
        let Some(jump) = jump.filter(|j| !j.eq_ignore_ascii_case("none")) else {
            continue;
        };
        let hop = jump.split(',').next().unwrap_or_default().trim();
        let hop = hop.rsplit_once('@').map_or(hop, |(_, h)| h);
        let hop = hop.split(':').next().unwrap_or_default();
        host.jump = ids
            .iter()
            .find(|(alias, id)| alias == hop && *id != host.id)
            .map(|(_, id)| id.clone());
    }
    out
}

/// The port of `[address:]port`. The address is dropped: Termly only opens
/// ports on this computer itself.
fn listen_port(listen: &str) -> Option<u16> {
    let port = listen.rsplit(':').next()?;
    port.parse().ok().filter(|p| *p != 0)
}

/// `[address:]port host:port`. Unix sockets are not supported.
fn local_forward(value: &str) -> Option<(u16, Option<Target>)> {
    let (listen, to) = value.split_once(char::is_whitespace)?;
    let (host, port) = to.trim().rsplit_once(':')?;
    let target = Target {
        host: host
            .trim_start_matches('[')
            .trim_end_matches(']')
            .to_owned(),
        port: port.parse().ok()?,
    };
    target
        .is_valid()
        .then_some((listen_port(listen)?, Some(target)))
}

fn split_kv(line: &str) -> Option<(&str, &str)> {
    let idx = line.find(|c: char| c.is_whitespace() || c == '=')?;
    let (key, rest) = line.split_at(idx);
    let value = rest
        .trim_start_matches(|c: char| c.is_whitespace() || c == '=')
        .trim();
    let value = value
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .unwrap_or(value);
    (!value.is_empty()).then_some((key, value))
}

fn to_host(
    alias: &str,
    opts: &Options,
    defaults: &Options,
    home: &Path,
    default_user: &str,
    new_id: &mut impl FnMut() -> String,
) -> Result<Host, String> {
    let pick = |f: fn(&Options) -> &Option<String>| f(opts).clone().or_else(|| f(defaults).clone());

    let port = match pick(|o| &o.port) {
        Some(p) => p
            .parse::<u16>()
            .map_err(|_| format!("invalid port {p:?}"))?,
        None => Host::DEFAULT_PORT,
    };
    let auth = match pick(|o| &o.identity_file) {
        Some(path) => AuthMethod::PrivateKey {
            path: match path.strip_prefix("~/") {
                Some(rest) => home.join(rest),
                None => path.into(),
            },
        },
        None => AuthMethod::Agent,
    };
    let host = Host {
        id: new_id(),
        alias: alias.to_owned(),
        address: pick(|o| &o.host_name).unwrap_or_else(|| alias.to_owned()),
        port,
        user: pick(|o| &o.user).unwrap_or_else(|| default_user.to_owned()),
        auth,
        tags: vec!["ssh-config".to_owned()],
        permission: PermissionLevel::default(),
        folder: None,
        jump: None,
        sudo: crate::SudoMode::default(),
        forwards: opts
            .forwards
            .iter()
            .chain(&defaults.forwards)
            .map(|(local_port, target)| Forward {
                id: new_id(),
                name: String::new(),
                local_port: *local_port,
                target: target.clone(),
            })
            .collect(),
    };
    host.validate().map_err(|e| e.to_string())?;
    Ok(host)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn run(text: &str) -> ParsedConfig {
        let mut n = 0;
        parse(text, Path::new("/home/me"), "me", || {
            n += 1;
            format!("id{n}")
        })
    }

    #[test]
    fn reads_basic_block() {
        let cfg = run(
            "Host prod\n  HostName 203.0.113.10\n  User deploy\n  Port 2222\n  IdentityFile ~/.ssh/prod\n",
        );
        assert_eq!(cfg.skipped, Vec::<String>::new());
        let h = &cfg.hosts[0];
        assert_eq!(
            (
                h.alias.as_str(),
                h.address.as_str(),
                h.user.as_str(),
                h.port
            ),
            ("prod", "203.0.113.10", "deploy", 2222)
        );
        assert_eq!(
            h.auth,
            AuthMethod::PrivateKey {
                path: PathBuf::from("/home/me/.ssh/prod")
            }
        );
    }

    #[test]
    fn proxy_jump_points_at_imported_alias() {
        let cfg = run(
            "Host bastion\n  HostName 198.51.100.1\nHost db\n  ProxyJump ops@bastion:22\nHost web\n  ProxyJump elsewhere.example\n",
        );
        let id = |a: &str| cfg.hosts.iter().find(|h| h.alias == a).unwrap();
        assert_eq!(id("db").jump.as_deref(), Some(id("bastion").id.as_str()));
        assert_eq!(id("web").jump, None);
        assert_eq!(id("bastion").jump, None);
    }

    #[test]
    fn port_forwards_are_read() {
        let cfg = run(
            "Host db\n  LocalForward 3307 127.0.0.1:3306\n  LocalForward *:5433 [::1]:5432\n  \
             LocalForward /tmp/a.sock /tmp/b.sock\n  LocalForward 80\n  DynamicForward localhost:1080\n",
        );
        let got: Vec<_> = cfg.hosts[0]
            .forwards
            .iter()
            .map(|f| {
                let to = f.target.as_ref().map(ToString::to_string);
                (f.local_port, to.unwrap_or_default())
            })
            .collect();
        assert_eq!(
            got,
            [
                (3307, "127.0.0.1:3306".to_owned()),
                (5433, "[::1]:5432".to_owned()),
                (1080, String::new())
            ]
        );
    }

    #[test]
    fn defaults_and_fallbacks() {
        let cfg = run("Host box\nHost *\n  User ops\n  Port 2200\n");
        let h = &cfg.hosts[0];
        assert_eq!(
            (h.address.as_str(), h.user.as_str(), h.port),
            ("box", "ops", 2200)
        );
        assert_eq!(h.auth, AuthMethod::Agent);
    }

    #[test]
    fn block_value_wins_over_star_default() {
        let cfg = run("Host *\n  User ops\nHost box\n  User root\n");
        assert_eq!(cfg.hosts[0].user, "root");
    }

    #[test]
    fn first_value_wins_and_equals_syntax() {
        let cfg = run("Host a\n  User=first\n  User second\n  HostName=\"10.0.0.1\"\n");
        assert_eq!(
            (cfg.hosts[0].user.as_str(), cfg.hosts[0].address.as_str()),
            ("first", "10.0.0.1")
        );
    }

    #[test]
    fn skips_wildcards_match_and_comments() {
        let cfg = run(
            "# comment\nHost *.internal !bad\n  User x\nMatch host foo\n  User y\nHost web db\n  HostName 10.0.0.2\n",
        );
        let aliases: Vec<_> = cfg.hosts.iter().map(|h| h.alias.as_str()).collect();
        assert_eq!(aliases, ["web", "db"]);
        assert_eq!(cfg.hosts[0].user, "me");
    }

    #[test]
    fn reports_bad_entries() {
        let cfg = run("Host good\nHost badport\n  Port nope\nHost bad@alias\n");
        assert_eq!(cfg.hosts.len(), 1);
        assert_eq!(cfg.skipped.len(), 2);
        assert!(cfg.skipped[0].starts_with("badport: invalid port"));
    }

    #[test]
    fn ids_are_unique_per_host() {
        let cfg = run("Host a b c\n");
        let ids: Vec<_> = cfg.hosts.iter().map(|h| h.id.as_str()).collect();
        assert_eq!(ids, ["id1", "id2", "id3"]);
    }
}
