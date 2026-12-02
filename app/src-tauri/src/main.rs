// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        std::process::exit(termly_app_lib::run_mcp_bridge());
    }
    termly_app_lib::run();
}
