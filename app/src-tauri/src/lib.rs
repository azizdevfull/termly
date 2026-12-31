mod background;
mod files;
mod health;
mod hosts;
mod i18n;
mod mcp;
mod secrets;
mod sessions;
mod settings;
mod telegram;
mod terminals;
mod tunnels;
mod unlock;
mod wsl;

use std::sync::Arc;

use tauri::Manager;
use termly_core::HostStore;
use termly_core::ssh::KnownHosts;

/// `Termly mcp` runs the stdio bridge for MCP clients instead of the app.
pub fn run_mcp_bridge() -> i32 {
    mcp::run_bridge()
}

pub fn run() {
    // reqwest is built without a TLS provider of its own; the updater uses ring too.
    let _ = rustls::crypto::ring::default_provider().install_default();
    tauri::Builder::default()
        // First, so a second launch only brings the running window forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .on_window_event(background::on_window_event)
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let home = app.path().home_dir().ok();
            let known_hosts = Arc::new(KnownHosts {
                user_file: home.as_ref().map(|h| h.join(".ssh").join("known_hosts")),
                termly_file: data.join("known_hosts"),
            });
            let app_settings = settings::Settings::load(data.join("settings.json"));
            let require_unlock = app_settings.get().require_unlock;
            i18n::set(app_settings.get().language);
            app.manage(app_settings);
            app.manage(sessions::Sessions::default());
            app.manage(files::Files::default());
            app.manage(terminals::Terminals::default());
            app.manage(tunnels::Tunnels::default());
            app.manage(hosts::AppState {
                hosts: HostStore::open(data.join("hosts.json"))?,
                secrets: Box::new(secrets::KeychainSecrets::open(
                    data.join("secrets-index.json"),
                )),
                home,
                known_hosts,
                unlock: unlock::Unlock::new(require_unlock),
            });
            app.manage(mcp::McpState::new(app.handle(), &data)?);
            mcp::McpState::spawn_background(app.handle().clone());
            background::setup(app.handle());
            app.manage(telegram::Telegram::load(data.join("telegram.json"))?);
            telegram::setup(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            hosts::hosts_list,
            hosts::host_save,
            hosts::host_delete,
            hosts::hosts_move,
            hosts::ssh_config_import,
            hosts::host_test,
            sessions::session_open,
            sessions::session_write,
            sessions::session_resize,
            sessions::session_close,
            terminals::terminal_share,
            terminals::terminals_reset,
            terminals::terminal_text,
            terminals::terminal_suggestion_answer,
            health::health_connected,
            health::host_health,
            tunnels::tunnels_list,
            tunnels::tunnel_open,
            tunnels::tunnel_close,
            tunnels::forward_save,
            tunnels::forward_delete,
            files::sftp_open,
            files::sftp_close,
            files::sftp_list,
            files::sftp_mkdir,
            files::sftp_rename,
            files::sftp_remove,
            files::sftp_read_text,
            files::sftp_write_text,
            files::sftp_write_text_root,
            files::local_list,
            files::local_mkdir,
            files::local_rename,
            files::local_remove,
            files::local_read_text,
            files::local_write_text,
            files::transfer_start,
            files::transfer_cancel,
            mcp::mcp_status,
            mcp::mcp_set_enabled,
            mcp::mcp_kill,
            mcp::mcp_agent_add,
            mcp::mcp_agent_update,
            mcp::mcp_agent_rotate,
            mcp::mcp_agent_remove,
            mcp::mcp_rules_set,
            mcp::mcp_grant_revoke,
            mcp::mcp_undo_preview,
            mcp::mcp_undo,
            mcp::backups_list,
            mcp::backups_delete,
            mcp::mcp_approval_respond,
            mcp::mcp_activity,
            mcp::replay_entries,
            mcp::replay_save,
            background::set_unsaved,
            background::quit_app,
            settings::app_settings_get,
            settings::app_settings_set,
            settings::app_set_language,
            telegram::telegram_status,
            telegram::telegram_connect,
            telegram::telegram_disconnect,
            telegram::telegram_set_enabled,
            telegram::telegram_test,
            telegram::telegram_set_notify,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Termly")
        .run(|app, event| {
            // macOS: clicking the Dock icon brings back a window hidden to the tray.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } = event
            {
                background::show_main(app);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
