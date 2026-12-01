use serde::Serialize;

#[derive(Serialize)]
struct AppInfo {
    version: &'static str,
    mcp_server_name: &'static str,
}

#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        mcp_server_name: termly_mcp::SERVER_NAME,
    }
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![app_info])
        .run(tauri::generate_context!())
        .expect("failed to start Termly");
}
