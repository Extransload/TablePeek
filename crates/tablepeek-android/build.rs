// Generates the app's Tauri context (tauri.conf.json, icons) for Android, the
// only target the app is built for. The target is read at run time: the
// script itself is compiled for the host.
fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "android" {
        tauri_build::build();
    }
}
