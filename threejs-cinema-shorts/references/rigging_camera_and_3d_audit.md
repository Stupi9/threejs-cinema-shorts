# Character Rigging, Dynamic Camera & Forensic 3D Bug Audit Guide

Drop-in rig & camera templates:
- [../templates/RealHumanRig.js](../templates/RealHumanRig.js)
- [../templates/CinemaCamera.js](../templates/CinemaCamera.js)
- [../templates/audit_3d_bugs.mjs](../templates/audit_3d_bugs.mjs)

## 1. Character-Space Bone Posing (`default_no_toes` 137-Bone Rig)
Blender bone rolls vary wildly per joint, and `GLTFLoader` strips `.` from bone names (`upperarm01.L` → `upperarm01L`).

1. **Normalize Bone Names:** Always index bones via `name.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()`.
2. **Conjugate by Rest Parent World Quaternion:** Snapshot every bone's `restQuat`, `restPos`, and `parentWorldRestQuat` immediately after loading. Apply intuitive character-space Euler rotations (`+X = Left`, `+Y = Up`, `+Z = Front`):
   ```js
   deltaLocal = invParentWorldRestQuat * eulerQuat * parentWorldRestQuat;
   bone.quaternion.copy(deltaLocal).multiply(restQuat);
   ```
3. **Right-Hand-Rule Arm Signs (Critical — Memorize!):**
   On a `+Z`-facing character (`+X` Left, `-X` Right):
   - **Left Arm (`.L`):** **negative `rz`** lowers arm from A-pose to side; **negative `ry`** swings arm forward/inward toward chest!
   - **Right Arm (`.R`):** **positive `rz`** lowers arm from A-pose to side; **positive `ry`** swings arm forward/inward toward chest!
   - **Legs:** **negative `rx`** swings thigh forward; **positive `rx`** bends knee backward (`lowerleg01`).
   - **Jaw:** **positive `rx`** opens jaw downward (keep speech `jawOpen <= 0.15` so teeth don't grimace unnaturally!).

## 2. Mathematical Hand-to-Prop Locking & Floor Grounding
Never eyeball prop offsets when characters bend, arch, walk, or tilt:
- **Two-Handed Props (`snapBasketToHands()`):** Mount the prop on the character's upright `bodyPivot` (NOT a tilted spine bone!), read live world positions of `wrist.L` and `wrist.R`, transform into `bodyPivot` local space, place the prop at their exact midpoint, and match prop grip width to `distance(wrist.L, wrist.R)`. Works even upside-down during limbo!
- **Upright One-Handed Props (`snapMugToRightHand()`):** Mount on upright `bodyPivot` and lock to live `wrist.R` local coordinates so mugs/glasses never tip sideways when wrists rotate.
- **Zero Sunken/Floating Feet (`groundFeetOnFloor(floorY)`):** After posing bent knees/ankles, read live `foot.L` and `foot.R` world Y positions, subtract ankle-to-sole height (`~0.072m` for MPFB2), and shift `bodyPivot.position.y += floorY - minSoleY`.
- **Zero Frozen Frames:** Apply continuous breathing (`spine03`, `clavicle.L/R`, `neck01`), natural periodic blinking (`~3.15s` cycle), subtle weight shift, and follow-through motion right up to every cut boundary.

## 3. Kinetic Cinema Camera Patterns (`CinemaCamera.js`)
Keep every camera move on C2 quintic `smootherstep` / `easeInOutQuint` / `easeOutQuint` curves — never linear robotic glides or sudden snaps:
- **Curved Steadicam Orbits (`orbitArc`):** Move along true circular arcs around the subject (`34°–85°`) to generate parallax and silky background motion blur.
- **Edgar Wright Whip-Pans:** Fast `0.30s` `easeOutQuint` whip tracking a flying prop/action + Dutch roll (`-0.11..-0.14 rad`) + FOV breath (`+8°..10°`), snapping cleanly back with `easeInOutQuint`.
- **Hitchcock Vertigo Dolly-Zoom:** Physically dolly backward while zooming telephoto (e.g., `FOV 54° → 31°`) to stretch/warp the background behind a portrait.
- **Matrix Bullet-Time Low Orbit:** Wide `65°–85°` low-angle curved orbit banking from side profile to front-3/4 around a frozen/slow acrobatic pose.
- **Weighted Impact Recoil (`weightedRecoil`):** Critically-damped spring kickback (`exp(-dt * 7.2) * sin(...)`) synced to door slams, crashes, and launches.
- **Safe Framing Bounds:** Always clamp camera coordinates inside room walls (`margin >= 0.20m`) and keep hero heads/props outside top/bottom cinema letterbox bars (`4.2%–7.8%`) and bottom caption zones (`bottom 18%`).

## 4. Mandatory 16-Plate Forensic 3D Bug Audit Checklist
Before any final 1080p render, capture 16 high-resolution interaction frames via `audit_3d_bugs.mjs` and inspect every single plate visually for:
1. **Cloth / Skin Poke-Through:** Abdomen, hips, elbows, or waistbands clipping through shirts during extreme bends/arches.
2. **Seated Furniture Penetration:** Shins/knees dipping into mattresses/sofas (when seated lengthwise on a bed, keep `lowerleg01 ≈ +0.03` flat on top of the blanket!), pillows poking through backs, laptops clipping thighs.
3. **Floating or Sunken Feet:** Check hallway floors, stairs, stepped-on props (trigger elevation from physical `z/x` overlap, NEVER raw elapsed time!), and crouched/limbo ankles.
4. **Hand-to-Prop Contact:** Hands hovering above mugs/handles or arms piercing swinging doors/vaults.
5. **Hazard / Obstacle Clearance:** Lasers, doorframes, or ceilings slicing through characters or carried props.
6. **Camera / Foreground Occlusion:** Swinging doors, bezels, or wall trims blocking keypads, faces, or captions.
