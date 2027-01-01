"""Headless Blender 5.3.1 procedural shrubs & grass pack builder.

Builds a single self-contained `.blend` file (`shrubs_grass_preview.blend`) with:
  - 4 Indian rail corridor shrubs: lantana, bougainvillea, thorny_scrub, tall_reed_clump
  - 3 grass tuft archetypes: short_verge_grass, tall_corridor_weeds, dry_scrub_tuft

All RGBA textures are synthesized with numpy (12-pass alpha edge dilation) and packed
directly inside the `.blend` file.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

import bmesh
import bpy
import numpy as np
from mathutils import Vector

SHRUB_SPECIES = ["lantana", "bougainvillea", "thorny_scrub", "tall_reed_clump"]
GRASS_TYPES = ["short_verge_grass", "tall_corridor_weeds", "dry_scrub_tuft"]
ALL_ITEMS = SHRUB_SPECIES + GRASS_TYPES


def _hex(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array(
        [int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0],
        dtype=np.float32,
    )


def _dilate_alpha_rgb(rgba: np.ndarray, passes: int = 12) -> np.ndarray:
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


def _draw_segment(canvas: np.ndarray, x0: float, y0: float, x1: float, y1: float, r0: float, r1: float, col: np.ndarray) -> None:
    size = canvas.shape[0]
    pad = int(math.ceil(max(r0, r1) + 2.0))
    ix0, ix1 = max(0, int(min(x0, x1)) - pad), min(size, int(max(x0, x1)) + pad + 1)
    iy0, iy1 = max(0, int(min(y0, y1)) - pad), min(size, int(max(y0, y1)) + pad + 1)
    if ix1 <= ix0 or iy1 <= iy0:
        return
    yy, xx = np.mgrid[iy0:iy1, ix0:ix1].astype(np.float32)
    vx, vy = x1 - x0, y1 - y0
    l2 = vx * vx + vy * vy + 1e-6
    t = np.clip(((xx - x0) * vx + (yy - y0) * vy) / l2, 0.0, 1.0)
    dist = np.sqrt((xx - (x0 + vx * t)) ** 2 + (yy - (y0 + vy * t)) ** 2)
    rad = r0 * (1.0 - t) + r1 * t
    alpha = np.clip((rad - dist + 0.75) * 1.15, 0.0, 1.0)
    mask = alpha > canvas[iy0:iy1, ix0:ix1, 3]
    canvas[iy0:iy1, ix0:ix1, :3][mask] = col
    canvas[iy0:iy1, ix0:ix1, 3][mask] = alpha[mask]


def _draw_leaf(
    canvas: np.ndarray,
    cx: float,
    cy: float,
    angle: float,
    length: float,
    width: float,
    col_base: np.ndarray,
    col_tip: np.ndarray,
    arch: float = 0.0,
) -> None:
    size = canvas.shape[0]
    pad = int(math.ceil(max(length, width) + 4.0))
    ix0, ix1 = max(0, int(cx) - pad), min(size, int(cx) + pad + 1)
    iy0, iy1 = max(0, int(cy) - pad), min(size, int(cy) + pad + 1)
    if ix1 <= ix0 or iy1 <= iy0:
        return
    yy, xx = np.mgrid[iy0:iy1, ix0:ix1].astype(np.float32)
    ca, sa = math.cos(angle), math.sin(angle)
    rx = (xx - cx) * ca + (yy - cy) * sa
    ry = -(xx - cx) * sa + (yy - cy) * ca
    u = rx / max(length, 1.0)
    valid_u = (u >= 0.0) & (u <= 1.0)
    u_c = np.clip(u, 0.0, 1.0)
    ry_c = ry - arch * (u_c * u_c) * length
    half_w = width * 0.5 * np.maximum(np.sin(u_c * math.pi), 0.0) ** 0.7
    edge = np.abs(ry_c) - half_w
    alpha = np.where(valid_u, np.clip((-edge + 0.8) * 1.2, 0.0, 1.0), 0.0)
    write_m = alpha > 0.14
    if not np.any(write_m):
        return
    ridge = np.clip(1.0 - np.abs(ry_c) / np.maximum(half_w, 0.5), 0.0, 1.0)
    col = (col_base[None, None, :] * (1.0 - u_c[..., None]) + col_tip[None, None, :] * u_c[..., None]) * (0.85 + 0.22 * ridge[..., None])
    sub = canvas[iy0:iy1, ix0:ix1]
    sub[..., :3][write_m] = np.clip(col[write_m], 0.0, 1.0)
    sub[..., 3] = np.maximum(sub[..., 3], alpha)


def _draw_flower_dot(canvas: np.ndarray, cx: float, cy: float, radius: float, col: np.ndarray) -> None:
    size = canvas.shape[0]
    pad = int(math.ceil(radius + 2.0))
    ix0, ix1 = max(0, int(cx) - pad), min(size, int(cx) + pad + 1)
    iy0, iy1 = max(0, int(cy) - pad), min(size, int(cy) + pad + 1)
    if ix1 <= ix0 or iy1 <= iy0:
        return
    yy, xx = np.mgrid[iy0:iy1, ix0:ix1].astype(np.float32)
    dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
    alpha = np.clip((radius - dist + 0.6) * 1.3, 0.0, 1.0)
    write_m = alpha > 0.2
    sub = canvas[iy0:iy1, ix0:ix1]
    sub[..., :3][write_m] = np.clip(col, 0.0, 1.0)
    sub[..., 3] = np.maximum(sub[..., 3], alpha)


def generate_foliage_texture(name: str, tex_dir: Path, seed: int, size: int = 512) -> bpy.types.Image:
    rng = np.random.default_rng(seed)
    rgba = np.zeros((size, size, 4), dtype=np.float32)
    sc = size / 512.0

    if name == "lantana":
        c_stem = _hex("#4A3B28")
        c_in, c_mid, c_tip = _hex("#234017"), _hex("#3E6624"), _hex("#668D34")
        c_fl1, c_fl2 = _hex("#E88224"), _hex("#D94A38")
        _draw_segment(rgba, size * 0.5, size * 0.03, size * 0.5, size * 0.72, 6.0 * sc, 2.0 * sc, c_stem)
        for i in range(64):
            dt = i / 63.0
            ang = rng.uniform(0, math.pi * 2)
            rad = size * rng.uniform(0.02, 0.34) * (0.45 + dt * 0.55)
            bx = size * 0.5 + math.cos(ang) * rad
            by = size * 0.48 + math.sin(ang) * rad * 0.85
            _draw_leaf(rgba, bx, by, ang + rng.uniform(-0.8, 0.8), size * rng.uniform(0.16, 0.27), 34.0 * sc, c_in * (1 - dt * 0.5) + c_mid * (dt * 0.5), c_tip)
        for _ in range(18):
            ang = rng.uniform(0, math.pi * 2)
            rad = size * rng.uniform(0.06, 0.31)
            fx = size * 0.5 + math.cos(ang) * rad
            fy = size * 0.52 + math.sin(ang) * rad * 0.75
            fc = c_fl1 if rng.random() < 0.6 else c_fl2
            for _p in range(4):
                _draw_flower_dot(rgba, fx + rng.uniform(-9, 9) * sc, fy + rng.uniform(-9, 9) * sc, rng.uniform(5.5, 9.0) * sc, fc * rng.uniform(0.85, 1.15))

    elif name == "bougainvillea":
        c_stem = _hex("#453528")
        c_in, c_tip = _hex("#1E3B16"), _hex("#4B732A")
        c_mag1, c_mag2 = _hex("#C42663"), _hex("#E84682")
        _draw_segment(rgba, size * 0.5, size * 0.03, size * 0.5, size * 0.76, 5.5 * sc, 1.8 * sc, c_stem)
        for i in range(52):
            ang = rng.uniform(0, math.pi * 2)
            rad = size * rng.uniform(0.03, 0.35)
            bx = size * 0.5 + math.cos(ang) * rad
            by = size * 0.48 + math.sin(ang) * rad * 0.88
            _draw_leaf(rgba, bx, by, ang + rng.uniform(-0.7, 0.7), size * rng.uniform(0.18, 0.28), 34.0 * sc, c_in, c_tip)
        for i in range(38):
            ang = rng.uniform(0, math.pi * 2)
            rad = size * rng.uniform(0.05, 0.35)
            bx = size * 0.5 + math.cos(ang) * rad
            by = size * 0.50 + math.sin(ang) * rad * 0.86
            _draw_leaf(rgba, bx, by, ang + rng.uniform(-1.0, 1.0), size * rng.uniform(0.12, 0.20), 26.0 * sc, c_mag1, c_mag2)

    elif name == "thorny_scrub":
        c_stem = _hex("#3E3224")
        c_in, c_tip = _hex("#3A4722"), _hex("#717840")
        for b in range(6):
            ang = math.pi * 0.5 + rng.uniform(-0.95, 0.95)
            ex = size * 0.5 + math.cos(ang) * size * rng.uniform(0.32, 0.44)
            ey = size * 0.08 + math.sin(ang) * size * rng.uniform(0.45, 0.78)
            _draw_segment(rgba, size * 0.5, size * 0.04, ex, ey, 5.0 * sc, 1.4 * sc, c_stem)
        for i in range(88):
            ang = rng.uniform(0, math.pi * 2)
            rad = size * rng.uniform(0.02, 0.36)
            bx = size * 0.5 + math.cos(ang) * rad
            by = size * 0.46 + math.sin(ang) * rad * 0.88
            _draw_leaf(rgba, bx, by, ang + rng.uniform(-0.8, 0.8), size * rng.uniform(0.13, 0.22), 20.0 * sc, c_in, c_tip)

    elif name == "tall_reed_clump":
        c_in, c_mid, c_tip = _hex("#2E4D1F"), _hex("#50752D"), _hex("#8C8E48")
        c_plume = _hex("#B8A575")
        for i in range(28):
            x0 = size * (0.28 + rng.random() * 0.44)
            ang = math.pi * 0.5 + rng.uniform(-0.24, 0.24)
            ln = size * rng.uniform(0.68, 0.94)
            cb = c_in if i % 2 == 0 else c_mid
            _draw_leaf(rgba, x0, size * 0.01, ang, ln, 18.0 * sc, cb, c_tip, arch=rng.uniform(-0.08, 0.08))
            if i % 4 == 0:
                tx = x0 + math.cos(ang) * ln * 0.88
                ty = size * 0.01 + math.sin(ang) * ln * 0.88
                _draw_leaf(rgba, tx, ty, ang + rng.uniform(-0.08, 0.08), size * 0.16, 22.0 * sc, c_tip, c_plume)

    elif name == "short_verge_grass":
        c_base, c_mid, c_tip = _hex("#2D4A1C"), _hex("#54782E"), _hex("#94A24B")
        for i in range(38):
            x0 = size * (0.14 + rng.random() * 0.72)
            ang = math.pi * 0.5 + rng.uniform(-0.48, 0.48)
            ln = size * rng.uniform(0.45, 0.86)
            cb = c_base if rng.random() < 0.55 else c_mid
            _draw_leaf(rgba, x0, size * 0.0, ang, ln, rng.uniform(16, 26) * sc, cb, c_tip, arch=rng.uniform(-0.18, 0.18))

    elif name == "tall_corridor_weeds":
        c_base, c_mid, c_tip, c_seed = _hex("#2A4519"), _hex("#4F6E27"), _hex("#8C9844"), _hex("#C2B078")
        for i in range(34):
            x0 = size * (0.18 + rng.random() * 0.64)
            ang = math.pi * 0.5 + rng.uniform(-0.36, 0.36)
            ln = size * rng.uniform(0.55, 0.92)
            _draw_leaf(rgba, x0, size * 0.0, ang, ln, rng.uniform(14, 24) * sc, c_base, c_mid if i % 3 else c_tip, arch=rng.uniform(-0.14, 0.14))
            if i % 5 == 0:
                tx = x0 + math.cos(ang) * ln * 0.84
                ty = math.sin(ang) * ln * 0.84
                _draw_leaf(rgba, tx, ty, ang + rng.uniform(-0.1, 0.1), size * 0.14, 20.0 * sc, c_tip, c_seed)

    else:  # dry_scrub_tuft
        c_base, c_mid, c_tip = _hex("#5B542E"), _hex("#8C7E40"), _hex("#BCA862")
        for i in range(36):
            x0 = size * (0.16 + rng.random() * 0.68)
            ang = math.pi * 0.5 + rng.uniform(-0.52, 0.52)
            ln = size * rng.uniform(0.42, 0.84)
            _draw_leaf(rgba, x0, size * 0.0, ang, ln, rng.uniform(13, 21) * sc, c_base, c_mid if i % 2 else c_tip, arch=rng.uniform(-0.20, 0.20))

    rgba = _dilate_alpha_rgb(rgba, passes=12)
    path = tex_dir / f"{name}_albedo.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    img = bpy.data.images.new(name=f"{name}_albedo", width=size, height=size, alpha=True)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    img.filepath_raw = str(path.resolve())
    img.file_format = "PNG"
    img.save()
    return img


def make_cutout_material(name: str, img: bpy.types.Image) -> bpy.types.Material:
    mat = bpy.data.materials.new(f"Mat_{name}")
    mat.use_nodes = True
    mat.use_backface_culling = False
    if bpy.app.version >= (4, 2, 0) and hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "DITHERED"
    elif hasattr(mat, "blend_method"):
        mat.blend_method = "CLIP"
        mat.alpha_threshold = 0.42

    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    n_out = nodes.new("ShaderNodeOutputMaterial")
    n_out.location = (420, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (120, 0)
    links.new(bsdf.outputs["BSDF"], n_out.inputs["Surface"])

    n_tex = nodes.new("ShaderNodeTexImage")
    n_tex.image = img
    n_tex.location = (-360, 0)
    links.new(n_tex.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(n_tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    if "Roughness" in bsdf.inputs:
        bsdf.inputs["Roughness"].default_value = 0.62
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.14
    return mat


def _add_card(bm: bmesh.types.BMesh, uv_layer, origin: Vector, yaw: float, pitch: float, width: float, height: float, fold_deg: float = 18.0, segs: int = 2, bend: float = 0.12) -> None:
    cy, sy = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    right = Vector((-sy, cy, 0.0))
    fwd = Vector((cy * cp, sy * cp, sp))
    up = Vector((cy * -sp, sy * -sp, cp))
    fold_off = math.sin(math.radians(fold_deg)) * width * 0.5
    half_w = math.cos(math.radians(fold_deg)) * width * 0.5

    rows = []
    for i in range(segs + 1):
        t = i / float(segs)
        center = origin + up * (t * height) + fwd * (bend * t * t * height)
        vl = bm.verts.new(center - right * half_w + fwd * fold_off)
        vc = bm.verts.new(center)
        vr = bm.verts.new(center + right * half_w + fwd * fold_off)
        rows.append((vl, vc, vr, t))

    for i in range(segs):
        l0, c0, r0, v0 = rows[i]
        l1, c1, r1, v1 = rows[i + 1]
        for verts, uvs in (
            ((l0, c0, c1, l1), ((0.0, v0), (0.5, v0), (0.5, v1), (0.0, v1))),
            ((c0, r0, r1, c1), ((0.5, v0), (1.0, v0), (1.0, v1), (0.5, v1))),
        ):
            f = bm.faces.new(verts)
            f.smooth = True
            for lp, uv in zip(f.loops, uvs):
                lp[uv_layer].uv = uv


def build_asset(name: str, mat: bpy.types.Material, seed: int) -> bpy.types.Object:
    rng = random.Random(seed)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    if name in ("lantana", "bougainvillea", "thorny_scrub"):
        count = {"lantana": 9, "bougainvillea": 11, "thorny_scrub": 8}[name]
        base_h = {"lantana": 1.35, "bougainvillea": 1.85, "thorny_scrub": 1.25}[name]
        base_w = {"lantana": 1.45, "bougainvillea": 1.75, "thorny_scrub": 1.40}[name]
        for i in range(count):
            yaw = (i / float(count)) * math.pi * 2.0 + rng.uniform(-0.28, 0.28)
            rad = rng.uniform(0.05, 0.36)
            origin = Vector((math.cos(yaw) * rad, math.sin(yaw) * rad, 0.0))
            _add_card(
                bm,
                uv_layer,
                origin,
                yaw=yaw + rng.uniform(-0.5, 0.5),
                pitch=rng.uniform(-0.18, 0.28),
                width=base_w * rng.uniform(0.82, 1.15),
                height=base_h * rng.uniform(0.75, 1.15),
                fold_deg=24.0,
                segs=2,
                bend=0.18,
            )
    elif name == "tall_reed_clump":
        for i in range(6):
            yaw = (i / 6.0) * math.pi * 2.0 + rng.uniform(-0.25, 0.25)
            origin = Vector((math.cos(yaw) * 0.16, math.sin(yaw) * 0.16, 0.0))
            _add_card(bm, uv_layer, origin, yaw=yaw, pitch=0.08, width=0.95, height=rng.uniform(1.8, 2.35), fold_deg=22.0, segs=3, bend=0.22)
    else:  # grass tufts
        h = {"short_verge_grass": 0.55, "tall_corridor_weeds": 0.98, "dry_scrub_tuft": 0.62}[name]
        w = {"short_verge_grass": 0.72, "tall_corridor_weeds": 0.85, "dry_scrub_tuft": 0.78}[name]
        for i in range(3):
            yaw = (i / 3.0) * math.pi + rng.uniform(-0.2, 0.2)
            _add_card(bm, uv_layer, Vector((0, 0, 0)), yaw=yaw, pitch=0.0, width=w, height=h * rng.uniform(0.9, 1.12), fold_deg=14.0, segs=2, bend=0.16)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.materials.append(mat)
    mesh.update()
    return bpy.data.objects.new(name, mesh)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="./assets/foliage/procedural_pack")
    parser.add_argument("--tex-size", type=int, default=512)
    parser.add_argument("--render-previews", action="store_true")
    args = parser.parse_args(argv)

    out_root = Path(args.output).resolve()
    tex_dir = out_root / "textures"
    preview_dir = out_root / "previews"
    out_root.mkdir(parents=True, exist_ok=True)
    tex_dir.mkdir(parents=True, exist_ok=True)
    preview_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    scene = bpy.context.scene
    col_shrubs = bpy.data.collections.new("Shrubs")
    col_grass = bpy.data.collections.new("Grass")
    col_studio = bpy.data.collections.new("Studio")
    for c in (col_shrubs, col_grass, col_studio):
        scene.collection.children.link(c)

    positions = {
        "lantana": -6.0,
        "bougainvillea": -3.6,
        "thorny_scrub": -1.2,
        "tall_reed_clump": 1.2,
        "short_verge_grass": 3.4,
        "tall_corridor_weeds": 5.0,
        "dry_scrub_tuft": 6.6,
    }

    manifest: Dict[str, Any] = {"items": {}}
    for idx, name in enumerate(ALL_ITEMS):
        img = generate_foliage_texture(name, tex_dir, seed=700 + idx * 53, size=args.tex_size)
        mat = make_cutout_material(name, img)
        obj = build_asset(name, mat, seed=900 + idx * 31)
        obj.location = (positions[name], 0.0, 0.0)
        (col_shrubs if name in SHRUB_SPECIES else col_grass).objects.link(obj)
        tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
        manifest["items"][name] = {"tris": tris, "category": "shrub" if name in SHRUB_SPECIES else "grass"}

    # Studio ground, sky & lighting
    scene.render.engine = "BLENDER_EEVEE" if bpy.app.version >= (4, 2, 0) else "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 800
    world = bpy.data.worlds.new("Studio_World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.60, 0.73, 0.88, 1.0)
        bg.inputs["Strength"].default_value = 0.75

    bpy.ops.mesh.primitive_plane_add(size=40.0, location=(0.0, 0.0, 0.0))
    ground = bpy.context.active_object
    gm = bpy.data.materials.new("Mat_Ground")
    gm.use_nodes = True
    gbsdf = gm.node_tree.nodes.get("Principled BSDF")
    if gbsdf:
        gbsdf.inputs["Base Color"].default_value = (0.31, 0.34, 0.25, 1.0)
        gbsdf.inputs["Roughness"].default_value = 0.94
    ground.data.materials.append(gm)
    for c in list(ground.users_collection):
        c.objects.unlink(ground)
    col_studio.objects.link(ground)

    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 3.4
    sun = bpy.data.objects.new("Sun", sun_data)
    sun.rotation_euler = (math.radians(48.0), math.radians(14.0), math.radians(32.0))
    col_studio.objects.link(sun)

    cam_data = bpy.data.cameras.new("Camera_Lineup")
    cam_data.lens = 42.0
    cam = bpy.data.objects.new("Camera_Lineup", cam_data)
    cam.location = (0.3, -15.5, 3.0)
    cam.rotation_euler = (math.radians(82.0), 0.0, 0.0)
    col_studio.objects.link(cam)
    scene.camera = cam

    bpy.ops.file.pack_all()
    blend_path = out_root / "shrubs_grass_preview.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    (out_root / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    if args.render_previews:
        scene.render.filepath = str(preview_dir / "preview_shrubs_grass_lineup.png")
        bpy.ops.render.render(write_still=True)

    print(f"[build_procedural_shrubs_grass] Saved {blend_path}")


if __name__ == "__main__":
    main()
