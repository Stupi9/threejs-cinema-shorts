# Blender MPFB2 Real 3D Humans & Skin PBR Guide

Generate 100% non-AI, anatomically realistic, 137-bone rigged human `.glb` characters in headless Blender (4.x / 5.x) using the open-source **MPFB2 (MakeHuman)** extension.

Starter script: [../templates/build_real_humans_blender.py](../templates/build_real_humans_blender.py)

## 1. Prerequisites
- Blender installed (`blender` on PATH or `/Applications/Blender.app/Contents/MacOS/Blender`).
- **MPFB2** Blender extension (`bl_ext.user_default.mpfb`) + MakeHuman community asset packs (`skins`, `eyes`, `eyebrows`, `eyelashes`, `teeth`, `tongue`, `hair`, `clothes`).

## 2. Critical MPFB2 Export Rules (Avoid Every Common Trap!)

### Trap A — `KeyError: 'race'` in `HumanService.create_human`
`macro_detail_dict` MUST nest ethnicity under `"race"`:
```python
macro_dict = {
    "gender": 1.0,       # 1.0 = male, 0.0 = female
    "age": 0.36,         # 0.0..1.0
    "muscle": 0.56,
    "weight": 0.45,
    "proportions": 0.50,
    "height": 0.46,
    "race": {"african": 0.94, "asian": 0.03, "caucasian": 0.03},
}
```

### Trap B — MakeHuman Helper Cages Exporting Into GLB
MPFB2 attaches `MASK` modifiers (`Hide helpers`, `Delete.<clothes>`) that fail to apply while shape keys exist.
- **Fix:** For every `MESH` object, bake shape keys first:
  ```python
  if o.data.shape_keys:
      bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
  ```
  Then apply `MASK`, `SUBSURF`, `SHRINKWRAP`, and `DISPLACE` modifiers while leaving the `ARMATURE` modifier live!

### Trap C — Opaque White Zombie Eyes (`high-poly` Cornea Shell)
MakeHuman's `high-poly` eye mesh has **1,020 polygons**: 530 curved eyeball faces mapped to the iris/sclera + **490 outer cornea-shell faces** UV-mapped to a white alpha circle (`u > 0.78, v < 0.22`) in `brown_eye.png`. Exporting as JPEG or rendering opaque turns both eyeballs solid white!
- **Fix:**
  1. Delete outer cornea-shell faces (`cu > 0.78 and cv < 0.22`) via `bmesh` before export.
  2. Bind `<color>_eye.png` directly to `Principled BSDF -> Base Color` and set `Alpha = 1.0`.
  3. Export GLB with `export_image_format='AUTO'` (preserves RGBA alpha channels on eyebrows, eyelashes, and hair while keeping opaque textures compact).
  4. In Three.js, apply `MeshPhysicalMaterial` with `clearcoat: 1.0, clearcoatRoughness: 0.025, ior: 1.38` to act as the real wet cornea catchlight without alpha-sorting artifacts in SSAO/DOF.

### Trap D — Belly / Waistband Poke-Through & Chest Watermarks
- Avoid combined suit assets with printed logos or shared waist weights when characters sit or arch backward (e.g., `male_casualsuit06` carries a chest logo and stretches its hem across seated thighs). Prefer **separate top + trousers** (e.g., `toigo_basic_tucked_t-shirt` + `cortu_cargo_pants`).
- For loose shirts over high-weight torsos or extreme spinal arches (like limbo), add an outward normal `DISPLACE` modifier (`strength = 0.0085`, `mid_level = 0.0`) before applying modifiers so skin/waistbands never poke through!

## 3. Photoreal Skin & Clothing PBR Calibration Under Studio HDRI
High-dynamic-range studio HDRIs (`RGBELoader` → `PMREMGenerator`) contain softbox lights with luminance `> 10.0`. Low roughness or clearcoat makes human skin look oily/plastic.

| Surface | Roughness | Clearcoat | Env Intensity | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Human Skin** | `0.78` | `0.0` | `0.24` | Preserve MPFB2 `orig.map` diffuse; `normalScale: (0.12, 0.12)`; `sheen: 0.22`, warm `sheenColor` for subtle peach-fuzz SSS |
| **Wet Eyes** | `0.06` | `1.0` | `1.45` | `ior: 1.38`, `clearcoatRoughness: 0.025`, preserve `orig.map` |
| **Hair / Brows / Lashes** | `0.86` | `0.0` | `0.32` | `alphaTest: 0.30`, `transparent: false`, `side: DoubleSide` (prevents depth-sorting halos in DOF/SSAO!) |
| **Woven Clothes** | `0.88` | `0.0` | `0.38` | **Keep `orig.map`** (preserves seams/folds/patterns!); subtle cloth micro-weave `normalScale: 0.45`, `sheen: 0.52` |
| **SkinnedMesh Culling** | — | — | — | **MANDATORY:** Set `obj.frustumCulled = false` on every `SkinnedMesh` so posed characters never vanish near screen edges |
