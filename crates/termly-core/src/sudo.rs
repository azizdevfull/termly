//! Running commands as root through `sudo` without a terminal.

/// Single-quotes `s` for a POSIX shell.
pub fn quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

/// Runs `command` as root through `sudo`. With `password`, stdin starts with
/// the sudo password on its own line; it is read before anything else, so it
/// never reaches the command, and checked once on its own, so a wrong password
/// is not retried with the lines that follow. `-k` makes sudo read it even when
/// an earlier call left credentials cached. Without a password only
/// passwordless sudo works (`-n` fails instead of waiting for a prompt).
pub fn root_command(command: &str, password: bool) -> String {
    let q = quote(command);
    if !password {
        return format!("sudo -n -- sh -c {q}");
    }
    format!(
        "IFS= read -r p || true; \
         if sudo -n true 2>/dev/null; then exec sudo -n -- sh -c {q}; fi; \
         printf '%s\\n' \"$p\" | sudo -k -S -p '' true || exit 1; \
         {{ printf '%s\\n' \"$p\"; cat; }} | sudo -k -S -p '' -- sh -c {q}"
    )
}

/// Why `sudo` refused, from its stderr, for the user. `None`: sudo was fine
/// and the command itself failed.
pub fn refusal(stderr: &str, password_given: bool) -> Option<&'static str> {
    if stderr.contains("not in the sudoers") || stderr.contains("is not allowed to execute") {
        Some("your login may not use sudo for this on the server")
    } else if stderr.contains("incorrect password") || stderr.contains("Sorry, try again") {
        Some("the server rejected the saved sudo password")
    } else if !password_given && stderr.contains("a password is required") {
        Some("sudo asks for a password on this server; set it in the host's settings in Termly")
    } else if stderr.contains("sudo: not found") || stderr.contains("sudo: command not found") {
        Some("the server has no sudo")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_a_sudo_refusal_from_a_failed_command() {
        let why = |stderr| refusal(stderr, true);
        assert!(why("sudo: 1 incorrect password attempt\n").is_some());
        assert!(why("bob is not in the sudoers file.\n").is_some());
        assert!(why("sh: 1: sudo: not found\n").is_some());
        assert!(why("mktemp: Read-only file system\n").is_none());
        assert!(refusal("sudo: a password is required\n", false).is_some());
    }
}
