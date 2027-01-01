"""Export shrubs & grass GLB files from shrubs_grass_preview.blend."""

from __future__ import annotations

import json
from pathlib import Path

import bpy

ROOT = Path(r"f:\Code Projects\Rail_Sim")
BLEND_PATH = ROOT / "assets" / "foliage" / "procedural_pack" / "shrubs_grass_preview.blend"
OUT_DIR = ROOT / "desktop" / "assets" / "models" / "foliage"
ITEMS = [
    "lantana",
    "bougainvillea",
    "thorny_scrub",
    "tall_reed_clump",
    "short_verge_grass",
    "tall_corridor_weeds",
    "dry_scrub_tuft",
]


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(BLEND_PATH))

    gltf_props = bpy.ops.export_scene.gltf.get_rna_type().properties
    kwargs = {
        "export_format": "GLB",
        "use_selection": True,
        "export_apply": False,
        "export_yup": True,
    }
    for opt in ("export_texcoords", "export_normals"):
        if opt in gltf_props:
            kwargs[opt] = True
    if "export_materials" in gltf_props:
        kwargs["export_materials"] = "EXPORT"
    if "export_image_format" in gltf_props:
        kwargs["export_image_format"] = "AUTO"

    report = []
    for name in ITEMS:
        obj = bpy.data.objects.get(name)
        if obj is None:
            continue
        old_loc = obj.location.copy()
        obj.location = (0.0, 0.0, 0.0)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj

        out_file = OUT_DIR / f"{name}.glb"
        bpy.ops.export_scene.gltf(filepath=str(out_file), **kwargs)
        report.append({"file": out_file.name, "bytes": out_file.stat().st_size})
        print(f"[export_foliage_glbs] OK {out_file.name} ({out_file.stat().st_size} bytes)")
        obj.location = old_loc

    (OUT_DIR / "manifest.json").write_text(json.dumps(report, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
