# Cinema Pipeline & Physical Shutter Motion Blur Guide

Drop-in Three.js WebGL2 engine modules:
- [../templates/StudioPipeline.js](../templates/StudioPipeline.js)
- [../templates/CinemaCamera.js](../templates/CinemaCamera.js)
- [../templates/PbrMaterials.js](../templates/PbrMaterials.js)

## 1. Physical Shutter-Angle HDR Multi-Subframe Motion Blur
Screen-space velocity blur breaks on rotating limbs, crossing foreground objects, and reflections. Instead, accumulate weighted **linear-HDR subframes** across the physical camera shutter window:

```text
shutterDur = (shutterAngleDeg / 360) / fps
```

- **Standard cinema baseline:** `180°–245°` (`9–13` subframes).
- **Kinetic whips, crash zooms, orbits, impacts:** `280°–360°` (`17–25` odd subframes). Odd counts guarantee an exact `centerT` midpoint sample.
- **Strict Cut-Window Clamping:** Maintain a sorted `CUT_BOUNDARIES` array and clamp every subframe timestamp into `[cutStart + 0.0005, cutEnd - 0.0005]` so motion blur **never** ghosts across hard scene cuts.
- **Center Subframe Rendered LAST:** Render all off-center subframes first, and render `midIdx` (`centerT`) **last** into `_sceneRT` so `_sceneRT.depthTexture` matches the exact shutter midpoint for SSAO and DOF!
- **Feathered Optical Leaf-Shutter Weighting:**
  ```js
  const u = (i + 0.5) / samples; // 0..1
  const w = 0.22 + 0.78 * Math.pow(Math.sin(u * Math.PI), 0.80);
  ```
  Produces silky feathered motion streaks with a crisp, readable hero center core and zero stepping artifacts.
- **Live Camera-Velocity Adaptive Boost:** Probe `applyAtTime(centerT ± 0.008s)` (zero WebGL draws) to measure camera linear speed, angular speed, and FOV zoom speed, smoothly boosting shutter angle, subframe count, edge chromatic micro-fringing, and anamorphic streak intensity during fast moves.

## 2. CRITICAL Three.js `renderer.autoClear` Trap
Three.js defaults to `renderer.autoClear = true`. If you forget to disable it during the additive subframe accumulation loop, Three.js clears `_accumRT` on every subframe — leaving only the last `1/N` weight (`0.08×–0.14×` dark frames and zero motion blur!).
- **Mandatory Pattern:**
  1. Save `prevAutoClear = r.autoClear` and set `r.autoClear = false`.
  2. Clear `_accumRT` **once** to `(0, 0, 0, 0)` before the subframe loop.
  3. Inside the loop, bind `_sceneRT` and explicitly call `r.clear(true, true, false)` before `r.render(scene, camera)`, then additively composite `_sceneRT` into `_accumRT`.
  4. Restore `r.autoClear = prevAutoClear` and re-apply `applyAtTime(centerT)` before post-processing.

## 3. WebGL2 Cinema Post-Processing Stack
1. **Linear-HDR Render Target (`HalfFloatType`, `samples: 4` MSAA + `UnsignedIntType` `DepthTexture`)** with `renderer.toneMapping = THREE.NoToneMapping` (tone mapping happens once at the final composite pass!).
2. **Half-Res Depth-Reconstructed SSAO + Bilateral Blur:** 12-tap Vogel hemisphere occlusion using closest-neighbor finite-difference view normals (avoids dark silhouette halos) followed by depth-aware separable bilateral blur.
3. **28-Tap Signed Near + Far Golden-Angle Bokeh DOF:** Computes signed circle-of-confusion from `uFocusDist` & `uFocusRange`, bleeding soft foreground bokeh over midground subjects while rejecting foreground bleed into background far-field taps.
4. **3-Mip Karis Bloom + Horizontal Anamorphic Streak Pass:**
   - **Bloom Threshold Guard:** Keep `bloomThreshold >= 1.50` when using a bright studio HDRI so ONLY true HDR emitters (`emissive > 1.5`, lasers, lamps, LEDs, rim glints) bloom — never matte skin, white T-shirts, or teeth.
5. **ACES Filmic Split-Tone Grade + Micro Chromatic Aberration + 35mm Grain:** Warm golden highlights, subtle cool indigo shadow tint, gentle vignette, and deterministic time-seeded fine grain.

## 4. Environment Lighting (Real HDRI + Procedural Fallback)
- Prefer loading a real 2K studio `.hdr` via `RGBELoader` → `PMREMGenerator.fromEquirectangular(hdr)`.
- Keep a procedural studio softbox fallback (`buildStudioEnvironmentIBL()` in `PbrMaterials.js`) so the project still renders offline if no `.hdr` is bundled.
- Choreograph `scene.environmentIntensity` per beat (e.g., `0.56` bright interior, `0.22` moody red laser heist, `0.18` blue moonlight, `0.02` pitch-black horror).
- **Color-Space Rule:** Set `.colorSpace = THREE.SRGBColorSpace` ONLY on albedo/color maps; keep ALL normal maps and roughness maps in default linear space!
