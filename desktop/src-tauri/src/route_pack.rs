//! Pre-generated `BRSP` v1 `.bin` route-pack reader with cached file handles,
//! TOC indexing, and pure-Rust IEEE CRC32 integrity verification (zero new crates).
//!
//! Layout (little-endian):
//!   Header (64 B): magic "BRSP", version u16 (1), flags u16, routeHash u64,
//!                  lengthM f32, reserved u32, tocOffset u64, tocBytes u32,
//!                  chunkCount u32, reserved (24 B)
//!   TOC entry (40 B): kind u8, entryFlags u8, reserved u16, cellIndex i32,
//!                     s0 f32, s1 f32, offset u64, rawBytes u32,
//!                     packedBytes u32, crc32 u32, reserved2 u32

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::http::{Method, Response, StatusCode};
use tauri::State;

use crate::store::AssetRoot;

pub const BRSP_MAGIC: &[u8; 4] = b"BRSP";
pub const BRSP_VERSION: u16 = 1;
pub const BRSP_VERSION_V2: u16 = 2;
pub const HEADER_BYTES: usize = 64;
pub const TOC_ENTRY_BYTES: usize = 40;
pub const PACK_FLAG_DEFLATE_RAW: u16 = 1;
pub const PACK_FLAG_GPU_READY: u16 = 2;
pub const PACK_FLAG_FRACTAL_LUT: u16 = 4;
pub const ENTRY_FLAG_DEFLATE_RAW: u8 = 1;
pub const ENTRY_FLAG_QUANTIZED: u8 = 2;
pub const ENTRY_FLAG_INSTANCED_TRANSFORMS: u8 = 4;
const MAX_OPEN_PACKS: usize = 8;
const MAX_CHUNK_BYTES: u32 = 32 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
pub struct TocEntry {
    pub kind: u8,
    pub flags: u8,
    pub cell_index: i32,
    pub s0: f32,
    pub s1: f32,
    pub offset: u64,
    pub raw_bytes: u32,
    pub packed_bytes: u32,
    pub crc32: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct PackHeader {
    pub version: u16,
    pub flags: u16,
    pub route_hash: String,
    pub length_m: f32,
    pub toc_offset: u64,
    pub toc_bytes: u32,
    pub chunk_count: u32,
}

struct CachedPack {
    file: File,
    header: PackHeader,
    index: HashMap<(u8, i32), TocEntry>,
    entries: Vec<TocEntry>,
    last_use: u64,
}

/// Managed cache of open `.bin` route packs.
pub struct RoutePackCache {
    inner: Mutex<PackCacheInner>,
}

struct PackCacheInner {
    packs: HashMap<String, CachedPack>,
    tick: u64,
}

impl Default for RoutePackCache {
    fn default() -> Self {
        Self {
            inner: Mutex::new(PackCacheInner {
                packs: HashMap::new(),
                tick: 0,
            }),
        }
    }
}

const CRC32_TABLE: [u32; 256] = {
    let mut table = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut crc = i as u32;
        let mut j = 0;
        while j < 8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
            j += 1;
        }
        table[i] = crc;
        i += 1;
    }
    table
};

/// Pure-Rust IEEE 802.3 CRC32 using a compile-time lookup table (matches Node `zlib.crc32` and JS table).
pub fn crc32_ieee(bytes: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in bytes {
        let idx = ((crc ^ (b as u32)) & 0xFF) as usize;
        crc = (crc >> 8) ^ CRC32_TABLE[idx];
    }
    !crc
}

pub fn valid_route_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
}

fn read_u16(b: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([b[off], b[off + 1]])
}
fn read_u32(b: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}
fn read_i32(b: &[u8], off: usize) -> i32 {
    i32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}
fn read_u64(b: &[u8], off: usize) -> u64 {
    u64::from_le_bytes([
        b[off],
        b[off + 1],
        b[off + 2],
        b[off + 3],
        b[off + 4],
        b[off + 5],
        b[off + 6],
        b[off + 7],
    ])
}
fn read_f32(b: &[u8], off: usize) -> f32 {
    f32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}

pub fn parse_header(buf: &[u8]) -> Result<PackHeader, &'static str> {
    if buf.len() < HEADER_BYTES {
        return Err("header too short");
    }
    if &buf[0..4] != BRSP_MAGIC {
        return Err("invalid BRSP magic");
    }
    let version = read_u16(buf, 4);
    if version != BRSP_VERSION && version != BRSP_VERSION_V2 {
        return Err("unsupported BRSP version");
    }
    let flags = read_u16(buf, 6);
    let route_hash = format!("{:016x}", read_u64(buf, 8));
    let length_m = read_f32(buf, 16);
    let toc_offset = read_u64(buf, 24);
    let toc_bytes = read_u32(buf, 32);
    let chunk_count = read_u32(buf, 36);
    if (chunk_count as usize).checked_mul(TOC_ENTRY_BYTES) != Some(toc_bytes as usize) {
        return Err("TOC byte size mismatch");
    }
    Ok(PackHeader {
        version,
        flags,
        route_hash,
        length_m,
        toc_offset,
        toc_bytes,
        chunk_count,
    })
}

pub fn parse_toc(buf: &[u8], chunk_count: u32) -> Result<Vec<TocEntry>, &'static str> {
    let expected = (chunk_count as usize)
        .checked_mul(TOC_ENTRY_BYTES)
        .ok_or("TOC overflow")?;
    if buf.len() != expected {
        return Err("TOC length mismatch");
    }
    let mut out = Vec::with_capacity(chunk_count as usize);
    for i in 0..chunk_count as usize {
        let off = i * TOC_ENTRY_BYTES;
        out.push(TocEntry {
            kind: buf[off],
            flags: buf[off + 1],
            cell_index: read_i32(buf, off + 4),
            s0: read_f32(buf, off + 8),
            s1: read_f32(buf, off + 12),
            offset: read_u64(buf, off + 16),
            raw_bytes: read_u32(buf, off + 24),
            packed_bytes: read_u32(buf, off + 28),
            crc32: read_u32(buf, off + 32),
        });
    }
    Ok(out)
}

fn open_pack(root: &Path, route_id: &str) -> Result<CachedPack, String> {
    if !valid_route_id(route_id) {
        return Err("invalid route id".into());
    }
    let path: PathBuf = root.join("routes").join(format!("{route_id}.bin"));
    let mut file = File::open(&path).map_err(|e| e.to_string())?;
    let file_len = file.metadata().map_err(|e| e.to_string())?.len();
    let mut hbuf = [0u8; HEADER_BYTES];
    file.read_exact(&mut hbuf).map_err(|e| e.to_string())?;
    let header = parse_header(&hbuf).map_err(|e| e.to_string())?;
    if header.toc_offset.saturating_add(header.toc_bytes as u64) > file_len {
        return Err("TOC extends past EOF".into());
    }
    let mut tbuf = vec![0u8; header.toc_bytes as usize];
    file.seek(SeekFrom::Start(header.toc_offset))
        .map_err(|e| e.to_string())?;
    file.read_exact(&mut tbuf).map_err(|e| e.to_string())?;
    let entries = parse_toc(&tbuf, header.chunk_count).map_err(|e| e.to_string())?;
    let mut index = HashMap::with_capacity(entries.len());
    for entry in &entries {
        if entry.packed_bytes > MAX_CHUNK_BYTES
            || entry.offset.saturating_add(entry.packed_bytes as u64) > file_len
        {
            return Err("chunk bounds exceed file".into());
        }
        index.insert((entry.kind, entry.cell_index), entry.clone());
    }
    Ok(CachedPack {
        file,
        header,
        index,
        entries,
        last_use: 0,
    })
}

fn with_pack<T>(
    cache: &RoutePackCache,
    root: &Path,
    route_id: &str,
    f: impl FnOnce(&mut CachedPack) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = cache.inner.lock().map_err(|_| "pack cache poisoned".to_string())?;
    guard.tick = guard.tick.wrapping_add(1);
    let tick = guard.tick;
    if !guard.packs.contains_key(route_id) {
        if guard.packs.len() >= MAX_OPEN_PACKS {
            if let Some(evict) = guard
                .packs
                .iter()
                .min_by_key(|(_, p)| p.last_use)
                .map(|(k, _)| k.clone())
            {
                guard.packs.remove(&evict);
            }
        }
        let pack = open_pack(root, route_id)?;
        guard.packs.insert(route_id.to_string(), pack);
    }
    let pack = guard.packs.get_mut(route_id).ok_or("pack missing")?;
    pack.last_use = tick;
    f(pack)
}

#[derive(Debug)]
pub enum ChunkErr {
    BadRequest,
    NotFound,
    Corrupt,
}

pub fn read_chunk(
    cache: &RoutePackCache,
    root: &Path,
    route_id: &str,
    kind: u8,
    cell_index: i32,
) -> Result<(TocEntry, Vec<u8>), ChunkErr> {
    if !valid_route_id(route_id) {
        return Err(ChunkErr::BadRequest);
    }
    with_pack(cache, root, route_id, |pack| {
        let entry = pack
            .index
            .get(&(kind, cell_index))
            .cloned()
            .ok_or_else(|| "NOT_FOUND".to_string())?;
        let mut buf = vec![0u8; entry.packed_bytes as usize];
        pack.file
            .seek(SeekFrom::Start(entry.offset))
            .and_then(|_| pack.file.read_exact(&mut buf))
            .map_err(|e| format!("IO:{e}"))?;
        let got_crc = crc32_ieee(&buf);
        if got_crc != entry.crc32 {
            return Err("CORRUPT".to_string());
        }
        Ok((entry, buf))
    })
    .map_err(|e| {
        if e == "NOT_FOUND" || e.contains("cannot find") || e.contains("No such file") {
            ChunkErr::NotFound
        } else if e == "CORRUPT" {
            ChunkErr::Corrupt
        } else {
            ChunkErr::NotFound
        }
    })
}

/// Match `/routes/<routeId>/<kind>/<cellIndex>` on the `brs://` scheme.
pub fn parse_chunk_path(raw: &str) -> Option<(String, u8, i32)> {
    let rel = raw.strip_prefix("/routes/")?;
    let mut parts = rel.split('/');
    let route_id = parts.next()?;
    let kind_s = parts.next()?;
    let cell_s = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    if !valid_route_id(route_id) {
        return None;
    }
    let kind = kind_s.parse::<u8>().ok()?;
    let cell_index = cell_s.parse::<i32>().ok()?;
    Some((route_id.to_string(), kind, cell_index))
}

fn cors_builder(status: StatusCode) -> tauri::http::response::Builder {
    let builder = Response::builder()
        .status(status)
        .header("Access-Control-Allow-Origin", "*")
        .header(
            "Access-Control-Expose-Headers",
            "Content-Length, Content-Range, Accept-Ranges, X-BRS-Flags, X-BRS-Raw-Bytes",
        );
    if status == StatusCode::OK || status == StatusCode::PARTIAL_CONTENT {
        builder.header("Cache-Control", "public, max-age=31536000, immutable")
    } else {
        builder
    }
}

pub fn serve_chunk(
    cache: &RoutePackCache,
    root: Option<&Path>,
    method: &Method,
    path: &str,
) -> Option<Response<Vec<u8>>> {
    let (route_id, kind, cell_index) = parse_chunk_path(path)?;
    if method == Method::OPTIONS {
        return Some(
            cors_builder(StatusCode::NO_CONTENT)
                .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
                .body(Vec::new())
                .unwrap_or_default(),
        );
    }
    let Some(root) = root else {
        return Some(
            cors_builder(StatusCode::NOT_FOUND)
                .body(b"asset root unavailable".to_vec())
                .unwrap_or_default(),
        );
    };
    match read_chunk(cache, root, &route_id, kind, cell_index) {
        Ok((entry, bytes)) => {
            let body = if method == Method::HEAD { Vec::new() } else { bytes };
            Some(
                cors_builder(StatusCode::OK)
                    .header("Content-Type", "application/octet-stream")
                    .header("Content-Length", entry.packed_bytes.to_string())
                    .header("X-BRS-Flags", entry.flags.to_string())
                    .header("X-BRS-Raw-Bytes", entry.raw_bytes.to_string())
                    .body(body)
                    .unwrap_or_default(),
            )
        }
        Err(ChunkErr::BadRequest) => Some(
            cors_builder(StatusCode::BAD_REQUEST)
                .body(b"bad route chunk path".to_vec())
                .unwrap_or_default(),
        ),
        Err(ChunkErr::NotFound) => Some(
            cors_builder(StatusCode::NOT_FOUND)
                .body(b"route chunk not found".to_vec())
                .unwrap_or_default(),
        ),
        Err(ChunkErr::Corrupt) => Some(
            cors_builder(StatusCode::INTERNAL_SERVER_ERROR)
                .body(b"route chunk crc mismatch".to_vec())
                .unwrap_or_default(),
        ),
    }
}

/// Non-blocking startup self-check verifying `routes/manifest.json` and header magic.
pub fn verify_manifest_on_boot(root: &Path) -> Result<usize, String> {
    let manifest_path = root.join("routes").join("manifest.json");
    if !manifest_path.exists() {
        return Ok(0);
    }
    let text = std::fs::read_to_string(&manifest_path).map_err(|e| e.to_string())?;
    let val: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let routes = val
        .get("routes")
        .and_then(|v| v.as_object())
        .ok_or("manifest missing routes object")?;
    let mut ok = 0usize;
    for id in routes.keys() {
        if !valid_route_id(id) {
            continue;
        }
        let bin = root.join("routes").join(format!("{id}.bin"));
        if let Ok(mut f) = File::open(&bin) {
            let mut hdr = [0u8; HEADER_BYTES];
            if f.read_exact(&mut hdr).is_ok() && parse_header(&hdr).is_ok() {
                ok += 1;
            }
        }
    }
    Ok(ok)
}

#[derive(Serialize)]
pub struct PackTocResponse {
    pub header: PackHeader,
    pub entries: Vec<TocEntry>,
}

#[tauri::command]
pub async fn route_pack_toc(
    assets: State<'_, AssetRoot>,
    cache: State<'_, RoutePackCache>,
    route_id: String,
) -> Result<Option<PackTocResponse>, String> {
    let Some(root) = assets.0.clone() else {
        return Ok(None);
    };
    if !valid_route_id(&route_id) {
        return Err("invalid route id".into());
    }
    let res = with_pack(&cache, &root, &route_id, |pack| {
        Ok(PackTocResponse {
            header: pack.header.clone(),
            entries: pack.entries.clone(),
        })
    });
    match res {
        Ok(toc) => Ok(Some(toc)),
        Err(_) => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_sample_pack(payload: &[u8]) -> Vec<u8> {
        let toc_offset = HEADER_BYTES as u64;
        let data_offset = toc_offset + TOC_ENTRY_BYTES as u64;
        let mut out = vec![0u8; data_offset as usize + payload.len()];
        out[0..4].copy_from_slice(BRSP_MAGIC);
        out[4..6].copy_from_slice(&BRSP_VERSION.to_le_bytes());
        out[6..8].copy_from_slice(&1u16.to_le_bytes());
        out[8..16].copy_from_slice(&0x0102_0304_0506_0708u64.to_le_bytes());
        out[16..20].copy_from_slice(&12345.0f32.to_le_bytes());
        out[24..32].copy_from_slice(&toc_offset.to_le_bytes());
        out[32..36].copy_from_slice(&(TOC_ENTRY_BYTES as u32).to_le_bytes());
        out[36..40].copy_from_slice(&1u32.to_le_bytes());
        // TOC entry
        let t = HEADER_BYTES;
        out[t] = 1; // TERRAIN_REGION
        out[t + 1] = 0; // uncompressed
        out[t + 4..t + 8].copy_from_slice(&(-1i32).to_le_bytes());
        out[t + 8..t + 12].copy_from_slice(&0.0f32.to_le_bytes());
        out[t + 12..t + 16].copy_from_slice(&480.0f32.to_le_bytes());
        out[t + 16..t + 24].copy_from_slice(&data_offset.to_le_bytes());
        out[t + 24..t + 28].copy_from_slice(&(payload.len() as u32).to_le_bytes());
        out[t + 28..t + 32].copy_from_slice(&(payload.len() as u32).to_le_bytes());
        out[t + 32..t + 36].copy_from_slice(&crc32_ieee(payload).to_le_bytes());
        out[data_offset as usize..].copy_from_slice(payload);
        out
    }

    #[test]
    fn crc32_matches_known_vector() {
        assert_eq!(crc32_ieee(b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn parse_chunk_path_validates_segments() {
        assert_eq!(
            parse_chunk_path("/routes/ndls-gzb/1/0"),
            Some(("ndls-gzb".to_string(), 1, 0))
        );
        assert_eq!(
            parse_chunk_path("/routes/net-ndls-cnb/4/-1"),
            Some(("net-ndls-cnb".to_string(), 4, -1))
        );
        assert_eq!(parse_chunk_path("/routes/ndls-gzb.bin"), None);
        assert_eq!(parse_chunk_path("/routes/../evil/1/0"), None);
    }

    #[test]
    fn reads_and_verifies_brsp_chunk_and_detects_corruption() {
        let base = std::env::temp_dir().join(format!("brs_pack_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("routes")).unwrap();
        let pack_path = base.join("routes").join("test-route.bin");
        let payload = b"hello-brsp-chunk";
        let mut bytes = build_sample_pack(payload);
        std::fs::write(&pack_path, &bytes).unwrap();

        let cache = RoutePackCache::default();
        let (entry, got) = read_chunk(&cache, &base, "test-route", 1, -1).unwrap();
        assert_eq!(got, payload);
        assert_eq!(entry.raw_bytes, payload.len() as u32);

        // Corrupt last payload byte and verify CRC catches it with a fresh cache.
        *bytes.last_mut().unwrap() ^= 0xFF;
        std::fs::write(&pack_path, &bytes).unwrap();
        let fresh = RoutePackCache::default();
        assert!(matches!(
            read_chunk(&fresh, &base, "test-route", 1, -1),
            Err(ChunkErr::Corrupt)
        ));

        let _ = std::fs::remove_dir_all(&base);
    }
}
