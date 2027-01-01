# Bharat Rail Sim: 8% Quota Execution Blueprint

**Target:** Tauri v2 + Rust + Three.js WebGL2 | **Mode:** Fresh Thread, Medium Effort, **8% Quota Limit**

---

## 0. STRICT AGENT RULES (8% QUOTA SURVIVAL MODE)

> **MANDATORY:** You have **8% quota left**. Every extra tool call, full-file read, or long explanation wastes budget. Follow these rules strictly:

1. **1-Line Recon Only:** Run **one** command to locate target files before editing:
   `rg --files src src-tauri/src | rg -i "grass|terrain|rain|sky|post|audio|physics|train|hud"`
2. **Never Read Whole Files:** Only read exact matching slices: `rg -n -C 5 "pattern" path` or `sed -n '10,45p' path`.
3. **One-Line Edits & Batch Writes:** Use `python -c`, `sed -i`, or PowerShell `-replace` for surgical edits. Never rewrite whole files when a 3-line patch works.
4. **Zero Chatter:** Output **1-line status updates only** (e.g., `[P1 Done] HalfFloat + Rain shader wired.`). No summaries, no explanations, no unsolicited tests.
5. **Phase-by-Phase Checkpoints:** Complete phases in order (**P1 -> P2 -> P3 -> P4**). Run **one** combined build check at the end of P2 and P4:
   `cargo check --manifest-path src-tauri/Cargo.toml && npm run build`
   *(PowerShell: `cargo check --manifest-path src-tauri/Cargo.toml; if ($?) { npm run build }`)*

---

## Architecture (Compact)

```
RUST (CPU):  Chunk Streamer -> 256x256 RGBA8 Grass Heatmap (R:Dens G:Ht B:Dry A:Clump)
             240Hz Physics  -> Polach Creep + Monsoon Rain + Multi-Point Grade -> 60Hz Telemetry
                                      |
WEBVIEW2:    WebGL2 (RGBA16F) -> Toroidal Grass | Headlight Rain | Clean Sky + IGN Dither
             AudioWorklet     -> Reads bogie.wheel_speed -> WAP7_GTO / EMU_IGBT / WAP4_DC Whine
```

---

## PHASE 1: Clean Night Sky & Headlight-Reactive Monsoon Rain (Fastest Visual Win)

### 1.1 Fix "2000s TV" Night Sky Grain
* **Edit Render Targets:** Replace `THREE.UnsignedByteType` with `THREE.HalfFloatType` on `EffectComposer` / post-FX `WebGLRenderTarget`s.
* **Edit Final Composite Shader (native res, post-tonemap, post-sRGB):** Suppress grain in dark sky and add static 1-LSB IGN dither:

```glsl
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

// End of final composite main():
float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
color.rgb += (ign(gl_FragCoord.xy + fract(uTime) * 60.0) - 0.5) * uGrainStrength * smoothstep(0.04, 0.25, luma);
color.rgb += (ign(gl_FragCoord.xy) - 0.5) / 255.0; // Static anti-banding
```
* **Stars:** Ensure star shader uses smooth `>1.5px` radial discs (never binary `step()` hashes).

### 1.2 Fix "Blue Lines" Rain -> Velocity-Aligned Headlight Quads
* Replace `THREE.LineSegments` rain with a single toroidal `InstancedMesh` (4,000 quads, `THREE.NormalBlending`, `depthWrite: false`, `frustumCulled: false`).

```glsl
// RAIN VERTEX (aSeed = vec4(rx, ry, rz, speedScale))
vec3 box = vec3(40.0, 24.0, 40.0);
vec3 rainVel = vec3(uWind.x, -(11.0 + aSeed.w * 4.0), uWind.y);
vec3 relVel = rainVel - uTrainVelocity;
vec3 center = mod(aSeed.xyz * box + rainVel * uTime - uCameraPos, box) - box * 0.5 + uCameraPos;

vec3 dir = normalize(relVel);
vec3 right = normalize(cross(dir, normalize(uCameraPos - center)));
vec3 wp = center + right * (position.x * 0.008) + dir * (position.y * clamp(length(relVel) * 0.032, 0.22, 0.85));
vUv = uv; vWorldPos = wp; vCamDist = length(uCameraPos - wp);
gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
```

```glsl
// RAIN FRAGMENT
float edgeX = smoothstep(0.0, 0.7, 1.0 - abs(vUv.x * 2.0 - 1.0));
float taperY = smoothstep(0.0, 0.15, vUv.y) * pow(1.0 - vUv.y, 1.6);
float distFade = smoothstep(1.2, 3.5, vCamDist) * (1.0 - smoothstep(14.0, 20.0, vCamDist));

vec3 toDrop = vWorldPos - uHeadlightPos;
float d = length(toDrop);
float hl = smoothstep(0.88, 0.985, dot(normalize(toDrop), normalize(uHeadlightDir)))
         * (1.0 / (1.0 + 0.02 * d + 0.0018 * d * d)) * uHeadlightIntensity;

vec3 col = mix(vec3(0.08, 0.10, 0.13), vec3(0.65, 0.68, 0.72), uDayFactor) + uHeadlightColor * hl * 2.4;
float alpha = clamp(mix(0.05, 0.22, uDayFactor) + hl * 0.45, 0.0, 0.65) * edgeX * taperY * distFade;
if (alpha < 0.005) discard;
gl_FragColor = vec4(col, alpha);
```

---

## PHASE 2: Procedural Electric Traction Audio (`AudioWorklet`)

### 2.1 Create `public/worklets/traction-audio-processor.js`
Profiles: `WAP7_GTO` (stepped PWM), `EMU_IGBT` (1.1–2.1 kHz sweep), `WAP4_DC` (DC growl). Re-rolls subtle detune/thermal drift on every start from `0 km/h`.

```javascript
class TractionAudioProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.pFund = 0; this.pCar = 0; this.pH2 = 0; this.pGear = 0; this.pHum = 0;
        this.wheelSpeedKmh = 0; this.effortNorm = 0; this.wheelSlip = 0;
        this.profile = 'WAP7_GTO'; this.wasStopped = true;
        this.runDetune = 1.0; this.thermalDrift = 0.0; this.vRipple = 1.0;

        this.port.onmessage = ({ data: d }) => {
            if (d.profile) this.profile = d.profile;
            if (d.wheelSpeedKmh !== undefined) this.wheelSpeedKmh = d.wheelSpeedKmh;
            if (d.effortNorm !== undefined) this.effortNorm = d.effortNorm;
            if (d.wheelSlip !== undefined) this.wheelSlip = d.wheelSlip;
            if (d.voltageKv !== undefined) this.vRipple = Math.max(0.85, Math.min(1.15, d.voltageKv / 25.0));
        };
    }

    wap7Freq(v) {
        if (v < 14) return 220 + v * 8.5;
        if (v < 28) return 310 + (v - 14) * 14;
        if (v < 46) return 380 + (v - 28) * 13;
        if (v < 70) return 460 + (v - 46) * 11;
        return 580 + (v - 70) * 5.5;
    }

    process(_, outputs) {
        const out = outputs[0]; if (!out || !out[0]) return true;
        const L = out[0], R = out[1] || L, sr = sampleRate, TAU = 6.2831853;
        const absE = Math.abs(this.effortNorm), isRegen = this.effortNorm < -0.05;

        if (this.wheelSpeedKmh < 0.2) this.wasStopped = true;
        else if (this.wasStopped && this.wheelSpeedKmh >= 0.5) {
            this.wasStopped = false;
            this.runDetune = 0.992 + Math.random() * 0.016;
            this.thermalDrift = Math.random() * 0.15;
        }
        const slipMod = 1.0 + this.wheelSlip * 0.08 * Math.sin(currentTime * 45.0);

        for (let i = 0; i < L.length; i++) {
            const v = this.wheelSpeedKmh;
            let s = 0.0;
            this.pFund = (this.pFund + Math.max(15, v * 5.2 * this.runDetune * slipMod) / sr) % 1;
            this.pGear = (this.pGear + (v * 11.5 * this.runDetune) / sr) % 1;
            this.pHum  = (this.pHum  + (100 * this.vRipple) / sr) % 1;

            s += Math.sin(this.pGear * TAU) * Math.min(0.12, (v / 110) * 0.12);
            s += Math.sin(this.pHum * TAU) * (0.04 + absE * 0.05);

            if (this.profile === 'WAP7_GTO') {
                const cf = this.wap7Freq(v) * this.runDetune * slipMod;
                this.pCar = (this.pCar + cf / sr) % 1;
                this.pH2  = (this.pH2  + (cf * 1.5) / sr) % 1;
                const gate = isRegen ? (v > 6 ? absE : 0) : absE;
                const raw = (Math.sin(this.pCar * TAU) + Math.sin(this.pH2 * TAU) * (isRegen ? 0.55 : 0.30)) * (0.25 + this.thermalDrift);
                s += Math.tanh(raw * (1 + absE * 1.5)) * gate * 0.35;
            } else if (this.profile === 'EMU_IGBT') {
                const cf = (1150 + Math.min(v, 95) * 9.5) * this.runDetune * slipMod;
                this.pCar = (this.pCar + cf / sr) % 1;
                const gate = isRegen ? (v > 5 ? absE : 0) : absE;
                s += (Math.sin(this.pCar * TAU) * 0.22 + (isRegen ? Math.sin(this.pFund * TAU) * 0.25 : 0)) * gate;
            } else { // WAP4_DC
                const dc = Math.sin(this.pFund * TAU) + 0.4 * Math.sin(this.pFund * 2 * TAU);
                s += Math.tanh(dc * (1 + absE * 2)) * absE * 0.28;
            }
            L[i] = R[i] = Math.max(-0.9, Math.min(0.9, s));
        }
        return true;
    }
}
registerProcessor('traction-audio-processor', TractionAudioProcessor);
```

* **Wiring:** Load via `audioCtx.audioWorklet.addModule('/worklets/traction-audio-processor.js')`, route through a `BiquadFilterNode` (`lowpass`, `1400 Hz` cab / `3200 Hz` exterior), and post `{ wheelSpeedKmh, effortNorm, wheelSlip, profile }` at 30–60 Hz.
* **Checkpoint:** Run `npm run build` to verify P1 + P2.

---

## PHASE 3: True Traction Physics (Rust 240 Hz Solver)

### 3.1 Create `src-tauri/src/physics/traction.rs`
* **Monsoon Adhesion:** Dry `mu_peak=0.36, s_peak=0.015` | First-Rain Drizzle `0.11, 0.060` | Heavy Rain `0.20, 0.045` | Sanding `+0.09`.
* **Multi-Point Grade:** Sum $F_{grade} = -\sum m_i g \sin(\theta_i)$ across consist stations + Davis drag ($A + B|v| + Cv^2$) + Curve drag ($600/R$ N/t).
* **Presets:** `WAP4` (`has_creep_control: false`), `WAP7`/`WAG9`/`EMU` (`has_creep_control: true`).

```rust
pub struct BogieState {
    pub wheel_speed: f64,        // m/s at rim
    pub normal_load: f64,        // N (apply weight transfer: +/- F_t * h_coupler / L_wheelbase)
    pub wheel_inertia_mass: f64, // kg equivalent linear inertia
    pub slip_ratio: f64,
}

pub struct TractionParams {
    pub mu_peak: f64,
    pub s_peak: f64,
    pub slip_decay: f64,         // ~0.45
    pub has_creep_control: bool,
}

pub fn step_bogie_traction(
    b: &mut BogieState, train_speed: f64, cmd_effort: f64, p: &TractionParams, dt: f64,
) -> f64 {
    let slip = (b.wheel_speed - train_speed) / train_speed.abs().max(b.wheel_speed.abs()).max(0.5);
    b.slip_ratio = slip;

    let mut eff = cmd_effort;
    if p.has_creep_control && slip.abs() > p.s_peak * 1.15 {
        eff *= (1.0 - ((slip.abs() - p.s_peak) / p.s_peak) * 0.65).clamp(0.25, 1.0);
    }

    let ks = slip.abs() / p.s_peak;
    let mu = (p.mu_peak * ((2.0 * ks) / (1.0 + ks * ks))
        * (1.0 - p.slip_decay * (slip.abs() - p.s_peak).max(0.0).min(0.8))).max(0.02);

    let rail_force = slip.signum() * mu * b.normal_load;
    b.wheel_speed += ((eff - rail_force) / b.wheel_inertia_mass) * dt;
    rail_force
}
```
* **Wiring:** Export `pub mod traction;` in `physics/mod.rs`. Feed `bogie.wheel_speed * 3.6` into `TractionAudioProcessor` and `bogie.slip_ratio` into HUD slip lamp.

---

## PHASE 4: Multi-Noise & Heatmap Corridor Grass

### 4.1 Create `src-tauri/src/terrain/grass_heatmap.rs` (CPU Baker)
Bakes `256x256` RGBA8 (`R`: Density + Track SDF, `G`: Height, `B`: Dryness, `A`: Clump). Zero GPU readback stalls.

```rust
use rayon::prelude::*;

#[derive(Clone, Copy)] pub struct Vec2 { pub x: f32, pub z: f32 }
#[derive(Clone, Copy)] pub struct TrackSegment { pub a: Vec2, pub b: Vec2, pub half_width_m: f32 }

#[inline] fn hash2(x: i32, z: i32, seed: u32) -> f32 {
    let mut n = x.wrapping_mul(374761393).wrapping_add(z.wrapping_mul(668265263)).wrapping_add((seed as i32).wrapping_mul(1442695041));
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
    0.5 * vnoise(x, z, s) + 0.25 * vnoise(x * 2.07, z * 2.07, s + 17) + 0.125 * vnoise(x * 4.28, z * 4.28, s + 34)
}

#[inline] fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0); t * t * (3.0 - 2.0 * t)
}

#[inline] fn dist_seg(p: Vec2, a: Vec2, b: Vec2) -> f32 {
    let (abx, abz) = (b.x - a.x, b.z - a.z);
    let t = (((p.x - a.x) * abx + (p.z - a.z) * abz) / (abx * abx + abz * abz).max(1e-6)).clamp(0.0, 1.0);
    ((p.x - (a.x + t * abx)).powi(2) + (p.z - (a.z + t * abz)).powi(2)).sqrt()
}

pub fn bake_chunk_grass_heatmap(origin: Vec2, size_m: f32, res: usize, tracks: &[TrackSegment], dry_bias: f32) -> Vec<u8> {
    let mut px = vec![0u8; res * res * 4];
    let step = size_m / res as f32;
    px.par_chunks_mut(res * 4).enumerate().for_each(|(r, row)| {
        let wz = origin.z + (r as f32 + 0.5) * step;
        for c in 0..res {
            let wx = origin.x + (c as f32 + 0.5) * step;
            let p = Vec2 { x: wx, z: wz };
            let min_c = tracks.iter().fold(100.0_f32, |m, s| m.min(dist_seg(p, s.a, s.b) - s.half_width_m));
            let (mac, mes, mic) = (fbm(wx * 0.008, wz * 0.008, 101), fbm(wx * 0.06, wz * 0.06, 202), vnoise(wx * 0.35, wz * 0.35, 303));
            let i = c * 4;
            row[i]     = ((smoothstep(0.2, 2.5, min_c) * smoothstep(0.18, 0.65, mac * 0.65 + mes * 0.35)).clamp(0.0, 1.0) * 255.0) as u8;
            row[i + 1] = ((smoothstep(0.0, 4.0, min_c) * (0.35 + 0.65 * mes)).clamp(0.0, 1.0) * 255.0) as u8;
            row[i + 2] = ((dry_bias + (mac - 0.5) * 0.55 + (mic - 0.5) * 0.15).clamp(0.0, 1.0) * 255.0) as u8;
            row[i + 3] = (smoothstep(0.3, 0.85, mes * 0.7 + mic * 0.3) * 255.0) as u8;
        }
    });
    px
}
```

### 4.2 WebGL2 Toroidal Instanced Grass Shader

```glsl
// GRASS VERTEX (Single pooled InstancedMesh snapped to uCameraSnapXZ)
uniform sampler2D uHeatmap, uHeightmap;
uniform vec2 uChunkOrigin, uCameraSnapXZ;
uniform float uChunkSize, uGridSpacing, uGridDim, uTime, uTrainSpeed;
uniform vec3 uTrainPos;
varying float vH, vDry, vAo;

vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

void main() {
    float id = float(gl_InstanceID);
    vec2 baseXZ = uCameraSnapXZ + vec2(mod(id, uGridDim) - uGridDim * 0.5, floor(id / uGridDim) - uGridDim * 0.5) * uGridSpacing;
    vec2 rnd = hash22(floor(baseXZ / uGridSpacing));
    vec2 wz = baseXZ + (rnd - 0.5) * uGridSpacing * 0.92;
    vec2 uv = (wz - uChunkOrigin) / uChunkSize;

    vec4 heat = texture2D(uHeatmap, uv);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || heat.r < rnd.x) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;
    }

    float gY = texture2D(uHeightmap, uv).r * 50.0;
    vH = clamp(position.y, 0.0, 1.0); vDry = heat.b; vAo = mix(0.45, 1.0, vH);
    float bH = mix(0.18, 0.85, heat.g) * (0.8 + 0.4 * rnd.y);
    float bW = mix(0.035, 0.075, heat.a) * (1.0 + smoothstep(25.0, 95.0, length(wz - cameraPosition.xz)) * 1.8);

    float a = rnd.x * 6.2831853, c = cos(a), s = sin(a);
    vec3 lp = vec3(position.x * bW, position.y * bH, position.z);
    vec3 rp = vec3(lp.x * c - lp.z * s, lp.y, lp.x * s + lp.z * c);

    float bend = vH * vH;
    float wind = sin(uTime * 2.2 + wz.x * 0.25 + wz.y * 0.18) * 0.18;
    vec2 toB = wz - uTrainPos.xz;
    float wake = (1.0 - smoothstep(1.5, 9.0, length(toB))) * clamp(uTrainSpeed / 25.0, 0.0, 1.0);
    rp.xz += (vec2(wind, wind * 0.4) + normalize(toB + 1e-4) * wake * 0.55) * bend;

    gl_Position = projectionMatrix * viewMatrix * vec4(vec3(wz.x, gY, wz.y) + rp, 1.0);
}
```

```glsl
// GRASS FRAGMENT
varying float vH, vDry, vAo;
uniform float uRainWetness;
void main() {
    vec3 base = mix(vec3(0.07, 0.18, 0.04), vec3(0.24, 0.20, 0.09), vDry) * mix(1.0, 0.80, uRainWetness);
    vec3 tip  = mix(vec3(0.24, 0.44, 0.10), vec3(0.56, 0.48, 0.24), vDry);
    gl_FragColor = vec4(mix(base, tip, vH) * vAo + vec3(0.18, 0.22, 0.06) * vH * vH * 0.15, 1.0);
}
```

* **Final Checkpoint:** Run `cargo check --manifest-path src-tauri/Cargo.toml && npm run build`.