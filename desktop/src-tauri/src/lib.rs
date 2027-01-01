mod assets;
pub mod physics;
mod route_pack;
mod store;
mod sysinfo_probe;
pub mod terrain;
mod updater;
mod window_state;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use route_pack::RoutePackCache;
use store::{AssetRoot, DataRoot};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WebviewWindow, WebviewWindowBuilder,
};
use updater::UpdateControl;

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
async fn bake_chunk_grass_heatmap(
    origin: terrain::grass_heatmap::Vec2,
    size_m: f32,
    res: usize,
    tracks: Vec<terrain::grass_heatmap::TrackSegment>,
    dry_bias: f32,
) -> Result<tauri::ipc::Response, String> {
    let clamped_res = res.clamp(16, 1024);
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        terrain::grass_heatmap::bake_chunk_grass_heatmap(origin, size_m, clamped_res, &tracks, dry_bias)
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only http/https URLs are allowed".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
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
        .manage(RoutePackCache::default())
        .manage(UpdateControl::default())
        // brs://<path> (WebView2: http://brs.localhost/<path>) serves <resource_dir>/game_data/.
        // Route pack chunks at /routes/<routeId>/<kind>/<cellIndex> go through RoutePackCache with CRC32 validation.
        .register_asynchronous_uri_scheme_protocol("brs", |ctx, request, responder| {
            let app_handle = ctx.app_handle().clone();
            let root: Option<PathBuf> = app_handle
                .try_state::<AssetRoot>()
                .and_then(|state| state.0.clone());
            // File IO happens off the UI thread on the bounded blocking pool.
            tauri::async_runtime::spawn_blocking(move || {
                let path = request.uri().path();
                if let Some(cache) = app_handle.try_state::<RoutePackCache>() {
                    if let Some(resp) = route_pack::serve_chunk(&cache, root.as_deref(), request.method(), path) {
                        responder.respond(resp);
                        return;
                    }
                }
                let response = assets::serve(root.as_deref(), &request);
                responder.respond(response);
            });
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let (root, fallback) = store::resolve_root(&handle);
            let store_dir = root.join("store");
            let webview_dir = root.join("webview");
            let data_root_for_cleanup = root.clone();
            app.manage(DataRoot {
                root,
                fallback,
                write_lock: Arc::new(Mutex::new(())),
            });

            // Installed Game Data lives in <install_dir>/game_data/ (separate from data/ and updates/).
            let assets_dir = handle
                .path()
                .resource_dir()
                .ok()
                .and_then(|dir| std::fs::canonicalize(dir.join("game_data")).ok());
            if let Some(ref game_data_dir) = assets_dir {
                let check_dir = game_data_dir.clone();
                std::thread::spawn(move || {
                    let _ = route_pack::verify_manifest_on_boot(&check_dir);
                });
            }
            app.manage(AssetRoot(assets_dir));

            // Remove any leftover update installer staged inside <install_dir>/updates/ after relaunch.
            let install_dir = std::env::current_exe()
                .ok()
                .and_then(|exe| exe.parent().map(|d| d.to_path_buf()));
            updater::cleanup_updates_dir_async(install_dir, data_root_for_cleanup);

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
            open_external_url,
            bake_chunk_grass_heatmap,
            store::store_load_all,
            store::store_put,
            store::runs_append,
            store::write_log,
            store::save_png,
            store::data_info,
            store::cache_read,
            store::cache_write,
            route_pack::route_pack_toc,
            sysinfo_probe::system_info,
            updater::update_check,
            updater::update_cancel,
            updater::update_cleanup,
            updater::update_stage_install
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
