mod assets;
mod store;
mod window_state;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use store::{AssetRoot, DataRoot};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WebviewWindow, WebviewWindowBuilder,
};

#[tauri::command]
fn toggle_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    let next = !window.is_fullscreen().map_err(|e| e.to_string())?;
    window.set_fullscreen(next).map_err(|e| e.to_string())?;
    Ok(next)
}

#[tauri::command]
fn set_fullscreen(window: WebviewWindow, fullscreen: bool) -> Result<(), String> {
    window.set_fullscreen(fullscreen).map_err(|e| e.to_string())
}

#[tauri::command]
fn is_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    window.is_fullscreen().map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    window_state::save_now(&app);
    app.exit(0);
}

fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "Show Bharat Rail Simulator", true, None::<&str>)?;
    let fullscreen_item = MenuItem::with_id(app, "fullscreen", "Toggle Fullscreen (F11)", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&show_item, &fullscreen_item, &separator, &quit_item])?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("Bharat Rail Simulator")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => focus_main_window(app),
            "fullscreen" => {
                if let Some(window) = app.get_webview_window("main") {
                    if let Ok(current) = window.is_fullscreen() {
                        let _ = window.set_fullscreen(!current);
                    }
                }
            }
            "quit" => {
                window_state::save_now(app);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                focus_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // brs://<path> (WebView2: http://brs.localhost/<path>) serves <resource_dir>/assets/.
        .register_asynchronous_uri_scheme_protocol("brs", |ctx, request, responder| {
            let root: Option<PathBuf> = ctx
                .app_handle()
                .try_state::<AssetRoot>()
                .and_then(|state| state.0.clone());
            // File IO happens off the UI thread on the bounded blocking pool.
            tauri::async_runtime::spawn_blocking(move || {
                let response = assets::serve(root.as_deref(), &request);
                responder.respond(response);
            });
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let (root, fallback) = store::resolve_root(&handle);
            let store_dir = root.join("store");
            let webview_dir = root.join("webview");
            app.manage(DataRoot {
                root,
                fallback,
                write_lock: Arc::new(Mutex::new(())),
            });
            let assets_dir = handle
                .path()
                .resource_dir()
                .ok()
                .and_then(|dir| std::fs::canonicalize(dir.join("assets")).ok());
            app.manage(AssetRoot(assets_dir));

            setup_tray(&handle)?;

            let win_cfg = app
                .config()
                .app
                .windows
                .first()
                .ok_or("missing main window config")?;

            // Keep using the legacy WebView2 profile for one launch if it exists and localStorage
            // has not been migrated into data/store/migrated.json yet.
            let migrated = store_dir.join("migrated.json").exists();
            let legacy_profile = handle
                .path()
                .app_local_data_dir()
                .ok()
                .is_some_and(|dir| dir.join("EBWebView").exists());

            let mut builder = WebviewWindowBuilder::from_config(&handle, win_cfg)?.visible(false);
            if migrated || !legacy_profile {
                let _ = std::fs::create_dir_all(&webview_dir);
                builder = builder.data_directory(webview_dir);
            }

            let win = builder.build()?;
            window_state::init(&handle);
            win.show()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            toggle_fullscreen,
            set_fullscreen,
            is_fullscreen,
            quit_app,
            store::store_load_all,
            store::store_put,
            store::runs_append,
            store::write_log,
            store::save_png,
            store::data_info,
            store::cache_read,
            store::cache_write
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
