import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  getPbrTextures,
  createFabricMat,
  createMetalMat,
  createSmoothMat,
} from '../engine/PbrMaterials.js';

function normBoneKey(name) {
  return String(name || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

const _tmpEuler = new THREE.Euler();
const _tmpQuatA = new THREE.Quaternion();
const _tmpQuatB = new THREE.Quaternion();
const _wPosL = new THREE.Vector3();
const _wPosR = new THREE.Vector3();
const _midPos = new THREE.Vector3();

/**
 * Load a Blender 5.2 MPFB2 rigged human GLB (`default_no_toes` 137-bone skeleton),
 * preserve real photographic eye/skin/hair/clothing textures with physically accurate matte-satin
 * human skin PBR, and expose character-space skeletal posing (+X = Left, +Y = Up, +Z = Front)!
 */
export async function loadRealHumanRig(url, role = 'boy') {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const model = gltf.scene;
  const tex = getPbrTextures();

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);
  bodyPivot.add(model);

  // Guarantee shoes/feet sit flush on y=0 facing +Z
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const rawHeight = Math.max(0.5, box.max.y - box.min.y);
  model.position.y -= box.min.y;
  model.updateMatrixWorld(true);

  const bonesByKey = new Map();
  model.traverse((obj) => {
    if (obj.isBone) {
      bonesByKey.set(normBoneKey(obj.name), obj);
    }
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.isSkinnedMesh) {
        obj.frustumCulled = false; // Golden Law #13: prevent skinned mesh culling!
      }
      const n = (obj.name || '').toLowerCase();
      const orig = obj.material;
      const mName = (orig?.name || '').toLowerCase();

      if (n.includes('high-poly') || (n.includes('eye') && !n.includes('brow') && !n.includes('lash'))) {
        // Real photographic fibrous brown iris + pupil (cornea shell stripped in Blender) + physical wet clearcoat!
        obj.material = new THREE.MeshPhysicalMaterial({
          map: orig?.map || tex.eyeIrisMap,
          color: 0xffffff,
          roughness: 0.06,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.025,
          ior: 1.38,
          envMapIntensity: 1.45,
        });
      } else if (n.includes('eyelash') || n.includes('eyebrow') || n.includes('afro') || n.includes('short02') || n.includes('hair')) {
        // Real RGBA alpha-clipped individual hair/eyebrow/eyelash strands!
        const isScalpHair = n.includes('afro') || n.includes('short02') || (n.includes('hair') && !n.includes('brow') && !n.includes('lash'));
        obj.material = new THREE.MeshPhysicalMaterial({
          map: orig?.map || null,
          alphaMap: orig?.alphaMap || null,
          color: isScalpHair ? 0x26201e : 0x1e1816,
          roughness: 0.86,
          metalness: 0.0,
          normalMap: isScalpHair ? tex.hairNormal : null,
          normalScale: new THREE.Vector2(0.8, 0.8),
          sheen: 0.25,
          sheenRoughness: 0.68,
          sheenColor: new THREE.Color(0x4b3c34),
          alphaTest: orig?.map || orig?.alphaMap ? 0.30 : 0.0,
          transparent: false,
          side: THREE.DoubleSide,
          envMapIntensity: 0.32,
        });
      } else if (n.includes('teeth')) {
        obj.material = createSmoothMat(0xf0ece0, { roughness: 0.32, clearcoat: 0.28, envMapIntensity: 0.50 });
      } else if (n.includes('tongue')) {
        obj.material = createSmoothMat(0x9e424a, { roughness: 0.42, clearcoat: 0.18, envMapIntensity: 0.35 });
      } else if (n.includes('body') || n.includes('base') || mName.includes('skin')) {
        // Photoreal velvety matte cinema human skin (ZERO specular collarbone glare, natural soft SSS sheen!)
        obj.material = new THREE.MeshPhysicalMaterial({
          map: orig?.map || null,
          color: role === 'mom' ? 0xecd2be : 0xf0d7c4,
          roughness: 0.78,
          metalness: 0.0,
          roughnessMap: tex.skinRough,
          normalMap: tex.skinNormal,
          normalScale: new THREE.Vector2(0.12, 0.12),
          clearcoat: 0.0,
          sheen: 0.22,
          sheenRoughness: 0.78,
          sheenColor: new THREE.Color(0xe6946e),
          envMapIntensity: 0.24,
        });
      } else if (n.includes('shoe') || n.includes('flat')) {
        // Keep real photographic sneaker/flat textures!
        obj.material = new THREE.MeshPhysicalMaterial({
          map: orig?.map || null,
          color: orig?.map ? 0xffffff : (orig?.color ? orig.color.getHex() : 0x2e201a),
          roughness: 0.52,
          metalness: 0.0,
          clearcoat: 0.12,
          envMapIntensity: 0.45,
        });
      } else if (n.includes('clothes') || n.includes('shirt') || n.includes('pants') || n.includes('shorts') || n.includes('suit')) {
        // PRESERVE real photographic diffuse fabric textures + clean realistic tints!
        const isMomTop = role === 'mom' && n.includes('shirt');
        const isBoyTop = role === 'boy' && n.includes('shirt');
        const isBoyPants = role === 'boy' && n.includes('pants');
        const tintHex = isMomTop ? 0xd96086
          : isBoyTop ? 0xf4f6fa
          : isBoyPants ? 0x4570aa
          : (orig?.map ? 0xf6f6f6 : (orig?.color ? orig.color.getHex() : 0xd8dce4));
        obj.material = new THREE.MeshPhysicalMaterial({
          map: orig?.map || null,
          color: tintHex,
          roughness: 0.88,
          metalness: 0.0,
          normalMap: tex.fabricNormal,
          normalScale: new THREE.Vector2(0.45, 0.45),
          sheen: 0.52,
          sheenRoughness: 0.75,
          sheenColor: new THREE.Color(0xffffff),
          envMapIntensity: 0.38,
        });
      }
    }
  });

  // Snapshot exact rest pose & parent world rest orientation for character-space bone posing!
  root.updateMatrixWorld(true);
  for (const b of bonesByKey.values()) {
    b.userData.restQuat = b.quaternion.clone();
    b.userData.restPos = b.position.clone();
    const pWorld = new THREE.Quaternion();
    if (b.parent) b.parent.getWorldQuaternion(pWorld);
    b.userData.parentWorldRestQuat = pWorld;
    b.userData.invParentWorldRestQuat = pWorld.clone().invert();
  }

  function getBone(name) {
    return bonesByKey.get(normBoneKey(name)) || null;
  }

  /**
   * Apply character-space rotation (pitchX, yawY, rollZ) to any MPFB2 bone!
   * Character axes: +X = Left, +Y = Up, +Z = Front.
   * Right-hand rule reminder:
   *  - Left arm (+X): -rz lowers arm, -ry swings forward/inward!
   *  - Right arm (-X): +rz lowers arm, +ry swings forward/inward!
   */
  function poseBone(name, rx = 0, ry = 0, rz = 0, addPosY = 0) {
    const b = getBone(name);
    if (!b || !b.userData.restQuat) return;
    _tmpEuler.set(rx, ry, rz, 'XYZ');
    _tmpQuatA.setFromEuler(_tmpEuler);
    _tmpQuatB
      .copy(b.userData.invParentWorldRestQuat)
      .multiply(_tmpQuatA)
      .multiply(b.userData.parentWorldRestQuat);
    b.quaternion.copy(_tmpQuatB).multiply(b.userData.restQuat);
    if (addPosY !== 0) {
      b.position.copy(b.userData.restPos);
      b.position.y += addPosY;
    }
  }

  function addBoneRot(name, rx = 0, ry = 0, rz = 0) {
    const b = getBone(name);
    if (!b || !b.userData.restQuat) return;
    _tmpEuler.set(rx, ry, rz, 'XYZ');
    _tmpQuatA.setFromEuler(_tmpEuler);
    _tmpQuatB
      .copy(b.userData.invParentWorldRestQuat)
      .multiply(_tmpQuatA)
      .multiply(b.userData.parentWorldRestQuat);
    b.quaternion.premultiply(_tmpQuatB);
  }

  function resetPose() {
    root.visible = true;
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.scale.set(1, 1, 1);
    bodyPivot.position.set(0, 0, 0);
    bodyPivot.rotation.set(0, 0, 0);
    bodyPivot.scale.set(1, 1, 1);
    for (const b of bonesByKey.values()) {
      b.quaternion.copy(b.userData.restQuat);
      b.position.copy(b.userData.restPos);
    }
  }

  function setHandPose(side = 'L', mode = 'relaxed') {
    const sgn = side === 'L' ? 1 : -1;
    let curl = 0.24;
    if (mode === 'grip' || mode === 'mug') curl = 0.92;
    else if (mode === 'fist') curl = 1.22;
    else if (mode === 'splay' || mode === 'terror') curl = -0.14;
    else if (mode === 'flat' || mode === 'push') curl = 0.04;

    for (let f = 2; f <= 5; f++) {
      const c = (mode === 'point' && f === 2) ? 0.02 : (mode === 'point' ? 1.15 : curl * (1 + (f - 2) * 0.06));
      poseBone(`finger${f}-1.${side}`, 0, 0, -sgn * c * 0.65);
      poseBone(`finger${f}-2.${side}`, 0, 0, -sgn * c * 0.85);
      poseBone(`finger${f}-3.${side}`, 0, 0, -sgn * c * 0.70);
    }
    const tCurl = (mode === 'grip' || mode === 'mug' || mode === 'fist') ? 0.52 : 0.10;
    poseBone(`finger1-1.${side}`, -tCurl * 0.35, -sgn * tCurl * 0.45, 0);
    poseBone(`finger1-2.${side}`, -tCurl * 0.45, -sgn * tCurl * 0.35, 0);
  }

  /**
   * Subtle, natural real-human facial control (NO harsh bared-teeth grimace!)
   */
  function setExpression(mode = 'chill', talkOpen = 0, blink = 0, lookX = 0, lookY = 0) {
    poseBone('eye.L', -lookY * 0.24, lookX * 0.30, 0);
    poseBone('eye.R', -lookY * 0.24, lookX * 0.30, 0);

    let lidClose = blink * 0.42;
    let browLift = 0;
    let browTilt = 0;
    // Controlled realistic human dialogue jaw range (never unhinges or bares gums!)
    let jawOpen = talkOpen * 0.14;
    let cheekLift = 0;

    if (mode === 'shock' || mode === 'terror') {
      lidClose = -0.14;
      browLift = mode === 'terror' ? -0.26 : -0.18;
      browTilt = 0.14;
      jawOpen = Math.max(jawOpen, mode === 'terror' ? 0.30 : 0.18);
    } else if (mode === 'nervous') {
      browLift = -0.12;
      browTilt = 0.18;
      jawOpen = Math.max(jawOpen, 0.05);
    } else if (mode === 'effort') {
      lidClose = Math.max(lidClose, 0.16);
      browLift = 0.10;
      browTilt = -0.20;
      jawOpen = Math.max(jawOpen, 0.08);
    } else if (mode === 'peace') {
      lidClose = 0.56;
      cheekLift = 0.08;
    } else if (mode === 'proud') {
      browLift = -0.08;
      cheekLift = 0.12;
    } else if (mode === 'smug') {
      lidClose = Math.max(lidClose, 0.16);
      browTilt = -0.10;
      cheekLift = 0.10;
    } else if (mode === 'intense') {
      lidClose = -0.06;
      browLift = 0.06;
      browTilt = -0.15;
    }

    poseBone('orbicularis03.L', lidClose, 0, 0);
    poseBone('orbicularis03.R', lidClose, 0, 0);
    poseBone('oculi01.L', browLift, 0, -browTilt);
    poseBone('oculi01.R', browLift, 0, browTilt);
    poseBone('oculi02.L', browLift * 0.75, 0, browTilt * 0.65);
    poseBone('oculi02.R', browLift * 0.75, 0, -browTilt * 0.65);
    poseBone('jaw', jawOpen, 0, 0);
    // Gentle natural smile lift on cheek corners without exposing teeth unnaturally
    poseBone('risorius03.L', 0, 0, cheekLift);
    poseBone('risorius03.R', 0, 0, -cheekLift);
  }

  // =========================================================================
  // REALISTIC MOM ACCESSORIES: Delicate Gold Glasses, Snug Pleated Headwrap,
  // Hand-Locked Woven Wicker Laundry Basket, & Glazed Ceramic Coffee Mug!
  // =========================================================================
  let laundryBasket = null;
  let coffeeMug = null;
  let mugWorldAnchor = null;

  if (role === 'mom') {
    const headBone = getBone('head');
    const eyeL = getBone('eye.L');
    const eyeR = getBone('eye.R');
    const wristR = getBone('wrist.R');

    if (headBone && eyeL && eyeR) {
      root.updateMatrixWorld(true);
      const wEyeL = eyeL.getWorldPosition(new THREE.Vector3());
      const wEyeR = eyeR.getWorldPosition(new THREE.Vector3());
      const wEyeMid = wEyeL.clone().add(wEyeR).multiplyScalar(0.5);
      const eyeSpan = wEyeL.distanceTo(wEyeR);

      const headSocket = new THREE.Group();
      const headWorldPos = headBone.getWorldPosition(new THREE.Vector3());
      const headWorldQuat = headBone.getWorldQuaternion(new THREE.Quaternion());
      const invHeadQ = headWorldQuat.clone().invert();

      const localEyeMid = wEyeMid.clone().sub(headWorldPos).applyQuaternion(invHeadQ);
      headSocket.position.copy(localEyeMid);
      headSocket.quaternion.copy(invHeadQ);
      headBone.add(headSocket);

      // 1. DELICATE REALISTIC CHAMPAGNE-GOLD WIRE GLASSES + CRYSTAL-CLEAR OPTICAL LENSES!
      const goldMat = createMetalMat(0xdcb45c, { roughness: 0.22, metalness: 0.92, clearcoat: 0.25, envMapIntensity: 1.1 });
      const rLens = Math.max(0.025, eyeSpan * 0.43);
      const halfSpan = eyeSpan * 0.55;
      const zGlass = 0.037;

      for (const sx of [-1, 1]) {
        const frame = new THREE.Mesh(new THREE.TorusGeometry(rLens, 0.0017, 12, 36), goldMat);
        frame.scale.set(1.06, 0.88, 1.0); // Classic flattering slight-oval reading frames!
        frame.position.set(sx * halfSpan, -0.002, zGlass);
        headSocket.add(frame);

        // Crystal-clear anti-reflective glass lens (ZERO cloudy yellow glare blocking real brown eyes!)
        const lens = new THREE.Mesh(
          new THREE.CircleGeometry(rLens * 0.96, 28),
          new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.05,
            roughness: 0.04,
            metalness: 0.0,
            clearcoat: 0.6,
            envMapIntensity: 0.35,
            depthWrite: false,
          })
        );
        lens.scale.set(1.06, 0.88, 1.0);
        lens.position.set(sx * halfSpan, -0.002, zGlass - 0.0004);
        headSocket.add(lens);

        const temple = new THREE.Mesh(new THREE.CylinderGeometry(0.0014, 0.0014, 0.115, 8), goldMat);
        temple.rotation.x = Math.PI / 2;
        temple.position.set(sx * (halfSpan + rLens * 1.05), 0.002, zGlass - 0.056);
        headSocket.add(temple);

        // Slender realistic gold hoop earrings seated flush at real earlobes!
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.0135, 0.0018, 10, 24), goldMat);
        hoop.rotation.y = Math.PI / 2;
        hoop.position.set(sx * 0.080, -0.038, -0.070);
        headSocket.add(hoop);
      }
      const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, halfSpan * 0.42, 8), goldMat);
      bridge.rotation.z = Math.PI / 2;
      bridge.position.set(0, 0.002, zGlass);
      headSocket.add(bridge);

      // 2. SNUG REALISTIC PLEATED ROYAL-PLUM SILK HEADWRAP (tight cranium fit, woven folds, tiny gold pin!)
      const wrapMat = createFabricMat(0x6c268f, {
        roughness: 0.56,
        normalScale: 0.72,
        sheen: 0.85,
        sheenRoughness: 0.38,
        sheenColor: new THREE.Color(0xc78ce6),
        envMapIntensity: 0.45,
      });
      const wrapDarkMat = createFabricMat(0x4e186c, {
        roughness: 0.62,
        normalScale: 0.78,
        sheen: 0.75,
        envMapIntensity: 0.38,
      });

      const wrapGrp = new THREE.Group();
      // Snug cranium placement cleanly above Mom's natural hairline!
      wrapGrp.position.set(0, 0.044, -0.068);
      wrapGrp.rotation.x = -0.22;
      headSocket.add(wrapGrp);

      // Skull-hugging base silk cap
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.104, 28, 20), wrapDarkMat);
      cap.scale.set(0.95, 0.88, 1.08);
      cap.position.set(0, 0.022, 0.0);
      cap.castShadow = true;
      wrapGrp.add(cap);

      // Overlapping diagonal pleated silk wrap bands (authentic hand-tied headwrap silhouette!)
      const band1 = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.017, 14, 36), wrapMat);
      band1.rotation.set(Math.PI * 0.50, 0.08, 0.06);
      band1.scale.set(0.96, 1.12, 1.0);
      band1.position.set(0, 0.006, 0.002);
      band1.castShadow = true;
      wrapGrp.add(band1);

      const band2 = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.018, 14, 36), wrapDarkMat);
      band2.rotation.set(Math.PI * 0.46, -0.14, -0.10);
      band2.scale.set(0.96, 1.10, 1.0);
      band2.position.set(0, 0.028, -0.002);
      band2.castShadow = true;
      wrapGrp.add(band2);

      const band3 = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.019, 14, 36), wrapMat);
      band3.rotation.set(Math.PI * 0.44, 0.16, 0.08);
      band3.scale.set(0.96, 1.08, 1.0);
      band3.position.set(0, 0.052, -0.004);
      band3.castShadow = true;
      wrapGrp.add(band3);

      // Sculpted soft pleated front-center twist knot + subtle tasteful 1.4cm antique-gold brooch pin
      const knotL = new THREE.Mesh(new THREE.SphereGeometry(0.036, 18, 14), wrapMat);
      knotL.scale.set(1.25, 0.82, 0.72);
      knotL.position.set(-0.024, 0.044, 0.094);
      knotL.rotation.z = 0.28;
      knotL.castShadow = true;
      wrapGrp.add(knotL);

      const knotR = new THREE.Mesh(new THREE.SphereGeometry(0.036, 18, 14), wrapDarkMat);
      knotR.scale.set(1.25, 0.82, 0.72);
      knotR.position.set(0.024, 0.044, 0.094);
      knotR.rotation.z = -0.28;
      knotR.castShadow = true;
      wrapGrp.add(knotR);

      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.008, 18), goldMat);
      pin.rotation.x = Math.PI / 2;
      pin.position.set(0, 0.044, 0.114);
      wrapGrp.add(pin);
    }

    // 3. WOVEN RATTAN LAUNDRY BASKET (mounted directly on bodyPivot so snapBasketToHands() locks rim into BOTH palms!)
    laundryBasket = new THREE.Group();
    laundryBasket.visible = false;
    bodyPivot.add(laundryBasket);

    const basketMat = new THREE.MeshPhysicalMaterial({
      color: 0xc9aa72,
      roughness: 0.82,
      normalMap: tex.wickerNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      sheen: 0.25,
      envMapIntensity: 0.42,
    });
    const clothesMatA = createFabricMat(0xf4f5f8, { roughness: 0.90, normalScale: 0.85, sheen: 0.65, envMapIntensity: 0.35 });
    const clothesMatB = createFabricMat(0xe8ebf2, { roughness: 0.92, normalScale: 0.95, sheen: 0.60, envMapIntensity: 0.35 });

    // Natural woven oval-round hamper proportions (radius ~0.20m matches natural 0.40m human hand grip width!)
    const bBody = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.155, 0.22, 32), basketMat);
    bBody.scale.set(1.04, 1.0, 0.86);
    bBody.castShadow = true;
    bBody.receiveShadow = true;
    laundryBasket.add(bBody);

    const bRim = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.018, 12, 32), createSmoothMat(0xb6955c, { roughness: 0.72 }));
    bRim.rotation.x = Math.PI / 2;
    bRim.scale.set(1.04, 0.86, 1.0);
    bRim.position.y = 0.11;
    laundryBasket.add(bRim);

    // Side woven handles right at x = ±0.215m where Mom's hands grip!
    for (const sx of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.010, 8, 16, Math.PI), createSmoothMat(0xa6854d, { roughness: 0.75 }));
      handle.rotation.y = Math.PI / 2;
      handle.position.set(sx * 0.212, 0.112, 0);
      laundryBasket.add(handle);
    }

    // Softly folded white towels & shirts overflowing naturally
    const lumps = [
      [0, 0.125, 0, 0.115, clothesMatA],
      [-0.085, 0.12, 0.03, 0.090, clothesMatB],
      [0.085, 0.125, 0.025, 0.095, clothesMatA],
      [-0.035, 0.145, -0.045, 0.085, clothesMatB],
      [0.065, 0.15, -0.035, 0.082, clothesMatA],
    ];
    for (const [cx, cy, cz, cr, cm] of lumps) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(cr, 18, 14), cm);
      l.scale.set(1.12, 0.68, 0.96);
      l.position.set(cx, cy, cz);
      l.castShadow = true;
      laundryBasket.add(l);
    }

    // 4. GLAZED CERAMIC COFFEE MUG (mounted on upright bodyPivot so snapMugToRightHand() keeps it upright in her hand!)
    coffeeMug = new THREE.Group();
    coffeeMug.visible = false;
    bodyPivot.add(coffeeMug);

    const mugMat = createSmoothMat(0x743e20, { roughness: 0.16, clearcoat: 0.92, clearcoatRoughness: 0.08, envMapIntensity: 1.15 });
    const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.040, 0.098, 24), mugMat);
    mugBody.castShadow = true;
    coffeeMug.add(mugBody);
    const mugFoam = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.039, 0.012, 24), createSmoothMat(0xf5eadb, { roughness: 0.52 }));
    mugFoam.position.y = 0.044;
    coffeeMug.add(mugFoam);
    const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 10, 20), mugMat);
    mugHandle.position.set(-0.044, 0, 0);
    coffeeMug.add(mugHandle);

    mugWorldAnchor = new THREE.Object3D();
    mugWorldAnchor.position.set(0, 0.058, 0);
    coffeeMug.add(mugWorldAnchor);
  }

  /** Lock Mom's ceramic mug UPRIGHT right inside her curled right fingers (ZERO floating gap!) */
  function snapMugToRightHand(sipTilt = 0) {
    if (!coffeeMug) return;
    const wR = getBone('wrist.R');
    if (!wR) return;
    root.updateMatrixWorld(true);
    wR.getWorldPosition(_wPosR);
    bodyPivot.worldToLocal(_wPosR);
    coffeeMug.position.set(_wPosR.x + 0.022, _wPosR.y + 0.068, _wPosR.z + 0.026);
    coffeeMug.rotation.set(0, 0.32, -sipTilt * 0.30);
  }

  /** Automatically ground lowest posed foot sole flush onto floorY (eliminates sunken ankles/floating feet!) */
  function groundFeetOnFloor(floorY = 0) {
    const fL = getBone('foot.L');
    const fR = getBone('foot.R');
    if (!fL || !fR) return;
    root.updateMatrixWorld(true);
    fL.getWorldPosition(_wPosL);
    fR.getWorldPosition(_wPosR);
    // Real MPFB2 ankle joint sits ~0.072m above flat shoe sole!
    const soleMinY = Math.min(_wPosL.y, _wPosR.y) - 0.072;
    bodyPivot.position.y += (floorY - soleMinY);
  }

  /**
   * Mathematically lock Mom's laundry basket right between her live posed wrist.L and wrist.R!
   * Guarantees her cupped hands & curled fingers physically hold the wicker basket handles on EVERY shot!
   */
  function snapBasketToHands(yOffset = -0.065, zOffset = 0.04, rotX = 0) {
    if (!laundryBasket) return;
    const wL = getBone('wrist.L');
    const wR = getBone('wrist.R');
    if (!wL || !wR) return;
    root.updateMatrixWorld(true);
    wL.getWorldPosition(_wPosL);
    wR.getWorldPosition(_wPosR);
    bodyPivot.worldToLocal(_wPosL);
    bodyPivot.worldToLocal(_wPosR);
    _midPos.copy(_wPosL).add(_wPosR).multiplyScalar(0.5);
    const handSpan = Math.max(0.32, Math.min(0.54, _wPosL.distanceTo(_wPosR)));
    laundryBasket.position.set(_midPos.x, _midPos.y + yOffset, _midPos.z + zOffset);
    laundryBasket.rotation.set(rotX, 0, 0);
    // Match basket rim width cleanly to exact live distance between her two hands!
    const sx = (handSpan * 0.5) / 0.215;
    laundryBasket.scale.set(Math.min(1.16, Math.max(0.84, sx)), 1.0, 1.0);
  }

  return {
    root,
    bodyPivot,
    model,
    height: rawHeight,
    bonesByKey,
    getBone,
    poseBone,
    addBoneRot,
    resetPose,
    setHandPose,
    setExpression,
    laundryBasket,
    coffeeMug,
    mugWorldAnchor,
    snapBasketToHands,
    snapMugToRightHand,
    groundFeetOnFloor,
  };
}
