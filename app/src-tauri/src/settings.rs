//! App-wide settings kept by the backend, in `settings.json`.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::hosts::AppState;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    /// Closing the window hides it to the tray instead of quitting.
    pub run_in_background: bool,
    /// Touch ID / Windows Hello before a saved password is used.
    pub require_unlock: bool,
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
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let state = app.state::<Settings>();
    let before = state.get();
    if settings.require_unlock != before.require_unlock {
        let reason = if settings.require_unlock {
            "turn on confirmation before saved passwords are used"
        } else {
            "turn off confirmation before saved passwords are used"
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
    state.save(settings)?;
    app.state::<AppState>()
        .unlock
        .set_required(settings.require_unlock);
    if !settings.run_in_background {
        crate::background::remove_tray(&app);
    }
    Ok(settings)
}
