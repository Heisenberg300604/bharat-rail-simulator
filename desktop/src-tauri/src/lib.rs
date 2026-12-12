mod assets;
mod store;
mod window_state;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use store::{AssetRoot, DataRoot};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WebviewWindow,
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
            "quit" => app.exit(0),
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        // brs://<path> (WebView2: http://brs.localhost/<path>) serves <resource_dir>/assets/.
        .register_asynchronous_uri_scheme_protocol("brs", |ctx, request, responder| {
            let root: Option<PathBuf> = ctx
                .app_handle()
                .try_state::<AssetRoot>()
                .and_then(|state| state.0.clone());
            // File IO happens off the UI thread.
            std::thread::spawn(move || {
                let response = assets::serve(root.as_deref(), &request);
                responder.respond(response);
            });
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let (root, fallback) = store::resolve_root(&handle);
            app.manage(DataRoot {
                root,
                fallback,
                write_lock: Arc::new(Mutex::new(())),
            });
            let assets_dir = handle
                .path()
                .resource_dir()
                .ok()
                .map(|dir| dir.join("assets"));
            app.manage(AssetRoot(assets_dir));

            setup_tray(&handle)?;
            window_state::init(&handle);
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
            store::data_info
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
