"""Export clean base .glb tree meshes from forest_species_preview.blend.

Mutes GN_TreeDeformPreview before exporting and preserves _TREE_PIVOT,
_TREE_META, _TREE_BDIR FLOAT_VECTOR attributes as glTF VEC3 FLOAT buffers.
"""

from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import bpy

ROOT = Path(r"f:\Code Projects\Rail_Sim")
BLEND_PATH = ROOT / "assets" / "trees" / "procedural_pack" / "forest_species_preview.blend"
OUT_DIR = ROOT / "desktop" / "assets" / "models" / "trees"
SPECIES = ["pine", "neem", "sal_teak", "acacia", "eucalyptus", "palm", "bamboo"]


def validate_glb(glb_path: Path) -> dict:
    raw = glb_path.read_bytes()
    magic, version, length = struct.unpack_from("<III", raw, 0)
    assert magic == 0x46546C67, f"Bad glTF magic in {glb_path}"
    chunk_len, chunk_type = struct.unpack_from("<II", raw, 12)
    assert chunk_type == 0x4E4F534A, f"First chunk not JSON in {glb_path}"
    gltf = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))

    accessors = gltf.get("accessors", [])
    found_attrs = set()
    prim_count = 0
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            prim_count += 1
            attrs = prim.get("attributes", {})
            for k in ("_TREE_PIVOT", "_TREE_META", "_TREE_BDIR"):
                if k in attrs:
                    acc = accessors[attrs[k]]
                    assert acc["componentType"] == 5126, f"{k} not FLOAT in {glb_path}"
                    assert acc["type"] == "VEC3", f"{k} not VEC3 in {glb_path}"
                    found_attrs.add(k)

    missing = {"_TREE_PIVOT", "_TREE_META", "_TREE_BDIR"} - found_attrs
    assert not missing, f"Missing attributes {missing} in {glb_path}"
    return {
        "file": glb_path.name,
        "bytes": len(raw),
        "primitives": prim_count,
        "materials": len(gltf.get("materials", [])),
    }


def make_export_material(src_mat: bpy.types.Material, is_foliage: bool) -> bpy.types.Material:
    """Clone material without preview-only NG_TreeDebugColor node so glTF exports clean PBR."""
    mat = src_mat.copy()
    mat.name = f"{src_mat.name}_export"
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links

    bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        return mat

    # Find the albedo image texture feeding NG_TreeDebugColor
    dbg = next((n for n in nodes if n.type == "GROUP" and n.node_tree and n.node_tree.name == "NG_TreeDebugColor"), None)
    if dbg and dbg.inputs["Base Color"].is_linked:
        src_sock = dbg.inputs["Base Color"].links[0].from_socket
        links.new(src_sock, bsdf.inputs["Base Color"])
        nodes.remove(dbg)

    if is_foliage:
        alb_tex = next((n for n in nodes if n.type == "TEX_IMAGE" and n.image and "albedo" in n.image.name), None)
        if alb_tex:
            links.new(alb_tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        # Remove clip math node so glTF writes alphaMode: MASK cleanly
        for n in list(nodes):
            if n.type == "MATH" and n.operation == "GREATER_THAN":
                nodes.remove(n)
        if hasattr(mat, "blend_method"):
            mat.blend_method = "CLIP"
        if hasattr(mat, "alpha_threshold"):
            mat.alpha_threshold = 0.45

    return mat


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(BLEND_PATH))

    # Build exporter kwargs guarded against Blender version differences
    gltf_props = bpy.ops.export_scene.gltf.get_rna_type().properties
    base_kwargs = {
        "export_format": "GLB",
        "use_selection": True,
        "export_apply": False,
        "export_yup": True,
    }
    if "export_attributes" in gltf_props:
        base_kwargs["export_attributes"] = True
    if "export_texcoords" in gltf_props:
        base_kwargs["export_texcoords"] = True
    if "export_normals" in gltf_props:
        base_kwargs["export_normals"] = True
    if "export_materials" in gltf_props:
        base_kwargs["export_materials"] = "EXPORT"
    if "export_image_format" in gltf_props:
        base_kwargs["export_image_format"] = "AUTO"

    # Cache clean export materials
    clean_mats = {}
    for sp in SPECIES:
        mb = bpy.data.materials.get(f"Mat_{sp}_Bark")
        mf = bpy.data.materials.get(f"Mat_{sp}_Foliage")
        if mb and mf:
            clean_mats[sp] = (make_export_material(mb, False), make_export_material(mf, True))

    report = []
    for sp in SPECIES:
        for lod in (0, 1):
            obj_name = f"{sp}_var_01_lod{lod}"
            obj = bpy.data.objects.get(obj_name)
            if obj is None:
                print(f"[export_tree_glbs] WARNING: missing {obj_name}")
                continue

            # Temporarily move to origin, mute deform modifier, swap clean PBR materials
            old_loc = obj.location.copy()
            old_hide_vp = obj.hide_viewport
            old_mats = list(obj.data.materials)
            obj.location = (0.0, 0.0, 0.0)
            obj.hide_viewport = False

            # Ensure parent archive collection is visible for selection
            for col in obj.users_collection:
                col.hide_viewport = False

            for mod in obj.modifiers:
                if mod.type == "NODES":
                    mod.show_viewport = False
                    mod.show_render = False

            if sp in clean_mats:
                obj.data.materials[0] = clean_mats[sp][0]
                obj.data.materials[1] = clean_mats[sp][1]

            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj

            out_file = OUT_DIR / f"{sp}_lod{lod}.glb"
            bpy.ops.export_scene.gltf(filepath=str(out_file), **base_kwargs)
            info = validate_glb(out_file)
            report.append(info)
            print(f"[export_tree_glbs] OK {info}")

            # Restore
            obj.location = old_loc
            obj.hide_viewport = old_hide_vp
            for idx, m in enumerate(old_mats):
                obj.data.materials[idx] = m

    (OUT_DIR / "manifest.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"[export_tree_glbs] Exported {len(report)} GLB files to {OUT_DIR}")


if __name__ == "__main__":
    main()
