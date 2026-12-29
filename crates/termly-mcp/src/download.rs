//! `download_file`: copies a file from a server into the user's Downloads
//! folder. The agent cannot choose the folder, and nothing is overwritten, so
//! it cannot plant a startup script or an SSH key on this computer.

use std::fs::OpenOptions;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::tools::{MISSING_FILE_STATUS, quote};
use crate::undo::HASH;

/// Largest file `download_file` copies.
pub const MAX_BYTES: u64 = 25 * 1024 * 1024;
/// Base64 of `MAX_BYTES` with a line break after every third character.
pub const MAX_OUTPUT: usize = 48 * 1024 * 1024;

/// A download as shown in the approval prompt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Download {
    pub path: String,
    /// The new file on this computer.
    pub destination: String,
    pub bytes: u64,
}

fn check(path: &str) -> String {
    format!(
        "p={q}; if [ ! -e \"$p\" ]; then echo 'no such file' >&2; exit {MISSING_FILE_STATUS}; fi; \
         if [ ! -f \"$p\" ]; then echo 'not a regular file' >&2; exit 1; fi; \
         n=$(wc -c < \"$p\" | tr -d ' '); [ -n \"$n\" ] || exit 1; \
         if [ \"$n\" -gt {MAX_BYTES} ]; then echo 'larger than {mb} MiB' >&2; exit 1; fi",
        q = quote(path),
        mb = MAX_BYTES / 1024 / 1024,
    )
}

/// Prints the size of a file that can be downloaded.
pub fn size_command(path: &str) -> String {
    format!("{}; echo \"$n\"", check(path))
}

/// Prints `<sha256>:<base64>`. The line breaks after every third character
/// matter: the app removes the sudo password (4 characters or more) from what
/// it reads, and a short one can turn up in base64 by chance.
pub fn read_command(path: &str) -> String {
    format!(
        "{}; h=$({HASH} \"$p\" | cut -c1-64); \
         {{ echo \"$h:\"; base64 < \"$p\" 2>/dev/null || openssl base64 < \"$p\"; }} | fold -w 3",
        check(path)
    )
}

/// The file in the output of `read_command`, checked against its hash.
pub fn decode(stdout: &str) -> Result<(Vec<u8>, String), String> {
    let clean: String = stdout.chars().filter(|c| !c.is_whitespace()).collect();
    let (sha256, data) = clean
        .split_once(':')
        .ok_or("the server sent something unexpected")?;
    let data = data_encoding::BASE64
        .decode(data.as_bytes())
        .map_err(|_| "the file did not arrive in full")?;
    let actual: String = Sha256::digest(&data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if actual != sha256 {
        return Err("the file changed or was damaged on the way; try again".into());
    }
    Ok((data, actual))
}

/// The remote file's name, made safe for every OS Termly runs on.
pub fn local_name(path: &str) -> String {
    let name: String = path
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"|?*\\/".contains(c) {
                '_'
            } else {
                c
            }
        })
        .take(150)
        .collect();
    // Windows drops trailing dots and spaces.
    let name = name.trim_end_matches(['.', ' ']);
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    let device = ["CON", "PRN", "AUX", "NUL"]
        .iter()
        .any(|d| stem.eq_ignore_ascii_case(d))
        || (stem.len() == 4
            && stem.is_ascii()
            && (stem[..3].eq_ignore_ascii_case("COM") || stem[..3].eq_ignore_ascii_case("LPT"))
            && stem.as_bytes()[3].is_ascii_digit());
    if name.is_empty() || device || name.eq_ignore_ascii_case("desktop.ini") {
        return format!("download_{name}");
    }
    name.to_owned()
}

/// `name`, `name (1)`, … in `dir`, keeping the extension.
fn candidate(dir: &Path, name: &str, n: u32) -> PathBuf {
    if n == 0 {
        return dir.join(name);
    }
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => dir.join(format!("{stem} ({n}).{ext}")),
        _ => dir.join(format!("{name} ({n})")),
    }
}

const MAX_COPIES: u32 = 1000;

/// A path in `dir` where nothing exists yet.
pub fn free_path(dir: &Path, name: &str) -> Result<PathBuf, String> {
    (0..MAX_COPIES)
        .map(|n| candidate(dir, name, n))
        .find(|p| p.symlink_metadata().is_err())
        .ok_or_else(|| "too many files with this name in the Downloads folder".to_owned())
}

/// Writes a new file; never replaces one or follows a link.
pub fn save(path: &Path, data: &[u8]) -> Result<(), String> {
    let fail = |e: std::io::Error| match e.kind() {
        ErrorKind::AlreadyExists => format!("{} exists by now; try again", path.display()),
        _ => format!("could not save {}: {e}", path.display()),
    };
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(fail)?;
    file.write_all(data)
        .and_then(|()| file.sync_all())
        .map_err(|e| {
            let _ = std::fs::remove_file(path);
            fail(e)
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_names_are_safe_everywhere() {
        for (path, want) in [
            ("/srv/a.tar.gz", "a.tar.gz"),
            ("/srv/.env", ".env"),
            ("/srv/a:b\\..\\c?", "a_b_.._c_"),
            ("/srv/nul.txt", "download_nul.txt"),
            ("/srv/COM1", "download_COM1"),
            ("/srv/...", "download_"),
            ("/srv/x. .", "x"),
        ] {
            assert_eq!(local_name(path), want);
        }
    }

    #[test]
    fn existing_files_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let first = free_path(dir.path(), "a.txt").unwrap();
        save(&first, b"1").unwrap();
        assert!(save(&first, b"2").unwrap_err().contains("exists"));
        assert_eq!(std::fs::read(&first).unwrap(), b"1");
        let second = free_path(dir.path(), "a.txt").unwrap();
        assert_eq!(second.file_name().unwrap(), "a (1).txt");
        save(&dir.path().join(".env"), b"").unwrap();
        let env = free_path(dir.path(), ".env").unwrap();
        assert_eq!(env.file_name().unwrap(), ".env (1)");
    }

    #[cfg(unix)]
    #[test]
    fn binary_files_survive_the_trip() {
        let sh = |command: &str| {
            std::process::Command::new("sh")
                .args(["-c", command])
                .output()
                .unwrap()
        };
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("it's bin");
        let path = file.to_str().unwrap();
        let data: Vec<u8> = (0..100_000u32).flat_map(u32::to_le_bytes).collect();
        std::fs::write(&file, &data).unwrap();
        let out = sh(&size_command(path));
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "400000");
        let out = String::from_utf8(sh(&read_command(path)).stdout).unwrap();
        assert!(out.lines().all(|l| l.len() <= 3));
        assert_eq!(decode(&out).unwrap().0, data);
        assert!(decode(&out[..out.len() / 2]).is_err());

        std::fs::write(&file, b"").unwrap();
        let out = sh(&read_command(path)).stdout;
        assert_eq!(decode(&String::from_utf8(out).unwrap()).unwrap().0, b"");
        let missing = sh(&size_command("/no/such"));
        assert_eq!(missing.status.code(), Some(MISSING_FILE_STATUS as i32));
        assert!(!sh(&size_command("/tmp")).status.success());
    }
}
