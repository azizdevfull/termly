//! Approvals on the phone: a Telegram bot the user creates sends each
//! approval request to their own chat, with Approve and Deny buttons.
//!
//! Once a request is approved, the same message shows how the command
//! ended and its output. The linked chat can also ask the bot for recent
//! history, failures, numbers for the day, hosts and waiting approvals,
//! get a message when an agent runs something without asking, and press
//! the kill switch. Agent access can be turned off from Telegram, never on.
//!
//! The bot token lives in the OS keychain. Only the chat that sent the
//! one-time pairing code is linked, and only its messages and buttons are
//! obeyed.

mod report;

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, State};
use termly_core::PermissionLevel;
use termly_mcp::{Activity, Approval, ApprovalRequest};

use crate::hosts::AppState;
use crate::i18n::{tr, trf};
use report::Entry;

const TOKEN_KEY: &str = "telegram:bot-token";
const API: &str = "https://api.telegram.org";
const PAIRING_VALID_FOR: Duration = Duration::from_secs(10 * 60);
const POLL_SECONDS: u64 = 30;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
/// Wrong codes allowed before the pairing code is replaced.
const MAX_WRONG_CODES: u32 = 5;
const MAX_COMMAND_CHARS: usize = 2500;
const APPROVE: &str = "y:";
const DENY: &str = "n:";
const TURN_ON: &str = "t:on";
const TURN_OFF: &str = "t:off";
/// Shows one audit entry: `d:<entry id>`.
const DETAIL: &str = "d:";
/// Sets the notification mode: `m:off`, `m:failures`, `m:all`.
const MODE: &str = "m:";
const KILL_CONFIRM: &str = "k:yes";
const KILL_CANCEL: &str = "k:no";
/// Approved requests whose message still waits for the command's result.
const MAX_AWAITING: usize = 50;
/// Entries a list shows by default, and at most.
const LIST_DEFAULT: usize = 10;
const LIST_MAX: usize = 20;
/// Audit lines read for searches and counts.
const SCAN: usize = 2000;

/// Command, and what it does in English and Uzbek.
const COMMANDS: &[(&str, &str, &str)] = &[
    (
        "history",
        "Recent commands and their results",
        "Soʻnggi buyruqlar va natijalari",
    ),
    (
        "failed",
        "Recent failures and denials",
        "Soʻnggi xatolar va rad etishlar",
    ),
    (
        "find",
        "Search history: /find nginx",
        "Tarixdan qidirish: /find nginx",
    ),
    (
        "pending",
        "Approvals waiting for you",
        "Tasdigʻingizni kutayotganlar",
    ),
    (
        "stats",
        "Numbers for the last 24 hours",
        "Oxirgi 24 soat raqamlari",
    ),
    (
        "status",
        "Agent access, agents and hosts",
        "Agentlar ruxsati, agentlar va hostlar",
    ),
    (
        "on",
        "Send approval requests here",
        "Tasdiqlash soʻrovlarini shu yerga yuborish",
    ),
    (
        "off",
        "Stop sending approval requests here",
        "Tasdiqlash soʻrovlarini shu yerga yubormaslik",
    ),
    (
        "hosts",
        "Hosts and their access levels",
        "Hostlar va kirish darajalari",
    ),
    (
        "notify",
        "When to message you about commands",
        "Buyruqlar haqida qachon xabar berish",
    ),
    (
        "stop",
        "Kill switch: turn agent access off",
        "Favqulodda oʻchirgich: agentlar ruxsatini oʻchirish",
    ),
    ("help", "What this bot can do", "Bu bot nimalar qila oladi"),
];

pub const EVENT_STATUS: &str = "telegram://status";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Config {
    /// The bot's @username, once its token was checked.
    bot: Option<String>,
    /// The linked private chat.
    chat_id: Option<i64>,
    /// Who linked it, for display.
    user: Option<String>,
    /// Approval requests are not sent to Telegram while true. Termly itself
    /// still asks in its window.
    paused: bool,
    /// Messages about commands that ran without asking.
    notify: Notify,
}

/// Which commands that ran without asking get a message.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Notify {
    Off,
    /// Failed, denied, or a non-zero exit status.
    #[default]
    Failures,
    All,
}

impl Notify {
    fn parse(text: &str) -> Option<Self> {
        match text {
            "off" => Some(Self::Off),
            "failures" => Some(Self::Failures),
            "all" => Some(Self::All),
            _ => None,
        }
    }

    fn key(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Failures => "failures",
            Self::All => "all",
        }
    }

    fn wants(self, entry: &Entry) -> bool {
        match self {
            Self::Off => false,
            Self::Failures => entry.is_problem(),
            Self::All => true,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TelegramStatus {
    bot: Option<String>,
    user: Option<String>,
    linked: bool,
    /// Approval requests are sent to the linked chat.
    enabled: bool,
    /// While not linked: the code to send to the bot.
    pairing_code: Option<String>,
    notify: Notify,
}

struct Pending {
    message_id: i64,
    text: String,
    /// The message shows all that would run, so it may have an Approve button.
    can_approve: bool,
}

pub struct Telegram {
    path: PathBuf,
    config: Mutex<Config>,
    token: Mutex<Option<String>>,
    pairing: Mutex<Option<(String, Instant)>>,
    wrong_codes: std::sync::atomic::AtomicU32,
    /// Approval id → the message that asks for it.
    messages: Mutex<HashMap<String, Pending>>,
    /// Approved requests, oldest first: the message gets the result.
    awaiting: Mutex<VecDeque<(String, Pending)>>,
    poller: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    client: reqwest::Client,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Deserialize)]
struct Reply<T> {
    ok: bool,
    result: Option<T>,
    description: Option<String>,
}

#[derive(Deserialize)]
struct Update {
    update_id: i64,
    message: Option<Message>,
    callback_query: Option<CallbackQuery>,
}

#[derive(Deserialize)]
struct Message {
    message_id: i64,
    chat: Chat,
    from: Option<User>,
    text: Option<String>,
}

#[derive(Deserialize)]
struct Chat {
    id: i64,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Deserialize)]
struct User {
    id: i64,
    first_name: String,
    username: Option<String>,
}

#[derive(Deserialize)]
struct CallbackQuery {
    id: String,
    from: User,
    message: Option<Message>,
    data: Option<String>,
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn shorten(text: &str, max: usize) -> String {
    let mut out: String = text.chars().take(max).collect();
    if text.chars().nth(max).is_some() {
        out.push('…');
    }
    out
}

/// A token as @BotFather gives it: `<digits>:<letters, digits, - and _>`.
fn token_ok(token: &str) -> bool {
    token.split_once(':').is_some_and(|(id, secret)| {
        !id.is_empty()
            && id.bytes().all(|b| b.is_ascii_digit())
            && secret.len() >= 30
            && secret
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    })
}

/// The code the user sends to the bot: `/start 123456`, or the digits alone.
fn sent_code(text: &str) -> &str {
    let text = text.trim();
    text.strip_prefix("/start").map_or(text, str::trim)
}

fn new_code() -> String {
    format!("{:06}", uuid::Uuid::new_v4().as_u128() % 1_000_000)
}

fn request_text(request: &ApprovalRequest) -> String {
    let mut text = trf!(
        "🔐 <b>{}</b> needs your approval\n<b>Host:</b> {}{}\n<b>Action:</b> {}",
        "🔐 <b>{}</b> tasdigʻingizni kutmoqda\n<b>Host:</b> {}{}\n<b>Amal:</b> {}",
        escape(&request.agent),
        escape(&request.host_alias),
        if request.as_root {
            tr(" · <b>as root</b>", " · <b>root sifatida</b>")
        } else {
            ""
        },
        escape(&request.tool),
    );
    if let Some(reason) = &request.reason {
        text.push_str(&trf!(
            "\n<b>Why:</b> {}",
            "\n<b>Sabab:</b> {}",
            escape(&shorten(reason, 300))
        ));
    }
    if let Some(risk) = &request.risk {
        text.push_str(&format!("\n⚠️ {}", escape(risk)));
    }
    text.push_str(&format!(
        "\n<pre>{}</pre>",
        escape(&shorten(&request.command, MAX_COMMAND_CHARS))
    ));
    if !fits(request) {
        text.push_str(tr(
            "\nThis plan is too long to show here. Open Termly to approve it.",
            "\nBu reja shu yerga sigʻmaydi. Tasdiqlash uchun Termlyʼni oching.",
        ));
    }
    text
}

/// Whether the message shows every step of a plan. One that does not can
/// only be denied from here.
fn fits(request: &ApprovalRequest) -> bool {
    request.steps.is_empty() || request.command.chars().count() <= MAX_COMMAND_CHARS
}

fn switch_text(enabled: bool) -> &'static str {
    if enabled {
        tr(
            "🔔 Approval requests are <b>sent here</b>.\nTermly still asks in its window too.\n\n/off stops them, /on brings them back.",
            "🔔 Tasdiqlash soʻrovlari <b>shu yerga yuboriladi</b>.\nTermly oʻz oynasida ham soʻraydi.\n\n/off toʻxtatadi, /on qayta yoqadi.",
        )
    } else {
        tr(
            "🔕 Approval requests are <b>not sent here</b>.\nTermly still asks in its window.\n\n/on brings them back, /off stops them.",
            "🔕 Tasdiqlash soʻrovlari <b>shu yerga yuborilmaydi</b>.\nTermly oʻz oynasida soʻrayveradi.\n\n/on qayta yoqadi, /off toʻxtatadi.",
        )
    }
}

fn switch_buttons(enabled: bool) -> Value {
    if enabled {
        json!([[{ "text": tr("🔕 Turn off", "🔕 Oʻchirish"), "callback_data": TURN_OFF }]])
    } else {
        json!([[{ "text": tr("🔔 Turn on", "🔔 Yoqish"), "callback_data": TURN_ON }]])
    }
}

fn outcome_text(answer: &Approval) -> String {
    match answer {
        Approval::Approved { command: None } => {
            tr("✅ <b>Approved</b>", "✅ <b>Tasdiqlandi</b>").into()
        }
        Approval::Approved { command: Some(_) } => tr(
            "✅ <b>Approved</b> (edited in Termly)",
            "✅ <b>Tasdiqlandi</b> (Termlyʼda tahrirlandi)",
        )
        .into(),
        Approval::Denied(reason) => trf!(
            "❌ <b>Denied</b>: {}",
            "❌ <b>Rad etildi</b>: {}",
            escape(report::known(reason))
        ),
    }
}

impl Telegram {
    pub fn load(path: PathBuf) -> Result<Self, String> {
        let config = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        let client = reqwest::Client::builder()
            .build()
            .map_err(|e| format!("could not start the Telegram client: {e}"))?;
        Ok(Self {
            path,
            config: Mutex::new(config),
            token: Mutex::default(),
            pairing: Mutex::default(),
            wrong_codes: std::sync::atomic::AtomicU32::new(0),
            messages: Mutex::default(),
            awaiting: Mutex::default(),
            poller: Mutex::default(),
            client,
        })
    }

    fn save(&self, config: Config) -> Result<(), String> {
        let json = serde_json::to_vec_pretty(&config).map_err(|e| e.to_string())?;
        std::fs::write(&self.path, json)
            .map_err(|e| format!("could not save the Telegram settings: {e}"))?;
        *lock(&self.config) = config;
        Ok(())
    }

    fn linked_chat(&self) -> Option<i64> {
        lock(&self.config).chat_id
    }

    fn token(&self) -> Option<String> {
        lock(&self.token).clone()
    }

    fn status(&self) -> TelegramStatus {
        let config = lock(&self.config).clone();
        let linked = config.chat_id.is_some();
        let pairing_code = (config.bot.is_some() && !linked).then(|| {
            let mut pairing = lock(&self.pairing);
            match &*pairing {
                Some((code, since)) if since.elapsed() < PAIRING_VALID_FOR => code.clone(),
                _ => {
                    let code = new_code();
                    *pairing = Some((code.clone(), Instant::now()));
                    code
                }
            }
        });
        TelegramStatus {
            bot: config.bot,
            user: config.user,
            linked,
            enabled: !config.paused,
            pairing_code,
            notify: config.notify,
        }
    }

    async fn call<T: DeserializeOwned>(
        &self,
        token: &str,
        method: &str,
        body: Value,
    ) -> Result<T, String> {
        let reply: Reply<T> = self
            .client
            .post(format!("{API}/bot{token}/{method}"))
            .timeout(if method == "getUpdates" {
                Duration::from_secs(POLL_SECONDS + 15)
            } else {
                REQUEST_TIMEOUT
            })
            .json(&body)
            .send()
            .await
            // The URL holds the token: never let it into a message.
            .map_err(|e| format!("could not reach Telegram: {}", e.without_url()))?
            .json()
            .await
            .map_err(|e| format!("unexpected answer from Telegram: {}", e.without_url()))?;
        match reply {
            Reply {
                ok: true,
                result: Some(result),
                ..
            } => Ok(result),
            Reply { description, .. } => Err(format!(
                "Telegram refused: {}",
                description.unwrap_or_else(|| "no reason given".into())
            )),
        }
    }

    async fn send(&self, chat_id: i64, text: &str, buttons: Option<Value>) -> Result<i64, String> {
        let token = self.token().ok_or("Telegram is not connected")?;
        let mut body = json!({ "chat_id": chat_id, "text": text, "parse_mode": "HTML" });
        if let Some(buttons) = buttons {
            body["reply_markup"] = json!({ "inline_keyboard": buttons });
        }
        let message: Message = self.call(&token, "sendMessage", body).await?;
        Ok(message.message_id)
    }

    /// Sends to the linked chat, logging what fails.
    async fn say(&self, text: &str, buttons: Option<Value>) {
        let Some(chat_id) = self.linked_chat() else {
            return;
        };
        if let Err(e) = self.send(chat_id, text, buttons).await {
            eprintln!("termly: could not send to Telegram: {e}");
        }
    }

    async fn remove_buttons(&self, chat_id: i64, message_id: i64) {
        let Some(token) = self.token() else { return };
        let body = json!({
            "chat_id": chat_id,
            "message_id": message_id,
            "reply_markup": { "inline_keyboard": [] },
        });
        let _ = self
            .call::<Value>(&token, "editMessageReplyMarkup", body)
            .await;
    }

    async fn edit(&self, chat_id: i64, message_id: i64, text: &str) {
        let Some(token) = self.token() else { return };
        let body = json!({
            "chat_id": chat_id,
            "message_id": message_id,
            "text": text,
            "parse_mode": "HTML",
        });
        if let Err(e) = self.call::<Value>(&token, "editMessageText", body).await {
            eprintln!("termly: could not update the Telegram message: {e}");
        }
    }

    /// Turns sending approval requests to Telegram on or off.
    fn set_enabled(&self, app: &AppHandle, enabled: bool) -> Result<(), String> {
        let mut config = lock(&self.config).clone();
        if config.paused != enabled {
            return Ok(());
        }
        config.paused = !enabled;
        self.save(config)?;
        let _ = app.emit(EVENT_STATUS, self.status());
        Ok(())
    }

    fn enabled(&self) -> bool {
        !lock(&self.config).paused
    }

    /// Sends an approval request to the linked chat. False when not linked,
    /// turned off, or Telegram could not be reached.
    pub async fn ask(&self, request: &ApprovalRequest) -> bool {
        let Some(chat_id) = self.linked_chat() else {
            return false;
        };
        if !self.enabled() {
            return false;
        }
        let text = request_text(request);
        match self
            .send(
                chat_id,
                &text,
                Some(approval_buttons(&request.id, fits(request))),
            )
            .await
        {
            Ok(message_id) => {
                lock(&self.messages).insert(
                    request.id.clone(),
                    Pending {
                        message_id,
                        text,
                        can_approve: fits(request),
                    },
                );
                true
            }
            Err(e) => {
                eprintln!("termly: could not send the approval to Telegram: {e}");
                false
            }
        }
    }

    /// Shows how a request ended and removes its buttons.
    pub async fn finish(&self, id: &str, answer: &Approval) {
        let Some(pending) = lock(&self.messages).remove(id) else {
            return;
        };
        let Some(chat_id) = self.linked_chat() else {
            return;
        };
        let text = format!("{}\n\n{}", pending.text, outcome_text(answer));
        self.edit(chat_id, pending.message_id, &text).await;
        if matches!(answer, Approval::Approved { .. }) {
            let mut awaiting = lock(&self.awaiting);
            if awaiting.len() >= MAX_AWAITING {
                awaiting.pop_front();
            }
            awaiting.push_back((
                id.to_owned(),
                Pending {
                    message_id: pending.message_id,
                    text,
                    can_approve: false,
                },
            ));
        }
    }

    /// A command ended: show its result under its approval, or tell the
    /// user about it when it ran without asking.
    async fn ended(&self, entry: Entry) {
        let Some(chat_id) = self.linked_chat() else {
            return;
        };
        let approved = {
            let mut awaiting = lock(&self.awaiting);
            awaiting
                .iter()
                .position(|(id, _)| *id == entry.id)
                .and_then(|i| awaiting.remove(i))
        };
        if let Some((_, pending)) = approved {
            let text = report::result_text(&pending.text, &entry);
            let buttons = json!([[{ "text": tr("📄 Details", "📄 Batafsil"), "callback_data": format!("{DETAIL}{}", entry.id) }]]);
            self.edit_with(chat_id, pending.message_id, &text, Some(buttons))
                .await;
            return;
        }
        let ran_alone = entry.decided_by.as_deref() == Some("policy");
        if ran_alone && lock(&self.config).notify.wants(&entry) {
            let buttons = json!([[{ "text": tr("📄 Details", "📄 Batafsil"), "callback_data": format!("{DETAIL}{}", entry.id) }]]);
            self.say(&report::notice_text(&entry), Some(buttons)).await;
        }
    }

    async fn edit_with(&self, chat_id: i64, message_id: i64, text: &str, buttons: Option<Value>) {
        let Some(token) = self.token() else { return };
        let mut body = json!({
            "chat_id": chat_id,
            "message_id": message_id,
            "text": text,
            "parse_mode": "HTML",
        });
        if let Some(buttons) = buttons {
            body["reply_markup"] = json!({ "inline_keyboard": buttons });
        }
        if let Err(e) = self.call::<Value>(&token, "editMessageText", body).await {
            eprintln!("termly: could not update the Telegram message: {e}");
        }
    }

    fn entries(app: &AppHandle) -> Vec<Entry> {
        crate::mcp::audit(app, SCAN)
            .into_iter()
            .filter_map(|v| serde_json::from_value(v).ok())
            .collect()
    }

    /// Sends a numbered list of entries, newest first, with a button each.
    async fn list(&self, title: &str, entries: &[&Entry]) {
        let text = report::list_text(title, entries, now_ms());
        let buttons: Vec<Value> = entries
            .chunks(5)
            .enumerate()
            .map(|(row, chunk)| {
                Value::Array(
                    chunk
                        .iter()
                        .enumerate()
                        .map(|(i, e)| {
                            json!({
                                "text": format!("{}", row * 5 + i + 1),
                                "callback_data": format!("{DETAIL}{}", e.id),
                            })
                        })
                        .collect(),
                )
            })
            .collect();
        let buttons = (!buttons.is_empty()).then_some(Value::Array(buttons));
        self.say(&text, buttons).await;
    }

    /// Fills the bot's command menu.
    async fn set_commands(&self) {
        let Some(token) = self.token() else { return };
        let commands: Vec<Value> = COMMANDS
            .iter()
            .map(|(command, en, uz)| json!({ "command": command, "description": tr(en, uz) }))
            .collect();
        let body = json!({ "commands": commands, "scope": { "type": "all_private_chats" } });
        if let Err(e) = self.call::<Value>(&token, "setMyCommands", body).await {
            eprintln!("termly: could not set the bot's commands: {e}");
        }
    }

    async fn command(&self, app: &AppHandle, text: &str) {
        let text = text.trim();
        let (name, arg) = text.split_once(char::is_whitespace).unwrap_or((text, ""));
        // `/history@my_bot` in menus.
        let name = name.split('@').next().unwrap_or_default();
        let arg = arg.trim();
        let count = arg
            .parse::<usize>()
            .map_or(LIST_DEFAULT, |n| n.clamp(1, LIST_MAX));
        match name {
            "/history" => {
                let entries = Self::entries(app);
                let recent: Vec<&Entry> = entries.iter().rev().take(count).collect();
                self.list(tr("🕘 Recent commands", "🕘 Soʻnggi buyruqlar"), &recent)
                    .await;
            }
            "/failed" => {
                let entries = Self::entries(app);
                let failed: Vec<&Entry> = entries
                    .iter()
                    .rev()
                    .filter(|e| e.is_problem())
                    .take(count)
                    .collect();
                self.list(tr("🔴 Recent failures", "🔴 Soʻnggi xatolar"), &failed)
                    .await;
            }
            "/find" if arg.is_empty() => {
                self.say(
                    tr(
                        "Send what to look for, e.g. <code>/find nginx</code>.",
                        "Nimani qidirishni yuboring, masalan <code>/find nginx</code>.",
                    ),
                    None,
                )
                .await;
            }
            "/find" => {
                let needle = arg.to_lowercase();
                let entries = Self::entries(app);
                let found: Vec<&Entry> = entries
                    .iter()
                    .rev()
                    .filter(|e| {
                        [
                            e.detail.as_str(),
                            e.host.as_deref().unwrap_or_default(),
                            e.agent.as_str(),
                            e.tool.as_str(),
                        ]
                        .iter()
                        .any(|f| f.to_lowercase().contains(&needle))
                    })
                    .take(LIST_DEFAULT)
                    .collect();
                let title = format!("🔎 {}", escape(&shorten(arg, 40)));
                self.list(&title, &found).await;
            }
            "/on" | "/off" => {
                if let Err(e) = self.set_enabled(app, name == "/on") {
                    self.say(&escape(&e), None).await;
                    return;
                }
                let enabled = self.enabled();
                self.say(switch_text(enabled), Some(switch_buttons(enabled)))
                    .await;
            }
            "/pending" => self.resend_pending().await,
            "/stats" => {
                self.say(&report::stats_text(&Self::entries(app), now_ms()), None)
                    .await;
            }
            "/status" => {
                let enabled = self.enabled();
                self.say(
                    &status_text(app, enabled).await,
                    Some(switch_buttons(enabled)),
                )
                .await;
            }
            "/hosts" => self.say(&hosts_text(app), None).await,
            "/notify" => match Notify::parse(arg) {
                Some(mode) => self.set_notify(app, mode).await,
                None => {
                    let mode = lock(&self.config).notify;
                    self.say(&notify_text(mode), Some(notify_buttons(mode)))
                        .await;
                }
            },
            "/stop" => {
                let buttons = json!([[
                    { "text": tr("⛔ Turn agent access off", "⛔ Agentlar ruxsatini oʻchirish"), "callback_data": KILL_CONFIRM },
                    { "text": tr("Cancel", "Bekor qilish"), "callback_data": KILL_CANCEL },
                ]]);
                self.say(
                    tr(
                        "Turn agent access off? Running commands stop and waiting \
                         approvals are denied. Only Termly on your computer can turn it on again.",
                        "Agentlar ruxsati oʻchirilsinmi? Bajarilayotgan buyruqlar toʻxtaydi va \
                         kutayotgan soʻrovlar rad etiladi. Uni faqat kompyuteringizdagi Termly qayta yoqa oladi.",
                    ),
                    Some(buttons),
                )
                .await;
            }
            _ => self.say(&help_text(), None).await,
        }
    }

    /// Sends each waiting approval again, so it is at the bottom of the chat.
    async fn resend_pending(&self) {
        let Some(chat_id) = self.linked_chat() else {
            return;
        };
        let waiting: Vec<(String, i64, String, bool)> = lock(&self.messages)
            .iter()
            .map(|(id, p)| (id.clone(), p.message_id, p.text.clone(), p.can_approve))
            .collect();
        if waiting.is_empty() {
            self.say(
                tr(
                    "Nothing is waiting for your approval.",
                    "Tasdigʻingizni kutayotgan narsa yoʻq.",
                ),
                None,
            )
            .await;
            return;
        }
        for (id, old, text, can_approve) in waiting {
            match self
                .send(chat_id, &text, Some(approval_buttons(&id, can_approve)))
                .await
            {
                Ok(message_id) => {
                    if let Some(p) = lock(&self.messages).get_mut(&id) {
                        p.message_id = message_id;
                    }
                    self.remove_buttons(chat_id, old).await;
                }
                Err(e) => eprintln!("termly: could not send to Telegram: {e}"),
            }
        }
    }

    async fn set_notify(&self, app: &AppHandle, mode: Notify) {
        let mut config = lock(&self.config).clone();
        config.notify = mode;
        if let Err(e) = self.save(config) {
            eprintln!("termly: {e}");
            self.say(
                tr("Could not save the setting.", "Sozlamani saqlab boʻlmadi."),
                None,
            )
            .await;
            return;
        }
        let _ = app.emit(EVENT_STATUS, self.status());
        self.say(&notify_text(mode), None).await;
    }

    async fn on_message(&self, app: &AppHandle, message: Message) {
        let Some(text) = message.text.as_deref() else {
            return;
        };
        if message.chat.kind != "private" {
            return;
        }
        if self.linked_chat() == Some(message.chat.id) {
            self.command(app, text).await;
            return;
        }
        let expected = lock(&self.pairing)
            .as_ref()
            .filter(|(_, since)| since.elapsed() < PAIRING_VALID_FOR)
            .map(|(code, _)| code.clone());
        if self.linked_chat().is_some() || expected.is_none() {
            return;
        }
        if expected.as_deref() != Some(sent_code(text)) {
            let wrong = self.wrong_codes.fetch_add(1, Ordering::Relaxed) + 1;
            if wrong >= MAX_WRONG_CODES {
                self.wrong_codes.store(0, Ordering::Relaxed);
                *lock(&self.pairing) = None;
                let _ = app.emit(EVENT_STATUS, self.status());
            }
            return;
        }
        self.wrong_codes.store(0, Ordering::Relaxed);
        let user = message.from.map(|u| match u.username {
            Some(name) => format!("@{name}"),
            None => u.first_name,
        });
        let mut config = lock(&self.config).clone();
        config.chat_id = Some(message.chat.id);
        config.user = user;
        if let Err(e) = self.save(config) {
            eprintln!("termly: {e}");
            return;
        }
        *lock(&self.pairing) = None;
        let _ = self
            .send(
                message.chat.id,
                &trf!(
                    "✅ Linked to Termly. Approval requests will arrive here.\n\n{}",
                    "✅ Termlyʼga bogʻlandi. Tasdiqlash soʻrovlari shu yerga keladi.\n\n{}",
                    help_text()
                ),
                None,
            )
            .await;
        let _ = app.emit(EVENT_STATUS, self.status());
    }

    async fn on_callback(&self, app: &AppHandle, query: CallbackQuery) {
        let Some(token) = self.token() else { return };
        let chat_id = self.linked_chat();
        let from_linked = chat_id.is_some_and(|chat| {
            query.from.id == chat && query.message.as_ref().is_some_and(|m| m.chat.id == chat)
        });
        let data = query.data.as_deref().unwrap_or_default();
        let notice = if from_linked {
            self.on_button(app, data, query.message.as_ref()).await
        } else {
            tr(
                "This chat is not linked to Termly.",
                "Bu chat Termlyʼga bogʻlanmagan.",
            )
        };
        let body = json!({ "callback_query_id": query.id, "text": notice });
        let _ = self
            .call::<Value>(&token, "answerCallbackQuery", body)
            .await;
    }

    /// Acts on a button of the linked chat; the text is shown briefly.
    async fn on_button(
        &self,
        app: &AppHandle,
        data: &str,
        message: Option<&Message>,
    ) -> &'static str {
        let chat_id = self.linked_chat();
        let answer = data
            .strip_prefix(APPROVE)
            .map(|id| (id, true))
            .or_else(|| data.strip_prefix(DENY).map(|id| (id, false)));
        if let Some((id, approved)) = answer {
            let answer = if approved {
                Approval::Approved { command: None }
            } else {
                Approval::Denied("denied from Telegram".into())
            };
            return match crate::mcp::respond(app, id, answer) {
                Ok(()) if approved => tr("Approved", "Tasdiqlandi"),
                Ok(()) => tr("Denied", "Rad etildi"),
                Err(_) => {
                    if let (Some(chat), Some(message)) = (chat_id, message) {
                        lock(&self.messages).remove(id);
                        self.remove_buttons(chat, message.message_id).await;
                    }
                    tr(
                        "This request is no longer waiting.",
                        "Bu soʻrov endi kutilmayapti.",
                    )
                }
            };
        }
        if data == TURN_ON || data == TURN_OFF {
            let enabled = data == TURN_ON;
            if self.set_enabled(app, enabled).is_err() {
                return tr("Could not save the setting.", "Sozlamani saqlab boʻlmadi.");
            }
            if let (Some(chat), Some(message)) = (chat_id, message) {
                let now = self.enabled();
                self.edit_with(
                    chat,
                    message.message_id,
                    switch_text(now),
                    Some(switch_buttons(now)),
                )
                .await;
            }
            return if enabled {
                tr("Turned on", "Yoqildi")
            } else {
                tr("Turned off", "Oʻchirildi")
            };
        }
        if let Some(id) = data.strip_prefix(DETAIL) {
            let entries = Self::entries(app);
            return match entries.iter().rev().find(|e| e.id == id) {
                Some(entry) => {
                    self.say(&report::detail_text(entry, now_ms()), None).await;
                    ""
                }
                None => tr(
                    "This entry is no longer in the history.",
                    "Bu yozuv tarixda endi yoʻq.",
                ),
            };
        }
        if let Some(mode) = data.strip_prefix(MODE).and_then(Notify::parse) {
            if let (Some(chat), Some(message)) = (chat_id, message) {
                self.remove_buttons(chat, message.message_id).await;
            }
            self.set_notify(app, mode).await;
            return tr("Saved", "Saqlandi");
        }
        if data == KILL_CONFIRM || data == KILL_CANCEL {
            if let (Some(chat), Some(message)) = (chat_id, message) {
                self.remove_buttons(chat, message.message_id).await;
            }
            if data == KILL_CANCEL {
                return tr("Cancelled", "Bekor qilindi");
            }
            return match crate::mcp::turn_off(app).await {
                Ok(()) => {
                    self.say(
                        tr("⛔ <b>Agent access is off.</b> Turn it on again in Termly on your computer.", "⛔ <b>Agentlar ruxsati oʻchirildi.</b> Uni kompyuteringizdagi Termlyʼda qayta yoqing."),
                        None,
                    )
                    .await;
                    tr("Agent access is off", "Agentlar ruxsati oʻchirildi")
                }
                Err(e) => {
                    eprintln!("termly: {e}");
                    tr(
                        "Could not turn agent access off",
                        "Agentlar ruxsatini oʻchirib boʻlmadi",
                    )
                }
            };
        }
        tr("Unknown button.", "Nomaʼlum tugma.")
    }
}

fn approval_buttons(id: &str, can_approve: bool) -> Value {
    let deny =
        json!({ "text": tr("❌ Deny", "❌ Rad etish"), "callback_data": format!("{DENY}{id}") });
    if !can_approve {
        return json!([[deny]]);
    }
    json!([[
        { "text": tr("✅ Approve", "✅ Tasdiqlash"), "callback_data": format!("{APPROVE}{id}") },
        deny,
    ]])
}

fn now_ms() -> u64 {
    termly_mcp::gateway::now_ms()
}

fn help_text() -> String {
    let mut text = String::from(tr(
        "<b>Termly bot</b>\n\nApproval requests arrive here with Approve and Deny buttons; once a command ends, its message shows the result.\n",
        "<b>Termly bot</b>\n\nTasdiqlash soʻrovlari shu yerga Tasdiqlash va Rad etish tugmalari bilan keladi; buyruq tugagach, xabarida natijasi koʻrinadi.\n",
    ));
    for (name, en, uz) in COMMANDS {
        let what = tr(en, uz);
        text.push_str(&format!("\n/{name} · {what}"));
    }
    text.push_str(tr(
        "\n\n<i>/history 20</i> shows more; <i>/notify all</i> sets the mode directly.",
        "\n\n<i>/history 20</i> koʻproq koʻrsatadi; <i>/notify all</i> rejimni darhol oʻrnatadi.",
    ));
    text
}

fn notify_text(mode: Notify) -> String {
    let now = match mode {
        Notify::Off => tr(
            "Off: only approval requests come here.",
            "Oʻchiq: bu yerga faqat tasdiqlash soʻrovlari keladi.",
        ),
        Notify::Failures => tr(
            "Failures: you also hear about commands that ran without asking and failed, were denied or exited non-zero.",
            "Xatolar: soʻramasdan bajarilib, xato bergan, rad etilgan yoki noldan farqli kod bilan tugagan buyruqlar haqida ham xabar keladi.",
        ),
        Notify::All => tr(
            "All: you also hear about every command that ran without asking.",
            "Hammasi: soʻramasdan bajarilgan har bir buyruq haqida ham xabar keladi.",
        ),
    };
    trf!(
        "🔔 <b>Notifications</b>\n{now}",
        "🔔 <b>Bildirishnomalar</b>\n{now}"
    )
}

fn notify_buttons(current: Notify) -> Value {
    let button = |mode: Notify, label: &str| {
        let mark = if mode == current { "• " } else { "" };
        json!({ "text": format!("{mark}{label}"), "callback_data": format!("{MODE}{}", mode.key()) })
    };
    json!([[
        button(Notify::Off, tr("Off", "Oʻchiq")),
        button(Notify::Failures, tr("Failures", "Xatolar")),
        button(Notify::All, tr("All", "Hammasi")),
    ]])
}

async fn status_text(app: &AppHandle, telegram_on: bool) -> String {
    let overview = crate::mcp::overview(app).await;
    let access = match (overview.enabled, overview.running) {
        (true, true) => tr("🟢 on", "🟢 yoqiq"),
        (true, false) => tr(
            "🟠 on, but not listening",
            "🟠 yoqiq, lekin ulanish qabul qilmayapti",
        ),
        (false, _) => tr("⚪ off", "⚪ oʻchiq"),
    };
    let mut text = trf!(
        "<b>Termly</b>\n<b>Agent access:</b> {access}",
        "<b>Termly</b>\n<b>Agentlar ruxsati:</b> {access}"
    );
    if let Some(error) = &overview.error {
        text.push_str(&format!("\n⚠️ {}", escape(error)));
    }
    text.push_str(if telegram_on {
        tr(
            "\n<b>Approvals in Telegram:</b> 🔔 on (/off to stop)",
            "\n<b>Telegramʼda tasdiqlash:</b> 🔔 yoqiq (/off toʻxtatadi)",
        )
    } else {
        tr(
            "\n<b>Approvals in Telegram:</b> 🔕 off (/on to resume)",
            "\n<b>Telegramʼda tasdiqlash:</b> 🔕 oʻchiq (/on yoqadi)",
        )
    });
    text.push_str(&trf!(
        "\n<b>Waiting approvals:</b> {}\n<b>Hosts:</b> {}",
        "\n<b>Kutayotgan soʻrovlar:</b> {}\n<b>Hostlar:</b> {}",
        overview.waiting,
        app.state::<AppState>().hosts.list().len()
    ));
    text.push_str(tr("\n\n<b>Agents</b>", "\n\n<b>Agentlar</b>"));
    if overview.agents.is_empty() {
        text.push_str(tr("\nNone yet.", "\nHali yoʻq."));
    }
    for (name, enabled) in &overview.agents {
        let mark = if *enabled { "🟢" } else { "⚪" };
        text.push_str(&format!("\n{mark} {}", escape(name)));
    }
    text
}

fn hosts_text(app: &AppHandle) -> String {
    let mut hosts = app.state::<AppState>().hosts.list();
    if hosts.is_empty() {
        return tr(
            "No hosts yet. Add servers in Termly.",
            "Hali host yoʻq. Serverlarni Termlyʼda qoʻshing.",
        )
        .into();
    }
    hosts.sort_by_key(|h| h.alias.to_lowercase());
    let mut text = String::from(tr("<b>🖥 Hosts</b>\n", "<b>🖥 Hostlar</b>\n"));
    for host in hosts.iter().take(50) {
        let access = match host.permission {
            PermissionLevel::ReadOnly => tr("👁 read-only", "👁 faqat oʻqish"),
            PermissionLevel::Ask => tr("✋ ask", "✋ soʻrash"),
            PermissionLevel::Auto => tr("⚡ auto", "⚡ avto"),
        };
        text.push_str(&format!("\n{access} · <b>{}</b>", escape(&host.alias)));
    }
    if hosts.len() > 50 {
        text.push_str(&trf!(
            "\n… and {} more",
            "\n… va yana {} ta",
            hosts.len() - 50
        ));
    }
    text.push_str(tr(
        "\n\n<i>ask</i>: every change needs you. <i>auto</i>: only risky ones do.",
        "\n\n<i>soʻrash</i>: har bir oʻzgarish sizni kutadi. <i>avto</i>: faqat xavflilari.",
    ));
    text
}

/// Called for each finished audit entry.
pub fn on_activity(app: &AppHandle, entry: &Activity) {
    let Some(telegram) = app.try_state::<Telegram>() else {
        return;
    };
    if telegram.linked_chat().is_none() {
        return;
    }
    let Some(entry) = serde_json::to_value(entry)
        .ok()
        .and_then(|v| serde_json::from_value::<Entry>(v).ok())
        .filter(Entry::is_final)
    else {
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        app.state::<Telegram>().ended(entry).await;
    });
}

async fn poll(app: AppHandle) {
    let telegram = app.state::<Telegram>();
    let mut offset = 0_i64;
    let mut backoff = Duration::from_secs(1);
    telegram.set_commands().await;
    while let Some(token) = telegram.token() {
        let body = json!({
            "offset": offset,
            "timeout": POLL_SECONDS,
            "allowed_updates": ["message", "callback_query"],
        });
        match telegram
            .call::<Vec<Update>>(&token, "getUpdates", body)
            .await
        {
            Ok(updates) => {
                backoff = Duration::from_secs(1);
                for update in updates {
                    offset = update.update_id + 1;
                    if let Some(message) = update.message {
                        telegram.on_message(&app, message).await;
                    }
                    if let Some(query) = update.callback_query {
                        telegram.on_callback(&app, query).await;
                    }
                }
            }
            Err(e) => {
                eprintln!("termly: Telegram: {e}");
                tokio::time::sleep(backoff).await;
                backoff = (backoff * 2).min(Duration::from_secs(60));
            }
        }
    }
}

/// Puts the bot's command menu into the new language.
pub fn language_changed(app: &AppHandle) {
    if app.try_state::<Telegram>().is_none() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        app.state::<Telegram>().set_commands().await;
    });
}

fn start_polling(app: &AppHandle) {
    let telegram = app.state::<Telegram>();
    let mut poller = lock(&telegram.poller);
    if let Some(old) = poller.take() {
        old.abort();
    }
    *poller = Some(tauri::async_runtime::spawn(poll(app.clone())));
}

/// Resumes listening for button presses when a bot is set up.
pub fn setup(app: &AppHandle) {
    let telegram = app.state::<Telegram>();
    if lock(&telegram.config).bot.is_none() {
        return;
    }
    let token = app.state::<AppState>().secrets.get(TOKEN_KEY);
    if token.is_none() {
        eprintln!("termly: the Telegram bot token is missing from the keychain");
        return;
    }
    *lock(&telegram.token) = token;
    start_polling(app);
}

#[tauri::command]
pub fn telegram_status(state: State<'_, Telegram>) -> TelegramStatus {
    state.status()
}

#[tauri::command]
pub async fn telegram_connect(app: AppHandle, token: String) -> Result<TelegramStatus, String> {
    let token = token.trim().to_owned();
    if !token_ok(&token) {
        return Err("this does not look like a bot token from @BotFather".into());
    }
    let telegram = app.state::<Telegram>();
    let me: User = telegram.call(&token, "getMe", json!({})).await?;
    let bot = me.username.ok_or("this bot has no username")?;
    // getUpdates is refused while a webhook is set.
    telegram
        .call::<Value>(&token, "deleteWebhook", json!({}))
        .await?;
    app.state::<AppState>()
        .secrets
        .set(TOKEN_KEY, Some(&token))?;
    *lock(&telegram.token) = Some(token);
    *lock(&telegram.pairing) = None;
    telegram.save(Config {
        bot: Some(bot),
        ..Config::default()
    })?;
    start_polling(&app);
    Ok(telegram.status())
}

#[tauri::command]
pub fn telegram_disconnect(app: AppHandle) -> Result<TelegramStatus, String> {
    let telegram = app.state::<Telegram>();
    if let Some(poller) = lock(&telegram.poller).take() {
        poller.abort();
    }
    app.state::<AppState>().secrets.set(TOKEN_KEY, None)?;
    *lock(&telegram.token) = None;
    *lock(&telegram.pairing) = None;
    lock(&telegram.messages).clear();
    lock(&telegram.awaiting).clear();
    telegram.save(Config::default())?;
    Ok(telegram.status())
}

#[tauri::command]
pub fn telegram_set_enabled(app: AppHandle, enabled: bool) -> Result<TelegramStatus, String> {
    let telegram = app.state::<Telegram>();
    telegram.set_enabled(&app, enabled)?;
    Ok(telegram.status())
}

#[tauri::command]
pub fn telegram_set_notify(app: AppHandle, notify: Notify) -> Result<TelegramStatus, String> {
    let telegram = app.state::<Telegram>();
    let mut config = lock(&telegram.config).clone();
    config.notify = notify;
    telegram.save(config)?;
    Ok(telegram.status())
}

#[tauri::command]
pub async fn telegram_test(state: State<'_, Telegram>) -> Result<(), String> {
    let chat_id = state.linked_chat().ok_or("no chat is linked yet")?;
    state
        .send(
            chat_id,
            tr("👋 Test from Termly. Approval requests will arrive here. Send /help to see what else the bot does.", "👋 Termlyʼdan sinov xabari. Tasdiqlash soʻrovlari shu yerga keladi. Bot yana nimalar qilishini koʻrish uchun /help yuboring."),
            None,
        )
        .await
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_botfather_tokens() {
        assert!(token_ok("123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw"));
        assert!(!token_ok("123456789"));
        assert!(!token_ok("abc:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw"));
        assert!(!token_ok("123:short"));
        assert!(!token_ok("123:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw/../x"));
    }

    #[test]
    fn reads_the_pairing_code_from_start_or_alone() {
        assert_eq!(sent_code("/start 042137"), "042137");
        assert_eq!(sent_code("  042137 "), "042137");
        assert_eq!(sent_code("/start"), "");
    }

    #[test]
    fn pairing_codes_have_six_digits() {
        for _ in 0..50 {
            let code = new_code();
            assert_eq!(code.len(), 6);
            assert!(code.bytes().all(|b| b.is_ascii_digit()));
        }
    }

    #[test]
    fn old_settings_keep_requests_on() {
        let config: Config = serde_json::from_str(r#"{"bot":"b","chatId":1}"#).unwrap();
        assert!(!config.paused);
    }

    #[test]
    fn escapes_html_in_requests() {
        assert_eq!(escape("a<b>&c"), "a&lt;b&gt;&amp;c");
        assert_eq!(shorten("abcdef", 3), "abc…");
        assert_eq!(shorten("abc", 3), "abc");
    }
}
