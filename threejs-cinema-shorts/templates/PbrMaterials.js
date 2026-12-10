import * as THREE from 'three';

/**
 * Procedural PBR Material & HDR IBL Studio Engine (100% Pure Three.js, Zero External Assets!)
 * Generates Sobel Normal Maps, Roughness Maps, Woven Cloth, Skin Pores, Curly Hair,
 * Brushed Steel, Water Ripples, Plaster, Wood Grain, and Realistic Radial Iris Textures —
 * plus a custom warm-vs-cool HDR Studio Room IBL via PMREMGenerator!
 */

function seededNoise(x, y, seed = 1) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Convert a grayscale height canvas into a true tangent-space linear NormalMap CanvasTexture!
 * CRITICAL: Never set SRGBColorSpace on normal/roughness maps (must stay linear!).
 */
export function heightCanvasToNormalTexture(heightCanvas, strength = 2.4, repeatX = 1, repeatY = 1) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d');
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d');
  const dst = oCtx.createImageData(w, h);
  const d = dst.data;

  const getH = (x, y) => {
    const cx = (x + w) % w;
    const cy = (y + h) % h;
    return src[(cy * w + cx) * 4] / 255.0;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = getH(x - 1, y - 1);
      const t  = getH(x,     y - 1);
      const tr = getH(x + 1, y - 1);
      const l  = getH(x - 1, y    );
      const r  = getH(x + 1, y    );
      const bl = getH(x - 1, y + 1);
      const b  = getH(x,     y + 1);
      const br = getH(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1.0;
      nx /= len; ny /= len; nz /= len;

      const idx = (y * w + x) * 4;
      d[idx]     = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  oCtx.putImageData(dst, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

/**
 * Build a custom Warm-Key / Cool-Window HDR Studio IBL Environment via PMREMGenerator!
 * Drives authentic physical reflections on eyes, gold glasses, steel vault, wood varnish, water & skin!
 */
export function buildStudioEnvironmentIBL(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x162236); // Rich deep cinema shadow ambiance

  // Enclosed soft studio room shell
  const roomShell = new THREE.Mesh(
    new THREE.BoxGeometry(14, 10, 14),
    new THREE.MeshBasicMaterial({ color: 0x263854, side: THREE.BackSide })
  );
  envScene.add(roomShell);

  // Warm Overhead Cinema Softbox (HDR emissive panel)
  const topSoftbox = new THREE.Mesh(
    new THREE.PlaneGeometry(5.5, 5.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.25, 1.75) })
  );
  topSoftbox.position.set(0, 4.85, 0);
  topSoftbox.rotation.x = Math.PI / 2;
  envScene.add(topSoftbox);

  // Golden Sunlit Window Key Panel (Left-Front)
  const sunWindow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 3.6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.65, 1.75) })
  );
  sunWindow.position.set(-6.8, 1.4, -1.5);
  sunWindow.rotation.y = Math.PI / 2;
  envScene.add(sunWindow);

  // Cool Cyan-Blue Sky Rim Panel (Right) — Gleb Alexandrov warm-vs-cool contrast in reflections!
  const coolFill = new THREE.Mesh(
    new THREE.PlaneGeometry(4.5, 4.0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 1.45, 2.15) })
  );
  coolFill.position.set(6.8, 1.2, 1.0);
  coolFill.rotation.y = -Math.PI / 2;
  envScene.add(coolFill);

  // Warm Hallway Backlight Strip
  const backStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 4.6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.35, 1.45) })
  );
  backStrip.position.set(0.6, 0.5, -6.8);
  envScene.add(backStrip);

  // Warm Honey Wood Floor Bounce
  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(13.5, 13.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.36, 0.22) })
  );
  floorBounce.position.set(0, -4.85, 0);
  floorBounce.rotation.x = -Math.PI / 2;
  envScene.add(floorBounce);

  const envTex = pmrem.fromScene(envScene, 0.045).texture;
  pmrem.dispose();
  return envTex;
}

// =========================================================================
// CACHED PROCEDURAL PBR TEXTURE LIBRARIES
// =========================================================================
let _cache = null;

export function getPbrTextures() {
  if (_cache) return _cache;

  // 1. SKIN MICRO-PORE NORMAL + ROUGHNESS MAPS
  const skinH = document.createElement('canvas');
  skinH.width = 256; skinH.height = 256;
  const sCtx = skinH.getContext('2d');
  const sImg = sCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n1 = seededNoise(x * 0.65, y * 0.65, 1);
      const n2 = seededNoise(Math.floor(x / 2), Math.floor(y / 2), 2);
      const v = Math.round((0.55 + (n1 * 0.35 + n2 * 0.65 - 0.5) * 0.45) * 255);
      const i = (y * 256 + x) * 4;
      sImg.data[i] = sImg.data[i + 1] = sImg.data[i + 2] = v;
      sImg.data[i + 3] = 255;
    }
  }
  sCtx.putImageData(sImg, 0, 0);
  const skinNormal = heightCanvasToNormalTexture(skinH, 0.65, 3, 3);
  const skinRough = new THREE.CanvasTexture(skinH);
  skinRough.wrapS = skinRough.wrapT = THREE.RepeatWrapping;
  skinRough.repeat.set(3, 3);

  // 2. WOVEN CLOTH / FABRIC NORMAL + MICRO-WEAVE MAP
  const clothH = document.createElement('canvas');
  clothH.width = 256; clothH.height = 256;
  const cCtx = clothH.getContext('2d');
  cCtx.fillStyle = '#808080';
  cCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    for (let x = 0; x < 256; x += 4) {
      const weave = ((x + y) % 8 === 0) ? 168 : 96;
      const jitter = Math.round((seededNoise(x, y, 5) - 0.5) * 18);
      const val = Math.max(0, Math.min(255, weave + jitter));
      cCtx.fillStyle = `rgb(${val},${val},${val})`;
      cCtx.fillRect(x, y, 3, 3);
    }
  }
  const clothNormal = heightCanvasToNormalTexture(clothH, 1.35, 6, 6);

  // 3. CURLY AFRO / SPONGE-FADE HAIR NORMAL MAP
  const hairH = document.createElement('canvas');
  hairH.width = 256; hairH.height = 256;
  const hrCtx = hairH.getContext('2d');
  hrCtx.fillStyle = '#404040';
  hrCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 650; i++) {
    const cx = seededNoise(i, 1, 9) * 256;
    const cy = seededNoise(i, 2, 11) * 256;
    const rad = 4 + seededNoise(i, 3, 13) * 7;
    const g = hrCtx.createRadialGradient(cx, cy, 1, cx, cy, rad);
    g.addColorStop(0, 'rgba(245,245,245,0.85)');
    g.addColorStop(1, 'rgba(40,40,40,0.0)');
    hrCtx.fillStyle = g;
    hrCtx.beginPath();
    hrCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    hrCtx.fill();
  }
  const hairNormal = heightCanvasToNormalTexture(hairH, 3.2, 3, 3);

  // 4. REALISTIC RADIAL FIBROUS EYE TEXTURE (Dark Chestnut Iris + Limbal Ring + Pupil + Soft Sclera)
  const eyeC = document.createElement('canvas');
  eyeC.width = 256; eyeC.height = 256;
  const eCtx = eyeC.getContext('2d');
  // Subtle warm off-white sclera with soft radial ambient shading at edges
  const scGrad = eCtx.createRadialGradient(128, 128, 36, 128, 128, 128);
  scGrad.addColorStop(0, '#fcfaf7');
  scGrad.addColorStop(0.75, '#f2eae2');
  scGrad.addColorStop(1, '#d9c5b8');
  eCtx.fillStyle = scGrad;
  eCtx.fillRect(0, 0, 256, 256);

  // Dark outer limbal ring (rich soulful Pixar iris size!)
  eCtx.beginPath();
  eCtx.arc(128, 128, 60, 0, Math.PI * 2);
  eCtx.fillStyle = '#1b0f07';
  eCtx.fill();

  // Warm chestnut-amber iris base
  const irGrad = eCtx.createRadialGradient(128, 128, 18, 128, 128, 55);
  irGrad.addColorStop(0, '#784420');
  irGrad.addColorStop(0.55, '#4e2711');
  irGrad.addColorStop(1, '#241106');
  eCtx.beginPath();
  eCtx.arc(128, 128, 55, 0, Math.PI * 2);
  eCtx.fillStyle = irGrad;
  eCtx.fill();

  // Fine radial iris fibers!
  for (let a = 0; a < 96; a++) {
    const ang = (a / 96) * Math.PI * 2;
    const r0 = 24 + seededNoise(a, 1, 21) * 5;
    const r1 = 50 + seededNoise(a, 2, 22) * 5;
    eCtx.strokeStyle = a % 3 === 0 ? 'rgba(195,128,66,0.45)' : 'rgba(28,12,4,0.38)';
    eCtx.lineWidth = 1.6;
    eCtx.beginPath();
    eCtx.moveTo(128 + Math.cos(ang) * r0, 128 + Math.sin(ang) * r0);
    eCtx.lineTo(128 + Math.cos(ang) * r1, 128 + Math.sin(ang) * r1);
    eCtx.stroke();
  }

  // Deep glossy black pupil
  eCtx.beginPath();
  eCtx.arc(128, 128, 26, 0, Math.PI * 2);
  eCtx.fillStyle = '#050507';
  eCtx.fill();

  const eyeIrisMap = new THREE.CanvasTexture(eyeC);
  eyeIrisMap.colorSpace = THREE.SRGBColorSpace;

  // 5. BRUSHED STEEL NORMAL + ROUGHNESS MAP (Bank Vault Door!)
  const steelH = document.createElement('canvas');
  steelH.width = 256; steelH.height = 256;
  const stCtx = steelH.getContext('2d');
  stCtx.fillStyle = '#808080';
  stCtx.fillRect(0, 0, 256, 256);
  for (let r = 4; r < 180; r += 2) {
    const v = 105 + Math.round(seededNoise(r, 1, 31) * 55);
    stCtx.strokeStyle = `rgb(${v},${v},${v})`;
    stCtx.lineWidth = 1.5;
    stCtx.beginPath();
    stCtx.arc(128, 128, r, 0, Math.PI * 2);
    stCtx.stroke();
  }
  const steelNormal = heightCanvasToNormalTexture(steelH, 1.1, 1, 1);
  const steelRough = new THREE.CanvasTexture(steelH);

  // 6. WATER RIPPLE NORMAL MAP (Crocodile Moat!)
  const waterH = document.createElement('canvas');
  waterH.width = 256; waterH.height = 256;
  const wCtx = waterH.getContext('2d');
  const wImg = wCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const fx = (x / 256) * Math.PI * 2;
      const fy = (y / 256) * Math.PI * 2;
      const wave = Math.sin(fx * 4 + Math.cos(fy * 3)) * 0.45
                 + Math.cos(fy * 5 - Math.sin(fx * 4)) * 0.35
                 + Math.sin((fx + fy) * 7) * 0.2;
      const v = Math.round((wave * 0.5 + 0.5) * 255);
      const i = (y * 256 + x) * 4;
      wImg.data[i] = wImg.data[i + 1] = wImg.data[i + 2] = v;
      wImg.data[i + 3] = 255;
    }
  }
  wCtx.putImageData(wImg, 0, 0);
  const waterNormal = heightCanvasToNormalTexture(waterH, 2.2, 4, 2);

  // 7. REPTILE SCALE NORMAL MAP (Crocodile!)
  const crocH = document.createElement('canvas');
  crocH.width = 256; crocH.height = 256;
  const crCtx = crocH.getContext('2d');
  crCtx.fillStyle = '#383838';
  crCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 16; col++) {
      const cx = col * 16 + (row % 2) * 8;
      const cy = row * 16;
      const g = crCtx.createRadialGradient(cx, cy, 1, cx, cy, 9);
      g.addColorStop(0, '#f0f0f0');
      g.addColorStop(0.75, '#909090');
      g.addColorStop(1, '#303030');
      crCtx.fillStyle = g;
      crCtx.beginPath();
      crCtx.arc(cx, cy, 8.5, 0, Math.PI * 2);
      crCtx.fill();
    }
  }
  const crocNormal = heightCanvasToNormalTexture(crocH, 2.6, 3, 5);

  // 8. VENETIAN PLASTER WALL NORMAL MAP
  const wallH = document.createElement('canvas');
  wallH.width = 256; wallH.height = 256;
  const wlCtx = wallH.getContext('2d');
  wlCtx.fillStyle = '#808080';
  wlCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) {
    const cx = seededNoise(i, 1, 41) * 256;
    const cy = seededNoise(i, 2, 42) * 256;
    const r = 10 + seededNoise(i, 3, 43) * 24;
    const v = i % 2 === 0 ? 148 : 108;
    wlCtx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    wlCtx.beginPath();
    wlCtx.arc(cx, cy, r, 0, Math.PI * 2);
    wlCtx.fill();
  }
  const plasterNormal = heightCanvasToNormalTexture(wallH, 0.9, 4, 3);

  // 9. WICKER LAUNDRY BASKET NORMAL MAP
  const wickH = document.createElement('canvas');
  wickH.width = 256; wickH.height = 256;
  const wkCtx = wickH.getContext('2d');
  wkCtx.fillStyle = '#505050';
  wkCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    for (let x = 0; x < 256; x += 32) {
      const off = ((y / 16) % 2) * 16;
      const g = wkCtx.createLinearGradient(x + off, y, x + off + 28, y);
      g.addColorStop(0, '#505050');
      g.addColorStop(0.5, '#f0f0f0');
      g.addColorStop(1, '#505050');
      wkCtx.fillStyle = g;
      wkCtx.fillRect((x + off) % 256, y + 2, 28, 12);
    }
  }
  const wickerNormal = heightCanvasToNormalTexture(wickH, 2.4, 4, 2);

  // 10. VERTICAL FINE WOOD GRAIN NORMAL MAP (Authentic vertical carpentry on doors, wardrobes, cabinets!)
  const woodH = document.createElement('canvas');
  woodH.width = 256; woodH.height = 256;
  const wdCtx = woodH.getContext('2d');
  wdCtx.fillStyle = '#808080';
  wdCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x++) {
    const streak = Math.sin(x * 0.42 + Math.sin(x * 0.08) * 3) * 24 + (seededNoise(x, 1, 55) - 0.5) * 20;
    const v = Math.max(0, Math.min(255, Math.round(128 + streak)));
    wdCtx.fillStyle = `rgb(${v},${v},${v})`;
    wdCtx.fillRect(x, 0, 1, 256);
  }
  const woodGrainNormal = heightCanvasToNormalTexture(woodH, 1.05, 2, 2);

  // 11. ROUGH TERRACOTTA BRICK NORMAL MAP
  const brickH = document.createElement('canvas');
  brickH.width = 256; brickH.height = 256;
  const brCtx = brickH.getContext('2d');
  const brImg = brCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n = seededNoise(Math.floor(x / 3), Math.floor(y / 3), 61) * 0.65 + seededNoise(x, y, 62) * 0.35;
      const v = Math.round(n * 255);
      const i = (y * 256 + x) * 4;
      brImg.data[i] = brImg.data[i + 1] = brImg.data[i + 2] = v;
      brImg.data[i + 3] = 255;
    }
  }
  brCtx.putImageData(brImg, 0, 0);
  const brickNormal = heightCanvasToNormalTexture(brickH, 2.2, 2, 2);

  _cache = {
    skinNormal,
    skinRough,
    clothNormal,
    hairNormal,
    eyeIrisMap,
    steelNormal,
    steelRough,
    waterNormal,
    crocNormal,
    plasterNormal,
    wickerNormal,
    woodGrainNormal,
    brickNormal,
  };
  return _cache;
}

// =========================================================================
// HIGH-LEVEL PHOTOREALISTIC PBR MATERIAL FACTORIES (flatShading: false!)
// =========================================================================

export function createSkinMat(hex) {
  const t = getPbrTextures();
  return new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness: 0.62,
    metalness: 0.0,
    roughnessMap: t.skinRough,
    normalMap: t.skinNormal,
    normalScale: new THREE.Vector2(0.40, 0.40),
    clearcoat: 0.05,
    clearcoatRoughness: 0.58,
    // Soft velvety subsurface warm scattering rim sheen (Pixar skin — zero plastic gloss!)
    sheen: 0.48,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color(0xff9c72),
    envMapIntensity: 0.55,
  });
}

export function createFabricMat(hex, opts = {}) {
  const t = getPbrTextures();
  const base = new THREE.Color(hex);
  const sheenTint = base.clone().lerp(new THREE.Color(0xffffff), 0.42);
  return new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness: opts.roughness ?? 0.86,
    metalness: 0.0,
    normalMap: t.clothNormal,
    normalScale: new THREE.Vector2(opts.normalScale ?? 0.75, opts.normalScale ?? 0.75),
    sheen: opts.sheen ?? 0.92,
    sheenRoughness: opts.sheenRoughness ?? 0.50,
    sheenColor: opts.sheenColor ?? sheenTint,
    clearcoat: opts.clearcoat ?? 0.0,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.35,
    envMapIntensity: opts.envMapIntensity ?? 0.75,
  });
}

export function createWoodMat(hex, opts = {}) {
  const t = getPbrTextures();
  return new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness: opts.roughness ?? 0.56,
    metalness: 0.02,
    normalMap: t.woodGrainNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    clearcoat: opts.clearcoat ?? 0.28,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.34,
    envMapIntensity: 0.95,
  });
}

export function createMetalMat(hex, opts = {}) {
  const t = getPbrTextures();
  return new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness: opts.roughness ?? 0.22,
    metalness: opts.metalness ?? 0.92,
    normalMap: opts.brushed ? t.steelNormal : null,
    roughnessMap: opts.brushed ? t.steelRough : null,
    normalScale: new THREE.Vector2(0.8, 0.8),
    clearcoat: opts.clearcoat ?? 0.35,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.35,
  });
}

export function createSmoothMat(hex, opts = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness: opts.roughness ?? 0.55,
    metalness: opts.metalness ?? 0.04,
    clearcoat: opts.clearcoat ?? 0.0,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.25,
    sheen: opts.sheen ?? 0.0,
    envMapIntensity: opts.envMapIntensity ?? 0.9,
    ...opts,
  });
}
