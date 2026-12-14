//! Window position and size, kept in `data/store/window.json` (replaces tauri-plugin-window-state).

use std::path::Path;
use std::sync::{mpsc, Mutex, TryLockError};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent,
};

use crate::store::{atomic_write, DataRoot};

const SAVE_DEBOUNCE: Duration = Duration::from_millis(500);
/// Keep this much of the title bar on screen when checking a saved position.
const GRAB_MARGIN: i64 = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WinState {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
    pub maximized: bool,
}

/// Monitor work area as (x, y, width, height), in physical pixels.
pub type Rect = (i32, i32, u32, u32);

/// Pure: a saved state is usable if its size is sane and its top-left corner
/// (with room for the title bar) lies on one of the monitors.
pub fn usable_on(state: &WinState, monitors: &[Rect]) -> bool {
    if state.w < 320 || state.h < 240 || state.w > 16384 || state.h > 16384 {
        return false;
    }
    monitors.iter().any(|&(mx, my, mw, mh)| {
        let (x, y) = (state.x as i64, state.y as i64);
        x >= mx as i64
            && y >= my as i64
            && x < mx as i64 + mw as i64 - GRAB_MARGIN
            && y < my as i64 + mh as i64 - GRAB_MARGIN
    })
}

fn read_state(path: &Path) -> Option<WinState> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

fn capture(win: &WebviewWindow, previous: Option<WinState>) -> Option<WinState> {
    if win.is_fullscreen().unwrap_or(false) {
        return None;
    }
    if win.is_minimized().unwrap_or(false) {
        return None; // a minimised window reports a parked position
    }
    if win.is_maximized().unwrap_or(false) {
        // Keep the normal-size geometry from before maximising, if we have it.
        let geo = previous.unwrap_or(WinState { x: 0, y: 0, w: 0, h: 0, maximized: true });
        return Some(WinState { maximized: true, ..geo });
    }
    let pos = win.outer_position().ok()?;
    let size = win.inner_size().ok()?;
    Some(WinState {
        x: pos.x,
        y: pos.y,
        w: size.width,
        h: size.height,
        maximized: false,
    })
}

fn save_with_timeout(
    win: &WebviewWindow,
    path: &Path,
    lock: &Mutex<()>,
    timeout: Option<Duration>,
) {
    let Some(state) = capture(win, read_state(path)) else {
        return;
    };
    // Skip a maximised save with no normal geometry yet (would store zero size).
    if state.w == 0 || state.h == 0 {
        return;
    }
    let Ok(json) = serde_json::to_vec_pretty(&state) else {
        return;
    };
    let _guard = match timeout {
        None => match lock.lock() {
            Ok(g) => g,
            Err(_) => return,
        },
        Some(limit) => {
            let deadline = Instant::now() + limit;
            loop {
                match lock.try_lock() {
                    Ok(g) => break g,
                    Err(TryLockError::WouldBlock) if Instant::now() < deadline => {
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => return,
                }
            }
        }
    };
    let _ = atomic_write(path, &json);
}

/// Persist the current window bounds immediately (used before Quit exits).
pub fn save_now(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let Some(data) = app.try_state::<DataRoot>() else {
        return;
    };
    let path = data.store_dir().join("window.json");
    save_with_timeout(&win, &path, &data.write_lock, Some(Duration::from_millis(250)));
}

fn apply(win: &WebviewWindow, state: WinState) {
    // Position first so moving onto another DPI monitor does not rescale size afterwards.
    let _ = win.set_position(PhysicalPosition::new(state.x, state.y));
    let _ = win.set_size(PhysicalSize::new(state.w, state.h));
    if state.maximized {
        let _ = win.maximize();
    }
}

/// Restore the saved geometry and start saving on move, resize and close.
pub fn init(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let (path, lock) = match app.try_state::<DataRoot>() {
        Some(data) => (data.store_dir().join("window.json"), data.write_lock.clone()),
        None => return,
    };

    if let Some(saved) = read_state(&path) {
        let monitors: Vec<Rect> = win
            .available_monitors()
            .map(|list| {
                list.iter()
                    .map(|m| (m.position().x, m.position().y, m.size().width, m.size().height))
                    .collect::<Vec<Rect>>()
            })
            .unwrap_or_default();
        if !monitors.is_empty() && usable_on(&saved, &monitors) {
            apply(&win, saved);
        }
    }

    let (tx, rx) = mpsc::channel::<()>();
    {
        let worker_win = win.clone();
        let worker_path = path.clone();
        let worker_lock = lock.clone();
        thread::spawn(move || {
            while rx.recv().is_ok() {
                loop {
                    match rx.recv_timeout(SAVE_DEBOUNCE) {
                        Ok(()) => continue,
                        Err(mpsc::RecvTimeoutError::Timeout) => break,
                        Err(mpsc::RecvTimeoutError::Disconnected) => return,
                    }
                }
                save_with_timeout(
                    &worker_win,
                    &worker_path,
                    &worker_lock,
                    Some(Duration::from_millis(500)),
                );
            }
        });
    }

    let tx = Mutex::new(tx);
    let handle = win.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            if let Ok(sender) = tx.lock() {
                let _ = sender.send(());
            }
        }
        WindowEvent::CloseRequested { .. } => {
            save_with_timeout(&handle, &path, &lock, Some(Duration::from_millis(50)));
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Rect = (0, 0, 1920, 1080);

    fn st(x: i32, y: i32, w: u32, h: u32) -> WinState {
        WinState { x, y, w, h, maximized: false }
    }

    #[test]
    fn on_screen_state_is_usable() {
        assert!(usable_on(&st(100, 100, 1280, 800), &[SCREEN]));
    }

    #[test]
    fn off_screen_state_is_rejected() {
        assert!(!usable_on(&st(5000, 100, 1280, 800), &[SCREEN]));
        assert!(!usable_on(&st(-3000, 100, 1280, 800), &[SCREEN]));
        // Title bar would be off the bottom edge.
        assert!(!usable_on(&st(100, 1070, 1280, 800), &[SCREEN]));
    }

    #[test]
    fn negative_position_on_a_left_monitor_is_fine() {
        let left: Rect = (-1920, 0, 1920, 1080);
        assert!(usable_on(&st(-1500, 50, 1280, 800), &[SCREEN, left]));
    }

    #[test]
    fn bad_sizes_are_rejected() {
        assert!(!usable_on(&st(0, 0, 0, 0), &[SCREEN]));
        assert!(!usable_on(&st(0, 0, 100, 100), &[SCREEN]));
        assert!(!usable_on(&st(0, 0, 20000, 800), &[SCREEN]));
    }
}
