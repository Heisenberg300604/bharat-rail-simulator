//! Staged updater: downloads minisign-verified updates into `<install_dir>/updates/`
//! (fallback `<data_root>/updates/` if install directory is non-writable), launches
//! the NSIS installer with `/P /UPDATE /R`, and deletes staged files automatically:
//!   1. Immediately on download error, cancel, or signature mismatch
//!   2. On next app startup (background thread with brief retry for locked exe handles)
//!   3. On non-update uninstall (`nsis/hooks.nsh`)

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::UpdaterExt;

use crate::store::{atomic_write, DataRoot};
use crate::sysinfo_probe;

const MIN_FREE_DISK_MB: u64 = 256;

#[derive(Default)]
pub struct UpdateControl {
    cancel: Arc<AtomicBool>,
}

#[derive(Clone, Serialize)]
pub struct UpdateProgressEvent {
    pub percent: u8,
    pub downloaded: u64,
    pub total: Option<u64>,
}

#[derive(Serialize)]
pub struct UpdateCheckResult {
    pub status: &'static str,
    pub version: Option<String>,
    pub notes: Option<String>,
}

pub fn sanitize_version_stem(raw: &str) -> String {
    let clean: String = raw
        .chars()
        .take(40)
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_')
        .collect();
    if clean.is_empty() {
        "latest".to_string()
    } else {
        clean
    }
}

fn can_write_dir(dir: &Path) -> bool {
    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(".update-write-test");
    let ok = fs::write(&probe, b"ok").is_ok();
    let _ = fs::remove_file(&probe);
    ok
}

/// Resolve `<install_dir>/updates/` first, falling back to `<data_root>/updates/`.
pub fn resolve_updates_dir(install_dir: Option<&Path>, data_root: &Path) -> PathBuf {
    if let Some(dir) = install_dir {
        let primary = dir.join("updates");
        if can_write_dir(&primary) {
            return primary;
        }
    }
    let fallback = data_root.join("updates");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

/// Remove all files inside `dir` and then remove `dir` itself (with retry for Windows locks).
pub fn remove_dir_with_retry(dir: &Path, attempts: u32, delay: Duration) -> bool {
    if !dir.exists() {
        return true;
    }
    for attempt in 0..attempts {
        match fs::remove_dir_all(dir) {
            Ok(()) => return true,
            Err(_) if attempt + 1 < attempts => {
                std::thread::sleep(delay);
            }
            Err(_) => return false,
        }
    }
    !dir.exists()
}

/// Spawn background cleanup of both `<install_dir>/updates/` and `<data_root>/updates/`.
pub fn cleanup_updates_dir_async(install_dir: Option<PathBuf>, data_root: PathBuf) {
    std::thread::spawn(move || {
        if let Some(dir) = install_dir {
            let primary = dir.join("updates");
            if primary.exists() {
                let _ = remove_dir_with_retry(&primary, 8, Duration::from_millis(500));
            }
        }
        let fallback = data_root.join("updates");
        if fallback.exists() {
            let _ = remove_dir_with_retry(&fallback, 8, Duration::from_millis(500));
        }
    });
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<UpdateCheckResult, String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await.map_err(|e| e.to_string())? {
        None => Ok(UpdateCheckResult {
            status: "uptodate",
            version: None,
            notes: None,
        }),
        Some(update) => Ok(UpdateCheckResult {
            status: "available",
            version: Some(update.version.clone()),
            notes: update.body.clone(),
        }),
    }
}

#[tauri::command]
pub fn update_cancel(ctrl: State<'_, UpdateControl>) {
    ctrl.cancel.store(true, Ordering::Relaxed);
}

#[tauri::command]
pub fn update_cleanup(data: State<'_, DataRoot>) {
    let install_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    cleanup_updates_dir_async(install_dir, data.root.clone());
}

#[tauri::command]
pub async fn update_stage_install(
    app: AppHandle,
    data: State<'_, DataRoot>,
    ctrl: State<'_, UpdateControl>,
) -> Result<bool, String> {
    ctrl.cancel.store(false, Ordering::Relaxed);

    let install_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let sys = sysinfo_probe::probe_system(install_dir.as_deref(), &data.root);
    if let Some(free_mb) = sys.install_free_disk_mb.or(sys.data_free_disk_mb) {
        if free_mb < MIN_FREE_DISK_MB {
            return Err(format!(
                "Insufficient disk space for update ({free_mb} MB free; need {MIN_FREE_DISK_MB} MB)"
            ));
        }
    }

    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(false);
    };

    let updates_dir = resolve_updates_dir(install_dir.as_deref(), &data.root);
    let version_stem = sanitize_version_stem(&update.version);
    let installer_path = updates_dir.join(format!("update-{version_stem}.exe"));
    let cancel_flag = ctrl.cancel.clone();
    let app_for_emit = app.clone();
    let mut downloaded: u64 = 0;

    // `update.download(...)` verifies the minisign signature against `pubkey` in tauri.conf.json.
    let download_res = update
        .download(
            move |chunk_len, content_len| {
                downloaded = downloaded.saturating_add(chunk_len as u64);
                let percent = content_len
                    .filter(|&t| t > 0)
                    .map(|t| ((downloaded.saturating_mul(100)) / t).min(100) as u8)
                    .unwrap_or(0);
                let _ = app_for_emit.emit(
                    "brs-update-progress",
                    UpdateProgressEvent {
                        percent,
                        downloaded,
                        total: content_len,
                    },
                );
            },
            || {},
        )
        .await;

    let bytes = match download_res {
        Ok(b) if !cancel_flag.load(Ordering::Relaxed) => b,
        Ok(_) => {
            let _ = remove_dir_with_retry(&updates_dir, 3, Duration::from_millis(50));
            return Err("Update cancelled".into());
        }
        Err(e) => {
            let _ = remove_dir_with_retry(&updates_dir, 3, Duration::from_millis(50));
            return Err(format!("Update download failed: {e}"));
        }
    };

    if let Err(e) = update.verify(&bytes) {
        let _ = remove_dir_with_retry(&updates_dir, 3, Duration::from_millis(50));
        return Err(format!("Update signature verification failed: {e}"));
    }

    if let Err(e) = atomic_write(&installer_path, &bytes) {
        let _ = remove_dir_with_retry(&updates_dir, 3, Duration::from_millis(50));
        return Err(format!("Failed to stage update installer: {e}"));
    }

    let _ = app.emit(
        "brs-update-progress",
        UpdateProgressEvent {
            percent: 100,
            downloaded: bytes.len() as u64,
            total: Some(bytes.len() as u64),
        },
    );

    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new(&installer_path);
        cmd.arg("/P").arg("/UPDATE").arg("/R");
        if let Err(e) = cmd.spawn() {
            let _ = remove_dir_with_retry(&updates_dir, 3, Duration::from_millis(50));
            return Err(format!("Failed to launch update installer: {e}"));
        }
        app.exit(0);
        Ok(true)
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = installer_path;
        Err("Staged NSIS installer launch is Windows-only".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_version_strings() {
        assert_eq!(sanitize_version_stem("0.3.1"), "0.3.1");
        assert_eq!(sanitize_version_stem("../evil/1.0"), "..evil1.0");
        assert_eq!(sanitize_version_stem("///"), "latest");
    }

    #[test]
    fn resolve_and_cleanup_updates_dir() {
        let base = std::env::temp_dir().join(format!("brs_updater_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let install_dir = base.join("install");
        let data_dir = base.join("data");
        fs::create_dir_all(&install_dir).unwrap();
        fs::create_dir_all(&data_dir).unwrap();

        let resolved = resolve_updates_dir(Some(&install_dir), &data_dir);
        assert_eq!(resolved, install_dir.join("updates"));
        let fake = resolved.join("update-0.4.0.exe");
        fs::write(&fake, b"installer-bytes").unwrap();
        assert!(fake.exists());

        assert!(remove_dir_with_retry(&resolved, 3, Duration::from_millis(10)));
        assert!(!resolved.exists());

        let _ = fs::remove_dir_all(&base);
    }
}
