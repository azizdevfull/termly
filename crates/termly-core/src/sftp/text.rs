//! Opening and saving small text files for the built-in editor.
//!
//! A save names the version it was based on, so a file someone else changed
//! in the meantime is reported instead of overwritten.

use std::io::Read;
use std::path::Path;
use std::time::Duration;

use russh_sftp::client::error::Error as SftpError;
use russh_sftp::client::fs::File;
use russh_sftp::protocol::{FileAttributes, FileType, OpenFlags, StatusCode};
use serde::Serialize;
use sha1::{Digest, Sha1};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::{Sftp, display_local, io_error, remote_parent, sftp_error};
use crate::sudo::{quote, refusal, root_command};

/// Largest file the editor opens or saves.
pub const MAX_TEXT: usize = 2 * 1024 * 1024;

const ROOT_SAVE_TIMEOUT: Duration = Duration::from_secs(60);

const MODE_BITS: u32 = 0o7777;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    /// Canonical path; saving to it leaves a symlink in place.
    pub path: String,
    pub text: String,
    /// Identifies this content; pass it back when saving.
    pub version: String,
    /// A guess from the file's owner and mode. The server decides on save.
    pub writable: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub enum SaveOutcome {
    Saved {
        version: String,
    },
    /// The file is not the version the edit started from. Nothing was written.
    Conflict {
        /// What is there now; `None` when the file is gone.
        current: Option<Current>,
    },
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Current {
    pub text: String,
    pub version: String,
}

fn version(bytes: &[u8]) -> String {
    data_encoding::HEXLOWER.encode(&Sha1::digest(bytes))
}

fn too_large() -> String {
    format!(
        "the file is larger than {} MB, too large for the editor",
        MAX_TEXT / 1024 / 1024
    )
}

fn decode(bytes: Vec<u8>) -> Result<String, String> {
    if bytes.len() > MAX_TEXT {
        return Err(too_large());
    }
    match String::from_utf8(bytes) {
        Ok(text) if !text.contains('\0') => Ok(text),
        _ => Err("this is not a UTF-8 text file".into()),
    }
}

/// What to do with a save, given the content there now.
fn check(
    current: Option<Vec<u8>>,
    text: &str,
    base: Option<&str>,
) -> Result<Option<SaveOutcome>, String> {
    let now = current.as_deref().map(version);
    let new = version(text.as_bytes());
    // Also covers a retry after a save whose answer got lost.
    if now.as_deref() == Some(new.as_str()) {
        return Ok(Some(SaveOutcome::Saved { version: new }));
    }
    if now.as_deref() == base {
        return Ok(None);
    }
    let current = match (current, now) {
        (Some(bytes), Some(version)) => Some(Current {
            text: decode(bytes).map_err(|e| format!("The file changed meanwhile: {e}"))?,
            version,
        }),
        _ => None,
    };
    Ok(Some(SaveOutcome::Conflict { current }))
}

fn is_status(e: &SftpError, code: StatusCode) -> bool {
    matches!(e, SftpError::Status(s) if s.status_code == code)
}

/// Reads at most one byte more than the limit, enough to notice it is passed.
async fn read_limited(file: &mut File) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    file.take(MAX_TEXT as u64 + 1)
        .read_to_end(&mut buf)
        .await
        .map_err(|e| e.to_string())?;
    Ok(buf)
}

async fn write_all(mut file: File, bytes: &[u8]) -> Result<(), String> {
    file.write_all(bytes).await.map_err(|e| e.to_string())?;
    file.sync_all().await.map_err(sftp_error)?;
    // Waits for every write to be acknowledged.
    file.shutdown().await.map_err(|e| e.to_string())
}

/// Whether the login user can likely write a file: `me` owns the home folder.
fn likely_writable(file: &FileAttributes, me: Option<u32>) -> bool {
    let (Some(mode), Some(owner), Some(me)) = (file.permissions, file.uid, me) else {
        return true;
    };
    if me == 0 {
        true
    } else if me == owner {
        mode & 0o200 != 0
    } else {
        // Group membership is unknown, so a group-writable file gets the benefit.
        mode & 0o022 != 0
    }
}

/// Replaces `path` with stdin, as root. Everything is received first, so a
/// dropped connection changes nothing, and the new file gets the owner, mode
/// and SELinux label of the old one. Dot files next to it are not picked up by
/// `include *` in configs, cron.d or sudoers.d.
fn root_save_command(path: &str, bytes: usize) -> String {
    let q = quote(path);
    format!(
        "set -e; f={q}; d=$(dirname -- \"$f\"); t=$(mktemp \"$d/.termly-XXXXXX\"); \
         trap 'rm -f -- \"$t\"' EXIT; \
         if [ -e \"$f\" ]; then cp -p -- \"$f\" \"$t\"; \
         chcon --reference=\"$f\" -- \"$t\" 2>/dev/null || true; \
         else chmod 644 \"$t\"; fi; \
         cat > \"$t\"; \
         if [ \"$(wc -c < \"$t\" | tr -d ' ')\" != {bytes} ]; then \
         echo 'the text did not arrive completely' >&2; exit 1; fi; \
         mv -f -- \"$t\" \"$f\" 2>/dev/null || cat \"$t\" > \"$f\""
    )
}

impl Sftp {
    /// Like `write_text`, but writes as root through sudo, for files the
    /// login user may not change. `password` is for sudo.
    pub async fn write_text_as_root(
        &self,
        path: &str,
        text: &str,
        base: Option<&str>,
        password: Option<&str>,
    ) -> Result<SaveOutcome, String> {
        if text.len() > MAX_TEXT {
            return Err(too_large());
        }
        let current = match self.session.open(path).await {
            Ok(mut file) => {
                let bytes = read_limited(&mut file).await?;
                let _ = file.close().await;
                Some(bytes)
            }
            Err(e) if is_status(&e, StatusCode::NoSuchFile) => None,
            Err(e) => return Err(sftp_error(e)),
        };
        if let Some(outcome) = check(current, text, base)? {
            return Ok(outcome);
        }
        let mut stdin = Vec::with_capacity(text.len() + 64);
        if let Some(pw) = password {
            stdin.extend_from_slice(pw.as_bytes());
            stdin.push(b'\n');
        }
        stdin.extend_from_slice(text.as_bytes());
        let command = root_command(&root_save_command(path, text.len()), password.is_some());
        let run = self.conn.run(&command, Some(&stdin), 4096);
        let out = tokio::time::timeout(ROOT_SAVE_TIMEOUT, run)
            .await
            .map_err(|_| "the server did not answer in time".to_owned())??;
        if out.exit_status == Some(0) {
            return Ok(SaveOutcome::Saved {
                version: version(text.as_bytes()),
            });
        }
        Err(match refusal(&out.stderr, password.is_some()) {
            Some(why) => why.to_owned(),
            None => format!("could not save as root: {}", out.stderr.trim()),
        })
    }

    /// Opens a text file for editing, following symlinks.
    pub async fn read_text(&self, path: &str) -> Result<TextFile, String> {
        let path = self.session.canonicalize(path).await.map_err(sftp_error)?;
        let path: String = path.to_string();
        let (meta, home) = tokio::join!(
            self.session.metadata(path.as_str()),
            self.session.metadata(".")
        );
        let meta = meta.map_err(sftp_error)?;
        // Opening a pipe or a device could block for good.
        if meta.file_type() != FileType::File {
            return Err("this is not a regular file".into());
        }
        if meta.len() > MAX_TEXT as u64 {
            return Err(too_large());
        }
        let mut file = self.session.open(path.as_str()).await.map_err(sftp_error)?;
        let bytes = read_limited(&mut file).await?;
        Ok(TextFile {
            version: version(&bytes),
            text: decode(bytes)?,
            writable: likely_writable(&meta, home.ok().and_then(|h| h.uid)),
            path,
        })
    }

    /// Saves `text` if the file still is version `base` (`None`: still absent).
    pub async fn write_text(
        &self,
        path: &str,
        text: &str,
        base: Option<&str>,
    ) -> Result<SaveOutcome, String> {
        if text.len() > MAX_TEXT {
            return Err(too_large());
        }
        // Opened for writing too: a read-only file must fail here, because
        // replacing it needs only write access to its folder.
        let opened = self
            .session
            .open_with_flags(path, OpenFlags::READ | OpenFlags::WRITE)
            .await;
        let (current, meta) = match opened {
            Ok(mut file) => {
                let meta = file.metadata().await.map_err(sftp_error)?;
                let bytes = read_limited(&mut file).await?;
                let _ = file.close().await;
                (Some(bytes), Some(meta))
            }
            Err(e) if is_status(&e, StatusCode::NoSuchFile) => (None, None),
            Err(e) => return Err(sftp_error(e)),
        };
        if let Some(outcome) = check(current, text, base)? {
            return Ok(outcome);
        }
        let bytes = text.as_bytes();
        let replaced = match &meta {
            Some(meta) => self.replace(path, bytes, meta).await?,
            None => false,
        };
        if !replaced {
            let flags = match meta {
                Some(_) => OpenFlags::WRITE | OpenFlags::TRUNCATE,
                None => OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::EXCLUDE,
            };
            let file = self
                .session
                .open_with_flags(path, flags)
                .await
                .map_err(sftp_error)?;
            write_all(file, bytes).await?;
        }
        Ok(SaveOutcome::Saved {
            version: version(bytes),
        })
    }

    /// Writes a new file next to `path` and renames it over, so a dropped
    /// connection never leaves half a file. Returns false, with nothing
    /// changed, when that would lose the owner or mode or is not possible
    /// here; the caller then writes the file in place.
    async fn replace(
        &self,
        path: &str,
        bytes: &[u8],
        meta: &FileAttributes,
    ) -> Result<bool, String> {
        let Some(dir) = remote_parent(path) else {
            return Ok(false);
        };
        let temp = format!(
            "{}/.termly-{}.tmp",
            dir.trim_end_matches('/'),
            crate::new_host_id()
        );
        // Private until it has the mode of the file it replaces.
        let mut attrs = FileAttributes::empty();
        attrs.permissions = Some(0o600);
        let file = match self
            .session
            .open_with_flags_and_attributes(
                temp.as_str(),
                OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::EXCLUDE,
                attrs,
            )
            .await
        {
            Ok(file) => file,
            // The folder is not writable, the file itself is.
            Err(SftpError::Status(_)) => return Ok(false),
            Err(e) => return Err(sftp_error(e)),
        };
        let result = async {
            if !copy_owner_and_mode(&file, meta).await? {
                return Ok(false);
            }
            write_all(file, bytes).await?;
            match self.session.posix_rename(temp.as_str(), path).await {
                Ok(done) => Ok(done),
                // Such as a file mounted on its own into a container.
                Err(SftpError::Status(_)) => Ok(false),
                Err(e) => Err(sftp_error(e)),
            }
        }
        .await;
        if !matches!(result, Ok(true)) {
            let _ = self.session.remove_file(temp.as_str()).await;
        }
        result
    }
}

/// False when the server does not let `file` have the owner and mode in `want`.
async fn copy_owner_and_mode(file: &File, want: &FileAttributes) -> Result<bool, String> {
    let have = file.metadata().await.map_err(sftp_error)?;
    let set = async |attrs: FileAttributes| match file.set_metadata(attrs).await {
        Ok(()) => Ok(true),
        Err(SftpError::Status(_)) => Ok(false),
        Err(e) => Err(sftp_error(e)),
    };
    if (have.uid, have.gid) != (want.uid, want.gid) {
        let mut attrs = FileAttributes::empty();
        (attrs.uid, attrs.gid) = (want.uid, want.gid);
        if !set(attrs).await? {
            return Ok(false);
        }
    }
    // After the owner: changing that clears setuid and setgid.
    let Some(mode) = want.permissions else {
        return Ok(true);
    };
    let mut attrs = FileAttributes::empty();
    attrs.permissions = Some(mode & MODE_BITS);
    set(attrs).await
}

fn read_local(path: &Path) -> std::io::Result<Vec<u8>> {
    let mut buf = Vec::new();
    std::fs::File::open(path)?
        .take(MAX_TEXT as u64 + 1)
        .read_to_end(&mut buf)?;
    Ok(buf)
}

/// Opens a local text file for editing, following symlinks.
pub fn local_read_text(path: &Path) -> Result<TextFile, String> {
    let path = std::fs::canonicalize(path).map_err(|e| io_error(&e))?;
    let meta = std::fs::metadata(&path).map_err(|e| io_error(&e))?;
    if !meta.is_file() {
        return Err("this is not a regular file".into());
    }
    if meta.len() > MAX_TEXT as u64 {
        return Err(too_large());
    }
    let bytes = read_local(&path).map_err(|e| io_error(&e))?;
    Ok(TextFile {
        version: version(&bytes),
        text: decode(bytes)?,
        writable: !meta.permissions().readonly(),
        path: display_local(&path),
    })
}

/// Saves `text` if the file still is version `base` (`None`: still absent).
/// Written in place, which keeps the owner, permissions and links; there is
/// no connection that could drop halfway.
pub fn local_write_text(
    path: &Path,
    text: &str,
    base: Option<&str>,
) -> Result<SaveOutcome, String> {
    if text.len() > MAX_TEXT {
        return Err(too_large());
    }
    let current = match read_local(path) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(io_error(&e)),
    };
    if let Some(outcome) = check(current, text, base)? {
        return Ok(outcome);
    }
    std::fs::write(path, text).map_err(|e| io_error(&e))?;
    Ok(SaveOutcome::Saved {
        version: version(text.as_bytes()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_edit_and_conflicts() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("app.conf");
        std::fs::write(&path, "a\r\nb\r\n").unwrap();
        let file = local_read_text(&path).unwrap();
        assert_eq!(file.text, "a\r\nb\r\n");
        assert!(file.writable);

        let saved = local_write_text(&path, "new", Some(&file.version)).unwrap();
        let SaveOutcome::Saved { version } = saved else {
            panic!("{saved:?}");
        };
        // The same save again is not a conflict.
        assert!(matches!(
            local_write_text(&path, "new", Some(&file.version)).unwrap(),
            SaveOutcome::Saved { .. }
        ));

        std::fs::write(&path, "theirs").unwrap();
        let SaveOutcome::Conflict { current: Some(now) } =
            local_write_text(&path, "mine", Some(&version)).unwrap()
        else {
            panic!("expected a conflict");
        };
        assert_eq!(now.text, "theirs");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "theirs");

        std::fs::remove_file(&path).unwrap();
        assert_eq!(
            local_write_text(&path, "mine", Some(&now.version)).unwrap(),
            SaveOutcome::Conflict { current: None }
        );
        local_write_text(&path, "mine", None).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "mine");
    }

    /// The script itself, run by a real shell without sudo.
    #[cfg(unix)]
    #[test]
    fn root_save_replaces_the_file_only_when_complete() {
        use std::io::Write;
        use std::os::unix::fs::PermissionsExt;
        use std::process::{Command, Stdio};

        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("it's a.conf");
        let save = |text: &str, bytes: usize| {
            let mut sh = Command::new("sh")
                .arg("-c")
                .arg(root_save_command(path.to_str().unwrap(), bytes))
                .stdin(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .unwrap();
            let mut stdin = sh.stdin.take().unwrap();
            stdin.write_all(text.as_bytes()).unwrap();
            drop(stdin);
            sh.wait().unwrap().success()
        };
        let read = || std::fs::read_to_string(&path).unwrap();
        let mode = || std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;

        assert!(save("new\n", 4));
        assert_eq!((read().as_str(), mode()), ("new\n", 0o644));
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o640)).unwrap();
        assert!(save("longer text", 11));
        assert_eq!((read().as_str(), mode()), ("longer text", 0o640));
        // Cut off halfway: the old file stays, and nothing is left behind.
        assert!(!save("half", 11));
        assert_eq!(read(), "longer text");
        assert_eq!(std::fs::read_dir(tmp.path()).unwrap().count(), 1);
    }

    #[test]
    fn only_small_text_opens() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("f");
        for bad in [&b"a\0b"[..], &[0xff, 0xfe, 0x41], &vec![b'x'; MAX_TEXT + 1]] {
            std::fs::write(&path, bad).unwrap();
            assert!(local_read_text(&path).is_err());
        }
        std::fs::write(&path, vec![b'x'; MAX_TEXT]).unwrap();
        assert_eq!(local_read_text(&path).unwrap().text.len(), MAX_TEXT);
        std::fs::write(&path, "").unwrap();
        assert_eq!(local_read_text(&path).unwrap().text, "");
        assert!(local_read_text(tmp.path()).is_err());
    }

    #[test]
    fn guesses_who_can_write() {
        let file = |uid, mode| {
            let mut a = FileAttributes::empty();
            (a.uid, a.permissions) = (Some(uid), Some(mode));
            a
        };
        assert!(likely_writable(&file(0, 0o644), Some(0)));
        assert!(!likely_writable(&file(0, 0o644), Some(1000)));
        assert!(likely_writable(&file(1000, 0o644), Some(1000)));
        assert!(!likely_writable(&file(1000, 0o444), Some(1000)));
        assert!(likely_writable(&file(0, 0o664), Some(1000)));
        assert!(likely_writable(&file(0, 0o644), None));
    }
}
