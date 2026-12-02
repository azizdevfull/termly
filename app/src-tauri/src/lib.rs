mod hosts;
mod secrets;

use tauri::Manager;
use termly_core::HostStore;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            app.manage(hosts::AppState {
                hosts: HostStore::open(data.join("hosts.json"))?,
                secrets: Box::new(secrets::KeychainSecrets),
                home: app.path().home_dir().ok(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            hosts::hosts_list,
            hosts::host_save,
            hosts::host_delete,
            hosts::ssh_config_import,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Termly");
}
