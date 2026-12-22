//! TablePeek's Android app: the server `tablepeek serve` runs, started inside
//! the app, with its pages in the app's window instead of a browser tab.
//! Settings live in the app's own data folder. Quitting the app ends the
//! server with it.
//!
//! The page stays on the server the way a browser tab stays on its site:
//! navigating anywhere else opens the address in the system browser and
//! leaves the page as it is.
#![cfg(target_os = "android")]

use tablepeek_server::launch::{LaunchOptions, Server, DEFAULT_DEMO_ROWS};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

#[tauri::mobile_entry_point]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // An Android app has no home folder; the server keeps its
            // settings (`~/.tablepeek`) and starts its file lists in HOME, so
            // HOME is the app's data folder. Set before the server starts
            // anything that reads it.
            let home = app.path().app_data_dir()?;
            // Downloads is where exports are saved; the page then shares them
            // (MainActivity.kt).
            std::fs::create_dir_all(home.join("Downloads"))?;
            std::env::set_var("HOME", &home);
            let server = tauri::async_runtime::block_on(Server::bind(LaunchOptions {
                port: 0,
                main: None,
                demo_rows: DEFAULT_DEMO_ROWS,
                installer: None,
                window_material: None,
            }))?;
            let port = server.port();
            let url = Url::parse(&server.launch_url())?;
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(err) = server.run().await {
                    eprintln!("TablePeek 서버가 멈췄습니다: {err}");
                    handle.exit(1);
                }
            });
            let opener = app.handle().clone();
            let spawner = app.handle().clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .on_navigation(move |url| {
                    if is_app_page(url, port) || is_inline(url) {
                        return true;
                    }
                    open_outside(&opener, url);
                    false
                })
                // The app has one window: a link the page opens in a new
                // one (a release page, a download) goes to the browser.
                .on_new_window(move |url, _features| {
                    open_outside(&spawner, &url);
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("TablePeek을 시작할 수 없습니다");
}

/// A page of this run's server. The server sends `localhost` pages on to
/// `127.0.0.1` itself.
fn is_app_page(url: &Url, port: u16) -> bool {
    url.scheme() == "http"
        && matches!(url.host_str(), Some("127.0.0.1" | "localhost"))
        && url.port() == Some(port)
}

/// Navigations that stay in the page: an empty document, or data the page
/// made itself.
fn is_inline(url: &Url) -> bool {
    matches!(url.scheme(), "about" | "blob" | "data")
}

/// Web and mail addresses go to the system's handler; other schemes are
/// only refused.
fn open_outside(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        if let Err(err) = app.opener().open_url(url.as_str(), None::<&str>) {
            eprintln!("브라우저에서 열 수 없습니다: {url}: {err}");
        }
    }
}
