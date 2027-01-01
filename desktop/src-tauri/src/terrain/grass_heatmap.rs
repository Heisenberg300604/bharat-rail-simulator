use serde::Deserialize;

/// 2D point in chunk/world metres.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Vec2 {
    pub x: f32,
    pub z: f32,
}

/// Track centerline segment with ballast half-width exclusion in metres.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct TrackSegment {
    pub a: Vec2,
    pub b: Vec2,
    pub half_width_m: f32,
}

#[inline]
fn hash2(x: i32, z: i32, seed: u32) -> f32 {
    let mut n = x
        .wrapping_mul(374761393)
        .wrapping_add(z.wrapping_mul(668265263))
        .wrapping_add((seed as i32).wrapping_mul(1442695041));
    n = (n ^ (n >> 13)).wrapping_mul(1274126177);
    ((n ^ (n >> 16)) as u32 & 0x00FF_FFFF) as f32 / 16777215.0
}

fn vnoise(x: f32, z: f32, s: u32) -> f32 {
    let (xi, zi) = (x.floor() as i32, z.floor() as i32);
    let (xf, zf) = (x - xi as f32, z - zi as f32);
    let (u, v) = (xf * xf * (3.0 - 2.0 * xf), zf * zf * (3.0 - 2.0 * zf));
    let x1 = hash2(xi, zi, s) + u * (hash2(xi + 1, zi, s) - hash2(xi, zi, s));
    let x2 = hash2(xi, zi + 1, s) + u * (hash2(xi + 1, zi + 1, s) - hash2(xi, zi + 1, s));
    x1 + v * (x2 - x1)
}

fn fbm(x: f32, z: f32, s: u32) -> f32 {
    0.5 * vnoise(x, z, s)
        + 0.25 * vnoise(x * 2.07, z * 2.07, s + 17)
        + 0.125 * vnoise(x * 4.28, z * 4.28, s + 34)
}

#[inline]
fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn dist_seg(p: Vec2, a: Vec2, b: Vec2) -> f32 {
    let (abx, abz) = (b.x - a.x, b.z - a.z);
    let t = (((p.x - a.x) * abx + (p.z - a.z) * abz) / (abx * abx + abz * abz).max(1e-6))
        .clamp(0.0, 1.0);
    ((p.x - (a.x + t * abx)).powi(2) + (p.z - (a.z + t * abz)).powi(2)).sqrt()
}

/// Bakes a `res x res` RGBA8 grass heatmap on CPU (zero GPU readback stalls):
/// - R: Density (multi-octave fBM * track SDF exclusion)
/// - G: Height
/// - B: Dryness
/// - A: Clumpiness
pub fn bake_chunk_grass_heatmap(
    origin: Vec2,
    size_m: f32,
    res: usize,
    tracks: &[TrackSegment],
    dry_bias: f32,
) -> Vec<u8> {
    let mut px = vec![0u8; res * res * 4];
    let step = size_m / res.max(1) as f32;
    for r in 0..res {
        let wz = origin.z + (r as f32 + 0.5) * step;
        let row_offset = r * res * 4;
        for c in 0..res {
            let wx = origin.x + (c as f32 + 0.5) * step;
            let p = Vec2 { x: wx, z: wz };
            let min_c = tracks
                .iter()
                .fold(100.0_f32, |m, s| m.min(dist_seg(p, s.a, s.b) - s.half_width_m));
            let mac = fbm(wx * 0.008, wz * 0.008, 101);
            let mes = fbm(wx * 0.06, wz * 0.06, 202);
            let mic = vnoise(wx * 0.35, wz * 0.35, 303);
            let i = row_offset + c * 4;
            px[i] = ((smoothstep(0.2, 2.5, min_c)
                * smoothstep(0.18, 0.65, mac * 0.65 + mes * 0.35))
            .clamp(0.0, 1.0)
                * 255.0) as u8;
            px[i + 1] = ((smoothstep(0.0, 4.0, min_c) * (0.35 + 0.65 * mes)).clamp(0.0, 1.0)
                * 255.0) as u8;
            px[i + 2] = ((dry_bias + (mac - 0.5) * 0.55 + (mic - 0.5) * 0.15).clamp(0.0, 1.0)
                * 255.0) as u8;
            px[i + 3] = (smoothstep(0.3, 0.85, mes * 0.7 + mic * 0.3) * 255.0) as u8;
        }
    }
    px
}
