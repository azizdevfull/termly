//! Keeps Termly, and with it the agent gateway, running in the tray when its
//! window is closed.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Window, WindowEvent};
use tauri_plugin_notification::NotificationExt;

use crate::i18n::tr;
use crate::settings::Settings;

const TRAY_ID: &str = "main";
const MENU_OPEN: &str = "open";
const MENU_QUIT: &str = "quit";

/// The "still running" notice is shown once per run.
static HINT_SHOWN: AtomicBool = AtomicBool::new(false);

/// The editor has changes that are not saved yet.
static UNSAVED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn set_unsaved(unsaved: bool) {
    UNSAVED.store(unsaved, Ordering::Relaxed);
}

/// Quits for good, after the user agreed to lose unsaved changes.
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// True when unsaved changes are in the way; the window then asks about them.
fn asks_about_unsaved(app: &AppHandle) -> bool {
    if !UNSAVED.load(Ordering::Relaxed) {
        return false;
    }
    show_main(app);
    app.emit_to("main", "app://confirm-quit", ()).is_ok()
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

fn tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let open = tr("Open Termly", "Termlyʼni ochish");
    let quit = tr("Quit Termly", "Termlyʼdan chiqish");
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, MENU_OPEN, open, true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, MENU_QUIT, quit, true, None::<&str>)?,
        ],
    )
}

/// Rebuilds the tray menu after a language change.
pub fn relabel_tray(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    if let Err(e) = tray_menu(app).and_then(|menu| tray.set_menu(Some(menu))) {
        eprintln!("termly: could not update the tray menu: {e}");
    }
}

pub fn add_tray(app: &AppHandle) -> tauri::Result<()> {
    if app.tray_by_id(TRAY_ID).is_some() {
        return Ok(());
    }
    let menu = tray_menu(app)?;
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Termly")
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN => show_main(app),
            MENU_QUIT if !asks_about_unsaved(app) => app.exit(0),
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
    // macOS: a black-on-clear template the menu bar tints for light and dark.
    if cfg!(target_os = "macos") {
        tray = tray.icon_templated(Image::from_bytes(include_bytes!(
            "../icons/tray-template.png"
        ))?);
    } else if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// Puts the tray icon in place when the setting is on.
pub fn setup(app: &AppHandle) {
    if app.state::<Settings>().get().run_in_background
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
    if window.label() != "main" {
        return;
    }
    if !app.state::<Settings>().get().run_in_background || app.tray_by_id(TRAY_ID).is_none() {
        if asks_about_unsaved(app) {
            api.prevent_close();
        }
        return;
    }
    api.prevent_close();
    let _ = window.hide();
    if !HINT_SHOWN.swap(true, Ordering::Relaxed) {
        notify(
            app,
            tr("Termly is still running", "Termly hali ishlayapti"),
            tr(
                "AI agents can still reach your servers. Open or quit Termly from its tray icon.",
                "AI agentlar serverlaringizga hali ham kira oladi. Termlyʼni trey belgisidan oching yoki yoping.",
            ),
        );
    }
}

pub fn remove_tray(app: &AppHandle) {
    app.remove_tray_by_id(TRAY_ID);
}
