//! Hides values that look like secrets in what goes back to an agent.
//!
//! It recognises well-known token formats, private keys, passwords in URLs
//! and values assigned to names such as `DB_PASSWORD`. It cannot catch every
//! secret: an unknown format, or one the agent encodes first, passes through.

use std::sync::LazyLock;

use regex::{Captures, Regex};

/// Stands in for a hidden value.
pub const MARKER: &str = "[REDACTED]";

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("valid redaction regex")
}

/// Group 1 stays, group 2 (if any) stays after the hidden part.
static KEEP_AROUND: LazyLock<Vec<Regex>> = LazyLock::new(|| {
    vec![
        // A private key, also with `\n` escapes or line numbers in it.
        re(
            r"(-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----)[\s\S]*?(-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----)",
        ),
        // One that was cut off before its end.
        re(r"(-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----)[\sA-Za-z0-9+/=\\]{40,}"),
        // scheme://user:password@host
        re(r#"(?i)(\b[a-z][a-z0-9+.-]*://[^\s:/@'"]*:)[^\s/'"]+(@)"#),
        re(
            r#"(?i)(\bauthorization\\*["']?\s*[:=]\s*\\*["']?(?:bearer|basic|token|digest)\s+)[^\s"',\\]+"#,
        ),
        re(r"(?i)(\bbearer\s+)[a-z0-9._~+/=-]{16,}"),
        // mysql -psecret
        re(r"(\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump)\b[^\n|;&]*?\s-p)[^\s]+"),
        re(r"(\bhooks\.slack\.com/services/)[A-Za-z0-9/]+"),
    ]
});

/// Hidden completely.
static TOKENS: LazyLock<Regex> = LazyLock::new(|| {
    re(&[
        r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b",
        r"\bgh[pousr]_[A-Za-z0-9]{30,}",
        r"\bgithub_pat_[A-Za-z0-9_]{22,}",
        r"\bglpat-[A-Za-z0-9_-]{20,}",
        r"\bxox[abeoprs]-[A-Za-z0-9-]{10,}",
        r"\bsk-[A-Za-z0-9_-]{20,}",
        r"\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}",
        r"\bwhsec_[A-Za-z0-9+/=]{16,}",
        r"\bAIza[0-9A-Za-z_-]{35}",
        r"\bnpm_[A-Za-z0-9]{36}",
        r"\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}",
        // Telegram bot
        r"\b[0-9]{8,10}:[A-Za-z0-9_-]{35}\b",
        // JWT
        r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*",
        // Password hashes, as in /etc/shadow
        r"\$(?:1|2[aby]|5|6|y|argon2[a-z]*)\$[A-Za-z0-9./$=,+-]{20,}",
    ]
    .join("|"))
});

/// `name = value`, `"name": "value"`, `name => 'value'`, `--name value`.
/// 1: up to the value, 2: password-like name, 3: the rest of the name, 4: value.
static NAMED: LazyLock<Regex> = LazyLock::new(|| {
    re(concat!(
        r#"(?i)((?:\b|_)(?:[a-z0-9_.-]*?)"#,
        r#"(?:(password|passwd|passphrase|[_-]pass|[_-]pwd)"#,
        r#"|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|app[_-]key|auth[_-]key"#,
        r#"|signing[_-]key|master[_-]key|encryption[_-]key|credentials?)"#,
        r#"([_-][a-z0-9_-]+|[0-9]*)"#,
        r#"\\*["']?\s*(?:=>|[:=])[ \t]*)"#,
        r#"("(?:[^"\\\n]|\\.)*"|'[^'\n]*'|\\+["'][^\s"'\\]+|[^\s"']+)"#,
    ))
});

static FLAG: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"(?i)(\s--?(?:[a-z0-9-]*-)?(?:password|passwd|passphrase|pass|token|secret|api-?key)\s+)([^\s-][^\s]*)",
    )
});

/// Names that describe a secret instead of holding one, e.g. `TOKEN_TTL`.
static ABOUT: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"(?i)[_-](?:file|path|dir|name|count|limit|ttl|expir[a-z]*|expires?_?in|length|len|type|url|uri|endpoint|min|max|age|timeout)$",
    )
});

fn is_placeholder(value: &str) -> bool {
    const WORDS: [&str; 12] = [
        "true",
        "false",
        "yes",
        "no",
        "null",
        "none",
        "nil",
        "undefined",
        "on",
        "off",
        "required",
        "sha256",
    ];
    value.is_empty()
        || value.starts_with("${")
        || value.starts_with("$(")
        || value.starts_with("{{")
        || value.starts_with(MARKER)
        || value.bytes().all(|b| b == b'*' || b == b'x')
        || value.strip_prefix('$').is_some_and(|v| {
            !v.is_empty() && v.bytes().all(|b| b.is_ascii_uppercase() || b == b'_')
        })
        || WORDS.iter().any(|w| value.eq_ignore_ascii_case(w))
}

fn hide_named(c: &Captures<'_>, count: &mut usize) -> String {
    let whole = c[0].to_owned();
    let raw = &c[4];
    let quote_len = raw
        .find(|ch: char| ch != '\\')
        .filter(|i| raw[*i..].starts_with(['"', '\'']))
        .map_or(0, |i| i + 1);
    let (open, rest) = raw.split_at(quote_len);
    // Without an opening quote, `,` or `}` after the value belongs to the text around it.
    let (value, close) = match open {
        "\"" | "'" => rest.split_at(rest.len() - 1),
        _ => rest.split_at(rest.trim_end_matches([',', ';', ')', '}', ']', '\\']).len()),
    };
    let password = c.get(2).is_some();
    let harmless = rest.starts_with(MARKER)
        || is_placeholder(value.trim())
        || ABOUT.is_match(&c[3])
        || (!password && (value.len() < 8 || value.bytes().all(|b| b.is_ascii_digit())));
    if harmless {
        return whole;
    }
    *count += 1;
    format!("{}{open}{MARKER}{close}", &c[1])
}

/// Returns `text` with likely secrets hidden, and how many there were.
pub fn redact(text: &str) -> (String, usize) {
    let mut count = 0;
    let mut out = text.to_owned();
    for re in KEEP_AROUND.iter() {
        out = re
            .replace_all(&out, |c: &Captures<'_>| {
                count += 1;
                let after = c.get(2).map_or("", |m| m.as_str());
                format!("{}{MARKER}{after}", &c[1])
            })
            .into_owned();
    }
    out = TOKENS
        .replace_all(&out, |_: &Captures<'_>| {
            count += 1;
            MARKER
        })
        .into_owned();
    out = NAMED
        .replace_all(&out, |c: &Captures<'_>| hide_named(c, &mut count))
        .into_owned();
    out = FLAG
        .replace_all(&out, |c: &Captures<'_>| {
            if is_placeholder(&c[2]) {
                return c[0].to_owned();
            }
            count += 1;
            format!("{}{MARKER}", &c[1])
        })
        .into_owned();
    (out, count)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Built from pieces, so secret scanners do not take them for real ones.
    fn fake(prefix: &str, len: usize) -> String {
        format!("{prefix}{}", "aB3".repeat(len).get(..len).unwrap())
    }

    #[test]
    fn hides_secrets_and_keeps_what_is_around_them() {
        for (text, want) in [
            ("DB_PASSWORD=hunter2", "DB_PASSWORD=[REDACTED]"),
            ("DB_PASSWORD=a;b&c(d", "DB_PASSWORD=[REDACTED]"),
            ("DB_PASS='two words'", "DB_PASS='[REDACTED]'"),
            (
                "DATABASE_URL=postgres://app:p@ss@db:5432/x",
                "DATABASE_URL=postgres://app:[REDACTED]@db:5432/x",
            ),
            (
                "redis://:s3cret@cache:6379",
                "redis://:[REDACTED]@cache:6379",
            ),
            (
                r#"{"user":"bob","password":"abc","id":7}"#,
                r#"{"user":"bob","password":"[REDACTED]","id":7}"#,
            ),
            (
                r#"{\"api_key\":\"abcdefgh12\",\"id\":7}"#,
                r#"{\"api_key\":\"[REDACTED]\",\"id\":7}"#,
            ),
            (
                r#"["DB_PASSWORD=abc","A=1"]"#,
                r#"["DB_PASSWORD=[REDACTED]","A=1"]"#,
            ),
            ("'password' => 'abc',", "'password' => '[REDACTED]',"),
            ("APP_KEY=base64:AbCdEf0123=", "APP_KEY=[REDACTED]"),
            (
                "Authorization: Bearer abc.def-123",
                "Authorization: Bearer [REDACTED]",
            ),
            ("mysql -uroot -psecret db", "mysql -uroot -p[REDACTED] db"),
            ("app --password secret -v", "app --password [REDACTED] -v"),
            (
                "root:$6$abcdefgh$0123456789abcdefghij:19000:",
                "root:[REDACTED]:19000:",
            ),
        ] {
            let (out, n) = redact(text);
            assert_eq!(out, want);
            assert_eq!(n, 1, "{text}");
        }
    }

    #[test]
    fn hides_known_token_formats() {
        for token in [
            fake("ghp_", 36),
            fake("sk-ant-", 40),
            fake("sk_live_", 24),
            fake("xoxb-", 24),
            fake("glpat-", 20),
            fake("AIza", 35),
            fake("123456789:", 35),
            format!("AKIA{}", "ABCD".repeat(4)),
            format!("{}.{}.{}", fake("eyJ", 20), fake("eyJ", 20), fake("", 20)),
        ] {
            let (out, n) = redact(&format!("got {token} here"));
            assert_eq!(out, "got [REDACTED] here", "{token}");
            assert_eq!(n, 1);
        }
    }

    #[test]
    fn hides_private_keys_even_when_cut_off() {
        let body = "MIIEowIBAAKCAQEA0123456789\n     2  abcdefghijklmnopqrstuv+/==\n".repeat(3);
        let begin = concat!("-----BEGIN RSA PRIV", "ATE KEY-----");
        let end = concat!("-----END RSA PRIV", "ATE KEY-----");
        let (out, n) = redact(&format!("a\n{begin}\n{body}{end}\nb"));
        assert_eq!(out, format!("a\n{begin}[REDACTED]{end}\nb"));
        assert_eq!(n, 1);
        let (out, _) = redact(&format!("{begin}\n{body}"));
        assert_eq!(out, format!("{begin}[REDACTED]"));
        // Only a mention.
        let grep = format!("key.pem:{begin}\nother.txt: nothing");
        assert_eq!(redact(&grep).0, grep);
    }

    #[test]
    fn leaves_ordinary_output_alone() {
        for text in [
            "Failed password for root from 10.0.0.1 port 22 ssh2",
            "PasswordAuthentication yes",
            "password: ${DB_PASSWORD}",
            "PASSWORD=$DB_PASSWORD",
            "DB_PASSWORD=",
            "password_file=/run/secrets/db",
            "token_ttl: 86400000",
            "max_tokens: 4096000000",
            "PWD=/home/app",
            "OLDPWD=/srv",
            "invalid token: expired",
            "sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
            "http://127.0.0.1:8080/a?b=c",
            "https://example.com/@user",
            "2026-12-28T10:00:00Z nginx[12]: GET /login 200",
            "backup: /etc/x.conf.termly-bak-20261228100000",
            "tcp LISTEN 0 511 127.0.0.1:3306",
        ] {
            assert_eq!(redact(text), (text.to_owned(), 0));
        }
    }

    #[test]
    fn redacting_twice_changes_nothing() {
        let (once, _) = redact("A_TOKEN=abcdefghij\nredis://:x@h\nDB_PASSWORD='q'");
        assert_eq!(redact(&once).0, once);
    }
}
