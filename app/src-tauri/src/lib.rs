mod hosts;
mod mcp;
mod secrets;
mod sessions;
mod wsl;

use std::sync::Arc;

use tauri::Manager;
use termly_core::HostStore;
use termly_core::ssh::KnownHosts;

/// `Termly mcp` runs the stdio bridge for MCP clients instead of the app.
pub fn run_mcp_bridge() -> i32 {
    mcp::run_bridge()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        // First, so a second launch only brings the running window forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    builder
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let home = app.path().home_dir().ok();
            let known_hosts = Arc::new(KnownHosts {
                user_file: home.as_ref().map(|h| h.join(".ssh").join("known_hosts")),
                termly_file: data.join("known_hosts"),
            });
            app.manage(sessions::Sessions::default());
            app.manage(hosts::AppState {
                hosts: HostStore::open(data.join("hosts.json"))?,
                secrets: secrets::store(&data),
                home,
                known_hosts,
                keys_dir: data.join("keys"),
            });
            app.manage(mcp::McpState::new(app.handle(), &data)?);
            mcp::McpState::spawn_background(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            hosts::hosts_list,
            hosts::host_save,
            hosts::host_delete,
            hosts::hosts_move,
            hosts::ssh_config_import,
            hosts::host_test,
            hosts::key_import,
            sessions::session_open,
            sessions::session_write,
            sessions::session_resize,
            sessions::session_close,
            mcp::mcp_status,
            mcp::mcp_set_enabled,
            mcp::mcp_kill,
            mcp::mcp_agent_add,
            mcp::mcp_agent_update,
            mcp::mcp_agent_rotate,
            mcp::mcp_agent_remove,
            mcp::mcp_rules_set,
            mcp::mcp_approval_respond,
            mcp::mcp_activity,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Termly");
}
