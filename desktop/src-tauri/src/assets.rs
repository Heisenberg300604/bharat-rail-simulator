//! The `brs` URI scheme: serves the game's models, audio, and `.bin` route packs from
//! `<resource_dir>/game_data/`. WebView2 sees it as `http://brs.localhost/...`.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use tauri::http::{Method, Request, Response, StatusCode};

/// Pure: turn a request path (`/models/x.glb`, possibly percent-encoded) into a
/// relative path that stays inside the assets folder.
pub fn sanitize_asset_path(raw: &str) -> Result<PathBuf, &'static str> {
    let decoded = percent_decode(raw)?;
    let text = String::from_utf8(decoded).map_err(|_| "path is not UTF-8")?;
    if text.contains('\0') || text.contains('\\') || text.contains(':') {
        return Err("forbidden character");
    }
    let rel = text.strip_prefix('/').ok_or("path is not absolute")?;
    if rel.is_empty() {
        return Err("empty path");
    }
    let mut out = PathBuf::new();
    for seg in rel.split('/') {
        // Empty segments (leading, double or trailing slash), '.' and '..'
        // are all refused; a decoded '%2F' or '%2e%2e' lands here too.
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err("bad path segment");
        }
        out.push(seg);
    }
    Ok(out)
}

fn percent_decode(raw: &str) -> Result<Vec<u8>, &'static str> {
    fn hex(b: u8) -> Option<u8> {
        match b {
            b'0'..=b'9' => Some(b - b'0'),
            b'a'..=b'f' => Some(b - b'a' + 10),
            b'A'..=b'F' => Some(b - b'A' + 10),
            _ => None,
        }
    }
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hi = bytes.get(i + 1).and_then(|b| hex(*b)).ok_or("bad percent escape")?;
            let lo = bytes.get(i + 2).and_then(|b| hex(*b)).ok_or("bad percent escape")?;
            out.push(hi * 16 + lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    Ok(out)
}

#[derive(Debug, PartialEq, Eq)]
pub enum RangeSpec {
    /// No usable Range header: send the whole file with 200.
    Full,
    /// Inclusive byte range, already clamped to the file length.
    Partial { start: u64, end: u64 },
    /// Range starts past the end (or the file is empty): 416.
    Unsatisfiable,
}

/// Pure: parse a single `bytes=` range against a file of `len` bytes.
/// Unsupported or malformed headers are ignored (full response), as RFC 9110 allows.
pub fn parse_range(header: Option<&str>, len: u64) -> RangeSpec {
    let Some(header) = header else {
        return RangeSpec::Full;
    };
    let Some(spec) = header.trim().strip_prefix("bytes=") else {
        return RangeSpec::Full;
    };
    if spec.contains(',') {
        return RangeSpec::Full; // multi-range is not supported
    }
    let Some((start_s, end_s)) = spec.trim().split_once('-') else {
        return RangeSpec::Full;
    };
    let (start_s, end_s) = (start_s.trim(), end_s.trim());

    if start_s.is_empty() {
        // Suffix range: last N bytes.
        let Ok(n) = end_s.parse::<u64>() else {
            return RangeSpec::Full;
        };
        if n == 0 || len == 0 {
            return RangeSpec::Unsatisfiable;
        }
        let start = len.saturating_sub(n);
        return RangeSpec::Partial { start, end: len - 1 };
    }

    let Ok(start) = start_s.parse::<u64>() else {
        return RangeSpec::Full;
    };
    if start >= len {
        return RangeSpec::Unsatisfiable;
    }
    let end = if end_s.is_empty() {
        len - 1
    } else {
        match end_s.parse::<u64>() {
            Ok(e) if e >= start => e.min(len - 1),
            _ => return RangeSpec::Full,
        }
    };
    RangeSpec::Partial { start, end }
}

/// Pure: Content-Type by file extension.
pub fn content_type(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "glb" => "model/gltf-binary",
        "gltf" => "model/gltf+json",
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "json" => "application/json",
        "bin" => "application/octet-stream",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => "application/octet-stream",
    }
}

/// Answer one request. Expects a canonicalised `root`; runs on the blocking pool.
pub fn serve(root: Option<&Path>, req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if req.method() == Method::OPTIONS {
        return with_cors(Response::builder().status(StatusCode::NO_CONTENT))
            .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
            .header("Access-Control-Allow-Headers", "Range")
            .header("Access-Control-Max-Age", "600")
            .body(Vec::new())
            .unwrap_or_else(|_| fallback(StatusCode::INTERNAL_SERVER_ERROR));
    }
    let is_head = req.method() == Method::HEAD;
    if req.method() != Method::GET && !is_head {
        return with_cors(Response::builder().status(StatusCode::METHOD_NOT_ALLOWED))
            .header("Allow", "GET, HEAD, OPTIONS")
            .body(Vec::new())
            .unwrap_or_else(|_| fallback(StatusCode::INTERNAL_SERVER_ERROR));
    }

    let Some(root) = root else {
        return text_error(StatusCode::INTERNAL_SERVER_ERROR, "asset folder unavailable");
    };
    let rel = match sanitize_asset_path(req.uri().path()) {
        Ok(p) => p,
        Err(_) => return text_error(StatusCode::BAD_REQUEST, "bad asset path"),
    };
    let full = root.join(&rel);
    let canonical = match full.canonicalize() {
        Ok(p) => p,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return text_error(StatusCode::NOT_FOUND, "not found")
        }
        Err(_) => return text_error(StatusCode::INTERNAL_SERVER_ERROR, "stat failed"),
    };
    if !canonical.starts_with(root) {
        return text_error(StatusCode::FORBIDDEN, "forbidden");
    }

    let mut file = match File::open(&canonical) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return text_error(StatusCode::NOT_FOUND, "not found")
        }
        Err(_) => return text_error(StatusCode::INTERNAL_SERVER_ERROR, "open failed"),
    };
    let meta = match file.metadata() {
        Ok(m) if m.is_file() => m,
        Ok(_) => return text_error(StatusCode::NOT_FOUND, "not found"),
        Err(_) => return text_error(StatusCode::INTERNAL_SERVER_ERROR, "stat failed"),
    };
    let len = meta.len();

    let range_header = req
        .headers()
        .get("range")
        .and_then(|v| v.to_str().ok());
    let (status, start, end) = match parse_range(range_header, len) {
        RangeSpec::Full => (StatusCode::OK, 0, len.saturating_sub(1)),
        RangeSpec::Partial { start, end } => (StatusCode::PARTIAL_CONTENT, start, end),
        RangeSpec::Unsatisfiable => {
            return with_cors(Response::builder().status(StatusCode::RANGE_NOT_SATISFIABLE))
                .header("Content-Range", format!("bytes */{len}"))
                .header("Accept-Ranges", "bytes")
                .body(Vec::new())
                .unwrap_or_else(|_| fallback(StatusCode::INTERNAL_SERVER_ERROR));
        }
    };

    // An empty file (or HEAD request) returns headers with an empty body.
    let wanted = if len == 0 { 0 } else { (end - start + 1) as usize };
    let body = if is_head || wanted == 0 {
        Vec::new()
    } else {
        let mut buf = vec![0u8; wanted];
        let read = file
            .seek(SeekFrom::Start(start))
            .and_then(|_| file.read_exact(&mut buf));
        match read {
            Ok(()) => buf,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return text_error(StatusCode::NOT_FOUND, "not found")
            }
            Err(_) => return text_error(StatusCode::INTERNAL_SERVER_ERROR, "read failed"),
        }
    };

    let mut builder = with_cors(Response::builder().status(status))
        .header("Content-Type", content_type(&canonical))
        .header("Content-Length", wanted.to_string())
        .header("Accept-Ranges", "bytes");
    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header("Content-Range", format!("bytes {start}-{end}/{len}"));
    }
    builder
        .body(body)
        .unwrap_or_else(|_| fallback(StatusCode::INTERNAL_SERVER_ERROR))
}

fn with_cors(builder: tauri::http::response::Builder) -> tauri::http::response::Builder {
    builder
        .header("Access-Control-Allow-Origin", "*")
        .header(
            "Access-Control-Expose-Headers",
            "Content-Length, Content-Range, Accept-Ranges",
        )
}

fn text_error(status: StatusCode, message: &str) -> Response<Vec<u8>> {
    with_cors(Response::builder().status(status))
        .header("Content-Type", "text/plain; charset=utf-8")
        .body(message.as_bytes().to_vec())
        .unwrap_or_else(|_| fallback(status))
}

/// Last resort when even building a response fails: an empty body with the status.
fn fallback(status: StatusCode) -> Response<Vec<u8>> {
    let mut resp = Response::new(Vec::new());
    *resp.status_mut() = status;
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_accepts_plain_and_encoded_paths() {
        assert_eq!(
            sanitize_asset_path("/models/locomotive/wap7.glb").unwrap(),
            PathBuf::from("models").join("locomotive").join("wap7.glb")
        );
        assert_eq!(
            sanitize_asset_path("/audio/ok%20file.mp3").unwrap(),
            PathBuf::from("audio").join("ok file.mp3")
        );
    }

    #[test]
    fn sanitize_rejects_traversal_and_odd_paths() {
        for bad in [
            "/../secret",
            "/models/../../secret",
            "/models/%2e%2e/x",
            "/models/%2E%2E/x",
            "/a/./b",
            "/a//b",
            "/a/",
            "/",
            "",
            "models/x.glb",
            "/%2Fetc/passwd",
            "/a\\b",
            "/c:/x",
            "/a%00b",
            "/a%",
            "/a%zz",
        ] {
            assert!(sanitize_asset_path(bad).is_err(), "should reject {bad:?}");
        }
    }

    #[test]
    fn range_full_when_absent_or_unusable() {
        assert_eq!(parse_range(None, 100), RangeSpec::Full);
        assert_eq!(parse_range(Some("items=0-1"), 100), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=0-1,5-6"), 100), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=abc"), 100), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=50-10"), 100), RangeSpec::Full);
    }

    #[test]
    fn range_closed_open_and_suffix() {
        assert_eq!(
            parse_range(Some("bytes=0-99"), 100),
            RangeSpec::Partial { start: 0, end: 99 }
        );
        assert_eq!(
            parse_range(Some("bytes=10-"), 100),
            RangeSpec::Partial { start: 10, end: 99 }
        );
        assert_eq!(
            parse_range(Some("bytes=-20"), 100),
            RangeSpec::Partial { start: 80, end: 99 }
        );
        assert_eq!(
            parse_range(Some("bytes=-500"), 100),
            RangeSpec::Partial { start: 0, end: 99 }
        );
        assert_eq!(
            parse_range(Some("bytes=5-500"), 100),
            RangeSpec::Partial { start: 5, end: 99 }
        );
    }

    #[test]
    fn range_unsatisfiable() {
        assert_eq!(parse_range(Some("bytes=100-"), 100), RangeSpec::Unsatisfiable);
        assert_eq!(parse_range(Some("bytes=-0"), 100), RangeSpec::Unsatisfiable);
        assert_eq!(parse_range(Some("bytes=0-0"), 0), RangeSpec::Unsatisfiable);
    }

    #[test]
    fn content_types_by_extension() {
        assert_eq!(content_type(Path::new("a/wap7.glb")), "model/gltf-binary");
        assert_eq!(content_type(Path::new("a/horn.FLAC")), "audio/flac");
        assert_eq!(content_type(Path::new("a/x.mp3")), "audio/mpeg");
        assert_eq!(content_type(Path::new("a/sounds.json")), "application/json");
        assert_eq!(content_type(Path::new("a/ndls-gzb.bin")), "application/octet-stream");
        assert_eq!(content_type(Path::new("a/tex.webp")), "image/webp");
        assert_eq!(content_type(Path::new("a/unknown")), "application/octet-stream");
    }

    #[test]
    fn serve_supports_head_get_range_and_methods() {
        let base = std::env::temp_dir().join(format!("brs_assets_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("audio")).unwrap();
        let file_path = base.join("audio").join("sample.json");
        std::fs::write(&file_path, b"0123456789").unwrap();
        let canonical_root = base.canonicalize().unwrap();

        let head_req = Request::builder()
            .method(Method::HEAD)
            .uri("/audio/sample.json")
            .body(Vec::new())
            .unwrap();
        let head_resp = serve(Some(&canonical_root), &head_req);
        assert_eq!(head_resp.status(), StatusCode::OK);
        assert_eq!(head_resp.headers().get("Content-Length").unwrap(), "10");
        assert_eq!(head_resp.headers().get("Content-Type").unwrap(), "application/json");
        assert!(head_resp.body().is_empty());

        let range_head = Request::builder()
            .method(Method::HEAD)
            .uri("/audio/sample.json")
            .header("range", "bytes=2-5")
            .body(Vec::new())
            .unwrap();
        let rhead_resp = serve(Some(&canonical_root), &range_head);
        assert_eq!(rhead_resp.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(rhead_resp.headers().get("Content-Length").unwrap(), "4");
        assert_eq!(rhead_resp.headers().get("Content-Range").unwrap(), "bytes 2-5/10");
        assert!(rhead_resp.body().is_empty());

        let post_req = Request::builder()
            .method(Method::POST)
            .uri("/audio/sample.json")
            .body(Vec::new())
            .unwrap();
        let post_resp = serve(Some(&canonical_root), &post_req);
        assert_eq!(post_resp.status(), StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(post_resp.headers().get("Allow").unwrap(), "GET, HEAD, OPTIONS");

        // Non-canonical root rejects mismatch with 403 on Windows / passes if already matching.
        let outside = canonical_root.parent().unwrap();
        let esc_resp = serve(Some(outside.join("nonexistent_root").as_path()), &head_req);
        assert_eq!(esc_resp.status(), StatusCode::NOT_FOUND);

        let _ = std::fs::remove_dir_all(&base);
    }
}
