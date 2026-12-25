//! App-wide settings kept by the backend, in `settings.json`.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::hosts::AppState;
use crate::i18n::{self, Lang, tr};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    /// Closing the window hides it to the tray instead of quitting.
    pub run_in_background: bool,
    /// Touch ID / Windows Hello before a saved password is used.
    pub require_unlock: bool,
    /// Changed only by `app_set_language`.
    pub language: Lang,
}

pub struct Settings {
    path: PathBuf,
    current: Mutex<AppSettings>,
}

impl Settings {
    pub fn load(path: PathBuf) -> Self {
        let current = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self {
            path,
            current: Mutex::new(current),
        }
    }

    pub fn get(&self) -> AppSettings {
        *self.current.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn save(&self, settings: AppSettings) -> Result<(), String> {
        let json = serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?;
        std::fs::write(&self.path, json).map_err(|e| format!("could not save settings: {e}"))?;
        *self.current.lock().unwrap_or_else(|e| e.into_inner()) = settings;
        Ok(())
    }
}

#[tauri::command]
pub fn app_settings_get(state: State<'_, Settings>) -> AppSettings {
    state.get()
}

#[tauri::command]
pub async fn app_settings_set(
    app: AppHandle,
    mut settings: AppSettings,
) -> Result<AppSettings, String> {
    let state = app.state::<Settings>();
    let before = state.get();
    if settings.require_unlock != before.require_unlock {
        let reason = if settings.require_unlock {
            tr(
                "turn on confirmation before saved passwords are used",
                "saqlangan parollar ishlatilishidan oldin tasdiqlashni yoqish",
            )
        } else {
            tr(
                "turn off confirmation before saved passwords are used",
                "saqlangan parollar ishlatilishidan oldin tasdiqlashni oʻchirish",
            )
        };
        let reason = reason.to_owned();
        tauri::async_runtime::spawn_blocking(move || crate::unlock::verify(&reason))
            .await
            .map_err(|e| e.to_string())??;
    }
    if settings.run_in_background && !before.run_in_background {
        crate::background::add_tray(&app)
            .map_err(|e| format!("the system tray is not available: {e}"))?;
    }
    // The language may have changed while the prompt was open.
    settings.language = state.get().language;
    state.save(settings)?;
    app.state::<AppState>()
        .unlock
        .set_required(settings.require_unlock);
    if !settings.run_in_background {
        crate::background::remove_tray(&app);
    }
    Ok(settings)
}

/// The window's language, for the tray, notifications and the Telegram bot.
#[tauri::command]
pub fn app_set_language(app: AppHandle, language: Lang) -> Result<(), String> {
    let state = app.state::<Settings>();
    let current = state.get();
    if current.language == language {
        return Ok(());
    }
    i18n::set(language);
    crate::background::relabel_tray(&app);
    crate::telegram::language_changed(&app);
    state.save(AppSettings {
        language,
        ..current
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn older_settings_are_in_english() {
        let s: AppSettings = serde_json::from_str(r#"{"runInBackground":true}"#).unwrap();
        assert!(s.run_in_background);
        assert_eq!(s.language, Lang::En);
        let s: AppSettings = serde_json::from_str(r#"{"language":"uz"}"#).unwrap();
        assert_eq!(s.language, Lang::Uz);
    }
}
