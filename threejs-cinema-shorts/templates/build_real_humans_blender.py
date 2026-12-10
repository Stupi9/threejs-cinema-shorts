"""
Portable Blender 4.x/5.x + MPFB2 (MakeHuman) Rigged Human GLB Generator.
Zero AI — generates real 137-bone `default_no_toes` anatomical humans with:
  - Baked macro shape keys + applied MASK modifiers (zero MakeHuman helper cages!)
  - Stripped 490-face outer cornea shell on `high-poly` eyes (prevents opaque white eyes!)
  - Optional outward normal `DISPLACE` cloth clearance (prevents belly/waistband poke-through!)
  - RGBA-safe `export_image_format='AUTO'` glTF export (preserves crisp alpha brows/lashes/hair!)

Usage:
  blender --background --python build_real_humans_blender.py -- --out ./public/models
"""
import os
import sys
import glob
import argparse
import bpy
import bmesh

from bl_ext.user_default.mpfb.services.humanservice import HumanService


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="./public/models", help="Output directory for exported .glb files")
    p.add_argument("--mpfb-data", default="", help="Optional explicit path to MPFB2 data directory")
    return p.parse_args(argv)


def detect_mpfb_data(explicit_path=""):
    if explicit_path and os.path.isdir(explicit_path):
        return explicit_path
    home = os.path.expanduser("~")
    candidates = sorted(
        glob.glob(os.path.join(home, "Library/Application Support/Blender/*/extensions/.user/user_default/mpfb/data"))
        + glob.glob(os.path.join(home, ".config/blender/*/extensions/.user/user_default/mpfb/data"))
        + glob.glob(os.path.join(home, "AppData/Roaming/Blender Foundation/Blender/*/extensions/.user/user_default/mpfb/data")),
        reverse=True,
    )
    if not candidates:
        raise FileNotFoundError("MPFB2 user data directory not found. Install MPFB2 + asset packs or pass --mpfb-data.")
    return candidates[0]


def find_asset(mpfb_data, category, name_prefix, ext=".mhclo"):
    pattern = os.path.join(mpfb_data, category, f"{name_prefix}*", f"*{ext}")
    matches = sorted(glob.glob(pattern))
    if not matches:
        matches = sorted(glob.glob(os.path.join(mpfb_data, category, f"*{name_prefix}*{ext}")))
    if not matches:
        raise FileNotFoundError(f"Asset not found: {category}/{name_prefix} ({ext})")
    return matches[0]


def tint_object_material(obj, rgb_tuple, roughness=0.78, metallic=0.0, preserve_tex=True):
    if not obj or obj.type != "MESH":
        return
    for slot in obj.material_slots:
        mat = slot.material
        if not mat:
            continue
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        bc = bsdf.inputs.get("Base Color")
        if bc:
            if preserve_tex and bc.is_linked:
                src_socket = bc.links[0].from_socket
                for link in list(bc.links):
                    nt.links.remove(link)
                mix = nt.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                mix.blend_type = "MULTIPLY"
                mix.inputs["Factor"].default_value = 1.0
                mix.inputs["B"].default_value = (*rgb_tuple, 1.0)
                nt.links.new(src_socket, mix.inputs["A"])
                nt.links.new(mix.outputs["Result"], bc)
            else:
                for link in list(bc.links):
                    nt.links.remove(link)
                bc.default_value = (*rgb_tuple, 1.0)
        for sock_name, val in (("Roughness", roughness), ("Metallic", metallic)):
            s = bsdf.inputs.get(sock_name)
            if s:
                for link in list(s.links):
                    nt.links.remove(link)
                s.default_value = val


def strip_highpoly_eye_cornea_shell(eye_obj):
    """Delete outer cornea-shell faces (UV u>0.78, v<0.22) so photographic brown_eye.png iris renders 100% opaque."""
    mesh = eye_obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.active
    if uv_layer:
        to_delete = [
            f for f in bm.faces
            if (sum(l[uv_layer].uv.x for l in f.loops) / len(f.loops)) > 0.78
            and (sum(l[uv_layer].uv.y for l in f.loops) / len(f.loops)) < 0.22
        ]
        if to_delete:
            bmesh.ops.delete(bm, geom=to_delete, context="FACES")
            bm.to_mesh(mesh)
            mesh.update()
            print(f"  + Stripped {len(to_delete)} cornea-shell faces from {eye_obj.name}")
    bm.free()


def build_human(mpfb_data, out_dir, slug, macro_dict, skin_name, asset_items, eye_mat_name="brown", cloth_clearance=None):
    print(f"\n=== BUILDING {slug.upper()} ===")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    cloth_clearance = cloth_clearance or {}

    basemesh = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=True,
        scale=0.1,
        macro_detail_dict=macro_dict,
    )
    basemesh.name = f"{slug}_body"

    skin_mhmat = find_asset(mpfb_data, "skins", skin_name, ".mhmat")
    HumanService.set_character_skin(skin_mhmat, basemesh, skin_type="GAMEENGINE", material_instances=False)

    rig = HumanService.add_builtin_rig(basemesh, "default_no_toes", import_weights=True)
    rig.name = f"{slug}_rig"

    assets = []
    for item in asset_items:
        asset_type, folder, name, tint, rough = item[:5]
        preserve_tex = item[5] if len(item) > 5 else True
        p = find_asset(mpfb_data, folder, name, ".mhclo")
        obj = HumanService.add_mhclo_asset(
            p, basemesh, asset_type=asset_type, subdiv_levels=0, material_type="MAKESKIN",
            set_up_rigging=True, interpolate_weights=True, import_subrig=False, import_weights=True,
        )
        if obj:
            obj.name = f"{asset_type}_{name}"
            if tint is not None:
                tint_object_material(obj, tint, roughness=rough, preserve_tex=preserve_tex)
            assets.append(obj)

    eye_obj = next((o for o in assets if "Eyes" in o.name or "high-poly" in o.name), None)
    if eye_obj:
        strip_highpoly_eye_cornea_shell(eye_obj)
        eye_img_path = os.path.join(mpfb_data, "eyes", "materials", f"{eye_mat_name}_eye.png")
        if os.path.exists(eye_img_path):
            img = bpy.data.images.load(eye_img_path, check_existing=True)
            for slot in eye_obj.material_slots:
                mat = slot.material
                if not mat:
                    continue
                mat.use_nodes = True
                nt = mat.node_tree
                bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
                if bsdf:
                    for lk in list(bsdf.inputs["Base Color"].links):
                        nt.links.remove(lk)
                    al = bsdf.inputs.get("Alpha")
                    if al:
                        for lk in list(al.links):
                            nt.links.remove(lk)
                        al.default_value = 1.0
                    tex = nt.nodes.new("ShaderNodeTexImage")
                    tex.image = img
                    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
                    bsdf.inputs["Roughness"].default_value = 0.06

    try:
        HumanService.refit(basemesh)
    except Exception as e:
        print(f"  ! Refit note: {e}")

    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        if o.data.shape_keys:
            bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
        for substr, offset_m in cloth_clearance.items():
            if substr in o.name:
                disp = o.modifiers.new(name="ClearanceOffset", type="DISPLACE")
                disp.strength = offset_m
                disp.mid_level = 0.0
        for mod in list(o.modifiers):
            if mod.type in ("MASK", "SUBSURF", "SHRINKWRAP", "DISPLACE"):
                try:
                    bpy.ops.object.modifier_apply(modifier=mod.name)
                except Exception as e:
                    print(f"  ! Mod note ({o.name}/{mod.name}): {e}")

    all_objs = [o for o in bpy.data.objects if o.type in ("MESH", "ARMATURE")]
    bpy.ops.object.select_all(action="DESELECT")
    for o in all_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig

    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f"{slug}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_all_influences=False,
        export_def_bones=False,
        export_animations=False,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_image_format="AUTO",
    )
    print(f"  EXPORTED {out_path} ({os.path.getsize(out_path) / (1024 * 1024):.2f} MB)")


if __name__ == "__main__":
    args = parse_args()
    mpfb_data = detect_mpfb_data(args.mpfb_data)

    # Example character — duplicate and customize macro_dict / skin_name / asset_items for your cast!
    hero_macro = {
        "gender": 1.0,
        "age": 0.36,
        "muscle": 0.56,
        "weight": 0.45,
        "proportions": 0.50,
        "height": 0.46,
        "race": {"african": 0.94, "asian": 0.03, "caucasian": 0.03},
    }
    hero_assets = [
        ("Eyes", "eyes", "high-poly", None, 0.06),
        ("Eyebrows", "eyebrows", "eyebrow002", None, 0.78),
        ("Eyelashes", "eyelashes", "eyelashes01", None, 0.72),
        ("Teeth", "teeth", "teeth_base", None, 0.25),
        ("Tongue", "tongue", "tongue01", None, 0.45),
        ("Hair", "hair", "afro01", (0.04, 0.032, 0.030), 0.88, True),
        ("Clothes", "clothes", "toigo_basic_tucked_t-shirt", (0.95, 0.96, 0.98), 0.86, True),
        ("Clothes", "clothes", "cortu_cargo_pants", (0.24, 0.42, 0.68), 0.88, True),
        ("Clothes", "clothes", "shoes05", None, 0.58),
    ]
    build_human(mpfb_data, args.out, "hero_human", hero_macro, "young_african_male", hero_assets, eye_mat_name="brown")
