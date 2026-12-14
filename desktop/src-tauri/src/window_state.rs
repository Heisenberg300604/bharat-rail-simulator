//! Window position and size, kept in `data/store/window.json` (replaces tauri-plugin-window-state).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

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

fn save(win: &WebviewWindow, path: &Path, lock: &Mutex<()>) {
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
    let Ok(_guard) = lock.lock() else {
        return;
    };
    let _ = atomic_write(path, &json);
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
    let (path, lock): (PathBuf, Arc<Mutex<()>>) = match app.try_state::<DataRoot>() {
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

    let generation = Arc::new(AtomicU64::new(0));
    let handle = win.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            // Debounce: each move/resize bumps the counter; only the last one saves.
            let mine = generation.fetch_add(1, Ordering::SeqCst) + 1;
            let (w, g, p, l) = (
                handle.clone(),
                generation.clone(),
                path.clone(),
                lock.clone(),
            );
            thread::spawn(move || {
                thread::sleep(SAVE_DEBOUNCE);
                if g.load(Ordering::SeqCst) == mine {
                    save(&w, &p, &l);
                }
            });
        }
        WindowEvent::CloseRequested { .. } => save(&handle, &path, &lock),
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
