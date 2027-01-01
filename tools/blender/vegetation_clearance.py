"""Pure-Python / mathutils corridor vegetation clearance guard.

Shared constants and signed-distance helpers matching the Bharat Rail Simulator
procedural GPU trees & corridor clearance plan.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

CLEARANCE_DEFAULTS: Dict[str, float] = {
    "ballast_half_width_m": 3.2,
    "track_spacing_bg_m": 5.3,
    "tree_track_margin_m": 1.0,
    "tree_building_margin_m": 0.8,
    "tree_obstacle_margin_m": 0.8,
    "shrub_track_margin_m": 1.8,
    "shrub_building_margin_m": 0.85,
    "shrub_obstacle_margin_m": 1.1,
    "grass_track_hard_m": 0.25,
    "grass_track_fade_m": 1.15,
    "grass_building_hard_m": 0.20,
    "grass_building_fade_m": 0.55,
    "grass_obstacle_hard_m": 0.25,
    "grass_obstacle_fade_m": 0.70,
    "tall_grass_track_hard_m": 0.90,
    "tall_grass_track_fade_m": 2.20,
    "tall_grass_building_hard_m": 0.45,
    "tall_grass_building_fade_m": 1.10,
    "tall_grass_obstacle_hard_m": 0.60,
    "tall_grass_obstacle_fade_m": 1.30,
    "sdf_min_m": -8.0,
    "sdf_max_m": 24.0,
    "max_grade_delta_m": 2.6,
}

SPECIES_BASE_CROWN_RADIUS_M: Dict[str, float] = {
    "pine": 3.3,
    "neem": 5.2,
    "sal_teak": 4.8,
    "acacia": 4.7,
    "eucalyptus": 3.4,
    "palm": 4.3,
    "bamboo": 2.4,
}

SPECIES_DEFORM_REACH_PARAMS: Dict[str, Dict[str, float]] = {
    "pine": {"uSunStretch": 0.42, "uFrondArch": 0.08, "uMaxBend": 0.95, "uWindFlutterAmp": 1.0},
    "neem": {"uSunStretch": 0.32, "uFrondArch": 0.06, "uMaxBend": 0.70, "uWindFlutterAmp": 0.85},
    "sal_teak": {"uSunStretch": 0.28, "uFrondArch": 0.04, "uMaxBend": 0.55, "uWindFlutterAmp": 0.75},
    "acacia": {"uSunStretch": 0.48, "uFrondArch": 0.03, "uMaxBend": 0.85, "uWindFlutterAmp": 0.65},
    "eucalyptus": {"uSunStretch": 0.24, "uFrondArch": 0.18, "uMaxBend": 1.35, "uWindFlutterAmp": 1.45},
    "palm": {"uSunStretch": 0.16, "uFrondArch": 0.58, "uMaxBend": 2.35, "uWindFlutterAmp": 2.2},
    "bamboo": {"uSunStretch": 0.08, "uFrondArch": 0.46, "uMaxBend": 0.0, "uWindFlutterAmp": 2.6},
}


def compute_tree_deformed_reach_m(
    species: str,
    instance_scale: float = 1.0,
    wind_strength: float = 0.28,
) -> float:
    """Compute realistic corridor clearance reach (trunk + near-track canopy buffer)."""
    base = SPECIES_BASE_CROWN_RADIUS_M[species]
    p = SPECIES_DEFORM_REACH_PARAMS[species]
    # Keep trees tight along the corridor (approx 1 dot line outside gravel toe & walls)
    # without over-stacking worst-case bend/stretch/arch simultaneously.
    wind_pad = wind_strength * (0.25 + p["uWindFlutterAmp"] * 0.10)
    return (base * 0.30 + wind_pad * 0.25) * instance_scale


def _dist_to_segment_sq(
    px: float,
    py: float,
    ax: float,
    ay: float,
    bx: float,
    by: float,
) -> float:
    vx = bx - ax
    vy = by - ay
    len_sq = vx * vx + vy * vy
    if len_sq > 1e-8:
        t = max(0.0, min(1.0, ((px - ax) * vx + (py - ay) * vy) / len_sq))
    else:
        t = 0.0
    dx = px - (ax + vx * t)
    dy = py - (ay + vy * t)
    return dx * dx + dy * dy


def dist_to_track_gravel(
    px: float,
    py: float,
    tracks: Sequence[Mapping[str, Any]],
) -> float:
    """Signed distance to nearest track outer gravel toe (negative = inside ballast)."""
    min_dist = math.inf
    for seg in tracks:
        a = seg["a"]
        b = seg["b"]
        half_w = float(seg.get("ballast_half_width", CLEARANCE_DEFAULTS["ballast_half_width_m"]))
        d = math.sqrt(_dist_to_segment_sq(px, py, a[0], a[1], b[0], b[1])) - half_w
        if d < min_dist:
            min_dist = d
    return min_dist


def signed_dist_obb(
    px: float,
    py: float,
    obb: Mapping[str, Any],
) -> float:
    """Signed distance to a 2D oriented bounding box (negative = inside)."""
    cx, cy = obb["center"]
    half_w, half_d = obb["half_extents"]
    ax_x, ax_y = obb["axis_x"]
    ay_x, ay_y = obb["axis_y"]

    rx = px - cx
    ry = py - cy
    lx = rx * ax_x + ry * ax_y
    ly = rx * ay_x + ry * ay_y
    dx = abs(lx) - half_w
    dy = abs(ly) - half_d
    return math.hypot(max(dx, 0.0), max(dy, 0.0)) + min(max(dx, dy), 0.0)


def signed_dist_poly(
    px: float,
    py: float,
    points: Sequence[Tuple[float, float]],
) -> float:
    """Signed distance to a closed 2D polygon (negative = inside)."""
    n = len(points)
    if n < 3:
        return math.inf
    min_sq = math.inf
    inside = False
    j = n - 1
    for i in range(n):
        xi, yi = points[i]
        xj, yj = points[j]
        d_sq = _dist_to_segment_sq(px, py, xi, yi, xj, yj)
        if d_sq < min_sq:
            min_sq = d_sq
        hit = ((yi > py) != (yj > py)) and (
            px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi
        )
        if hit:
            inside = not inside
        j = i
    dist = math.sqrt(min_sq)
    return -dist if inside else dist


def make_obb(
    cx: float,
    cy: float,
    width: float,
    depth: float,
    angle_rad: float = 0.0,
    kind: str = "building",
) -> Dict[str, Any]:
    """Create a 2D oriented bounding box dictionary."""
    c = math.cos(angle_rad)
    s = math.sin(angle_rad)
    return {
        "center": (cx, cy),
        "half_extents": (width * 0.5, depth * 0.5),
        "axis_x": (c, s),
        "axis_y": (-s, c),
        "kind": kind,
        "angle_rad": angle_rad,
    }


def _smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / max(edge1 - edge0, 1e-5)))
    return t * t * (3.0 - 2.0 * t)


def check_placement_clearance(
    px: float,
    py: float,
    kind: str,
    tracks: Sequence[Mapping[str, Any]] = (),
    obbs: Sequence[Mapping[str, Any]] = (),
    polys: Sequence[Mapping[str, Any]] = (),
    circles: Sequence[Mapping[str, Any]] = (),
    species: str = "neem",
    instance_scale: float = 1.0,
    shrub_radius_m: float = 1.1,
    wind_strength: float = 0.28,
    normal_z: Optional[float] = None,
) -> Dict[str, Any]:
    """Evaluate analytic clearance rules matching runtime clearanceGuard.ts."""
    d = CLEARANCE_DEFAULTS
    if kind == "shortGrass":
        min_slope = 0.78
        req_track = d["grass_track_hard_m"]
        req_struct = d["grass_building_hard_m"]
        req_obs = d["grass_obstacle_hard_m"]
        fade_track = (d["grass_track_hard_m"], d["grass_track_fade_m"])
        fade_struct = (d["grass_building_hard_m"], d["grass_building_fade_m"])
        fade_obs = (d["grass_obstacle_hard_m"], d["grass_obstacle_fade_m"])
    elif kind == "tallGrass":
        min_slope = 0.82
        req_track = d["tall_grass_track_hard_m"]
        req_struct = d["tall_grass_building_hard_m"]
        req_obs = d["tall_grass_obstacle_hard_m"]
        fade_track = (d["tall_grass_track_hard_m"], d["tall_grass_track_fade_m"])
        fade_struct = (d["tall_grass_building_hard_m"], d["tall_grass_building_fade_m"])
        fade_obs = (d["tall_grass_obstacle_hard_m"], d["tall_grass_obstacle_fade_m"])
    elif kind == "shrub":
        min_slope = 0.84
        req_track = d["shrub_track_margin_m"] + shrub_radius_m
        req_struct = d["shrub_building_margin_m"] + shrub_radius_m
        req_obs = d["shrub_obstacle_margin_m"] + shrub_radius_m
        fade_track = (req_track, req_track + 1.0)
        fade_struct = (req_struct, req_struct + 0.8)
        fade_obs = (req_obs, req_obs + 0.8)
    elif kind == "tree":
        reach = compute_tree_deformed_reach_m(species, instance_scale, wind_strength)
        min_slope = 0.86
        req_track = d["tree_track_margin_m"] + reach
        req_struct = d["tree_building_margin_m"] + reach
        req_obs = d["tree_obstacle_margin_m"] + reach
        fade_track = (req_track, req_track + 1.5)
        fade_struct = (req_struct, req_struct + 1.5)
        fade_obs = (req_obs, req_obs + 1.5)
    else:
        raise ValueError(f"Unknown vegetation kind: {kind}")

    track_dist = dist_to_track_gravel(px, py, tracks) if tracks else math.inf
    struct_dist = math.inf
    obs_dist = math.inf

    for obb in obbs:
        dist = signed_dist_obb(px, py, obb)
        if obb.get("kind") == "road":
            if dist < obs_dist:
                obs_dist = dist
        else:
            if dist < struct_dist:
                struct_dist = dist

    for poly in polys:
        dist = signed_dist_poly(px, py, poly["points"])
        if poly.get("kind") == "road":
            if dist < obs_dist:
                obs_dist = dist
        else:
            if dist < struct_dist:
                struct_dist = dist

    for c in circles:
        cx, cy = c["center"]
        dist = math.hypot(px - cx, py - cy) - float(c["radius"])
        if dist < obs_dist:
            obs_dist = dist

    slope_ok = normal_z is None or normal_z >= min_slope
    allowed = (
        slope_ok
        and track_dist >= req_track
        and struct_dist >= req_struct
        and obs_dist >= req_obs
    )
    density = 0.0
    if allowed:
        density = (
            _smoothstep(fade_track[0], fade_track[1], track_dist)
            * _smoothstep(fade_struct[0], fade_struct[1], struct_dist)
            * _smoothstep(fade_obs[0], fade_obs[1], obs_dist)
        )

    return {
        "allowed": allowed,
        "track_dist_m": track_dist,
        "struct_dist_m": struct_dist,
        "obs_dist_m": obs_dist,
        "density": density,
        "required_track_m": req_track,
        "required_struct_m": req_struct,
        "required_obs_m": req_obs,
    }


def can_place_tree(
    px: float,
    py: float,
    species: str,
    tracks: Sequence[Mapping[str, Any]] = (),
    obbs: Sequence[Mapping[str, Any]] = (),
    polys: Sequence[Mapping[str, Any]] = (),
    circles: Sequence[Mapping[str, Any]] = (),
    instance_scale: float = 1.0,
    wind_strength: float = 0.28,
    normal_z: Optional[float] = None,
) -> bool:
    """Boolean helper checking if a tree of the given species fits safely."""
    res = check_placement_clearance(
        px=px,
        py=py,
        kind="tree",
        tracks=tracks,
        obbs=obbs,
        polys=polys,
        circles=circles,
        species=species,
        instance_scale=instance_scale,
        wind_strength=wind_strength,
        normal_z=normal_z,
    )
    return bool(res["allowed"])


def filter_blender_scatter_points(
    points: Sequence[Tuple[float, float]],
    kind: str,
    tracks: Sequence[Mapping[str, Any]] = (),
    obbs: Sequence[Mapping[str, Any]] = (),
    polys: Sequence[Mapping[str, Any]] = (),
    circles: Sequence[Mapping[str, Any]] = (),
    species: str = "neem",
    instance_scale: float = 1.0,
) -> List[Tuple[float, float]]:
    """Filter candidate 2D scatter points against corridor exclusions."""
    accepted: List[Tuple[float, float]] = []
    for px, py in points:
        res = check_placement_clearance(
            px,
            py,
            kind=kind,
            tracks=tracks,
            obbs=obbs,
            polys=polys,
            circles=circles,
            species=species,
            instance_scale=instance_scale,
        )
        if res["allowed"]:
            accepted.append((px, py))
    return accepted


def emit_clearance_config(output_path: Path) -> Dict[str, Any]:
    """Write clearance_config.json matching the runtime clearance configuration."""
    payload: Dict[str, Any] = {
        **CLEARANCE_DEFAULTS,
        "species_base_crown_radius_m": SPECIES_BASE_CROWN_RADIUS_M,
        "species_max_deformed_reach_m": {
            "scale_1_0": {
                sp: round(compute_tree_deformed_reach_m(sp, 1.0), 4)
                for sp in SPECIES_BASE_CROWN_RADIUS_M
            },
            "scale_1_18": {
                sp: round(compute_tree_deformed_reach_m(sp, 1.18), 4)
                for sp in SPECIES_BASE_CROWN_RADIUS_M
            },
        },
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def run_clearance_self_tests() -> Dict[str, Any]:
    """Run assertions verifying inter-track gap, palm reach, and rotated OBB signs."""
    half_gap = CLEARANCE_DEFAULTS["track_spacing_bg_m"] * 0.5
    tracks = [
        {"a": (-half_gap, -40.0), "b": (-half_gap, 40.0), "ballast_half_width": 3.2},
        {"a": (half_gap, -40.0), "b": (half_gap, 40.0), "ballast_half_width": 3.2},
    ]
    building = make_obb(18.0, 0.0, 12.0, 8.0, angle_rad=math.radians(45.0), kind="building")
    obbs = [building]

    mid_res = check_placement_clearance(0.0, 0.0, "shortGrass", tracks=tracks, obbs=obbs)
    assert not mid_res["allowed"], f"Inter-track midpoint must be blocked: {mid_res}"
    assert abs(mid_res["track_dist_m"] - (-0.55)) < 1e-4, f"Unexpected midpoint dist: {mid_res['track_dist_m']}"

    # 4.0 m from rightmost track center (x = 2.65 + 4.0 = 6.65) -> 0.8 m beyond gravel toe
    palm_blocked = can_place_tree(half_gap + 4.0, 0.0, "palm", tracks=tracks, obbs=obbs, instance_scale=1.18)
    grass_ok = check_placement_clearance(half_gap + 4.0, 0.0, "shortGrass", tracks=tracks, obbs=obbs)["allowed"]
    assert not palm_blocked, "palm (1.18x) at 4.0 m from track center must be blocked"
    assert grass_ok, "shortGrass at 4.0 m from track center (0.8 m past gravel) must pass"

    inside_obb = signed_dist_obb(18.0, 0.0, building)
    outside_obb = signed_dist_obb(32.0, 0.0, building)
    assert inside_obb < 0.0, f"OBB center should have negative signed dist: {inside_obb}"
    assert outside_obb > 0.0, f"Far point outside OBB should be positive: {outside_obb}"

    return {
        "tracks": tracks,
        "obbs": obbs,
        "inter_track_midpoint_dist_m": round(mid_res["track_dist_m"], 4),
        "palm_1_18_at_4m_blocked": not palm_blocked,
        "short_grass_at_4m_allowed": grass_ok,
        "obb_inside_signed_dist_m": round(inside_obb, 4),
        "obb_outside_signed_dist_m": round(outside_obb, 4),
    }


if __name__ == "__main__":
    summary = run_clearance_self_tests()
    print("Clearance self-tests passed:", json.dumps(summary, indent=2))
