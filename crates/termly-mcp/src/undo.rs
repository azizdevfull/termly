//! Takes back a file change an agent made, using the `.termly-bak` copy that
//! `write_file` and `upload_file` leave. Only the user can do this.

use serde::{Deserialize, Serialize};
use termly_core::ssh::ExecOutput;

use crate::tools::{MISSING_FILE_STATUS, backup_command, quote};

/// Bytes of each version shown in the comparison.
pub const PREVIEW_BYTES: usize = 256 * 1024;
/// Exit status when the file is no longer what the user was shown.
const CHANGED_STATUS: u32 = 45;
const MISSING: &str = "missing";

/// How to take back one change; kept in the audit log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Undo {
    pub path: String,
    /// The version before the change; `None` when the file did not exist.
    pub backup: Option<String>,
    /// SHA-256 of what the change left; `None` when it left no file.
    pub sha256: Option<String>,
    pub as_root: bool,
}

/// One version of a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub sha256: String,
    pub bytes: u64,
    /// The first `PREVIEW_BYTES`; `None` for a binary file.
    pub text: Option<String>,
}

/// Shown to the user before undoing. `None` means no file.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoPreview {
    pub path: String,
    pub current: Option<Version>,
    pub previous: Option<Version>,
    /// Something else changed the file after the agent did.
    pub changed_since: bool,
}

/// The backup named in the output of `write_file` or `upload_file`.
pub fn backup_in(stdout: &str, path: &str) -> Option<String> {
    let backup = stdout.lines().find_map(|l| l.strip_prefix("backup: "))?;
    backup
        .starts_with(&format!("{path}.termly-bak-"))
        .then(|| backup.to_owned())
}

pub(crate) const HASH: &str = "{ sha256sum 2>/dev/null || shasum -a 256; } <";

/// Prints `<sha256> <bytes>` and the start of the file, or `missing`.
pub fn version_command(path: &str) -> String {
    format!(
        "p={q}; if [ ! -e \"$p\" ]; then echo {MISSING}; exit 0; fi; \
         if [ ! -f \"$p\" ]; then echo 'not a regular file' >&2; exit 1; fi; \
         h=$({HASH} \"$p\" | cut -c1-64); [ -n \"$h\" ] || exit 1; \
         echo \"$h $(wc -c < \"$p\" | tr -d ' ')\"; head -c {PREVIEW_BYTES} < \"$p\"",
        q = quote(path)
    )
}

pub fn parse_version(out: &ExecOutput) -> Result<Option<Version>, String> {
    if out.exit_status != Some(0) {
        let why = out.stderr.trim();
        return Err(if why.is_empty() {
            "could not read the file".into()
        } else {
            why.to_owned()
        });
    }
    let (head, body) = out.stdout.split_once('\n').unwrap_or((&out.stdout, ""));
    if head == MISSING {
        return Ok(None);
    }
    let (sha256, bytes) = head
        .split_once(' ')
        .filter(|(h, _)| h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()))
        .and_then(|(h, n)| Some((h.to_owned(), n.parse().ok()?)))
        .ok_or("could not read the file")?;
    let cut = bytes > PREVIEW_BYTES as u64;
    // The cut may split the last character.
    let shown = if cut {
        body.trim_end_matches(char::REPLACEMENT_CHARACTER)
    } else {
        body
    };
    let binary = shown.contains(['\0', char::REPLACEMENT_CHARACTER]);
    Ok(Some(Version {
        sha256,
        bytes,
        text: (!binary).then(|| shown.to_owned()),
    }))
}

/// Puts the previous version back, or removes a file that was new, if the
/// file still has the hash `expected`. What is there now is backed up first,
/// so an undo can be undone too.
pub fn undo_command(undo: &Undo, expected: Option<&str>) -> String {
    let q = quote(&undo.path);
    let restore = match &undo.backup {
        // `cp -p` also brings back the mode and owner, where it is allowed to.
        Some(b) => format!(
            "cp -p -- {b} \"$p\" 2>/dev/null || cat -- {b} > \"$p\"",
            b = quote(b)
        ),
        None => "rm -f -- \"$p\"".into(),
    };
    let source = undo.backup.as_ref().map_or_else(String::new, |b| {
        format!(
            "[ -f {b} ] || {{ echo 'the backup is gone' >&2; exit {MISSING_FILE_STATUS}; }}; ",
            b = quote(b)
        )
    });
    format!(
        "set -e; p={q}; if [ -e \"$p\" ]; then h=$({HASH} \"$p\" | cut -c1-64); else h={MISSING}; fi; \
         [ \"$h\" = {e} ] || {{ echo 'the file changed' >&2; exit {CHANGED_STATUS}; }}; \
         {source}{backup}{restore}",
        e = quote(expected.unwrap_or(MISSING)),
        backup = backup_command(&undo.path),
    )
}

/// Why `undo_command` failed, for the user.
pub fn failure(out: &ExecOutput) -> Option<String> {
    match out.exit_status {
        Some(0) => None,
        Some(MISSING_FILE_STATUS) => Some("the backup is no longer on the server".into()),
        Some(CHANGED_STATUS) => {
            Some("the file changed after you opened this; look at it again".into())
        }
        _ => Some(match out.stderr.trim() {
            "" => "the server could not restore the file".into(),
            why => why.to_owned(),
        }),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn sh(command: &str) -> ExecOutput {
        let out = std::process::Command::new("sh")
            .args(["-c", command])
            .output()
            .unwrap();
        ExecOutput {
            stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
            exit_status: out.status.code().and_then(|c| u32::try_from(c).ok()),
            ..Default::default()
        }
    }

    fn version(path: &str) -> Option<Version> {
        parse_version(&sh(&version_command(path))).unwrap()
    }

    #[test]
    fn restores_the_backup_and_can_be_undone() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("it's a.conf");
        let path = file.to_str().unwrap();
        std::fs::write(&file, "old\n").unwrap();
        let out = sh(&format!(
            "set -e; {}printf 'new\\n' > {}",
            backup_command(path),
            quote(path)
        ));
        let now = version(path).unwrap();
        assert_eq!((now.text.as_deref(), now.bytes), (Some("new\n"), 4));
        let undo = Undo {
            path: path.into(),
            backup: backup_in(&out.stdout, path),
            sha256: Some(now.sha256.clone()),
            as_root: false,
        };
        assert!(undo.backup.is_some());

        // Not what the user saw: nothing happens.
        let out = sh(&undo_command(&undo, None));
        assert!(failure(&out).unwrap().contains("changed"), "{out:?}");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new\n");

        let out = sh(&undo_command(&undo, Some(&now.sha256)));
        assert_eq!(failure(&out), None);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "old\n");

        // Within the same second, yet the backups do not overwrite each other.
        let redo = Undo {
            backup: backup_in(&out.stdout, path),
            ..undo.clone()
        };
        assert_ne!(redo.backup, undo.backup);
        let now = version(path).unwrap();
        let out = sh(&undo_command(&redo, Some(&now.sha256)));
        assert_eq!(failure(&out), None);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new\n");

        std::fs::remove_file(undo.backup.as_ref().unwrap()).unwrap();
        let now = version(path).unwrap();
        let out = sh(&undo_command(&undo, Some(&now.sha256)));
        assert!(failure(&out).unwrap().contains("no longer"));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new\n");
    }

    #[test]
    fn removes_a_file_that_was_new_and_keeps_a_copy() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("new");
        let path = file.to_str().unwrap();
        std::fs::write(&file, [0u8, 159, 146]).unwrap();
        let now = version(path).unwrap();
        assert_eq!(now.text, None);
        let undo = Undo {
            path: path.into(),
            backup: None,
            sha256: Some(now.sha256.clone()),
            as_root: false,
        };
        let out = sh(&undo_command(&undo, Some(&now.sha256)));
        assert_eq!(failure(&out), None);
        assert_eq!(version(path), None);
        let copy = backup_in(&out.stdout, path).unwrap();
        assert_eq!(std::fs::read(copy).unwrap(), [0u8, 159, 146]);
    }

    #[test]
    fn a_backup_must_belong_to_the_file() {
        assert_eq!(backup_in("backup: /etc/passwd\n", "/srv/a"), None);
        assert!(backup_in("backup: /srv/a.termly-bak-1\nwrote 1", "/srv/a").is_some());
    }
}
