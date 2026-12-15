//! Local data under `<install_dir>/data/` (or the app-local-data fallback):
//! JSON store files, the run log, the error log and saved screenshots.

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::de::IgnoredAny;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

const LOG_ROTATE_BYTES: u64 = 1024 * 1024;
const LOG_LINE_MAX_CHARS: usize = 4096;
const PNG_MAX_BYTES: usize = 64 * 1024 * 1024;

/// Managed state: where the data lives. `write_lock` serialises every write.
pub struct DataRoot {
    pub root: PathBuf,
    pub fallback: bool,
    pub write_lock: Arc<Mutex<()>>,
}

impl DataRoot {
    pub fn store_dir(&self) -> PathBuf {
        self.root.join("store")
    }
    fn screenshots_dir(&self) -> PathBuf {
        self.root.join("screenshots")
    }
    fn logs_dir(&self) -> PathBuf {
        self.root.join("logs")
    }
    pub fn cache_dir(&self) -> PathBuf {
        self.root.join("cache")
    }
}

/// Managed state: the folder holding the bundled `assets/` (None if unknown).
pub struct AssetRoot(pub Option<PathBuf>);

#[derive(Serialize)]
pub struct DataInfo {
    root: String,
    fallback: bool,
}

/// Creates the data folders and proves they are writable.
fn can_write(dir: &Path) -> bool {
    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    for sub in ["store", "screenshots", "logs", "cache"] {
        if fs::create_dir_all(dir.join(sub)).is_err() {
            return false;
        }
    }
    let probe = dir.join(".write-test");
    let ok = fs::write(&probe, b"ok").is_ok();
    let _ = fs::remove_file(&probe);
    ok
}

/// Install folder first (`<install_dir>/data`), app-local-data if that is not writable.
pub fn resolve_root(app: &AppHandle) -> (PathBuf, bool) {
    let primary = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join("data")));
    if let Some(dir) = primary {
        if can_write(&dir) {
            return (dir, false);
        }
    }
    let fallback = app
        .path()
        .app_local_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("bharat-rail-simulator"));
    let _ = can_write(&fallback);
    (fallback, true)
}

/// Store keys are file stems: lower-case letters, digits and '-' only.
/// `"window"` is reserved for `window_state` (`data/store/window.json`).
pub fn valid_key(key: &str) -> bool {
    !key.is_empty()
        && key != "window"
        && key.len() <= 64
        && key
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Write `bytes` to `path` atomically: `<path>.tmp`, flush, then rename over the old file.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut tmp_name = path.as_os_str().to_owned();
    tmp_name.push(".tmp");
    let tmp = PathBuf::from(tmp_name);
    {
        let mut file = File::create(&tmp)?;
        file.write_all(bytes)?;
        file.flush()?;
    }
    for attempt in 0..5 {
        match fs::rename(&tmp, path) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == io::ErrorKind::PermissionDenied && attempt < 4 => {
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

fn lock_err() -> String {
    "data lock is poisoned".to_string()
}

#[tauri::command]
pub async fn store_load_all(data: State<'_, DataRoot>) -> Result<HashMap<String, String>, String> {
    let dir = data.store_dir();
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = HashMap::new();
        let entries = match fs::read_dir(dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(out),
            Err(e) => return Err(e.to_string()),
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let Some(key) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if !valid_key(key) {
                continue;
            }
            // A file that cannot be read as text is skipped rather than failing the whole load.
            if let Ok(text) = fs::read_to_string(&path) {
                out.insert(key.to_string(), text);
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn store_put(data: State<'_, DataRoot>, key: String, json: String) -> Result<(), String> {
    if !valid_key(&key) {
        return Err("invalid store key".into());
    }
    serde_json::from_str::<IgnoredAny>(&json).map_err(|e| format!("invalid JSON: {e}"))?;
    let lock = data.write_lock.clone();
    let path = data.store_dir().join(format!("{key}.json"));
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|_| lock_err())?;
        atomic_write(&path, json.as_bytes()).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn runs_append(data: State<'_, DataRoot>, json: String) -> Result<(), String> {
    if json.contains('\n') || json.contains('\r') {
        return Err("run record must be one line".into());
    }
    serde_json::from_str::<IgnoredAny>(&json).map_err(|e| format!("invalid JSON: {e}"))?;
    let lock = data.write_lock.clone();
    let path = data.store_dir().join("runs.jsonl");
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|_| lock_err())?;
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .map_err(|e| e.to_string())?;
        file.write_all(format!("{json}\n").as_bytes())
            .map_err(|e| e.to_string())?;
        file.sync_data().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_log(data: State<'_, DataRoot>, line: String) -> Result<(), String> {
    // One physical line per entry: control characters become spaces, long lines are cut.
    let clean: String = line
        .chars()
        .take(LOG_LINE_MAX_CHARS)
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let lock = data.write_lock.clone();
    let dir = data.logs_dir();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|_| lock_err())?;
        let log = dir.join("brs.log");
        let size = fs::metadata(&log).map(|m| m.len()).unwrap_or(0);
        if size + clean.len() as u64 + 1 > LOG_ROTATE_BYTES {
            let _ = fs::rename(&log, dir.join("brs.log.1"));
        }
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log)
            .map_err(|e| e.to_string())?;
        file.write_all(format!("{clean}\n").as_bytes())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Pure: a safe file stem from a user-supplied name.
pub fn sanitize_name(name: &str) -> String {
    let trimmed = match name.len().checked_sub(4) {
        Some(cut) if name.get(cut..).map(|e| e.eq_ignore_ascii_case(".png")).unwrap_or(false) => {
            &name[..cut]
        }
        _ => name,
    };
    let stem: String = trimmed
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(80)
        .collect();
    if stem.trim_matches('_').is_empty() {
        "screenshot".to_string()
    } else {
        stem
    }
}

#[tauri::command]
pub async fn save_png(
    data: State<'_, DataRoot>,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    const SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw PNG body".into());
    };
    if bytes.len() < 8 || bytes[..8] != SIGNATURE || bytes.len() > PNG_MAX_BYTES {
        return Err("not a PNG file".into());
    }
    let bytes = bytes.to_vec();
    let name = request
        .headers()
        .get("x-brs-name")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("screenshot")
        .to_string();
    let lock = data.write_lock.clone();
    let dir = data.screenshots_dir();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|_| lock_err())?;
        let stem = sanitize_name(&name);

        // create_new never overwrites: try the plain name, then "-2", "-3", ...
        for n in 1..=999u32 {
            let file_name = if n == 1 {
                format!("{stem}.png")
            } else {
                format!("{stem}-{n}.png")
            };
            let path = dir.join(file_name);
            match OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(mut file) => {
                    file.write_all(&bytes).map_err(|e| e.to_string())?;
                    file.sync_all().map_err(|e| e.to_string())?;
                    return Ok(path.to_string_lossy().into_owned());
                }
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e.to_string()),
            }
        }
        Err("too many screenshots with this name".into())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn data_info(data: State<'_, DataRoot>) -> DataInfo {
    DataInfo {
        root: data.root.to_string_lossy().into_owned(),
        fallback: data.fallback,
    }
}

fn sanitize_cache_segment(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len().min(96));
    for ch in raw.chars().take(96) {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch);
        } else {
            out.push('_');
        }
    }
    if out.is_empty() {
        "default".to_string()
    } else {
        out
    }
}

#[tauri::command]
pub async fn cache_read(
    data: State<'_, DataRoot>,
    route_key: String,
    cell_key: String,
) -> Result<Option<Vec<u8>>, String> {
    let dir = data.cache_dir().join(sanitize_cache_segment(&route_key));
    let path = dir.join(format!("{}.bin", sanitize_cache_segment(&cell_key)));
    tauri::async_runtime::spawn_blocking(move || match fs::read(&path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cache_write(
    data: State<'_, DataRoot>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let route_key = request
        .headers()
        .get("x-brs-route")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("default");
    let cell_key = request
        .headers()
        .get("x-brs-cell")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("cell");
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(b) => b.clone(),
        _ => return Err("expected raw binary cache body".into()),
    };
    if bytes.is_empty() || bytes.len() > 16 * 1024 * 1024 {
        return Err("cache payload size out of bounds".into());
    }
    let dir = data.cache_dir().join(sanitize_cache_segment(route_key));
    let path = dir.join(format!("{}.bin", sanitize_cache_segment(cell_key)));
    let lock = data.write_lock.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|_| lock_err())?;
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        atomic_write(&path, &bytes).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_lowercase_slugs() {
        assert!(valid_key("brs-settings"));
        assert!(!valid_key("window"));
        assert!(!valid_key(""));
        assert!(!valid_key("../x"));
        assert!(!valid_key("Brs"));
        assert!(!valid_key("a.b"));
        assert!(!valid_key("a/b"));
    }

    #[test]
    fn names_are_sanitised() {
        assert_eq!(sanitize_name("run card.PNG"), "run_card");
        assert_eq!(sanitize_name("../../evil"), "______evil");
        assert_eq!(sanitize_name("   "), "screenshot");
        assert_eq!(sanitize_name(""), "screenshot");
    }
}
