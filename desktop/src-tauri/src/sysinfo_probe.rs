//! Zero-dependency hardware and disk-space probe (avoids WebView2's 8 GB
//! `navigator.deviceMemory` cap and lets the updater verify free space).

use std::path::Path;

use serde::Serialize;
use tauri::State;

use crate::store::DataRoot;

#[derive(Debug, Clone, Serialize)]
pub struct SystemInfo {
    pub logical_cores: u32,
    pub total_memory_mb: Option<u64>,
    pub install_free_disk_mb: Option<u64>,
    pub data_free_disk_mb: Option<u64>,
    pub os: &'static str,
}

#[cfg(target_os = "windows")]
mod os_probe {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
        fn GetDiskFreeSpaceExW(
            lp_directory_name: *const u16,
            lp_free_bytes_available: *mut u64,
            lp_total_number_of_bytes: *mut u64,
            lp_total_number_of_free_bytes: *mut u64,
        ) -> i32;
    }

    pub fn total_memory_mb() -> Option<u64> {
        let mut status = MemoryStatusEx {
            dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
            dw_memory_load: 0,
            ull_total_phys: 0,
            ull_avail_phys: 0,
            ull_total_page_file: 0,
            ull_avail_page_file: 0,
            ull_total_virtual: 0,
            ull_avail_virtual: 0,
            ull_avail_extended_virtual: 0,
        };
        let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
        if ok != 0 && status.ull_total_phys > 0 {
            Some(status.ull_total_phys / (1024 * 1024))
        } else {
            None
        }
    }

    pub fn free_disk_mb(path: &Path) -> Option<u64> {
        let wide: Vec<u16> = OsStr::new(path)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let mut avail = 0u64;
        let mut total = 0u64;
        let mut free = 0u64;
        let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut avail, &mut total, &mut free) };
        if ok != 0 {
            Some(avail / (1024 * 1024))
        } else {
            None
        }
    }
}

#[cfg(target_os = "linux")]
mod os_probe {
    use std::path::Path;

    pub fn total_memory_mb() -> Option<u64> {
        let text = std::fs::read_to_string("/proc/meminfo").ok()?;
        for line in text.lines() {
            if let Some(rest) = line.strip_prefix("MemTotal:") {
                let kb = rest.split_whitespace().next()?.parse::<u64>().ok()?;
                return Some(kb / 1024);
            }
        }
        None
    }

    pub fn free_disk_mb(_path: &Path) -> Option<u64> {
        None
    }
}

#[cfg(target_os = "macos")]
mod os_probe {
    use std::path::Path;
    use std::process::Command;

    pub fn total_memory_mb() -> Option<u64> {
        let out = Command::new("sysctl").args(["-n", "hw.memsize"]).output().ok()?;
        let bytes = String::from_utf8_lossy(&out.stdout).trim().parse::<u64>().ok()?;
        Some(bytes / (1024 * 1024))
    }

    pub fn free_disk_mb(_path: &Path) -> Option<u64> {
        None
    }
}

#[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
mod os_probe {
    use std::path::Path;
    pub fn total_memory_mb() -> Option<u64> {
        None
    }
    pub fn free_disk_mb(_path: &Path) -> Option<u64> {
        None
    }
}

pub fn probe_system(install_dir: Option<&Path>, data_dir: &Path) -> SystemInfo {
    let logical_cores = std::thread::available_parallelism()
        .map(|n| n.get() as u32)
        .unwrap_or(1);
    SystemInfo {
        logical_cores,
        total_memory_mb: os_probe::total_memory_mb(),
        install_free_disk_mb: install_dir.and_then(os_probe::free_disk_mb),
        data_free_disk_mb: os_probe::free_disk_mb(data_dir),
        os: std::env::consts::OS,
    }
}

#[tauri::command]
pub fn system_info(data: State<'_, DataRoot>) -> SystemInfo {
    let install_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    probe_system(install_dir.as_deref(), &data.root)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probes_cores_and_returns_consistent_struct() {
        let tmp = std::env::temp_dir();
        let info = probe_system(Some(&tmp), &tmp);
        assert!(info.logical_cores >= 1);
        assert!(!info.os.is_empty());
        if cfg!(target_os = "windows") {
            assert!(info.total_memory_mb.unwrap_or(0) >= 512);
            assert!(info.install_free_disk_mb.is_some());
        }
    }
}
