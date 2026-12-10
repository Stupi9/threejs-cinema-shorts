---
name: threejs-cinema-shorts
description: >-
  Create photoreal, 100% non-AI 3D animated shorts and vertical reels in Three.js
  + WebGL2 GLSL with real 137-bone rigged human characters generated in headless
  Blender (MPFB2 / MakeHuman), studio HDRI lighting, physical 180°–360° multi-subframe
  shutter-angle motion blur, bilateral SSAO, 28-tap optical bokeh DOF, Karis bloom +
  anamorphic streaks, dynamic cinema camera choreography, forensic 3D overlap audits,
  and iOS/Android-native 1080p MP4 export. Use when the user asks to create a 3D
  animated short, vertical reel, cinematic Three.js video, realistic non-AI 3D humans
  in Three.js, add physical shutter motion blur / bokeh / Steadicam camera movement,
  or audit and fix 3D overlapping/clipping bugs in a Three.js animation.
---

# Three.js Cinema Shorts (100% Non-AI · Three.js WebGL2 + Blender MPFB2)

Production-proven pipeline for creating broadcast-quality 3D animated shorts (1080×1920 vertical or 1920×1080 horizontal, 24/30 fps, \$0 AI credits) using **Three.js + custom WebGL2 GLSL post-processing** and **real 137-bone anatomical humans exported from headless Blender + MPFB2**.

## Architecture & Included Templates

Copy the battle-tested starter modules from `templates/` into your Vite + Three.js project:

| File | Role |
| :--- | :--- |
| [templates/StudioPipeline.js](./templates/StudioPipeline.js) | WebGL2 linear-HDR multi-subframe shutter blur (`180°–360°`, `9–25` subframes), bilateral SSAO, 28-tap optical bokeh DOF, Karis bloom + anamorphic streaks, ACES split-tone grade |
| [templates/CinemaCamera.js](./templates/CinemaCamera.js) | `CUT_BOUNDARIES` clamping, C2 `smootherstep`/`easeInOutQuint`, `orbitArc`, ARRI `handheldDrift`, spring-damped `weightedRecoil`, adaptive shutter profiles |
| [templates/RealHumanRig.js](./templates/RealHumanRig.js) | MPFB2 137-bone GLB loader, matte-velvet skin PBR, crisp wet eyes, character-space `poseBone`, 5-finger hand poses, `groundFeetOnFloor()`, hand-to-prop lock helpers |
| [templates/PbrMaterials.js](./templates/PbrMaterials.js) | 11 procedural linear Sobel normal/roughness maps (skin, iris, hair, fabric, wood, plaster, brick, water, scales, brushed steel) + procedural HDR Studio IBL fallback |
| [templates/build_real_humans_blender.py](./templates/build_real_humans_blender.py) | Headless Blender MPFB2 human `.glb` builder with cornea-shell strip, shape-key baking, cloth clearance `DISPLACE`, and RGBA-safe `AUTO` glTF export |
| [templates/render_short.mjs](./templates/render_short.mjs) | 4-worker Playwright GPU frame renderer + direct `High@4.1 bt709 tv yuv420p` FFmpeg encoder + 6×2 decode verification sheet |
| [templates/audit_3d_bugs.mjs](./templates/audit_3d_bugs.mjs) | 16-frame high-res forensic interaction sheet builder for catching 3D overlaps, cloth poke-through, and floating feet |
| [templates/phone_server.mjs](./templates/phone_server.mjs) | Zero-dependency HTTP `206 Partial Content` local Wi-Fi mobile preview server |

## Reference Guides (Load On Demand)

- **Real Human GLBs & Skin PBR:** [references/blender_mpfb2_humans.md](./references/blender_mpfb2_humans.md)
- **Shutter Motion Blur, SSAO, Bokeh & Bloom:** [references/cinema_pipeline_and_shutter.md](./references/cinema_pipeline_and_shutter.md)
- **Rigging Math, Dynamic Camera & 3D Bug Audit:** [references/rigging_camera_and_3d_audit.md](./references/rigging_camera_and_3d_audit.md)
- **Multi-Worker GPU Rendering & Mobile Delivery:** [references/render_and_mobile_delivery.md](./references/render_and_mobile_delivery.md)

## End-to-End 7-Step Production Workflow

1. **Audio & Beat Blueprint:** Lock the audio track (voiceover/music) and write an exact timestamped cut/beat table (`CUT_BOUNDARIES` in `CinemaCamera.js`) so every camera cut, vocal punch, and caption cue aligns to the millisecond.
2. **Generate Real Rigged Human GLBs (Non-AI):** Customize `templates/build_real_humans_blender.py` for each character (macro body proportions, photographic skin, brown/colored eyes, hair, separate top/bottom clothes) and run headless Blender. Verify zero helper cages, stripped 490-face cornea shell, and outward cloth clearance (`+8.5mm` on loose shirts).
3. **Assemble Three.js World & Studio HDRI:** Build the 3D set with `MeshPhysicalMaterial` + linear Sobel PBR maps (`PbrMaterials.js`), load a 2K studio `.hdr` via `RGBELoader` → `PMREMGenerator` (falling back to `buildStudioEnvironmentIBL`), and load characters via `RealHumanRig.js`. Expose `window.__RENDER_AT(sec)` and `window.__CAPTURE_READY = true`.
4. **Choreograph Living Animation & Kinetic Camera:** Drive every beat in a deterministic `applyTimelineAt(t, world, camera, pipeline)` function:
   - Continuous breathing, periodic blinking, and follow-through right up to every cut (zero frozen frames).
   - Lock held props mathematically (`snapBasketToHands`, `snapMugToRightHand`) and ground crouched/bent feet (`groundFeetOnFloor`).
   - Choreograph curved `orbitArc` Steadicam moves, whip-pans, crash zooms, Vertigo dolly-zooms, crane drops, and recoil inside `CUT_BOUNDARIES`.
5. **Fast Visual Filmstrip & Motion-Blur Stress Gate:** Build (`npm run build`) and capture a 24-beat filmstrip + motion-blur stress sheet. Visually inspect the rendered JPEG contact sheets and tune skin roughness, eye clarity, shutter angles, and framing before doing any full video render.
6. **Mandatory 16-Plate Forensic 3D Bug Audit:** Run `audit_3d_bugs.mjs` on every tricky interaction zone (seated furniture, held props, stepped-on obstacles, doorways, lasers, extreme spine bends). Visually inspect both 4×2 HD plates and eliminate every mesh overlap, sunken shin/ankle, floating foot, cloth poke-through, or camera occlusion.
7. **Render 1080p MP4, Verify Decode & Deliver:** Run `render_short.mjs`, visually inspect the auto-generated `*_mp4_verify_6x2.jpg` decoded straight from the final MP4, confirm `ffprobe` shows `h264 High@4.1 yuv420p tv bt709`, and optionally preview on mobile via `phone_server.mjs` (verifying `HTTP 206 Partial Content`).

## Top 12 Golden Laws (Never Violate)

1. **100% Zero-AI Visuals:** Never substitute AI video diffusion, 2D AI cutouts, or AI-generated clay meshes. Use real Blender MPFB2 parametric rigs + pure Three.js PBR.
2. **Disable `renderer.autoClear` During Shutter Accumulation:** Set `renderer.autoClear = false` before looping HDR subframes, clear `_accumRT` once, clear `_sceneRT` per subframe, render the `centerT` midpoint **last** for accurate SSAO/DOF depth, and restore `autoClear`.
3. **Clamp Shutter Subframes Strictly Inside `[cutStart, cutEnd]`:** Motion blur must never sample across a scene cut.
4. **Strip MakeHuman's 490-Face Cornea Shell & Export `AUTO` RGBA:** Without stripping UV `(u > 0.78, v < 0.22)` faces on `high-poly` eyes, both eyes render opaque white. Always bake shape keys before applying `MASK` modifiers.
5. **Matte-Velvet Skin PBR Under Studio HDRIs:** Keep real human skin at `roughness: 0.78`, `clearcoat: 0.0`, `normalScale: 0.12`, `envMapIntensity: 0.24`, and preserve `orig.map` diffuse textures on skin, eyes, and clothing.
6. **Set `frustumCulled = false` on Every `SkinnedMesh`:** Prevents animated characters from disappearing near frame edges.
7. **Respect Right-Hand-Rule Arm Signs (`+X` Left, `+Y` Up, `+Z` Front):** Left arm lowers with `-rz` and swings inward with `-ry`; Right arm mirrors (`+rz`, `+ry`).
8. **Never Eyeball Hand Grips or Crouched Feet:** Lock held props to live `wrist.L`/`wrist.R` coordinates in upright `bodyPivot` space and run `groundFeetOnFloor(y)` on bent-knee poses.
9. **Separate Bloom Threshold Guard (`>= 1.50`):** Keep `renderer.toneMapping = THREE.NoToneMapping` and gate Karis bloom above `1.50` so only true HDR emitters glow — never skin, shirts, or teeth.
10. **Linear Normal/Roughness Maps Only:** Only color/albedo textures use `THREE.SRGBColorSpace`; normal and roughness maps must stay linear.
11. **Direct iOS/Android-Native `bt709` TV-Range `yuv420p` Encoding:** Always pass `-vf "scale=in_range=full:out_range=tv,format=yuv420p" -profile:v high -level 4.1 -color_range tv -colorspace bt709 -movflags +faststart`.
12. **Visual Verification Before Delivery:** Never ship a render without visually inspecting the 16-plate forensic 3D bug sheet AND the 6×2 MP4 decode verification sheet.
