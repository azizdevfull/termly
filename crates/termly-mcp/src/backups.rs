//! Finds and deletes the `.termly-bak-<time>` copies that file changes leave
//! on a server. Only the user can do this.

use serde::Serialize;

use crate::tools::quote;

const TAG: &str = ".termly-bak-";
/// How long the search may take, in seconds.
pub const SEARCH_SECONDS: u64 = 60;
/// Exit status when the search ran out of time.
pub const PARTIAL_STATUS: u32 = 75;
pub const MAX_DELETE: usize = 10_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backups {
    pub files: Vec<Backup>,
    /// Searched as root, so nothing was out of reach.
    pub as_root: bool,
    /// The search was cut short; there may be more.
    pub partial: bool,
}

/// Whether `path` is named exactly as Termly names its copies. Nothing else
/// is ever listed or deleted.
pub fn is_backup(path: &str) -> bool {
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let Some((file, stamp)) = path.rsplit_once(TAG) else {
        return false;
    };
    let (time, copy) = stamp.split_once('-').unwrap_or((stamp, "0"));
    path.starts_with('/')
        && !path.contains('\0')
        && !path.split('/').any(|part| part == "..")
        && !file.ends_with('/')
        && time.len() == 14
        && digits(time)
        && digits(copy)
}

/// Prints `<bytes>\t<path>\0` for each candidate under `root`, at the lowest
/// priority and for a limited time. `find` ends with 1 when it could not open
/// some folder, which is normal without root.
pub fn list_command(root: &str) -> String {
    let each = "for f do printf \"%s\\t%s\\0\" \"$(wc -c < \"$f\" 2>/dev/null | tr -d \" \")\" \"$f\"; done";
    format!(
        "set --; \
         if timeout {SEARCH_SECONDS} true 2>/dev/null; then set -- timeout {SEARCH_SECONDS}; fi; \
         if ionice -c 3 true 2>/dev/null; then set -- \"$@\" ionice -c 3; fi; \
         \"$@\" nice -n 19 find {root} \\( -path /proc -o -path /sys -o -path /dev -o -path /run \
         -o -path /var/lib/docker -o -path /var/lib/containerd \\) -prune \
         -o -type f -name '*{TAG}*' -exec sh -c {each} sh {{}} + 2>/dev/null; \
         s=$?; case $s in 0|1) exit 0;; 124|143) exit {PARTIAL_STATUS};; *) exit $s;; esac",
        root = quote(root),
        each = quote(each),
    )
}

/// Newest first.
pub fn parse(stdout: &str) -> Vec<Backup> {
    let mut files: Vec<Backup> = stdout
        .split_inclusive('\0')
        .filter_map(|r| r.strip_suffix('\0'))
        .filter_map(|r| r.split_once('\t'))
        .filter(|(_, path)| is_backup(path))
        .map(|(bytes, path)| Backup {
            path: path.to_owned(),
            bytes: bytes.parse().unwrap_or(0),
        })
        .collect();
    let stamp = |b: &Backup| {
        b.path
            .rsplit_once(TAG)
            .map_or_else(String::new, |(_, s)| s.to_owned())
    };
    files.sort_by(|a, b| stamp(b).cmp(&stamp(a)).then_with(|| a.path.cmp(&b.path)));
    files
}

/// Deletes the files named on stdin, each ended by a NUL.
pub const DELETE_COMMAND: &str = "xargs -0 rm -f --";

pub fn delete_input(paths: &[String]) -> Result<Vec<u8>, String> {
    if paths.is_empty() || paths.len() > MAX_DELETE {
        return Err(format!("pick 1 to {MAX_DELETE} copies"));
    }
    if let Some(p) = paths.iter().find(|p| !is_backup(p)) {
        return Err(format!("{p} is not a copy Termly made"));
    }
    Ok(paths
        .iter()
        .flat_map(|p| [p.as_bytes(), b"\0"].concat())
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_termlys_own_names_count() {
        for p in [
            "/a.termly-bak-20261228100000",
            "/x/b c.termly-bak-20261228100000-12",
        ] {
            assert!(is_backup(p), "{p}");
        }
        for p in [
            "/etc/passwd",
            "a.termly-bak-20261228100000",
            "/a.termly-bak-",
            "/a.termly-bak-2026",
            "/a.termly-bak-20261228100000-",
            "/a.termly-bak-20261228100000/x",
            "/a.termly-bak-20261228100000.old",
            "/x/../a.termly-bak-20261228100000",
            "/x/.termly-bak-20261228100000",
        ] {
            assert!(!is_backup(p), "{p}");
        }
        assert!(delete_input(&["/etc/passwd".into()]).is_err());
        assert!(delete_input(&[]).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn finds_and_deletes_copies_with_odd_names() {
        use std::io::Write;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_str().unwrap();
        let old = format!("{root}/it's $a\n b.termly-bak-20250101000000");
        let new = format!("{root}/c.termly-bak-20260101000000-1");
        let keep = format!("{root}/notes.termly-bak-readme");
        for (p, text) in [(&old, "12345"), (&new, "1"), (&keep, "x")] {
            std::fs::write(p, text).unwrap();
        }
        let list = || {
            let out = std::process::Command::new("sh")
                .args(["-c", &list_command(root)])
                .output()
                .unwrap();
            assert!(out.status.success(), "{out:?}");
            parse(&String::from_utf8(out.stdout).unwrap())
        };
        let found = list();
        let paths: Vec<&str> = found.iter().map(|b| b.path.as_str()).collect();
        assert_eq!(paths, [new.as_str(), old.as_str()]);
        assert_eq!(found[1].bytes, 5);

        let mut rm = std::process::Command::new("sh")
            .args(["-c", DELETE_COMMAND])
            .stdin(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let input = delete_input(&[old]).unwrap();
        rm.stdin.take().unwrap().write_all(&input).unwrap();
        assert!(rm.wait().unwrap().success());
        assert_eq!(list().len(), 1);
        assert!(std::path::Path::new(&keep).exists());
    }

    #[test]
    fn a_cut_off_record_is_dropped() {
        let text = "5\t/a.termly-bak-20250101000000\x007\t/b.termly-bak-20250101000000";
        assert_eq!(parse(text).len(), 1);
    }
}
