//! Text the bot sends about what agents ran: results, history, details and
//! daily numbers. Pure formatting, so it is tested without Telegram.

use std::collections::HashMap;

use serde::Deserialize;

use super::{escape, shorten};
use crate::i18n::{tr, trf};

/// Telegram refuses messages longer than this, counted after HTML parsing.
pub const MESSAGE_LIMIT: usize = 4096;
/// Output shown in a detail message.
const DETAIL_OUTPUT: usize = 2800;
/// Below this much room, a result leaves its output for /history.
const MIN_OUTPUT: usize = 200;

/// One audit entry, as `mcp::audit` gives it.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Entry {
    pub id: String,
    pub ts: u64,
    pub agent: String,
    pub host: Option<String>,
    pub tool: String,
    pub detail: String,
    pub reason: Option<String>,
    pub status: String,
    pub decided_by: Option<String>,
    pub edited: bool,
    pub exit_status: Option<u32>,
    pub duration_ms: Option<u64>,
    pub output: Option<String>,
    pub error: Option<String>,
}

impl Entry {
    pub fn is_final(&self) -> bool {
        matches!(self.status.as_str(), "done" | "failed" | "denied")
    }

    /// Failed, denied, or ended with a non-zero exit status.
    pub fn is_problem(&self) -> bool {
        match self.status.as_str() {
            "failed" | "denied" => true,
            "done" => self.exit_status.is_some_and(|s| s != 0),
            _ => false,
        }
    }

    pub fn icon(&self) -> &'static str {
        match self.status.as_str() {
            "done" if self.exit_status.is_some_and(|s| s != 0) => "⚠️",
            "done" => "✅",
            "failed" => "🔴",
            "denied" => "🚫",
            "waiting-approval" => "⏳",
            _ => "▶️",
        }
    }

    /// `exit 0 · 1.2s`, `failed: …`, `denied by policy: …`.
    pub fn outcome(&self) -> String {
        let took = self.duration_ms.map(duration).unwrap_or_default();
        let error = self
            .error
            .as_deref()
            .map_or(tr("no reason given", "sababi aytilmagan"), known);
        match self.status.as_str() {
            "done" => {
                let exit = self.exit_status.map_or_else(
                    || tr("no exit status", "chiqish kodi yoʻq").to_owned(),
                    |s| trf!("exit {s}", "chiqish kodi {s}"),
                );
                join(&[exit, took])
            }
            "failed" => join(&[trf!("failed: {error}", "xato: {error}"), took]),
            "denied" => match self.decided_by.as_deref() {
                Some(by) => trf!(
                    "denied ({}): {error}",
                    "rad etildi ({}): {error}",
                    known(by)
                ),
                None => trf!("denied: {error}", "rad etildi: {error}"),
            },
            "waiting-approval" => tr("waiting for approval", "tasdiq kutilmoqda").into(),
            _ => tr("running", "bajarilmoqda").into(),
        }
    }

    fn who(&self) -> String {
        format!(
            "{} · {}",
            escape(self.host.as_deref().unwrap_or("-")),
            escape(&self.agent)
        )
    }
}

/// The reasons and deciders Termly itself records, in the user's language.
/// They are logged in English because agents get them too.
pub fn known(text: &str) -> &str {
    let uz = match text {
        "user" => "siz",
        "policy" => "siyosat",
        "timeout" => "vaqt tugadi",
        "kill switch" => "favqulodda oʻchirgich",
        "denied by the user" => "siz rad etdingiz",
        "denied from Telegram" => "Telegramʼdan rad etildi",
        "timed out waiting for the user" => "javobingizni kutish vaqti tugadi",
        "cancelled" => "bekor qilindi",
        "stopped by the kill switch" => "favqulodda oʻchirgich toʻxtatdi",
        "agent access was turned off" => "agentlar ruxsati oʻchirildi",
        "this agent was turned off" => "bu agent oʻchirildi",
        "this agent's token was replaced" => "bu agentning tokeni almashtirildi",
        "this agent was removed" => "bu agent olib tashlandi",
        _ => return text,
    };
    if crate::i18n::is_uz() { uz } else { text }
}

fn join(parts: &[String]) -> String {
    parts
        .iter()
        .filter(|p| !p.is_empty())
        .cloned()
        .collect::<Vec<_>>()
        .join(" · ")
}

pub fn duration(ms: u64) -> String {
    if ms < 1000 {
        format!("{ms}ms")
    } else if ms < 60_000 {
        format!("{:.1}s", ms as f64 / 1000.0)
    } else {
        format!("{}m {}s", ms / 60_000, ms % 60_000 / 1000)
    }
}

pub fn ago(ts: u64, now: u64) -> String {
    let s = now.saturating_sub(ts) / 1000;
    match s {
        0..60 => tr("just now", "hozirgina").into(),
        60..3600 => trf!("{}m ago", "{} daqiqa oldin", s / 60),
        3600..86_400 => trf!("{}h ago", "{} soat oldin", s / 3600),
        _ => trf!("{}d ago", "{} kun oldin", s / 86_400),
    }
}

/// The output block of an entry, cut to `max` characters.
fn output_block(entry: &Entry, max: usize) -> String {
    match entry.output.as_deref().map(str::trim_end) {
        Some(out) if !out.trim().is_empty() => {
            format!("<pre>{}</pre>", escape(&shorten(out, max)))
        }
        Some(_) => tr("<i>(no output)</i>", "<i>(natija matni yoʻq)</i>").into(),
        None => String::new(),
    }
}

/// What an approved request did, appended to its approval message.
pub fn result_text(before: &str, entry: &Entry) -> String {
    let mut text = format!(
        "{before}\n\n{} <b>{}</b>",
        entry.icon(),
        escape(&entry.outcome())
    );
    // The HTML tags of `before` count here but not in Telegram: room to spare.
    let room = MESSAGE_LIMIT
        .saturating_sub(text.chars().count())
        .saturating_sub(40);
    if entry.output.is_some() {
        if room >= MIN_OUTPUT {
            text.push('\n');
            text.push_str(&output_block(entry, room));
        } else {
            text.push_str(tr("\n<i>Output: /history</i>", "\n<i>Natija: /history</i>"));
        }
    }
    text
}

/// A command that ran without asking, sent when notifications are on.
pub fn notice_text(entry: &Entry) -> String {
    let mut text = trf!(
        "{} <b>{}</b> · {}\n<b>Action:</b> {}\n<pre>{}</pre>\n{}",
        "{} <b>{}</b> · {}\n<b>Amal:</b> {}\n<pre>{}</pre>\n{}",
        entry.icon(),
        escape(&entry.outcome()),
        entry.who(),
        escape(&entry.tool),
        escape(&shorten(&entry.detail, 600)),
        output_block(entry, 1500),
    );
    if text.ends_with('\n') {
        text.pop();
    }
    text
}

/// A numbered list, newest first; the numbers match the buttons.
pub fn list_text(title: &str, entries: &[&Entry], now: u64) -> String {
    if entries.is_empty() {
        return trf!(
            "<b>{title}</b>\n\nNothing yet.",
            "<b>{title}</b>\n\nHali hech narsa yoʻq."
        );
    }
    let mut text = format!("<b>{title}</b>\n");
    for (i, e) in entries.iter().enumerate() {
        text.push_str(&format!(
            "\n<b>{}.</b> {} {} · {} · {}\n<code>{}</code>\n",
            i + 1,
            e.icon(),
            escape(&e.outcome()),
            e.who(),
            ago(e.ts, now),
            escape(&shorten(&e.detail, 160)),
        ));
    }
    text.push_str(tr(
        "\nTap a number for the full output.",
        "\nToʻliq natija uchun raqamni bosing.",
    ));
    text
}

/// Everything about one entry.
pub fn detail_text(entry: &Entry, now: u64) -> String {
    let mut text = trf!(
        "{} <b>{}</b>\n<b>Host:</b> {}\n<b>Agent:</b> {}\n<b>Action:</b> {}\n<b>When:</b> {}",
        "{} <b>{}</b>\n<b>Host:</b> {}\n<b>Agent:</b> {}\n<b>Amal:</b> {}\n<b>Qachon:</b> {}",
        entry.icon(),
        escape(&entry.outcome()),
        escape(entry.host.as_deref().unwrap_or("-")),
        escape(&entry.agent),
        escape(&entry.tool),
        ago(entry.ts, now),
    );
    if let Some(by) = &entry.decided_by {
        let by = match by.as_str() {
            "policy" => tr(
                "ran without asking (policy)",
                "soʻramasdan bajarildi (siyosat)",
            ),
            "user" if entry.edited => {
                tr("approved by you, after editing", "tahrirlab tasdiqladingiz")
            }
            "user" => tr("approved by you", "siz tasdiqladingiz"),
            other => other,
        };
        if entry.status != "denied" {
            text.push_str(&trf!(
                "\n<b>Decided:</b> {}",
                "\n<b>Qaror:</b> {}",
                escape(by)
            ));
        }
    }
    if let Some(reason) = &entry.reason {
        text.push_str(&trf!(
            "\n<b>Why:</b> {}",
            "\n<b>Sabab:</b> {}",
            escape(&shorten(reason, 300))
        ));
    }
    text.push_str(&format!(
        "\n<pre>{}</pre>",
        escape(&shorten(&entry.detail, 600))
    ));
    let output = output_block(entry, DETAIL_OUTPUT);
    if !output.is_empty() {
        text.push_str(tr("\n<b>Output:</b>\n", "\n<b>Natija:</b>\n"));
        text.push_str(&output);
    }
    text
}

/// Counts for the last 24 hours.
pub fn stats_text(entries: &[Entry], now: u64) -> String {
    let day: Vec<&Entry> = entries
        .iter()
        .filter(|e| now.saturating_sub(e.ts) < 86_400_000)
        .collect();
    if day.is_empty() {
        return tr(
            "<b>📊 Last 24 hours</b>\n\nNo agent activity.",
            "<b>📊 Oxirgi 24 soat</b>\n\nAgent faolligi yoʻq.",
        )
        .into();
    }
    let count = |f: &dyn Fn(&Entry) -> bool| day.iter().filter(|e| f(e)).count();
    let ok = count(&|e| e.status == "done" && e.exit_status == Some(0));
    let non_zero = count(&|e| e.status == "done" && e.exit_status.is_some_and(|s| s != 0));
    let failed = count(&|e| e.status == "failed");
    let denied = count(&|e| e.status == "denied");
    let by_you = count(&|e| e.decided_by.as_deref() == Some("user"));
    let mut text = trf!(
        "<b>📊 Last 24 hours</b>\n\n\
         Actions: <b>{}</b>\n✅ Succeeded: {ok}\n⚠️ Non-zero exit: {non_zero}\n\
         🔴 Failed: {failed}\n🚫 Denied: {denied}\n👆 Approved by you: {by_you}",
        "<b>📊 Oxirgi 24 soat</b>\n\n\
         Amallar: <b>{}</b>\n✅ Muvaffaqiyatli: {ok}\n⚠️ Noldan farqli chiqish kodi: {non_zero}\n\
         🔴 Xato: {failed}\n🚫 Rad etilgan: {denied}\n👆 Siz tasdiqlagan: {by_you}",
        day.len()
    );
    for (title, key) in [
        (
            tr("Hosts", "Hostlar"),
            (|e: &Entry| e.host.clone().unwrap_or_default()) as fn(&Entry) -> String,
        ),
        (tr("Agents", "Agentlar"), |e: &Entry| e.agent.clone()),
    ] {
        let mut counts: HashMap<String, usize> = HashMap::new();
        for e in &day {
            *counts.entry(key(e)).or_default() += 1;
        }
        let mut counts: Vec<_> = counts.into_iter().collect();
        counts.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        text.push_str(&format!("\n\n<b>{title}</b>"));
        for (name, n) in counts.into_iter().take(5) {
            text.push_str(&format!("\n• {}: {n}", escape(&name)));
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(status: &str, exit: Option<u32>) -> Entry {
        Entry {
            id: "a".into(),
            ts: 1_000,
            agent: "Claude".into(),
            host: Some("web<1>".into()),
            tool: "run_command".into(),
            detail: "uptime".into(),
            status: status.into(),
            decided_by: Some("user".into()),
            exit_status: exit,
            duration_ms: Some(1_250),
            output: Some("load average: 0.1".into()),
            ..Entry::default()
        }
    }

    #[test]
    fn classifies_outcomes() {
        assert!(!entry("done", Some(0)).is_problem());
        assert!(entry("done", Some(1)).is_problem());
        assert!(entry("failed", None).is_problem());
        assert!(entry("denied", None).is_problem());
        assert!(!entry("running", None).is_final());
        assert_eq!(entry("done", Some(0)).outcome(), "exit 0 · 1.2s");
        assert_eq!(entry("done", Some(2)).icon(), "⚠️");
    }

    #[test]
    fn formats_time() {
        assert_eq!(duration(80), "80ms");
        assert_eq!(duration(61_000), "1m 1s");
        assert_eq!(ago(0, 30_000), "just now");
        assert_eq!(ago(0, 7_200_000), "2h ago");
        assert_eq!(ago(5_000, 0), "just now");
    }

    #[test]
    fn escapes_server_text() {
        let mut e = entry("done", Some(0));
        e.output = Some("<script>".into());
        let text = detail_text(&e, 2_000);
        assert!(text.contains("web&lt;1&gt;"));
        assert!(text.contains("&lt;script&gt;"));
        assert!(!text.contains("<script>"));
    }

    #[test]
    fn results_stay_under_the_limit() {
        let mut e = entry("done", Some(0));
        e.output = Some("x".repeat(10_000));
        let before = "y".repeat(3_000);
        assert!(result_text(&before, &e).chars().count() <= MESSAGE_LIMIT);
        let before = "y".repeat(3_950);
        let text = result_text(&before, &e);
        assert!(text.chars().count() <= MESSAGE_LIMIT);
        assert!(text.contains("/history"));
    }

    #[test]
    fn lists_and_counts() {
        let entries = vec![entry("done", Some(0)), entry("failed", None)];
        let refs: Vec<&Entry> = entries.iter().collect();
        assert!(list_text("Recent", &refs, 2_000).contains("<b>2.</b> 🔴"));
        assert!(list_text("Recent", &[], 0).contains("Nothing yet"));
        let stats = stats_text(&entries, 2_000);
        assert!(stats.contains("Actions: <b>2</b>"));
        assert!(stats.contains("• web&lt;1&gt;: 2"));
    }
}
