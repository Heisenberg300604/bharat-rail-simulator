"""Headless Blender 5.3.1 procedural multi-species tree generator & pack builder.

Generates a single self-contained `.blend` file (`forest_species_preview.blend`)
containing all 7 Indian rail corridor tree species (2 variants x 3 LODs),
numpy-synthesized bark & foliage PBR textures (packed inside the `.blend`),
debug shader node groups (`NG_TreeDebugColor`), live Geometry Nodes deformation
preview modifier (`GN_TreeDeformPreview`), glTF Y-up custom Float32 attributes
(`_TREE_PIVOT`, `_TREE_META`, `_TREE_BDIR`), and a mock 2-track clearance test
corridor.

Usage:
  F:\\Blender\\blender.exe --background --python ./tools/blender/build_procedural_trees.py -- \\
    --output ./assets/trees/procedural_pack --species all --variants 2 --seed 42 --render-previews
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from vegetation_clearance import (
    CLEARANCE_DEFAULTS,
    check_placement_clearance,
    emit_clearance_config,
    run_clearance_self_tests,
)

ALL_SPECIES: List[str] = [
    "pine",
    "neem",
    "sal_teak",
    "acacia",
    "eucalyptus",
    "palm",
    "bamboo",
]

SPECIES_PRESETS: Dict[str, Dict[str, Any]] = {
    "pine": {
        "height_range": (16.5, 20.5),
        "seed_salt": 101,
        "uMaxTurnRad": 0.45,
        "uDroopMin": -0.05,
        "uDroopMax": 0.34,
        "uDroopHeightBias": 0.55,
        "uFrondArch": 0.08,
        "uSunStretch": 0.42,
        "uSunStretchLift": 0.14,
        "uPruneBottom": 0.38,
        "uPruneTop": 0.12,
        "uMaxBend": 0.95,
        "uBendExponent": 2.0,
        "uWindFlutterAmp": 1.0,
        "lineup_x": -36.0,
    },
    "neem": {
        "height_range": (11.5, 14.8),
        "seed_salt": 202,
        "uMaxTurnRad": 0.55,
        "uDroopMin": -0.10,
        "uDroopMax": 0.22,
        "uDroopHeightBias": 0.30,
        "uFrondArch": 0.06,
        "uSunStretch": 0.32,
        "uSunStretchLift": 0.20,
        "uPruneBottom": 0.14,
        "uPruneTop": 0.06,
        "uMaxBend": 0.70,
        "uBendExponent": 2.0,
        "uWindFlutterAmp": 0.85,
        "lineup_x": -24.0,
    },
    "sal_teak": {
        "height_range": (15.5, 19.5),
        "seed_salt": 303,
        "uMaxTurnRad": 0.48,
        "uDroopMin": -0.08,
        "uDroopMax": 0.18,
        "uDroopHeightBias": 0.35,
        "uFrondArch": 0.04,
        "uSunStretch": 0.28,
        "uSunStretchLift": 0.18,
        "uPruneBottom": 0.16,
        "uPruneTop": 0.08,
        "uMaxBend": 0.55,
        "uBendExponent": 2.0,
        "uWindFlutterAmp": 0.75,
        "lineup_x": -12.0,
    },
    "acacia": {
        "height_range": (7.5, 9.8),
        "seed_salt": 404,
        "uMaxTurnRad": 0.65,
        "uDroopMin": -0.16,
        "uDroopMax": 0.04,
        "uDroopHeightBias": 0.0,
        "uFrondArch": 0.03,
        "uSunStretch": 0.48,
        "uSunStretchLift": 0.0,
        "uPruneBottom": 0.18,
        "uPruneTop": 0.10,
        "uMaxBend": 0.85,
        "uBendExponent": 1.8,
        "uWindFlutterAmp": 0.65,
        "lineup_x": 0.0,
    },
    "eucalyptus": {
        "height_range": (18.5, 23.0),
        "seed_salt": 505,
        "uMaxTurnRad": 0.60,
        "uDroopMin": 0.18,
        "uDroopMax": 0.52,
        "uDroopHeightBias": 0.45,
        "uFrondArch": 0.18,
        "uSunStretch": 0.24,
        "uSunStretchLift": 0.06,
        "uPruneBottom": 0.22,
        "uPruneTop": 0.08,
        "uMaxBend": 1.35,
        "uBendExponent": 1.85,
        "uWindFlutterAmp": 1.45,
        "lineup_x": 12.0,
    },
    "palm": {
        "height_range": (12.5, 17.0),
        "seed_salt": 606,
        "uMaxTurnRad": 0.35,
        "uDroopMin": -0.04,
        "uDroopMax": 0.36,
        "uDroopHeightBias": 0.0,
        "uFrondArch": 0.58,
        "uSunStretch": 0.16,
        "uSunStretchLift": -0.04,
        "uPruneBottom": 0.14,
        "uPruneTop": 0.08,
        "uMaxBend": 2.35,
        "uBendExponent": 1.55,
        "uWindFlutterAmp": 2.2,
        "lineup_x": 24.0,
    },
    "bamboo": {
        "height_range": (9.5, 13.5),
        "seed_salt": 707,
        "uMaxTurnRad": 0.22,
        "uDroopMin": 0.04,
        "uDroopMax": 0.24,
        "uDroopHeightBias": 0.0,
        "uFrondArch": 0.46,
        "uSunStretch": 0.08,
        "uSunStretchLift": 0.08,
        "uPruneBottom": 0.22,
        "uPruneTop": 0.22,
        "uMaxBend": 0.0,
        "uBendExponent": 2.0,
        "uWindFlutterAmp": 2.6,
        "lineup_x": 36.0,
    },
}

# ---------------------------------------------------------------------------
# Color & NumPy Texture Helpers
# ---------------------------------------------------------------------------


def _hex(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array(
        [int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0],
        dtype=np.float32,
    )


def _periodic_noise(size: int, freq_x: int, freq_y: int, rng: np.random.Generator) -> np.ndarray:
    """Fast tileable value noise via bilinear upsampling."""
    grid = rng.random((freq_y, freq_x), dtype=np.float32)
    y = np.linspace(0.0, float(freq_y), size, endpoint=False, dtype=np.float32)
    x = np.linspace(0.0, float(freq_x), size, endpoint=False, dtype=np.float32)
    y0 = np.floor(y).astype(np.int32) % freq_y
    x0 = np.floor(x).astype(np.int32) % freq_x
    y1 = (y0 + 1) % freq_y
    x1 = (x0 + 1) % freq_x
    ty = y - np.floor(y)
    tx = x - np.floor(x)
    ty = ty * ty * (3.0 - 2.0 * ty)
    tx = tx * tx * (3.0 - 2.0 * tx)
    a = grid[np.ix_(y0, x0)]
    b = grid[np.ix_(y0, x1)]
    c = grid[np.ix_(y1, x0)]
    d = grid[np.ix_(y1, x1)]
    top = a * (1.0 - tx[None, :]) + b * tx[None, :]
    bot = c * (1.0 - tx[None, :]) + d * tx[None, :]
    return top * (1.0 - ty[:, None]) + bot * ty[:, None]


def _fbm_periodic(size: int, base_fx: int, base_fy: int, octaves: int, rng: np.random.Generator) -> np.ndarray:
    total = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for i in range(octaves):
        fx = min(size // 2, max(2, base_fx * (2 ** i)))
        fy = min(size // 2, max(2, base_fy * (2 ** i)))
        total += _periodic_noise(size, fx, fy, rng) * amp
        norm += amp
        amp *= 0.5
    return total / max(norm, 1e-6)


def _height_to_normal(height: np.ndarray, strength: float = 4.0) -> np.ndarray:
    """Tileable Sobel tangent-space OpenGL normal map in [0, 1]."""
    gx = (
        np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    ) * 0.5 * strength
    gy = (
        np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    ) * 0.5 * strength
    nz = np.ones_like(height)
    nx = -gx
    ny = -gy
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nrm = np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1)
    return np.clip(nrm, 0.0, 1.0)


def _dilate_alpha_rgb(rgba: np.ndarray, passes: int = 12) -> np.ndarray:
    """Dilate RGB into transparent pixels to prevent mipmap dark halos."""
    out = rgba.copy()
    rgb = out[..., :3]
    valid = out[..., 3] >= 0.1
    offsets = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
    for _ in range(passes):
        if np.all(valid):
            break
        acc = np.zeros_like(rgb)
        cnt = np.zeros(valid.shape, dtype=np.float32)
        for dy, dx in offsets:
            sv = np.roll(np.roll(valid, dy, axis=0), dx, axis=1)
            sc = np.roll(np.roll(rgb, dy, axis=0), dx, axis=1)
            m = sv & (~valid)
            acc[m] += sc[m]
            cnt[m] += 1.0
        fill = (~valid) & (cnt > 0.0)
        if not np.any(fill):
            break
        rgb[fill] = acc[fill] / cnt[fill, None]
        valid[fill] = True
    out[..., :3] = rgb
    out[..., 3] = np.where(rgba[..., 3] < 0.1, 0.0, rgba[..., 3])
    return out


def _draw_segment(
    canvas_rgba: np.ndarray,
    canvas_h: np.ndarray,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    r0: float,
    r1: float,
    color: np.ndarray,
    height_val: float = 0.35,
) -> None:
    size = canvas_rgba.shape[0]
    pad = int(math.ceil(max(r0, r1) + 2.0))
    ix0 = max(0, int(min(x0, x1)) - pad)
    ix1 = min(size, int(max(x0, x1)) + pad + 1)
    iy0 = max(0, int(min(y0, y1)) - pad)
    iy1 = min(size, int(max(y0, y1)) + pad + 1)
    if ix1 <= ix0 or iy1 <= iy0:
        return
    yy, xx = np.mgrid[iy0:iy1, ix0:ix1].astype(np.float32)
    vx = x1 - x0
    vy = y1 - y0
    l2 = vx * vx + vy * vy + 1e-6
    t = np.clip(((xx - x0) * vx + (yy - y0) * vy) / l2, 0.0, 1.0)
    dx = xx - (x0 + vx * t)
    dy = yy - (y0 + vy * t)
    dist = np.sqrt(dx * dx + dy * dy)
    rad = r0 * (1.0 - t) + r1 * t
    alpha = np.clip((rad - dist + 0.75) * 1.1, 0.0, 1.0)
    mask = alpha > canvas_rgba[iy0:iy1, ix0:ix1, 3]
    canvas_rgba[iy0:iy1, ix0:ix1, :3][mask] = color
    canvas_rgba[iy0:iy1, ix0:ix1, 3][mask] = alpha[mask]
    canvas_h[iy0:iy1, ix0:ix1][mask] = height_val


def _draw_leaf_blade(
    canvas_rgba: np.ndarray,
    canvas_h: np.ndarray,
    cx: float,
    cy: float,
    angle: float,
    length: float,
    width: float,
    col_base: np.ndarray,
    col_tip: np.ndarray,
    arch: float = 0.0,
) -> None:
    size = canvas_rgba.shape[0]
    pad = int(math.ceil(max(length, width) + 4.0))
    ix0 = max(0, int(cx) - pad)
    ix1 = min(size, int(cx) + pad + 1)
    iy0 = max(0, int(cy) - pad)
    iy1 = min(size, int(cy) + pad + 1)
    if ix1 <= ix0 or iy1 <= iy0:
        return
    yy, xx = np.mgrid[iy0:iy1, ix0:ix1].astype(np.float32)
    ca = math.cos(angle)
    sa = math.sin(angle)
    rx = (xx - cx) * ca + (yy - cy) * sa
    ry = -(xx - cx) * sa + (yy - cy) * ca
    u = rx / max(length, 1.0)
    valid_u = (u >= 0.0) & (u <= 1.0)
    u_c = np.clip(u, 0.0, 1.0)
    ry_curved = ry - arch * (u_c * u_c) * length
    half_w = width * 0.5 * np.maximum(np.sin(u_c * math.pi), 0.0) ** 0.72
    edge = np.abs(ry_curved) - half_w
    alpha = np.where(valid_u, np.clip((-edge + 0.85) * 1.15, 0.0, 1.0), 0.0)
    if not np.any(alpha > 0.01):
        return
    ridge = np.clip(1.0 - np.abs(ry_curved) / np.maximum(half_w, 0.5), 0.0, 1.0)
    col = col_base[None, None, :] * (1.0 - u_c[..., None]) + col_tip[None, None, :] * u_c[..., None]
    col = col * (0.86 + 0.22 * ridge[..., None])
    sub = canvas_rgba[iy0:iy1, ix0:ix1]
    write_m = alpha > 0.12
    sub_h = canvas_h[iy0:iy1, ix0:ix1]
    # Blend softly on top
    a_prev = sub[..., 3]
    out_a = np.maximum(a_prev, alpha)
    sub[..., :3][write_m] = np.clip(col[write_m], 0.0, 1.0)
    sub[..., 3] = out_a
    sub_h[write_m] = (0.45 + 0.35 * u_c[write_m] + 0.15 * ridge[write_m])


def _save_np_image(name: str, arr: np.ndarray, path: Path, colorspace: str = "sRGB", has_alpha: bool = False) -> bpy.types.Image:
    h, w = arr.shape[:2]
    if arr.shape[-1] == 3:
        rgba = np.concatenate([arr, np.ones((h, w, 1), dtype=np.float32)], axis=-1)
    else:
        rgba = arr
    rgba = np.clip(rgba, 0.0, 1.0).astype(np.float32)
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=has_alpha, float_buffer=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = str(path.resolve())
    img.file_format = "PNG"
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save()
    return img


def generate_species_textures(
    species: str,
    tex_dir: Path,
    seed: int,
    size: int = 512,
) -> Dict[str, bpy.types.Image]:
    """Generate and save bark + foliage PBR textures for a species."""
    rng = np.random.default_rng(seed)
    sp_dir = tex_dir / species
    sp_dir.mkdir(parents=True, exist_ok=True)

    # --- Bark ---
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n1 = _fbm_periodic(size, 6, 3, 4, rng)
    n2 = _fbm_periodic(size, 18, 6, 3, rng)
    n_fine = _fbm_periodic(size, 32, 32, 2, rng)

    if species == "pine":
        plates = np.abs(np.sin((xx * 10.0 + n1 * 0.9) * math.pi * 2.0)) ** 0.55
        breaks = np.abs(np.sin((yy * 4.0 + n2 * 1.4) * math.pi * 2.0)) ** 0.35
        h_bark = np.clip(plates * breaks * 0.78 + n_fine * 0.22, 0.0, 1.0)
        bark_rgb = _hex("#241C16") * (1.0 - h_bark[..., None]) + _hex("#5B4333") * h_bark[..., None]
        lichen = np.clip((_fbm_periodic(size, 10, 10, 3, rng) - 0.72) * 3.5, 0.0, 1.0)
        bark_rgb = bark_rgb * (1.0 - lichen[..., None] * 0.45) + _hex("#5B6342") * (lichen[..., None] * 0.45)
        bark_rough = 0.78 + (1.0 - h_bark) * 0.18
    elif species == "neem":
        furrow = np.abs(np.sin((xx * 14.0 + n1 * 1.2) * math.pi * 2.0)) ** 0.65
        h_bark = np.clip(furrow * 0.68 + n2 * 0.22 + n_fine * 0.10, 0.0, 1.0)
        bark_rgb = _hex("#2B241E") * (1.0 - h_bark[..., None]) + _hex("#56483B") * h_bark[..., None]
        bark_rough = 0.80 + (1.0 - h_bark) * 0.15
    elif species == "sal_teak":
        furrow = np.abs(np.sin((xx * 18.0 + n1 * 0.7) * math.pi * 2.0)) ** 0.5
        h_bark = np.clip(furrow * 0.7 + n2 * 0.2 + n_fine * 0.1, 0.0, 1.0)
        bark_rgb = _hex("#342E28") * (1.0 - h_bark[..., None]) + _hex("#6B6052") * h_bark[..., None]
        bark_rough = 0.82 + (1.0 - h_bark) * 0.14
    elif species == "acacia":
        cracks = np.abs(np.sin((xx * 12.0 + n1 * 1.8) * math.pi * 2.0)) ** 0.75
        h_bark = np.clip(cracks * 0.65 + n2 * 0.2 + n_fine * 0.15, 0.0, 1.0)
        bark_rgb = _hex("#1F1915") * (1.0 - h_bark[..., None]) + _hex("#44362D") * h_bark[..., None]
        bark_rough = 0.84 + (1.0 - h_bark) * 0.13
    elif species == "eucalyptus":
        patch = _fbm_periodic(size, 5, 3, 4, rng)
        peel = np.clip((patch - 0.52) * 5.0, 0.0, 1.0)
        h_bark = np.clip(0.65 + n_fine * 0.15 - peel * 0.35, 0.0, 1.0)
        base = _hex("#8E8B7F") * (1.0 - n1[..., None]) + _hex("#B7B09E") * n1[..., None]
        bark_rgb = base * (1.0 - peel[..., None]) + _hex("#685745") * peel[..., None]
        bark_rough = 0.62 + (1.0 - h_bark) * 0.26
    elif species == "palm":
        rings = np.abs(np.sin((yy * 18.0 + n1 * 0.25) * math.pi * 2.0)) ** 0.45
        h_bark = np.clip(rings * 0.72 + n_fine * 0.28, 0.0, 1.0)
        bark_rgb = _hex("#4B4239") * (1.0 - h_bark[..., None]) + _hex("#7C6D5E") * h_bark[..., None]
        bark_rough = 0.78 + (1.0 - h_bark) * 0.15
    else:  # bamboo
        node_pos = np.mod(yy * 5.0, 1.0)
        node_ring = np.exp(-((node_pos - 0.06) / 0.025) ** 2)
        crevice = np.exp(-((node_pos - 0.02) / 0.015) ** 2)
        h_bark = np.clip(0.55 + node_ring * 0.35 - crevice * 0.45 + n_fine * 0.08, 0.0, 1.0)
        bark_rgb = _hex("#4F6E2A") * (1.0 - n1[..., None] * 0.25) + _hex("#678836") * (n1[..., None] * 0.25)
        bark_rgb = bark_rgb * (1.0 - node_ring[..., None] * 0.75) + _hex("#8C894D") * (node_ring[..., None] * 0.75)
        bark_rgb = bark_rgb * (1.0 - crevice[..., None] * 0.8) + _hex("#2E4118") * (crevice[..., None] * 0.8)
        bark_rough = 0.30 + crevice * 0.18 + node_ring * 0.12

    bark_nrm = _height_to_normal(h_bark, strength=5.0 if species != "bamboo" else 3.2)
    bark_rough_rgb = np.repeat(np.clip(bark_rough, 0.0, 1.0)[..., None], 3, axis=-1)

    # --- Foliage Alpha Atlas ---
    fol_rgba = np.zeros((size, size, 4), dtype=np.float32)
    fol_h = np.zeros((size, size), dtype=np.float32)
    scale = size / 512.0

    if species == "pine":
        c_stem = _hex("#3A2B1F")
        c_in = _hex("#162914")
        c_mid = _hex("#274720")
        c_tip = _hex("#3F6A2E")
        _draw_segment(fol_rgba, fol_h, size * 0.5, size * 0.04, size * 0.5, size * 0.88, 7.0 * scale, 2.5 * scale, c_stem, 0.3)
        for i in range(135):
            t = i / 134.0
            by = size * (0.06 + t * 0.82)
            side = -1.0 if i % 2 == 0 else 1.0
            envelope = math.sin(min(1.0, t * 0.92 + 0.06) * math.pi) ** 0.45
            ang = math.pi * 0.5 + side * (0.42 + (1.0 - t) * 0.68) + rng.uniform(-0.22, 0.22)
            ln = size * (0.20 + 0.22 * envelope) * rng.uniform(0.78, 1.15)
            col_b = c_in * (1.0 - t * 0.45) + c_mid * (t * 0.45)
            _draw_leaf_blade(fol_rgba, fol_h, size * 0.5, by, ang, ln, 20.0 * scale, col_b, c_tip, arch=side * 0.14)
        # Central dense filler needles
        for i in range(55):
            t = i / 54.0
            bx = size * (0.5 + rng.uniform(-0.14, 0.14))
            by = size * (0.14 + t * 0.68)
            ang = math.pi * 0.5 + rng.uniform(-1.0, 1.0)
            _draw_leaf_blade(fol_rgba, fol_h, bx, by, ang, size * rng.uniform(0.16, 0.26), 24.0 * scale, c_in, c_mid, arch=rng.uniform(-0.1, 0.1))
        fol_rough_base = 0.50
    elif species == "palm":
        c_stem = _hex("#4F6E24")
        c_in = _hex("#224216")
        c_mid = _hex("#3A6522")
        c_tip = _hex("#5B8C2E")
        _draw_segment(fol_rgba, fol_h, size * 0.5, size * 0.01, size * 0.5, size * 0.97, 10.5 * scale, 3.0 * scale, c_stem, 0.65)
        for i in range(74):
            t = i / 73.0
            by = size * (0.02 + t * 0.93)
            taper = math.sin(min(1.0, t * 0.92 + 0.08) * math.pi) ** 0.48
            for side in (-1.0, 1.0):
                ang = math.pi * 0.5 + side * (1.18 - t * 0.46) + rng.uniform(-0.04, 0.04)
                ln = size * 0.49 * max(0.32, taper) * rng.uniform(0.92, 1.06)
                cb = c_in * (1.0 - t * 0.4) + c_mid * (t * 0.4)
                _draw_leaf_blade(fol_rgba, fol_h, size * 0.5, by, ang, ln, 18.0 * scale, cb, c_tip, arch=side * 0.18)
        fol_rough_base = 0.35
    elif species == "eucalyptus":
        c_stem = _hex("#665B4B")
        c_in = _hex("#2D4A3D")
        c_mid = _hex("#426658")
        c_tip = _hex("#6E9180")
        for s_idx in range(5):
            sx = size * (0.22 + s_idx * 0.14)
            _draw_segment(fol_rgba, fol_h, sx, size * 0.97, sx + rng.uniform(-25, 25) * scale, size * 0.06, 3.2 * scale, 1.4 * scale, c_stem, 0.3)
            for j in range(22):
                t = j / 21.0
                by = size * (0.08 + t * 0.84)
                side = -1.0 if (j + s_idx) % 2 == 0 else 1.0
                ang = -math.pi * 0.5 + side * rng.uniform(0.14, 0.58)
                cb = c_in if j < 10 else c_mid
                _draw_leaf_blade(fol_rgba, fol_h, sx + rng.uniform(-12, 12) * scale, by, ang, size * rng.uniform(0.24, 0.36), 28.0 * scale, cb, c_tip, arch=side * 0.24)
        fol_rough_base = 0.44
    elif species == "bamboo":
        c_stem = _hex("#4D6E22")
        c_in = _hex("#234716")
        c_mid = _hex("#3B6924")
        c_tip = _hex("#689835")
        for s_idx in range(3):
            sx = size * (0.36 + s_idx * 0.14)
            _draw_segment(fol_rgba, fol_h, sx, size * 0.06, sx + rng.uniform(-35, 35) * scale, size * 0.78, 3.0 * scale, 1.2 * scale, c_stem, 0.3)
        for i in range(48):
            t = i / 47.0
            bx = size * (0.5 + rng.uniform(-0.24, 0.24) * (0.5 + t * 0.5))
            by = size * (0.14 + t * 0.68)
            ang = math.pi * 0.5 + rng.uniform(-1.25, 1.25)
            cb = c_in if i % 2 == 0 else c_mid
            _draw_leaf_blade(fol_rgba, fol_h, bx, by, ang, size * rng.uniform(0.26, 0.40), 26.0 * scale, cb, c_tip, arch=rng.uniform(-0.12, 0.12))
        fol_rough_base = 0.44
    else:  # neem, sal_teak, acacia
        palette = {
            "neem": ("#45382B", "#1F3B15", "#356122", "#629132", 62, 34.0, 0.48),
            "sal_teak": ("#4B3D30", "#1E3814", "#33591E", "#6B8B30", 46, 56.0, 0.42),
            "acacia": ("#332820", "#2A3E18", "#445D25", "#6E8538", 95, 22.0, 0.52),
        }[species]
        c_stem = _hex(palette[0])
        c_in = _hex(palette[1])
        c_mid = _hex(palette[2])
        c_tip = _hex(palette[3])
        count = palette[4]
        leaf_w = palette[5] * scale
        fol_rough_base = palette[6]

        _draw_segment(fol_rgba, fol_h, size * 0.5, size * 0.05, size * 0.5, size * 0.80, 5.0 * scale, 1.8 * scale, c_stem, 0.3)
        for b in range(7):
            bt = 0.16 + b * 0.10
            side = -1.0 if b % 2 == 0 else 1.0
            ex = size * (0.5 + side * rng.uniform(0.24, 0.38))
            ey = size * (bt + rng.uniform(0.08, 0.18))
            _draw_segment(fol_rgba, fol_h, size * 0.5, size * bt, ex, ey, 2.8 * scale, 1.0 * scale, c_stem, 0.3)
        # Dense layered canopy leaves (inner darker -> outer brighter)
        for i in range(count):
            depth_t = i / float(max(count - 1, 1))
            ang = rng.uniform(0.0, math.pi * 2.0)
            rad = size * (0.02 + rng.uniform(0.0, 0.34) * (0.55 + depth_t * 0.45))
            bx = size * 0.5 + math.cos(ang) * rad
            by = size * 0.50 + math.sin(ang) * rad * 0.90
            leaf_ang = math.atan2(by - size * 0.25, bx - size * 0.5) + rng.uniform(-0.85, 0.85)
            ln = size * (0.20 + rng.uniform(0.0, 0.16)) if species != "acacia" else size * rng.uniform(0.14, 0.24)
            col_b = c_in * (1.0 - depth_t * 0.65) + c_mid * (depth_t * 0.65)
            col_t = c_mid * (1.0 - depth_t * 0.7) + c_tip * (depth_t * 0.7)
            _draw_leaf_blade(fol_rgba, fol_h, bx, by, leaf_ang, ln, leaf_w, col_b, col_t, arch=rng.uniform(-0.08, 0.08))

    fol_rgba = _dilate_alpha_rgb(fol_rgba, passes=12)
    fol_nrm = _height_to_normal(fol_h, strength=3.6)
    fol_rough = np.clip(fol_rough_base + (1.0 - fol_h) * 0.18, 0.25, 0.85)
    fol_rough_rgb = np.repeat(fol_rough[..., None], 3, axis=-1)

    return {
        "bark_albedo": _save_np_image(f"{species}_bark_albedo", bark_rgb, sp_dir / "bark_albedo.png", "sRGB", False),
        "bark_normal": _save_np_image(f"{species}_bark_normal", bark_nrm, sp_dir / "bark_normal.png", "Non-Color", False),
        "bark_roughness": _save_np_image(f"{species}_bark_roughness", bark_rough_rgb, sp_dir / "bark_roughness.png", "Non-Color", False),
        "foliage_albedo": _save_np_image(f"{species}_foliage_albedo", fol_rgba, sp_dir / "foliage_albedo.png", "sRGB", True),
        "foliage_normal": _save_np_image(f"{species}_foliage_normal", fol_nrm, sp_dir / "foliage_normal.png", "Non-Color", False),
        "foliage_roughness": _save_np_image(f"{species}_foliage_roughness", fol_rough_rgb, sp_dir / "foliage_roughness.png", "Non-Color", False),
    }


# ---------------------------------------------------------------------------
# Mesh / Attribute Builder Helpers (Z-up Blender -> Y-up glTF attributes)
# ---------------------------------------------------------------------------


def _zup_to_yup(v: Vector) -> Tuple[float, float, float]:
    return (float(v.x), float(v.z), float(-v.y))


class TreeMeshBuilder:
    """Builds a 2-slot tree mesh while tracking per-vertex deformation metadata."""

    def __init__(self, tree_height: float) -> None:
        self.tree_height = max(tree_height, 0.5)
        self.bm = bmesh.new()
        self.uv_layer = self.bm.loops.layers.uv.new("UVMap")
        self.pivots: List[Tuple[float, float, float]] = []
        self.metas: List[Tuple[float, float, float]] = []
        self.bdirs: List[Tuple[float, float, float]] = []

    def _add_vert(
        self,
        pos: Vector,
        pivot_yup: Tuple[float, float, float],
        meta: Tuple[float, float, float],
        bdir_yup: Tuple[float, float, float],
    ) -> bmesh.types.BMVert:
        v = self.bm.verts.new(pos)
        self.pivots.append(pivot_yup)
        self.metas.append(meta)
        self.bdirs.append(bdir_yup)
        return v

    def add_tube(
        self,
        points: Sequence[Vector],
        radii: Sequence[float],
        sides: int,
        branch_id: int,
        pivot: Vector,
        bdir: Vector,
        trunk_h_override: Optional[float] = None,
        uv_v_scale: float = 0.35,
        is_bamboo_culm: bool = False,
        cap_tip: bool = True,
        mat_index: int = 0,
    ) -> None:
        if len(points) < 2:
            return
        total_len = sum((points[i] - points[i - 1]).length for i in range(1, len(points)))
        total_len = max(total_len, 1e-4)
        bdir_n = bdir.normalized() if bdir.length > 1e-5 else Vector((0.0, 0.0, 1.0))
        bdir_yup = (0.0, 1.0, 0.0) if branch_id == 0 else _zup_to_yup(bdir_n)
        pivot_yup_branch = _zup_to_yup(pivot)

        rings: List[List[bmesh.types.BMVert]] = []
        cum_len = 0.0
        for i, p in enumerate(points):
            if i > 0:
                cum_len += (p - points[i - 1]).length
            if i == 0:
                tangent = (points[1] - points[0]).normalized()
            elif i == len(points) - 1:
                tangent = (points[-1] - points[-2]).normalized()
            else:
                tangent = (points[i + 1] - points[i - 1]).normalized()
            up_ref = Vector((1.0, 0.0, 0.0)) if abs(tangent.z) > 0.92 else Vector((0.0, 0.0, 1.0))
            side_x = tangent.cross(up_ref).normalized()
            side_y = tangent.cross(side_x).normalized()
            r = max(radii[i], 0.008)

            if branch_id == 0:
                pv = (0.0, float(p.z), 0.0)
                mt = (0.0, max(0.0, min(1.0, p.z / self.tree_height)), 0.0)
            elif is_bamboo_culm:
                pv = pivot_yup_branch
                mt = (float(branch_id), 0.0, max(0.0, min(1.0, p.z / max(points[-1].z, 0.5))))
            else:
                pv = pivot_yup_branch
                th = trunk_h_override if trunk_h_override is not None else max(0.0, min(1.0, pivot.z / self.tree_height))
                mt = (float(branch_id), th, max(0.0, min(1.0, cum_len / total_len)))

            ring: List[bmesh.types.BMVert] = []
            for s in range(sides):
                ang = (s / float(sides)) * math.pi * 2.0
                off = side_x * (math.cos(ang) * r) + side_y * (math.sin(ang) * r)
                ring.append(self._add_vert(p + off, pv, mt, bdir_yup))
            rings.append(ring)

        cum_v = 0.0
        for i in range(len(rings) - 1):
            if i > 0:
                cum_v += (points[i] - points[i - 1]).length * uv_v_scale
            next_v = cum_v + (points[i + 1] - points[i]).length * uv_v_scale
            r0 = rings[i]
            r1 = rings[i + 1]
            for s in range(sides):
                sn = (s + 1) % sides
                u0 = s / float(sides)
                u1 = (s + 1) / float(sides)
                f = self.bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                f.material_index = mat_index
                f.smooth = True
                for loop, uv in zip(f.loops, ((u0, cum_v), (u1, cum_v), (u1, next_v), (u0, next_v))):
                    loop[self.uv_layer].uv = uv

        if cap_tip:
            tip_ring = rings[-1]
            if len(tip_ring) >= 3:
                f = self.bm.faces.new(tip_ring)
                f.material_index = mat_index
                f.smooth = True

    def add_folded_card(
        self,
        origin: Vector,
        forward: Vector,
        up_hint: Vector,
        length: float,
        width: float,
        segments: int,
        branch_id: int,
        pivot: Vector,
        bdir: Vector,
        fold_deg: float = 20.0,
        arch_drop: float = 0.0,
        trunk_h_override: Optional[float] = None,
        branch_t_override: Optional[float] = None,
        mat_index: int = 1,
    ) -> None:
        fwd = forward.normalized() if forward.length > 1e-5 else Vector((1.0, 0.0, 0.0))
        right = fwd.cross(up_hint)
        if right.length < 1e-4:
            right = fwd.cross(Vector((0.0, 1.0, 0.0)))
        right.normalize()
        up = right.cross(fwd).normalized()

        bdir_n = bdir.normalized() if bdir.length > 1e-5 else fwd
        bdir_yup = _zup_to_yup(bdir_n)
        pivot_yup = _zup_to_yup(pivot)
        th = trunk_h_override if trunk_h_override is not None else max(0.0, min(1.0, pivot.z / self.tree_height))
        fold_z = math.sin(math.radians(fold_deg)) * width * 0.5
        half_w = math.cos(math.radians(fold_deg)) * width * 0.5

        rows: List[Tuple[bmesh.types.BMVert, bmesh.types.BMVert, bmesh.types.BMVert, float]] = []
        for i in range(segments + 1):
            t = i / float(segments)
            center = origin + fwd * (t * length) - up * (arch_drop * t * t)
            bt = branch_t_override if branch_t_override is not None else t
            meta = (float(branch_id), th, max(0.0, min(1.0, bt)))
            v_l = self._add_vert(center - right * half_w + up * fold_z, pivot_yup, meta, bdir_yup)
            v_c = self._add_vert(center, pivot_yup, meta, bdir_yup)
            v_r = self._add_vert(center + right * half_w + up * fold_z, pivot_yup, meta, bdir_yup)
            rows.append((v_l, v_c, v_r, t))

        for i in range(segments):
            l0, c0, r0, v0 = rows[i]
            l1, c1, r1, v1 = rows[i + 1]
            f_left = self.bm.faces.new((l0, c0, c1, l1))
            f_left.material_index = mat_index
            f_left.smooth = True
            for loop, uv in zip(f_left.loops, ((0.0, v0), (0.5, v0), (0.5, v1), (0.0, v1))):
                loop[self.uv_layer].uv = uv
            f_right = self.bm.faces.new((c0, r0, r1, c1))
            f_right.material_index = mat_index
            f_right.smooth = True
            for loop, uv in zip(f_right.loops, ((0.5, v0), (1.0, v0), (1.0, v1), (0.5, v1))):
                loop[self.uv_layer].uv = uv

    def add_leaf_puff(
        self,
        center: Vector,
        base_dir: Vector,
        card_len: float,
        card_wid: float,
        count: int,
        segments: int,
        branch_id: int,
        pivot: Vector,
        bdir: Vector,
        rng: random.Random,
        pitch_bias: float = 0.22,
        pitch_spread: float = 0.42,
        fold_deg: float = 22.0,
        arch_drop: float = 0.28,
        trunk_h_override: Optional[float] = None,
        branch_t_override: Optional[float] = None,
    ) -> None:
        """Add a multi-angle cluster of crossed V-folded cards for volumetric fullness."""
        base_yaw = math.atan2(base_dir.y, base_dir.x)
        for i in range(count):
            yaw = base_yaw + (i / float(max(count, 1))) * math.pi * 2.0 + rng.uniform(-0.35, 0.35)
            pitch = pitch_bias + rng.uniform(-pitch_spread, pitch_spread)
            fwd = Vector((math.cos(yaw), math.sin(yaw), pitch)).normalized()
            jitter = Vector((rng.uniform(-0.32, 0.32), rng.uniform(-0.32, 0.32), rng.uniform(-0.22, 0.25)))
            origin = center + jitter - fwd * (card_len * 0.38)
            self.add_folded_card(
                origin,
                fwd,
                Vector((0.0, 0.0, 1.0)),
                length=card_len * rng.uniform(0.86, 1.16),
                width=card_wid * rng.uniform(0.86, 1.16),
                segments=segments,
                branch_id=branch_id,
                pivot=pivot,
                bdir=bdir,
                fold_deg=fold_deg,
                arch_drop=arch_drop,
                trunk_h_override=trunk_h_override,
                branch_t_override=branch_t_override,
            )

    def to_object(
        self,
        name: str,
        mat_bark: bpy.types.Material,
        mat_foliage: bpy.types.Material,
    ) -> bpy.types.Object:
        mesh = bpy.data.meshes.new(name)
        self.bm.verts.ensure_lookup_table()
        self.bm.to_mesh(mesh)
        self.bm.free()

        # Blender 5.x smooth shading (never call deprecated mesh.use_auto_smooth)
        if len(mesh.polygons) > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

        mesh.materials.append(mat_bark)
        mesh.materials.append(mat_foliage)

        n = len(mesh.vertices)
        for attr_name, data in (
            ("_TREE_PIVOT", self.pivots),
            ("_TREE_META", self.metas),
            ("_TREE_BDIR", self.bdirs),
        ):
            attr = mesh.attributes.new(name=attr_name, type="FLOAT_VECTOR", domain="POINT")
            flat = [coord for vec in data[:n] for coord in vec]
            attr.data.foreach_set("vector", flat)

        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        return obj


# ---------------------------------------------------------------------------
# Species Geometry Generators (all 7 archetypes, LOD0 / LOD1 / LOD2)
# ---------------------------------------------------------------------------


def build_species_mesh(
    species: str,
    lod: int,
    seed: int,
    mat_bark: bpy.types.Material,
    mat_foliage: bpy.types.Material,
    obj_name: str,
) -> Tuple[bpy.types.Object, float]:
    rng = random.Random(seed)
    h_lo, h_hi = SPECIES_PRESETS[species]["height_range"]
    height = rng.uniform(h_lo, h_hi)
    builder = TreeMeshBuilder(height)

    trunk_sides = {0: 8, 1: 6, 2: 5}[lod]
    branch_sides = {0: 5, 1: 4, 2: 3}[lod]
    card_segs = {0: 3, 1: 2, 2: 1}[lod]

    if species == "pine":
        trunk_pts = [
            Vector((rng.uniform(-0.07, 0.07) * (i / 10.0), rng.uniform(-0.07, 0.07) * (i / 10.0), height * (i / 10.0)))
            for i in range(11)
        ]
        trunk_pts[0] = Vector((0.0, 0.0, 0.0))
        trunk_rad = [0.38 * ((1.0 - i / 10.0) ** 0.85) + 0.035 for i in range(11)]
        builder.add_tube(trunk_pts, trunk_rad, trunk_sides, 0, Vector((0, 0, 0)), Vector((0, 0, 1)), mat_index=0)

        whorls = {0: 16, 1: 9, 2: 5}[lod]
        per_whorl = {0: 6, 1: 4, 2: 3}[lod]
        bid = 1
        for w in range(whorls):
            t = 0.16 + (w / max(whorls - 1, 1)) * 0.78
            pz = t * height
            cone = (1.0 - t * 0.88) ** 0.92
            max_reach = cone * 4.4 + 0.45
            for k in range(per_whorl):
                ang = (k / float(per_whorl)) * math.pi * 2.0 + w * 0.58 + rng.uniform(-0.18, 0.18)
                bdir = Vector((math.cos(ang), math.sin(ang), -0.26 + t * 0.28)).normalized()
                piv = Vector((0.0, 0.0, pz))
                b_len = max_reach * rng.uniform(0.84, 1.14)
                pts = [piv, piv + bdir * (b_len * 0.52) + Vector((0, 0, -0.25)), piv + bdir * b_len + Vector((0, 0, -0.18))]
                builder.add_tube(pts, [0.075 * (1.0 - t * 0.55), 0.04, 0.016], branch_sides, bid, piv, bdir, mat_index=0)
                c_count = {0: 4, 1: 2, 2: 1}[lod]
                for c in range(c_count):
                    ct = 0.20 + c * (0.68 / max(c_count, 1))
                    c_ori = piv + bdir * (b_len * ct)
                    builder.add_folded_card(
                        c_ori,
                        bdir + Vector((rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), -0.12 + t * 0.22)),
                        Vector((0, 0, 1)),
                        length=2.1 + cone * 1.45,
                        width=1.85 + cone * 1.35,
                        segments=card_segs,
                        branch_id=bid,
                        pivot=piv,
                        bdir=bdir,
                        fold_deg=26.0,
                        arch_drop=0.32,
                    )
                bid += 1
        # Dense conical apex spire
        builder.add_leaf_puff(
            Vector((0, 0, height - 1.1)),
            Vector((1, 0, 0.8)),
            card_len=2.1,
            card_wid=1.55,
            count={0: 5, 1: 3, 2: 2}[lod],
            segments=1,
            branch_id=0,
            pivot=Vector((0, 0, height - 1.1)),
            bdir=Vector((0, 0, 1)),
            rng=rng,
            pitch_bias=0.75,
            pitch_spread=0.25,
            fold_deg=22.0,
            arch_drop=0.12,
        )

    elif species in ("neem", "sal_teak", "acacia", "eucalyptus"):
        fork_ratio = {"neem": 0.30, "sal_teak": 0.42, "acacia": 0.26, "eucalyptus": 0.48}[species]
        fork_count = {"neem": 5, "sal_teak": 5, "acacia": 6, "eucalyptus": 4}[species]
        base_rad = {"neem": 0.46, "sal_teak": 0.42, "acacia": 0.36, "eucalyptus": 0.35}[species]
        spread = {"neem": 5.2, "sal_teak": 4.8, "acacia": 5.4, "eucalyptus": 3.4}[species]

        fork_z = height * fork_ratio
        sway_x = rng.uniform(-0.32, 0.32)
        sway_y = rng.uniform(-0.32, 0.32)
        trunk_pts = [
            Vector((0.0, 0.0, 0.0)),
            Vector((sway_x * 0.4, sway_y * 0.4, fork_z * 0.5)),
            Vector((sway_x, sway_y, fork_z)),
        ]
        builder.add_tube(trunk_pts, [base_rad, base_rad * 0.78, base_rad * 0.62], trunk_sides, 0, Vector((0, 0, 0)), Vector((0, 0, 1)))

        bid = 1
        sub_per_scaffold = {0: 6, 1: 4, 2: 2}[lod]
        for s_i in range(fork_count):
            ang = (s_i / float(fork_count)) * math.pi * 2.0 + rng.uniform(-0.22, 0.22)
            elev = {"neem": 0.72, "sal_teak": 1.02, "acacia": 0.40, "eucalyptus": 1.22}[species]
            s_dir = Vector((math.cos(ang), math.sin(ang), elev + rng.uniform(-0.1, 0.14))).normalized()
            s_len = height * (1.0 - fork_ratio) * rng.uniform(0.65, 0.85)
            p_start = trunk_pts[-1]
            p_mid = p_start + s_dir * (s_len * 0.55)
            p_end = p_start + s_dir * s_len
            builder.add_tube([p_start, p_mid, p_end], [base_rad * 0.44, base_rad * 0.28, base_rad * 0.16], branch_sides, 0, p_start, s_dir)

            for k in range(sub_per_scaffold):
                kt = 0.28 + (k / max(sub_per_scaffold - 1, 1)) * 0.72
                piv = p_start.lerp(p_end, kt)
                sub_ang = ang + rng.uniform(-0.95, 0.95)
                sub_elev = {"neem": 0.36, "sal_teak": 0.52, "acacia": 0.12, "eucalyptus": 0.28}[species]
                bdir = Vector((math.cos(sub_ang), math.sin(sub_ang), sub_elev)).normalized()
                b_len = spread * rng.uniform(0.45, 0.82)
                b_end = piv + bdir * b_len
                builder.add_tube([piv, piv.lerp(b_end, 0.55) + Vector((0, 0, 0.22)), b_end], [0.095, 0.055, 0.022], max(3, branch_sides - 1), bid, piv, bdir)

                puff_n = {0: 4, 1: 2, 2: 1}[lod]
                if species == "eucalyptus":
                    builder.add_leaf_puff(
                        b_end,
                        bdir,
                        card_len=3.2,
                        card_wid=2.0,
                        count=puff_n,
                        segments=card_segs,
                        branch_id=bid,
                        pivot=piv,
                        bdir=bdir,
                        rng=rng,
                        pitch_bias=-0.62,
                        pitch_spread=0.25,
                        fold_deg=20.0,
                        arch_drop=0.65,
                    )
                elif species == "acacia":
                    # Flat-topped umbrella canopy mat
                    builder.add_leaf_puff(
                        b_end + Vector((0, 0, 0.35)),
                        bdir,
                        card_len=3.6,
                        card_wid=3.3,
                        count=puff_n,
                        segments=card_segs,
                        branch_id=bid,
                        pivot=piv,
                        bdir=bdir,
                        rng=rng,
                        pitch_bias=0.04,
                        pitch_spread=0.12,
                        fold_deg=8.0,
                        arch_drop=0.15,
                    )
                else:
                    # Lush rounded neem / sal_teak dome puffs
                    builder.add_leaf_puff(
                        b_end,
                        bdir,
                        card_len=3.6 if species == "sal_teak" else 3.4,
                        card_wid=3.2 if species == "sal_teak" else 3.0,
                        count=puff_n,
                        segments=card_segs,
                        branch_id=bid,
                        pivot=piv,
                        bdir=bdir,
                        rng=rng,
                        pitch_bias=0.20,
                        pitch_spread=0.45,
                        fold_deg=24.0,
                        arch_drop=0.28,
                    )
                    if lod == 0 and k % 2 == 0:
                        builder.add_leaf_puff(
                            piv.lerp(b_end, 0.55) + Vector((0, 0, 0.4)),
                            bdir,
                            card_len=2.8,
                            card_wid=2.5,
                            count=2,
                            segments=max(1, card_segs - 1),
                            branch_id=bid,
                            pivot=piv,
                            bdir=bdir,
                            rng=rng,
                            pitch_bias=0.18,
                            pitch_spread=0.40,
                            fold_deg=22.0,
                            arch_drop=0.24,
                        )
                bid += 1

    elif species == "palm":
        segs = {0: 16, 1: 10, 2: 6}[lod]
        lean_ang = rng.uniform(0.0, math.pi * 2.0)
        lean_amp = rng.uniform(0.85, 1.85)
        trunk_pts = []
        trunk_rad = []
        for i in range(segs + 1):
            t = i / float(segs)
            lean = (t ** 1.55) * lean_amp
            trunk_pts.append(Vector((math.cos(lean_ang) * lean, math.sin(lean_ang) * lean, t * height)))
            flare = 0.08 * ((1.0 - t) ** 4.0)
            trunk_rad.append(0.32 * (1.0 - t * 0.46) + 0.045 + flare)
        builder.add_tube(trunk_pts, trunk_rad, trunk_sides, 0, Vector((0, 0, 0)), Vector((0, 0, 1)))

        crown = trunk_pts[-1]
        # Small coconut cluster under crownshaft
        for ci in range(4 if lod == 0 else 2):
            cang = (ci / 4.0) * math.pi * 2.0
            cpos = crown + Vector((math.cos(cang) * 0.28, math.sin(cang) * 0.28, -0.35))
            builder.add_tube([cpos - Vector((0, 0, 0.14)), cpos + Vector((0, 0, 0.14))], [0.12, 0.08], 5, 0, crown, Vector((0, 0, 1)), mat_index=0)

        frond_count = {0: 22, 1: 14, 2: 8}[lod]
        frond_segs = {0: 7, 1: 4, 2: 2}[lod]
        for i in range(frond_count):
            ang = (i / float(frond_count)) * math.pi * 2.0 + rng.uniform(-0.10, 0.10)
            layer_t = i / float(max(frond_count - 1, 1))
            elev = -0.22 + layer_t * 0.88
            bdir = Vector((math.cos(ang), math.sin(ang), elev)).normalized()
            piv = crown + Vector((0, 0, -0.38 + layer_t * 0.52))
            builder.add_folded_card(
                piv,
                bdir,
                Vector((0, 0, 1)),
                length=rng.uniform(4.4, 5.5),
                width=1.85,
                segments=frond_segs,
                branch_id=i + 1,
                pivot=piv,
                bdir=bdir,
                fold_deg=28.0,
                arch_drop=1.95 * (1.20 - layer_t * 0.42),
                trunk_h_override=0.88 + layer_t * 0.12,
            )

    else:  # bamboo multi-culm clump
        builder.add_tube(
            [Vector((0, 0, 0.0)), Vector((0, 0, 0.28))],
            [0.95, 0.62],
            trunk_sides,
            0,
            Vector((0, 0, 0)),
            Vector((0, 0, 1)),
        )
        culms = {0: 14, 1: 9, 2: 6}[lod]
        c_segs = {0: 9, 1: 6, 2: 4}[lod]
        for i in range(culms):
            ang = (i / float(culms)) * math.pi * 2.0 + rng.uniform(-0.22, 0.22)
            rad = rng.uniform(0.20, 1.05)
            cx = math.cos(ang) * rad
            cy = math.sin(ang) * rad
            culm_h = height * rng.uniform(0.75, 1.06)
            flare = rng.uniform(1.1, 2.8)
            bdir = Vector((math.cos(ang), math.sin(ang), 0.1)).normalized()
            piv = Vector((cx, cy, 0.0))
            pts = []
            rads = []
            for s in range(c_segs + 1):
                t = s / float(c_segs)
                out = (t ** 1.65) * flare
                pts.append(Vector((cx + math.cos(ang) * out, cy + math.sin(ang) * out, t * culm_h)))
                rads.append(0.08 * (1.0 - t * 0.52) + 0.018)
            builder.add_tube(
                pts,
                rads,
                max(4, branch_sides),
                i + 1,
                piv,
                bdir,
                uv_v_scale=0.22,
                is_bamboo_culm=True,
            )
            spray_count = {0: 6, 1: 3, 2: 1}[lod]
            for j in range(spray_count):
                st = 0.36 + (j / max(spray_count, 1)) * 0.60
                idx = min(len(pts) - 1, int(st * (len(pts) - 1)))
                s_pos = pts[idx]
                s_ang = ang + rng.uniform(-0.95, 0.95)
                s_dir = Vector((math.cos(s_ang), math.sin(s_ang), 0.20)).normalized()
                builder.add_leaf_puff(
                    s_pos,
                    s_dir,
                    card_len=2.65,
                    card_wid=1.95,
                    count={0: 2, 1: 2, 2: 1}[lod],
                    segments=max(1, card_segs - 1),
                    branch_id=i + 1,
                    pivot=piv,
                    bdir=bdir,
                    rng=rng,
                    pitch_bias=0.14,
                    pitch_spread=0.32,
                    fold_deg=20.0,
                    arch_drop=0.45,
                    trunk_h_override=0.0,
                    branch_t_override=max(0.0, min(1.0, s_pos.z / max(culm_h, 0.5))),
                )

    obj = builder.to_object(obj_name, mat_bark, mat_foliage)
    return obj, height


# ---------------------------------------------------------------------------
# Materials, Debug Color Node Group & Geometry Nodes Preview Modifier
# ---------------------------------------------------------------------------


def _set_bsdf_input(bsdf: bpy.types.Node, name: str, value: Any) -> None:
    if name in bsdf.inputs:
        bsdf.inputs[name].default_value = value


def _link_to_bsdf(links: bpy.types.NodeLinks, out_socket: bpy.types.NodeSocket, bsdf: bpy.types.Node, name: str) -> None:
    if name in bsdf.inputs:
        links.new(out_socket, bsdf.inputs[name])


def get_or_create_debug_node_group() -> bpy.types.NodeTree:
    name = "NG_TreeDebugColor"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]

    ng = bpy.data.node_groups.new(name=name, type="ShaderNodeTree")
    ng.interface.new_socket("Base Color", in_out="INPUT", socket_type="NodeSocketColor")
    dbg_in = ng.interface.new_socket("Debug Mode", in_out="INPUT", socket_type="NodeSocketFloat")
    dbg_in.default_value = 0.0
    dbg_in.min_value = 0.0
    dbg_in.max_value = 3.0
    ng.interface.new_socket("Color", in_out="OUTPUT", socket_type="NodeSocketColor")

    nodes = ng.nodes
    links = ng.links
    n_in = nodes.new("NodeGroupInput")
    n_in.location = (-800, 0)
    n_out = nodes.new("NodeGroupOutput")
    n_out.location = (550, 0)

    n_attr = nodes.new("ShaderNodeAttribute")
    n_attr.attribute_name = "_TREE_META"
    n_attr.location = (-800, -260)

    n_sep = nodes.new("ShaderNodeSeparateXYZ")
    n_sep.location = (-580, -260)
    links.new(n_attr.outputs["Vector"], n_sep.inputs["Vector"])

    # BranchId color ramp (normalized mod 1)
    n_mul = nodes.new("ShaderNodeMath")
    n_mul.operation = "MULTIPLY"
    n_mul.inputs[1].default_value = 0.17
    n_mul.location = (-360, -140)
    links.new(n_sep.outputs["X"], n_mul.inputs[0])

    n_wrap = nodes.new("ShaderNodeMath")
    n_wrap.operation = "FRACT"
    n_wrap.location = (-180, -140)
    links.new(n_mul.outputs["Value"], n_wrap.inputs[0])

    n_hsv = nodes.new("ShaderNodeCombineColor")
    n_hsv.mode = "HSV"
    n_hsv.inputs["Green"].default_value = 0.78
    n_hsv.inputs["Blue"].default_value = 0.92
    n_hsv.location = (-10, -140)
    links.new(n_wrap.outputs["Value"], n_hsv.inputs["Red"])

    # TrunkHeight (blue -> yellow)
    n_mix_h = nodes.new("ShaderNodeMix")
    n_mix_h.data_type = "RGBA"
    n_mix_h.inputs["A"].default_value = (0.08, 0.32, 0.72, 1.0)
    n_mix_h.inputs["B"].default_value = (0.95, 0.80, 0.22, 1.0)
    n_mix_h.location = (-180, -340)
    links.new(n_sep.outputs["Y"], n_mix_h.inputs["Factor"])

    # BranchT (green -> red)
    n_mix_t = nodes.new("ShaderNodeMix")
    n_mix_t.data_type = "RGBA"
    n_mix_t.inputs["A"].default_value = (0.10, 0.55, 0.35, 1.0)
    n_mix_t.inputs["B"].default_value = (0.95, 0.25, 0.20, 1.0)
    n_mix_t.location = (-180, -540)
    links.new(n_sep.outputs["Z"], n_mix_t.inputs["Factor"])

    # Mode switches
    def _gt(val: float, loc_y: float) -> bpy.types.Node:
        g = nodes.new("ShaderNodeMath")
        g.operation = "GREATER_THAN"
        g.inputs[1].default_value = val
        g.location = (0, loc_y)
        links.new(n_in.outputs["Debug Mode"], g.inputs[0])
        return g

    g1 = _gt(0.5, 120)
    g2 = _gt(1.5, -20)
    g3 = _gt(2.5, -160)

    m1 = nodes.new("ShaderNodeMix")
    m1.data_type = "RGBA"
    m1.location = (160, 80)
    links.new(g1.outputs["Value"], m1.inputs["Factor"])
    links.new(n_in.outputs["Base Color"], m1.inputs["A"])
    links.new(n_hsv.outputs["Color"], m1.inputs["B"])

    m2 = nodes.new("ShaderNodeMix")
    m2.data_type = "RGBA"
    m2.location = (280, 40)
    links.new(g2.outputs["Value"], m2.inputs["Factor"])
    links.new(m1.outputs["Result"], m2.inputs["A"])
    links.new(n_mix_h.outputs["Result"], m2.inputs["B"])

    m3 = nodes.new("ShaderNodeMix")
    m3.data_type = "RGBA"
    m3.location = (400, 0)
    links.new(g3.outputs["Value"], m3.inputs["Factor"])
    links.new(m2.outputs["Result"], m3.inputs["A"])
    links.new(n_mix_t.outputs["Result"], m3.inputs["B"])

    links.new(m3.outputs["Result"], n_out.inputs["Color"])
    return ng


def build_species_materials(
    species: str,
    images: Dict[str, bpy.types.Image],
    debug_ng: bpy.types.NodeTree,
) -> Tuple[bpy.types.Material, bpy.types.Material]:
    def _make_mat(suffix: str, is_foliage: bool) -> bpy.types.Material:
        mat_name = f"Mat_{species}_{suffix}"
        mat = bpy.data.materials.new(mat_name)
        mat.use_nodes = True
        mat.use_backface_culling = not is_foliage
        if bpy.app.version >= (4, 2, 0):
            if hasattr(mat, "surface_render_method"):
                mat.surface_render_method = "DITHERED"
        else:
            if hasattr(mat, "blend_method"):
                mat.blend_method = "CLIP" if is_foliage else "OPAQUE"
            if hasattr(mat, "alpha_threshold"):
                mat.alpha_threshold = 0.45

        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        nodes.clear()

        n_out = nodes.new("ShaderNodeOutputMaterial")
        n_out.location = (600, 0)
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.location = (240, 0)
        links.new(bsdf.outputs["BSDF"], n_out.inputs["Surface"])

        prefix = "foliage" if is_foliage else "bark"
        n_alb = nodes.new("ShaderNodeTexImage")
        n_alb.image = images[f"{prefix}_albedo"]
        n_alb.location = (-460, 220)

        n_dbg = nodes.new("ShaderNodeGroup")
        n_dbg.node_tree = debug_ng
        n_dbg.location = (-100, 220)
        n_dbg.inputs["Debug Mode"].default_value = 0.0
        links.new(n_alb.outputs["Color"], n_dbg.inputs["Base Color"])
        _link_to_bsdf(links, n_dbg.outputs["Color"], bsdf, "Base Color")

        n_rgh = nodes.new("ShaderNodeTexImage")
        n_rgh.image = images[f"{prefix}_roughness"]
        n_rgh.location = (-460, -40)
        _link_to_bsdf(links, n_rgh.outputs["Color"], bsdf, "Roughness")

        n_nrm_tex = nodes.new("ShaderNodeTexImage")
        n_nrm_tex.image = images[f"{prefix}_normal"]
        n_nrm_tex.location = (-460, -320)
        n_nrm = nodes.new("ShaderNodeNormalMap")
        n_nrm.location = (-100, -320)
        n_nrm.inputs["Strength"].default_value = 0.85 if is_foliage else 1.0
        links.new(n_nrm_tex.outputs["Color"], n_nrm.inputs["Color"])
        _link_to_bsdf(links, n_nrm.outputs["Normal"], bsdf, "Normal")

        if is_foliage:
            n_clip = nodes.new("ShaderNodeMath")
            n_clip.operation = "GREATER_THAN"
            n_clip.inputs[1].default_value = 0.45
            n_clip.location = (-100, 40)
            links.new(n_alb.outputs["Alpha"], n_clip.inputs[0])
            _link_to_bsdf(links, n_clip.outputs["Value"], bsdf, "Alpha")
            _set_bsdf_input(bsdf, "Subsurface Weight", 0.12)
        else:
            _set_bsdf_input(bsdf, "Specular IOR Level", 0.35 if species != "bamboo" else 0.55)

        return mat

    return _make_mat("Bark", False), _make_mat("Foliage", True)


def get_or_create_deform_geonodes() -> bpy.types.NodeTree:
    """Create a Geometry Nodes modifier group exposing GPU tree deformation parameters."""
    name = "GN_TreeDeformPreview"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]

    ng = bpy.data.node_groups.new(name=name, type="GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")

    params = [
        ("Enable Deform", "NodeSocketBool", False),
        ("Seed Salt", "NodeSocketInt", 101),
        ("Tree Height", "NodeSocketFloat", 16.0),
        ("Max Turn Rad", "NodeSocketFloat", 0.45),
        ("Droop Max", "NodeSocketFloat", 0.30),
        ("Frond Arch", "NodeSocketFloat", 0.12),
        ("Sun Stretch", "NodeSocketFloat", 0.30),
        ("Prune Bottom", "NodeSocketFloat", 0.15),
        ("Prune Top", "NodeSocketFloat", 0.08),
        ("Max Bend", "NodeSocketFloat", 0.90),
        ("Bend Exponent", "NodeSocketFloat", 2.0),
        ("Wind Strength", "NodeSocketFloat", 0.25),
        ("Time", "NodeSocketFloat", 0.0),
    ]
    for p_name, p_type, default in params:
        sock = ng.interface.new_socket(p_name, in_out="INPUT", socket_type=p_type)
        sock.default_value = default

    nodes = ng.nodes
    links = ng.links
    n_in = nodes.new("NodeGroupInput")
    n_in.location = (-800, 0)
    n_out = nodes.new("NodeGroupOutput")
    n_out.location = (600, 0)

    # Read _TREE_META (x=branchId, y=trunkHeight, z=branchT)
    n_meta = nodes.new("GeometryNodeInputNamedAttribute")
    n_meta.data_type = "FLOAT_VECTOR"
    n_meta.inputs["Name"].default_value = "_TREE_META"
    n_meta.location = (-600, -240)

    n_sep = nodes.new("ShaderNodeSeparateXYZ")
    n_sep.location = (-380, -240)
    links.new(n_meta.outputs["Attribute"], n_sep.inputs["Vector"])

    # Simple live bend + wind sway preview offset driven by trunkHeight^bendExponent
    n_pow = nodes.new("ShaderNodeMath")
    n_pow.operation = "POWER"
    n_pow.location = (-160, -240)
    links.new(n_sep.outputs["Y"], n_pow.inputs[0])
    links.new(n_in.outputs["Bend Exponent"], n_pow.inputs[1])

    n_sin = nodes.new("ShaderNodeMath")
    n_sin.operation = "SINE"
    n_sin.location = (-380, -440)
    links.new(n_in.outputs["Time"], n_sin.inputs[0])

    n_sway = nodes.new("ShaderNodeMath")
    n_sway.operation = "MULTIPLY"
    n_sway.location = (-160, -420)
    links.new(n_sin.outputs["Value"], n_sway.inputs[0])
    links.new(n_in.outputs["Wind Strength"], n_sway.inputs[1])

    n_total = nodes.new("ShaderNodeMath")
    n_total.operation = "ADD"
    n_total.location = (40, -320)
    links.new(n_in.outputs["Max Bend"], n_total.inputs[0])
    links.new(n_sway.outputs["Value"], n_total.inputs[1])

    n_dx = nodes.new("ShaderNodeMath")
    n_dx.operation = "MULTIPLY"
    n_dx.location = (200, -260)
    links.new(n_pow.outputs["Value"], n_dx.inputs[0])
    links.new(n_total.outputs["Value"], n_dx.inputs[1])

    n_vec = nodes.new("ShaderNodeCombineXYZ")
    n_vec.location = (360, -260)
    links.new(n_dx.outputs["Value"], n_vec.inputs["X"])

    n_set_pos = nodes.new("GeometryNodeSetPosition")
    n_set_pos.location = (240, 80)
    links.new(n_in.outputs["Geometry"], n_set_pos.inputs["Geometry"])
    links.new(n_in.outputs["Enable Deform"], n_set_pos.inputs["Selection"])
    links.new(n_vec.outputs["Vector"], n_set_pos.inputs["Offset"])

    links.new(n_set_pos.outputs["Geometry"], n_out.inputs["Geometry"])
    return ng


def attach_deform_modifier(obj: bpy.types.Object, gn_group: bpy.types.NodeTree, species: str, height: float) -> None:
    preset = SPECIES_PRESETS[species]
    mod = obj.modifiers.new(name="GN_TreeDeformPreview", type="NODES")
    mod.node_group = gn_group
    # Set default socket values on the modifier
    key_map = {
        "Enable Deform": False,
        "Seed Salt": int(preset["seed_salt"]),
        "Tree Height": float(height),
        "Max Turn Rad": float(preset["uMaxTurnRad"]),
        "Droop Max": float(preset["uDroopMax"]),
        "Frond Arch": float(preset["uFrondArch"]),
        "Sun Stretch": float(preset["uSunStretch"]),
        "Prune Bottom": float(preset["uPruneBottom"]),
        "Prune Top": float(preset["uPruneTop"]),
        "Max Bend": float(preset["uMaxBend"]),
        "Bend Exponent": float(preset["uBendExponent"]),
        "Wind Strength": 0.28,
        "Time": 0.0,
    }
    for item in gn_group.interface.items_tree:
        if item.item_type == "SOCKET" and item.in_out == "INPUT" and item.name in key_map:
            val = key_map[item.name]
            try:
                if hasattr(mod, "properties") and item.identifier in mod.properties:
                    mod.properties[item.identifier] = val
                else:
                    mod[item.identifier] = val
            except Exception:
                # Blender 5.x NodesModifier stores inputs via typed properties if exposed
                pass


# ---------------------------------------------------------------------------
# Clearance Test Corridor & Studio Setup
# ---------------------------------------------------------------------------


def build_clearance_corridor_collection(col: bpy.types.Collection, test_summary: Dict[str, Any]) -> None:
    def _mat(name: str, rgba: Tuple[float, float, float, float], rough: float = 0.88) -> bpy.types.Material:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            _set_bsdf_input(bsdf, "Base Color", rgba)
            _set_bsdf_input(bsdf, "Roughness", rough)
        return m

    mat_ballast = _mat("Mat_Clearance_Ballast", (0.28, 0.26, 0.24, 1.0), 0.95)
    mat_rail = _mat("Mat_Clearance_Rail", (0.48, 0.50, 0.53, 1.0), 0.35)
    mat_bldg = _mat("Mat_Clearance_Building", (0.68, 0.34, 0.24, 1.0), 0.82)
    mat_ok = _mat("Mat_Clearance_Allowed", (0.18, 0.72, 0.28, 1.0), 0.6)
    mat_blk = _mat("Mat_Clearance_Blocked", (0.86, 0.20, 0.16, 1.0), 0.6)

    offset_y = -48.0
    tracks = test_summary["tracks"]
    obbs = test_summary["obbs"]

    for i, tr in enumerate(tracks):
        tx = tr["a"][0]
        bpy.ops.mesh.primitive_plane_add(size=1.0, location=(tx, offset_y, 0.02))
        ballast = bpy.context.active_object
        ballast.name = f"Track_{i + 1}_Ballast"
        ballast.scale = (tr["ballast_half_width"] * 2.0, 80.0, 1.0)
        ballast.data.materials.append(mat_ballast)
        _move_to_collection(ballast, col)

        for side in (-0.838, 0.838):
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(tx + side, offset_y, 0.12))
            rail = bpy.context.active_object
            rail.name = f"Track_{i + 1}_Rail_{'L' if side < 0 else 'R'}"
            rail.scale = (0.09, 80.0, 0.16)
            rail.data.materials.append(mat_rail)
            _move_to_collection(rail, col)

    b = obbs[0]
    bpy.ops.mesh.primitive_cube_add(
        size=1.0,
        location=(b["center"][0], offset_y + b["center"][1], 3.0),
        rotation=(0.0, 0.0, b["angle_rad"]),
    )
    bldg = bpy.context.active_object
    bldg.name = "Station_OBB_45deg"
    bldg.scale = (b["half_extents"][0] * 2.0, b["half_extents"][1] * 2.0, 6.0)
    bldg.data.materials.append(mat_bldg)
    _move_to_collection(bldg, col)

    # Scatter probe grid showing allowed (green) vs blocked (red) for trees
    for ix in range(-18, 36, 3):
        for iy in range(-18, 19, 4):
            res = check_placement_clearance(float(ix), float(iy), "tree", tracks=tracks, obbs=obbs, species="palm", instance_scale=1.18)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.45, location=(float(ix), offset_y + float(iy), 0.45))
            sp = bpy.context.active_object
            sp.name = f"Probe_{ix}_{iy}"
            sp.data.materials.append(mat_ok if res["allowed"] else mat_blk)
            _move_to_collection(sp, col)


def _move_to_collection(obj: bpy.types.Object, col: bpy.types.Collection) -> None:
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def setup_studio(scene: bpy.types.Scene, col: bpy.types.Collection) -> bpy.types.Object:
    scene.render.engine = "BLENDER_EEVEE" if bpy.app.version >= (4, 2, 0) else "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 900
    scene.render.image_settings.file_format = "PNG"

    # Soft sky world
    world = bpy.data.worlds.new("BRS_Studio_World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.58, 0.72, 0.88, 1.0)
        bg.inputs["Strength"].default_value = 0.75

    # Ground plane
    bpy.ops.mesh.primitive_plane_add(size=160.0, location=(0.0, 0.0, 0.0))
    ground = bpy.context.active_object
    ground.name = "Studio_Ground"
    gm = bpy.data.materials.new("Mat_Studio_Ground")
    gm.use_nodes = True
    gbsdf = gm.node_tree.nodes.get("Principled BSDF")
    if gbsdf:
        _set_bsdf_input(gbsdf, "Base Color", (0.29, 0.33, 0.24, 1.0))
        _set_bsdf_input(gbsdf, "Roughness", 0.94)
    ground.data.materials.append(gm)
    _move_to_collection(ground, col)

    # Sun lamp
    sun_data = bpy.data.lights.new("Studio_Sun", type="SUN")
    sun_data.energy = 3.2
    sun_data.color = (1.0, 0.96, 0.88)
    sun = bpy.data.objects.new("Studio_Sun", sun_data)
    sun.rotation_euler = (math.radians(48.0), math.radians(16.0), math.radians(38.0))
    col.objects.link(sun)

    # Fill lamp
    fill_data = bpy.data.lights.new("Studio_Fill", type="AREA")
    fill_data.energy = 2600.0
    fill_data.size = 40.0
    fill_data.color = (0.80, 0.90, 1.0)
    fill = bpy.data.objects.new("Studio_Fill", fill_data)
    fill.location = (-20.0, -30.0, 26.0)
    fill.rotation_euler = (math.radians(55.0), 0.0, math.radians(-25.0))
    col.objects.link(fill)

    # Lineup Camera
    cam_data = bpy.data.cameras.new("Camera_Lineup")
    cam_data.lens = 35.0
    cam_data.clip_end = 500.0
    cam = bpy.data.objects.new("Camera_Lineup", cam_data)
    cam.location = (0.0, -76.0, 15.5)
    cam.rotation_euler = (math.radians(82.0), 0.0, 0.0)
    col.objects.link(cam)
    scene.camera = cam
    return cam


# ---------------------------------------------------------------------------
# Main Build Entrypoint
# ---------------------------------------------------------------------------


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Build procedural multi-species trees .blend pack.")
    parser.add_argument("--output", default="./assets/trees/procedural_pack")
    parser.add_argument("--species", default="all")
    parser.add_argument("--variants", type=int, default=2)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--tex-size", type=int, default=512)
    parser.add_argument("--render-previews", action="store_true")
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args()
    out_root = Path(args.output).resolve()
    tex_dir = out_root / "textures"
    preview_dir = out_root / "previews"
    out_root.mkdir(parents=True, exist_ok=True)
    tex_dir.mkdir(parents=True, exist_ok=True)
    preview_dir.mkdir(parents=True, exist_ok=True)

    species_list = ALL_SPECIES if args.species == "all" else [s.strip() for s in args.species.split(",") if s.strip() in ALL_SPECIES]
    if not species_list:
        raise ValueError(f"No valid species requested from: {args.species}")

    # Clean scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    scene = bpy.context.scene
    root_col = scene.collection

    col_lod1 = bpy.data.collections.new("LOD1_Archive")
    col_lod2 = bpy.data.collections.new("LOD2_Archive")
    col_clearance = bpy.data.collections.new("Clearance_Test_Corridor")
    col_studio = bpy.data.collections.new("Studio_Lighting")
    for c in (col_lod1, col_lod2, col_clearance, col_studio):
        root_col.children.link(c)

    # Hide LOD1 / LOD2 archives from viewport render so lineup is crisp
    col_lod1.hide_viewport = True
    col_lod1.hide_render = True
    col_lod2.hide_viewport = True
    col_lod2.hide_render = True

    debug_ng = get_or_create_debug_node_group()
    gn_deform = get_or_create_deform_geonodes()

    manifest: Dict[str, Any] = {
        "blender_version": list(bpy.app.version),
        "species": {},
        "clearance_config": str((out_root / "clearance_config.json").resolve()),
    }

    for sp_idx, species in enumerate(species_list):
        print(f"[build_procedural_trees] Building {species} ({sp_idx + 1}/{len(species_list)})...")
        sp_col = bpy.data.collections.new(f"Species_{species}")
        root_col.children.link(sp_col)

        images = generate_species_textures(species, tex_dir, seed=args.seed + sp_idx * 97, size=args.tex_size)
        mat_bark, mat_fol = build_species_materials(species, images, debug_ng)

        base_x = SPECIES_PRESETS[species]["lineup_x"]
        tri_counts: Dict[str, int] = {}
        heights: Dict[str, float] = {}

        for v_idx in range(args.variants):
            v_seed = args.seed + sp_idx * 1009 + v_idx * 131
            var_tag = f"var_{v_idx + 1:02d}"
            y_pos = 0.0 if v_idx == 0 else 14.0 + (v_idx - 1) * 14.0

            for lod in (0, 1, 2):
                obj_name = f"{species}_{var_tag}_lod{lod}"
                obj, h = build_species_mesh(species, lod, v_seed, mat_bark, mat_fol, obj_name)
                obj.location = (base_x, y_pos, 0.0)
                attach_deform_modifier(obj, gn_deform, species, h)

                if lod == 0:
                    sp_col.objects.link(obj)
                elif lod == 1:
                    col_lod1.objects.link(obj)
                else:
                    col_lod2.objects.link(obj)

                tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
                tri_counts[f"{var_tag}_lod{lod}"] = tris
                heights[f"{var_tag}_lod{lod}"] = round(h, 3)

        manifest["species"][species] = {
            "recommended_uniforms": {
                k: v for k, v in SPECIES_PRESETS[species].items() if k not in ("height_range", "lineup_x")
            },
            "heights_m": heights,
            "triangle_counts": tri_counts,
            "material_count": 2,
            "textures": [k for k in images.keys()],
        }

    # Emit clearance config & run self-tests + build mock corridor
    emit_clearance_config(out_root / "clearance_config.json")
    test_summary = run_clearance_self_tests()
    build_clearance_corridor_collection(col_clearance, test_summary)
    manifest["clearance_self_tests"] = {
        k: v for k, v in test_summary.items() if k not in ("tracks", "obbs")
    }

    cam_lineup = setup_studio(scene, col_studio)

    # Pack all generated textures directly inside the single .blend file
    bpy.ops.file.pack_all()

    blend_path = out_root / "forest_species_preview.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    print(f"[build_procedural_trees] Saved self-contained blend: {blend_path}")

    (out_root / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    if args.render_previews:
        # 1. Species Lineup
        scene.camera = cam_lineup
        col_clearance.hide_render = True
        scene.render.filepath = str(preview_dir / "preview_species_lineup.png")
        try:
            bpy.ops.render.render(write_still=True)
        except Exception as exc:
            print(f"[build_procedural_trees] EEVEE render failed ({exc}); falling back to Cycles CPU.")
            scene.render.engine = "CYCLES"
            scene.cycles.device = "CPU"
            scene.cycles.samples = 16
            bpy.ops.render.render(write_still=True)

        # 2. Top-down Clearance Guard proof
        col_clearance.hide_render = False
        ortho_data = bpy.data.cameras.new("Camera_Clearance")
        ortho_data.type = "ORTHO"
        ortho_data.ortho_scale = 58.0
        cam_clr = bpy.data.objects.new("Camera_Clearance", ortho_data)
        cam_clr.location = (8.0, -48.0, 55.0)
        cam_clr.rotation_euler = (0.0, 0.0, 0.0)
        col_studio.objects.link(cam_clr)
        scene.camera = cam_clr
        scene.render.filepath = str(preview_dir / "preview_clearance_guard.png")
        bpy.ops.render.render(write_still=True)

        # Restore lineup camera as active camera in saved blend
        col_clearance.hide_render = False
        scene.camera = cam_lineup
        bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

    print("[build_procedural_trees] Done.")


if __name__ == "__main__":
    main()
