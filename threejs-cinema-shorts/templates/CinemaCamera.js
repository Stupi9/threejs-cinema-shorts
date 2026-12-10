/**
 * Cinema Camera Math & Cut-Boundary Registry (V6 Dynamic Cinema Motion Engine)
 * Provides C2 quintic smootherstep curves, curved Steadicam orbital arcs,
 * weighted ARRI handheld breathing, critically-damped recoil inertia,
 * whip-pan/crash-zoom curves, and strict cut-window clamping so physical
 * 210°–335° shutter-angle HDR motion blur NEVER ghosts across hard scene cuts.
 */

export const CUT_BOUNDARIES = [
  0.00,
  1.17,
  2.13,
  3.60,
  5.17,
  8.57,
  11.30,
  12.73,
  14.03,
  17.47,
  18.88,
  20.27,
  21.74,
  22.62,
  23.30,
  25.20,
  26.45,
  27.43,
  28.68,
  29.62,
  31.23,
  34.71,
];

export function getCutWindow(t) {
  for (let i = 0; i < CUT_BOUNDARIES.length - 1; i++) {
    if (t < CUT_BOUNDARIES[i + 1]) {
      return [CUT_BOUNDARIES[i], CUT_BOUNDARIES[i + 1]];
    }
  }
  return [CUT_BOUNDARIES[CUT_BOUNDARIES.length - 2], CUT_BOUNDARIES[CUT_BOUNDARIES.length - 1]];
}

export function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

export function lerp(a, b, t) {
  return a + (b - a) * clamp01(t);
}

/** C2 Quintic Smootherstep — zero velocity AND zero acceleration snaps! */
export function smootherstep(a, b, x) {
  const t = clamp01((x - a) / Math.max(0.0001, b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function easeOutCubic(x) {
  const t = clamp01(x);
  return 1 - Math.pow(1 - t, 3);
}

export function easeOutQuint(x) {
  const t = clamp01(x);
  return 1 - Math.pow(1 - t, 5);
}

export function easeInOutQuint(x) {
  const t = clamp01(x);
  return t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
}

export function easeOutBack(x) {
  const t = clamp01(x);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/**
 * Smooth Curved Steadicam Orbital Position around a target point (cx, cy, cz).
 * Returns [x, y, z] gliding on a true physical circular arc (creates rich parallax!).
 */
export function orbitArc(cx, cy, cz, radius, azimuthRad, elevOffset = 0) {
  return [
    cx + Math.sin(azimuthRad) * radius,
    cy + elevOffset,
    cz + Math.cos(azimuthRad) * radius,
  ];
}

/**
 * Weighted 15lb ARRI Cinema Handheld Breathing
 * Smooth low-frequency multi-harmonic operator drift (zero digital jitter!).
 */
export function handheldDrift(t, amp = 0.015, speed = 1.0) {
  const s = t * speed;
  const dx = (Math.sin(s * 1.9 + 0.4) * 0.6 + Math.sin(s * 3.3 + 2.1) * 0.4) * amp;
  const dy = (Math.cos(s * 1.45 + 1.1) * 0.65 + Math.sin(s * 2.8 + 0.7) * 0.35) * amp * 0.85;
  const roll = (Math.sin(s * 1.25 + 0.9) * 0.7 + Math.cos(s * 2.4) * 0.3) * amp * 0.42;
  return [dx, dy, roll];
}

/**
 * Weighted Physical Spring-Damped Cinema Impact Recoil
 * Heavy low-frequency lens kickback + buttery damped settle that pairs with wide-shutter motion blur.
 */
export function weightedRecoil(t, impactTime, amp = 0.11, dur = 0.52) {
  const dt = t - impactTime;
  if (dt < 0 || dt > dur) return [0, 0, 0];
  const env = Math.exp(-dt * 7.2) * (1 - clamp01(dt / dur) * 0.25);
  const sx = Math.sin(dt * 26.0) * amp * env;
  const sy = Math.cos(dt * 32.0) * amp * 0.90 * env;
  const rz = Math.sin(dt * 21.0 + 0.5) * amp * 0.44 * env;
  return [sx, sy, rz];
}

/**
 * Determine adaptive cinema shutter angle & HDR subframe count at timestamp t.
 * V7 lifts baseline Steadicam silk to 245° (13 subframes) and opens peak whips,
 * crash zooms, Matrix limbo orbit, and BOMBOCLAAT! launch up to full 360° (25 subframes!)
 * for completely stepping-free liquid optical motion blur!
 */
export function getShutterProfile(t) {
  const fastWindows = [
    [1.46, 2.08, 305, 19],  // Boy startled head-whip + crash push-in
    [3.06, 3.58, 355, 23],  // BAM! Door slam + violent crash zoom
    [6.58, 7.75, 360, 25],  // SHE KICK IT! Full 360° Edgar Wright chair whip-pan & snap back!
    [9.88, 10.68, 355, 23], // BATTERING RAM! Wardrobe smash + explosive pullback crane!
    [11.28, 12.68, 325, 21],// 3-beat angle-swinging snap-zoom brick montage!
    [12.73, 13.84, 355, 23],// Slipper drill rubble + hyperbolic macro crash zoom into glaring eye!
    [15.98, 17.44, 315, 21],// Crocodile low-angle gimbal surf rush!
    [18.88, 20.24, 320, 21],// Matrix bullet-time 85° curved low-angle limbo orbit!
    [22.62, 23.28, 345, 23],// Heavy steel bank vault door whip-pan reveal!
    [25.20, 26.42, 305, 19],// Hitchcock Vertigo crane drop + dolly-zoom!
    [28.68, 29.48, 360, 25],// BOMBOCLAAT! Full 360° vertical whip-tilt ceiling rocket!
  ];
  for (const [a, b, deg, n] of fastWindows) {
    if (t >= a && t <= b) {
      return { shutterAngleDeg: deg, samples: n };
    }
  }
  // Lush Hollywood Steadicam 245° cinema shutter (13 smooth weighted linear-HDR subframes!)
  return { shutterAngleDeg: 245, samples: 13 };
}
