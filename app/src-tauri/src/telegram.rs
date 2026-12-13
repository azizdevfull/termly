//! Approvals on the phone: a Telegram bot the user creates sends each
//! approval request to their own chat, with Approve and Deny buttons.
//!
//! The bot token lives in the OS keychain. Only the chat that sent the
//! one-time pairing code is linked, and only its buttons are obeyed.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, State};
use termly_mcp::{Approval, ApprovalRequest};

use crate::hosts::AppState;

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
}

struct Pending {
    message_id: i64,
    text: String,
}

pub struct Telegram {
    path: PathBuf,
    config: Mutex<Config>,
    token: Mutex<Option<String>>,
    pairing: Mutex<Option<(String, Instant)>>,
    wrong_codes: std::sync::atomic::AtomicU32,
    /// Approval id → the message that asks for it.
    messages: Mutex<HashMap<String, Pending>>,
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
    let mut text = format!(
        "🔐 <b>{}</b> needs your approval\n<b>Host:</b> {}{}\n<b>Action:</b> {}",
        escape(&request.agent),
        escape(&request.host_alias),
        if request.as_root {
            " · <b>as root</b>"
        } else {
            ""
        },
        escape(&request.tool),
    );
    if let Some(reason) = &request.reason {
        text.push_str(&format!("\n<b>Why:</b> {}", escape(&shorten(reason, 300))));
    }
    if let Some(risk) = &request.risk {
        text.push_str(&format!("\n⚠️ {}", escape(risk)));
    }
    text.push_str(&format!(
        "\n<pre>{}</pre>",
        escape(&shorten(&request.command, MAX_COMMAND_CHARS))
    ));
    text
}

fn switch_text(enabled: bool) -> &'static str {
    if enabled {
        "🔔 Approval requests are <b>sent here</b>.\nTermly still asks in its window too.\n\n/off stops them, /on brings them back."
    } else {
        "🔕 Approval requests are <b>not sent here</b>.\nTermly still asks in its window.\n\n/on brings them back, /off stops them."
    }
}

fn switch_buttons(enabled: bool) -> Value {
    if enabled {
        json!([[{ "text": "🔕 Turn off", "callback_data": TURN_OFF }]])
    } else {
        json!([[{ "text": "🔔 Turn on", "callback_data": TURN_ON }]])
    }
}

/// Lists /on, /off and /status in the bot's menu. Best effort.
async fn set_commands(telegram: &Telegram, token: &str) {
    let body = json!({ "commands": [
        { "command": "on", "description": "Send approval requests here" },
        { "command": "off", "description": "Stop sending approval requests here" },
        { "command": "status", "description": "Show whether requests are sent here" },
    ]});
    if let Err(e) = telegram.call::<Value>(token, "setMyCommands", body).await {
        eprintln!("termly: could not set the Telegram bot's commands: {e}");
    }
}

fn outcome_text(answer: &Approval) -> String {
    match answer {
        Approval::Approved { command: None } => "✅ <b>Approved</b>".into(),
        Approval::Approved { command: Some(_) } => "✅ <b>Approved</b> (edited in Termly)".into(),
        Approval::Denied(reason) => format!("❌ <b>Denied</b>: {}", escape(reason)),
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
        let buttons = json!([[
            { "text": "✅ Approve", "callback_data": format!("{APPROVE}{}", request.id) },
            { "text": "❌ Deny", "callback_data": format!("{DENY}{}", request.id) },
        ]]);
        match self.send(chat_id, &text, Some(buttons)).await {
            Ok(message_id) => {
                lock(&self.messages).insert(request.id.clone(), Pending { message_id, text });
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
    }

    async fn on_message(&self, app: &AppHandle, message: Message) {
        let Some(text) = message.text.as_deref() else {
            return;
        };
        if message.chat.kind != "private" {
            return;
        }
        if self.linked_chat() == Some(message.chat.id) {
            let command = text.trim().split(['@', ' ']).next().unwrap_or_default();
            let change = match command {
                "/on" => Some(true),
                "/off" => Some(false),
                _ => None,
            };
            if let Some(enabled) = change {
                if let Err(e) = self.set_enabled(app, enabled) {
                    let _ = self.send(message.chat.id, &escape(&e), None).await;
                    return;
                }
            }
            let enabled = self.enabled();
            let _ = self
                .send(
                    message.chat.id,
                    switch_text(enabled),
                    Some(switch_buttons(enabled)),
                )
                .await;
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
                "✅ Linked to Termly. Approval requests will arrive here.",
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
        if from_linked && (data == TURN_ON || data == TURN_OFF) {
            let enabled = data == TURN_ON;
            let notice = match self.set_enabled(app, enabled) {
                Ok(()) if enabled => "Turned on",
                Ok(()) => "Turned off",
                Err(_) => "Could not save the setting.",
            };
            if let (Some(chat), Some(message)) = (chat_id, &query.message) {
                let now = self.enabled();
                let body = json!({
                    "chat_id": chat,
                    "message_id": message.message_id,
                    "text": switch_text(now),
                    "parse_mode": "HTML",
                    "reply_markup": { "inline_keyboard": switch_buttons(now) },
                });
                let _ = self.call::<Value>(&token, "editMessageText", body).await;
            }
            let body = json!({ "callback_query_id": query.id, "text": notice });
            let _ = self
                .call::<Value>(&token, "answerCallbackQuery", body)
                .await;
            return;
        }
        let parsed = data
            .strip_prefix(APPROVE)
            .map(|id| (id, true))
            .or_else(|| data.strip_prefix(DENY).map(|id| (id, false)));
        let notice = match (from_linked, parsed) {
            (false, _) => "This chat is not linked to Termly.",
            (true, None) => "Unknown button.",
            (true, Some((id, approved))) => {
                let answer = if approved {
                    Approval::Approved { command: None }
                } else {
                    Approval::Denied("denied from Telegram".into())
                };
                match crate::mcp::respond(app, id, answer) {
                    Ok(()) if approved => "Approved",
                    Ok(()) => "Denied",
                    Err(_) => {
                        if let (Some(chat), Some(message)) = (chat_id, &query.message) {
                            lock(&self.messages).remove(id);
                            let body = json!({
                                "chat_id": chat,
                                "message_id": message.message_id,
                                "reply_markup": { "inline_keyboard": [] },
                            });
                            let _ = self
                                .call::<Value>(&token, "editMessageReplyMarkup", body)
                                .await;
                        }
                        "This request is no longer waiting."
                    }
                }
            }
        };
        let body = json!({ "callback_query_id": query.id, "text": notice });
        let _ = self
            .call::<Value>(&token, "answerCallbackQuery", body)
            .await;
    }
}

async fn poll(app: AppHandle) {
    let telegram = app.state::<Telegram>();
    if let Some(token) = telegram.token() {
        set_commands(&telegram, &token).await;
    }
    let mut offset = 0_i64;
    let mut backoff = Duration::from_secs(1);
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
pub async fn telegram_test(state: State<'_, Telegram>) -> Result<(), String> {
    let chat_id = state.linked_chat().ok_or("no chat is linked yet")?;
    state
        .send(
            chat_id,
            "👋 Test from Termly. Approval requests will arrive here.",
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
