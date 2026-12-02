mod hosts;
mod secrets;
mod sessions;
mod wsl;

use std::sync::Arc;

use tauri::Manager;
use termly_core::HostStore;
use termly_core::ssh::KnownHosts;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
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
                secrets: Box::new(secrets::KeychainSecrets),
                home,
                known_hosts,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            hosts::hosts_list,
            hosts::host_save,
            hosts::host_delete,
            hosts::ssh_config_import,
            hosts::host_test,
            sessions::session_open,
            sessions::session_write,
            sessions::session_resize,
            sessions::session_close,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Termly");
}
