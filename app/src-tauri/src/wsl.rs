//! Finds `~/.ssh` folders inside WSL distros, so Windows Termly can use keys
//! that live only in WSL. Called only after the Windows keys were refused,
//! because touching `\\wsl.localhost` may boot the distro.

use std::path::PathBuf;

#[cfg(windows)]
pub fn ssh_dirs() -> Vec<PathBuf> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let Ok(out) = std::process::Command::new("wsl.exe")
        .args(["--list", "--quiet"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return Vec::new();
    };
    distros(&out.stdout)
        .into_iter()
        .flat_map(|distro| {
            let root = PathBuf::from(format!(r"\\wsl.localhost\{distro}"));
            let mut dirs = vec![root.join("root").join(".ssh")];
            if let Ok(homes) = std::fs::read_dir(root.join("home")) {
                dirs.extend(homes.flatten().map(|e| e.path().join(".ssh")));
            }
            dirs
        })
        .filter(|d| d.is_dir())
        .collect()
}

#[cfg(not(windows))]
pub fn ssh_dirs() -> Vec<PathBuf> {
    Vec::new()
}

/// `wsl.exe --list --quiet` prints UTF-16LE, one distro per line.
#[cfg_attr(not(windows), allow(dead_code))]
fn distros(raw: &[u8]) -> Vec<String> {
    let units: Vec<u16> = raw
        .as_chunks::<2>()
        .0
        .iter()
        .map(|c| u16::from_le_bytes(*c))
        .collect();
    String::from_utf16_lossy(&units)
        .lines()
        .map(|l| l.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}' || c == '\0'))
        .filter(|l| !l.is_empty())
        .map(str::to_owned)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_utf16_distro_list() {
        let text = "\u{feff}Ubuntu-22.04\r\ndocker-desktop\r\n\r\n";
        let raw: Vec<u8> = text.encode_utf16().flat_map(u16::to_le_bytes).collect();
        assert_eq!(distros(&raw), ["Ubuntu-22.04", "docker-desktop"]);
    }
}
