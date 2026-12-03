//! Keeps Termly, and with it the agent gateway, running in the tray when its
//! window is closed.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, Window, WindowEvent};
use tauri_plugin_notification::NotificationExt;

const TRAY_ID: &str = "main";
const MENU_OPEN: &str = "open";
const MENU_QUIT: &str = "quit";

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    /// Closing the window hides it to the tray instead of quitting.
    pub run_in_background: bool,
}

pub struct Background {
    path: PathBuf,
    settings: std::sync::Mutex<AppSettings>,
    /// The "still running" notice is shown once per run.
    hint_shown: AtomicBool,
}

impl Background {
    pub fn load(path: PathBuf) -> Self {
        let settings = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self {
            path,
            settings: std::sync::Mutex::new(settings),
            hint_shown: AtomicBool::new(false),
        }
    }

    fn get(&self) -> AppSettings {
        *self.settings.lock().unwrap_or_else(|e| e.into_inner())
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// True when the main window is hidden in the tray.
pub fn in_background(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .is_some_and(|w| !w.is_visible().unwrap_or(true))
}

pub fn notify(app: &AppHandle, title: &str, body: &str) -> bool {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .is_ok()
}

fn add_tray(app: &AppHandle) -> tauri::Result<()> {
    if app.tray_by_id(TRAY_ID).is_some() {
        return Ok(());
    }
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, MENU_OPEN, "Open Termly", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, MENU_QUIT, "Quit Termly", true, None::<&str>)?,
        ],
    )?;
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Termly")
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN => show_main(app),
            MENU_QUIT => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// Puts the tray icon in place when the setting is on.
pub fn setup(app: &AppHandle) {
    if app.state::<Background>().get().run_in_background
        && let Err(e) = add_tray(app)
    {
        eprintln!("termly: could not add the tray icon: {e}");
    }
}

/// Hides the main window instead of closing it while the setting is on and
/// the tray icon is there to bring it back.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    let app = window.app_handle();
    let state = app.state::<Background>();
    if window.label() != "main"
        || !state.get().run_in_background
        || app.tray_by_id(TRAY_ID).is_none()
    {
        return;
    }
    api.prevent_close();
    let _ = window.hide();
    if !state.hint_shown.swap(true, Ordering::Relaxed) {
        notify(
            app,
            "Termly is still running",
            "AI agents can still reach your servers. Open or quit Termly from its tray icon.",
        );
    }
}

#[tauri::command]
pub fn app_settings_get(state: State<'_, Background>) -> AppSettings {
    state.get()
}

#[tauri::command]
pub fn app_settings_set(
    app: AppHandle,
    state: State<'_, Background>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    if settings.run_in_background {
        add_tray(&app).map_err(|e| format!("the system tray is not available: {e}"))?;
    }
    let json = serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(&state.path, json).map_err(|e| format!("could not save settings: {e}"))?;
    *state.settings.lock().unwrap_or_else(|e| e.into_inner()) = settings;
    if !settings.run_in_background {
        app.remove_tray_by_id(TRAY_ID);
    }
    Ok(settings)
}
