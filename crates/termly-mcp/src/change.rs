//! What a `write_file` call changed, kept in the activity log for replays.

use serde::Serialize;

use crate::gateway::WriteDiff;
use crate::redact::redact;
use crate::tools::Plan;

/// Unchanged lines kept around a change.
const CONTEXT: usize = 3;
/// Bytes kept per side.
const MAX_BYTES: usize = 8 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    /// The changed part before; `None` for a new file or when it is unknown.
    pub old: Option<String>,
    /// The changed part after.
    pub new: String,
    /// The number of the first line shown.
    pub line: usize,
    /// The previous content was read, so `old` can be trusted.
    pub compared: bool,
    /// There is more than what is shown.
    pub cut: bool,
}

/// At most `MAX_BYTES` of `lines`, and whether some were left out.
fn limited(lines: &[&str]) -> (String, bool) {
    let mut text = String::new();
    for line in lines {
        if text.len() + line.len() + 1 > MAX_BYTES {
            return (text, true);
        }
        text.push_str(line);
        text.push('\n');
    }
    (text, false)
}

impl FileChange {
    /// The part of a file that differs, without secrets.
    pub fn of(write: &WriteDiff) -> Self {
        let old = write.old.as_deref().filter(|_| !write.old_truncated);
        let new = redact(&write.new).0;
        let new: Vec<&str> = new.lines().collect();
        let Some(old) = old else {
            let (text, cut) = limited(&new);
            return Self {
                path: write.path.clone(),
                old: None,
                new: text,
                line: 1,
                compared: !write.old_truncated,
                cut,
            };
        };
        let old = redact(old).0;
        let old: Vec<&str> = old.lines().collect();
        let same = |pairs: &mut dyn Iterator<Item = (&&str, &&str)>| {
            pairs.take_while(|(a, b)| a == b).count()
        };
        let head = same(&mut old.iter().zip(&new));
        let tail = same(&mut old[head..].iter().rev().zip(new[head..].iter().rev()));
        let from = head.saturating_sub(CONTEXT);
        let part = |lines: &[&str]| {
            let to = (lines.len() - tail + CONTEXT).min(lines.len());
            limited(&lines[from..to])
        };
        let (old, old_cut) = part(&old);
        let (new, new_cut) = part(&new);
        Self {
            path: write.path.clone(),
            old: Some(old),
            new,
            line: from + 1,
            compared: true,
            cut: old_cut || new_cut,
        }
    }

    /// For a write that ran without asking, where nobody looked at the file first.
    pub fn unseen(plan: &Plan) -> Option<Self> {
        let (path, new) = plan.write.as_ref()?;
        Some(Self::of(&WriteDiff {
            path: path.clone(),
            old: None,
            new: new.clone(),
            old_truncated: true,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn change(old: Option<&str>, new: &str) -> FileChange {
        FileChange::of(&WriteDiff {
            path: "/a".into(),
            old: old.map(str::to_owned),
            new: new.into(),
            old_truncated: false,
        })
    }

    #[test]
    fn keeps_only_the_changed_part() {
        let old: String = (1..=100).map(|i| format!("line {i}\n")).collect();
        let c = change(Some(&old), &old.replace("line 50\n", "changed\n"));
        assert_eq!(c.line, 47);
        assert_eq!(c.old.unwrap().lines().count(), 7);
        assert!(c.new.contains("changed") && !c.new.contains("line 46"));
        assert!(c.compared && !c.cut);
    }

    #[test]
    fn handles_added_lines_and_equal_files() {
        let c = change(Some("a\n"), "a\na\n");
        assert_eq!(c.old.as_deref(), Some("a\n"));
        assert_eq!(c.new, "a\na\n");
        let c = change(Some("a\nb\n"), "a\nb\n");
        assert_eq!(c.old.as_deref(), Some(c.new.as_str()));
        assert_eq!(change(Some(""), "").new, "");
    }

    #[test]
    fn new_files_are_limited_and_secrets_hidden() {
        let c = change(
            None,
            &format!("API_TOKEN=abcdef123456\n{}", "x\n".repeat(9000)),
        );
        assert!(c.cut && c.compared && c.old.is_none());
        assert!(!c.new.contains("abcdef123456"));
        assert!(c.new.len() <= MAX_BYTES);
    }
}
