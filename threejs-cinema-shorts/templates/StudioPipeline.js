import * as THREE from 'three';
import { getCutWindow, getShutterProfile } from './CinemaCamera.js';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Accumulate each HDR subframe with smooth optical leaf-shutter weight
const ACCUM_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tSubframe;
  uniform float uWeight;
  void main() {
    gl_FragColor = vec4(texture2D(tSubframe, vUv).rgb * uWeight, 1.0);
  }
`;

// Depth-reconstructed WebGL2 SSAO (12-tap Vogel hemisphere contact shadows!)
const SSAO_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform vec2 uResolution;
  uniform float uNear;
  uniform float uFar;
  uniform float uTanHalfFov;
  uniform float uAspect;
  uniform float uAoRadius;

  float linearDepth(vec2 uv) {
    float z = texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999))).r;
    float zNdc = z * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / max(uFar + uNear - zNdc * (uFar - uNear), 0.0001);
  }

  vec3 viewPos(vec2 uv, float d) {
    vec2 ndc = uv * 2.0 - 1.0;
    return vec3(ndc.x * uAspect * uTanHalfFov * d, ndc.y * uTanHalfFov * d, -d);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    float zC = linearDepth(vUv);
    if (zC >= uFar * 0.92) {
      gl_FragColor = vec4(1.0);
      return;
    }

    vec2 texel = 1.0 / uResolution;
    vec3 pC = viewPos(vUv, zC);

    // Stable finite-difference view-space normal (uses closest neighbor to avoid silhouette black halos!)
    float zR = linearDepth(vUv + vec2(texel.x, 0.0));
    float zL = linearDepth(vUv - vec2(texel.x, 0.0));
    float zU = linearDepth(vUv + vec2(0.0, texel.y));
    float zD = linearDepth(vUv - vec2(0.0, texel.y));

    vec3 dX = (abs(zR - zC) < abs(zL - zC))
      ? (viewPos(vUv + vec2(texel.x, 0.0), zR) - pC)
      : (pC - viewPos(vUv - vec2(texel.x, 0.0), zL));
    vec3 dY = (abs(zU - zC) < abs(zD - zC))
      ? (viewPos(vUv + vec2(0.0, texel.y), zU) - pC)
      : (pC - viewPos(vUv - vec2(0.0, texel.y), zD));
    vec3 nC = normalize(cross(dX, dY));

    float rot = hash12(gl_FragCoord.xy) * 6.2831853;
    float screenRad = clamp((uAoRadius / max(zC * uTanHalfFov, 0.25)) * 0.5, 0.004, 0.055);
    const float GOLDEN = 2.39996323;

    float occ = 0.0;
    for (int i = 0; i < 12; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / 12.0) * screenRad;
      float ang = fi * GOLDEN + rot;
      vec2 sUv = vUv + vec2(cos(ang) / uAspect, sin(ang)) * r;
      float zS = linearDepth(sUv);
      vec3 pS = viewPos(sUv, zS);
      vec3 diff = pS - pC;
      float dist = length(diff);
      if (dist > 0.004 && dist < uAoRadius * 1.45) {
        float ndot = dot(nC, diff / dist);
        float rangeW = smoothstep(uAoRadius * 1.45, uAoRadius * 0.25, dist);
        occ += max(0.0, ndot - 0.14) * rangeW;
      }
    }

    float ao = clamp(1.0 - (occ / 12.0) * 1.85, 0.25, 1.0);
    gl_FragColor = vec4(ao, ao, ao, 1.0);
  }
`;

// Depth-aware bilateral blur for silky, noise-free SSAO
const SSAO_BLUR_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tAo;
  uniform sampler2D tDepth;
  uniform vec2 uDirection;
  uniform float uNear;
  uniform float uFar;

  float linearDepth(vec2 uv) {
    float z = texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999))).r;
    float zNdc = z * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / max(uFar + uNear - zNdc * (uFar - uNear), 0.0001);
  }

  void main() {
    float zC = linearDepth(vUv);
    float sum = texture2D(tAo, vUv).r * 0.26;
    float wSum = 0.26;
    float weights[4];
    weights[0] = 0.20;
    weights[1] = 0.12;
    weights[2] = 0.04;
    weights[3] = 0.01;

    for (int i = 1; i <= 4; i++) {
      float fi = float(i);
      for (float s = -1.0; s <= 1.0; s += 2.0) {
        vec2 sUv = clamp(vUv + uDirection * (fi * 1.25 * s), vec2(0.001), vec2(0.999));
        float zS = linearDepth(sUv);
        float edgeW = exp(-abs(zS - zC) * 4.5);
        float w = weights[i - 1] * edgeW;
        sum += texture2D(tAo, sUv).r * w;
        wSum += w;
      }
    }
    float res = sum / max(wSum, 0.0001);
    gl_FragColor = vec4(res, res, res, 1.0);
  }
`;

// Strict bloom threshold extraction (Golden Law #4: ONLY true HDR emitters > 1.20 glow!)
const BLOOM_PREFILTER_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform vec2 uTexelSize;
  uniform float uThreshold;
  uniform float uKnee;

  vec3 softThreshold(vec3 c) {
    float br = max(c.r, max(c.g, c.b));
    float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    rq = (rq * rq) / max(4.0 * uKnee, 0.0001);
    float w = max(rq, br - uThreshold) / max(br, 0.0001);
    return c * max(w, 0.0);
  }

  float karisWeight(vec3 c) {
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return 1.0 / (1.0 + luma);
  }

  void main() {
    vec2 d = uTexelSize * 0.5;
    vec3 c0 = softThreshold(texture2D(tDiffuse, vUv + vec2(-d.x, -d.y)).rgb);
    vec3 c1 = softThreshold(texture2D(tDiffuse, vUv + vec2( d.x, -d.y)).rgb);
    vec3 c2 = softThreshold(texture2D(tDiffuse, vUv + vec2(-d.x,  d.y)).rgb);
    vec3 c3 = softThreshold(texture2D(tDiffuse, vUv + vec2( d.x,  d.y)).rgb);

    float w0 = karisWeight(c0);
    float w1 = karisWeight(c1);
    float w2 = karisWeight(c2);
    float w3 = karisWeight(c3);
    vec3 avg = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / max(w0 + w1 + w2 + w3, 0.0001);
    gl_FragColor = vec4(avg, 1.0);
  }
`;

const BLOOM_BLUR_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform vec2 uDirection;

  void main() {
    vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
    sum += texture2D(tDiffuse, vUv + uDirection * 1.3846153846).rgb * 0.3162162162;
    sum += texture2D(tDiffuse, vUv - uDirection * 1.3846153846).rgb * 0.3162162162;
    sum += texture2D(tDiffuse, vUv + uDirection * 3.2307692308).rgb * 0.0702702703;
    sum += texture2D(tDiffuse, vUv - uDirection * 3.2307692308).rgb * 0.0702702703;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

// Final Cinema Optical Composite:
// SSAO + Smooth 28-Tap Near/Far Bokeh DOF + Karis Bloom + Anamorphic Streak
// + Edge Chromatic Aberration + Split-Tone Filmic ACES + 35mm Film Grain + Vignette!
const COMPOSITE_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform sampler2D tDepth;
  uniform sampler2D tAo;
  uniform sampler2D tBloom0;
  uniform sampler2D tBloom1;
  uniform sampler2D tBloom2;
  uniform sampler2D tAnamorphic;

  uniform vec2 uResolution;
  uniform float uNear;
  uniform float uFar;
  uniform float uFocusDist;
  uniform float uFocusRange;
  uniform float uDofStrength;
  uniform float uAoStrength;
  uniform float uBloomStrength;
  uniform float uAnamorphicStrength;
  uniform float uExposure;
  uniform float uSaturation;
  uniform float uContrast;
  uniform float uVignette;
  uniform float uGrainStrength;
  uniform float uChromaticAberration;
  uniform float uTime;

  float linearizeDepth(float z) {
    float zNdc = z * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / max(uFar + uNear - zNdc * (uFar - uNear), 0.0001);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 acesFilm(vec3 x) {
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  // Smooth signed CoC: negative = near foreground out-of-focus, positive = far background out-of-focus
  float signedCoC(float z) {
    float diff = z - uFocusDist;
    float absD = abs(diff);
    float mag = smoothstep(uFocusRange * 0.45, uFocusRange * 2.65, absD);
    // Near foreground blurs slightly stronger like real cinema prime lenses!
    float nearBoost = (diff < 0.0) ? 1.25 : 1.0;
    return sign(diff) * clamp(mag * nearBoost, 0.0, 1.0);
  }

  void main() {
    // Micro edge-only chromatic aberration (0 at optical center -> subtle cinema glass edges)
    vec2 fromCenter = vUv - 0.5;
    float r2 = dot(fromCenter, fromCenter);
    vec2 caOff = fromCenter * r2 * (uChromaticAberration / uResolution.x) * 3.8;

    vec3 sharp;
    sharp.r = texture2D(tScene, clamp(vUv + caOff, vec2(0.001), vec2(0.999))).r;
    sharp.g = texture2D(tScene, vUv).g;
    sharp.b = texture2D(tScene, clamp(vUv - caOff, vec2(0.001), vec2(0.999))).b;

    // Ground every contact point with smooth bilateral SSAO before optical bokeh
    float ao = mix(1.0, texture2D(tAo, vUv).r, uAoStrength);
    vec3 color = sharp * ao;

    // Smooth 28-tap golden-angle optical bokeh DOF (near foreground halo + creamy far blur!)
    if (uDofStrength > 0.001) {
      float zC = linearizeDepth(texture2D(tDepth, vUv).r);
      float cocC = signedCoC(zC);
      float absCocC = abs(cocC);
      float maxRadiusPx = 11.5 * uDofStrength;

      // Always check for near-field foreground blur spilling softly over sharp midground
      float sampleRadius = max(absCocC, 0.35) * maxRadiusPx;
      if (sampleRadius > 0.25) {
        vec2 texel = 1.0 / uResolution;
        vec3 acc = color * (1.2 - absCocC * 0.45);
        float wSum = (1.2 - absCocC * 0.45);
        const float GOLDEN_ANGLE = 2.39996323;
        float jitter = hash12(gl_FragCoord.xy + fract(uTime * 13.7)) * 6.2831853;

        for (int i = 1; i <= 28; i++) {
          float fi = float(i);
          float rNorm = sqrt(fi / 28.0);
          float ang = fi * GOLDEN_ANGLE + jitter;
          vec2 off = vec2(cos(ang), sin(ang)) * rNorm * sampleRadius * texel;
          vec2 sUv = clamp(vUv + off, vec2(0.001), vec2(0.999));

          float zS = linearizeDepth(texture2D(tDepth, sUv).r);
          float cocS = signedCoC(zS);
          float absCocS = abs(cocS);

          // Sample contributes if: (a) center itself is blurred (far/near) AND sample isn't sharp foreground in front,
          // OR (b) sample is a soft blurred NEAR foreground object bleeding softly over sharp background!
          float farW = (absCocC > 0.01)
            ? smoothstep(rNorm - 0.18, rNorm + 0.08, absCocC) * ((zS >= zC - 0.14) ? 1.0 : smoothstep(0.0, 0.45, absCocS))
            : 0.0;
          float nearBleedW = (cocS < -0.05 && zS < zC - 0.08)
            ? smoothstep(rNorm - 0.18, rNorm + 0.08, absCocS) * 0.85
            : 0.0;
          float w = max(farW, nearBleedW);

          if (w > 0.001) {
            vec3 sCol = texture2D(tScene, sUv).rgb * mix(1.0, texture2D(tAo, sUv).r, uAoStrength);
            // Creamy specular bokeh highlight weight!
            float hiBoost = 1.0 + clamp(dot(sCol, vec3(0.3, 0.5, 0.2)) - 0.85, 0.0, 1.5) * 0.35;
            acc += sCol * (w * hiBoost);
            wSum += (w * hiBoost);
          }
        }
        color = acc / max(wSum, 0.0001);
      }
    }

    // Multi-scale Karis bloom + theatrical horizontal anamorphic lens streak!
    vec3 bloom = texture2D(tBloom0, vUv).rgb * 0.44
               + texture2D(tBloom1, vUv).rgb * 0.34
               + texture2D(tBloom2, vUv).rgb * 0.26;
    vec3 anamorphic = texture2D(tAnamorphic, vUv).rgb * vec3(1.04, 0.98, 1.06);
    color += bloom * uBloomStrength + anamorphic * uAnamorphicStrength;

    // ACES filmic tone map
    color *= uExposure;
    color = acesFilm(color);

    // Subtle Hollywood Split-Tone (warm amber highlights vs cool cinema teal-indigo shadows!)
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    vec3 coolShadow = vec3(0.92, 0.96, 1.06);
    vec3 warmHigh   = vec3(1.04, 1.00, 0.94);
    color *= mix(coolShadow, warmHigh, smoothstep(0.12, 0.78, luma));

    // Punchy balanced saturation & gentle S-contrast
    float luma2 = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(vec3(luma2), color, uSaturation);
    color = (color - 0.5) * uContrast + 0.5;
    color = clamp(color, 0.0, 1.0);

    // Soft cinema vignette
    vec2 vigUv = (vUv - 0.5) * vec2(1.0, 1.12);
    float vig = smoothstep(0.96, 0.24, dot(vigUv, vigUv));
    color *= mix(1.0 - uVignette, 1.0, vig);

    // Encode to sRGB
    color = pow(max(color, vec3(0.0)), vec3(1.0 / 2.2));

    // Subtle organic 35mm film grain (in perceptual sRGB space, centered around 0)
    if (uGrainStrength > 0.0001) {
      float g = hash12(gl_FragCoord.xy + vec2(fract(uTime * 37.3) * 191.0, fract(uTime * 53.1) * 137.0)) - 0.5;
      // Stronger subtly in midtones/shadows, gentler in pure highlights
      float grainMask = 1.0 - smoothstep(0.75, 1.0, luma2) * 0.5;
      color = clamp(color + vec3(g * uGrainStrength * grainMask), 0.0, 1.0);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

export class StudioPipeline {
  constructor(renderer, width, height) {
    this.renderer = renderer;
    this.width = width;
    this.height = height;

    this.params = {
      focusDist: 3.5,
      focusRange: 1.8,
      dofStrength: 0.28,
      aoStrength: 0.44,
      aoRadius: 0.30,
      bloomStrength: 0.88,
      anamorphicStrength: 0.26,
      bloomThreshold: 1.52,
      bloomKnee: 0.24,
      exposure: 1.12,
      saturation: 1.14,
      contrast: 1.04,
      vignette: 0.20,
      grainStrength: 0.022,
      chromaticAberration: 0.75,
      time: 0,
      motionBlurEnabled: true,
      fps: 30,
    };

    this._quadGeo = new THREE.PlaneGeometry(2, 2);
    this._quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this._accumMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: ACCUM_FRAG,
      uniforms: {
        tSubframe: { value: null },
        uWeight: { value: 1.0 },
      },
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    });

    this._ssaoMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SSAO_FRAG,
      uniforms: {
        tDepth: { value: null },
        uResolution: { value: new THREE.Vector2(width * 0.5, height * 0.5) },
        uNear: { value: 0.08 },
        uFar: { value: 45.0 },
        uTanHalfFov: { value: 0.42 },
        uAspect: { value: width / height },
        uAoRadius: { value: 0.30 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this._ssaoBlurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SSAO_BLUR_FRAG,
      uniforms: {
        tAo: { value: null },
        tDepth: { value: null },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uNear: { value: 0.08 },
        uFar: { value: 45.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this._prefilterMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_PREFILTER_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / width, 1 / height) },
        uThreshold: { value: this.params.bloomThreshold },
        uKnee: { value: this.params.bloomKnee },
      },
      depthTest: false,
      depthWrite: false,
    });

    this._blurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_BLUR_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uDirection: { value: new THREE.Vector2(1, 0) },
      },
      depthTest: false,
      depthWrite: false,
    });

    this._compositeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        tScene: { value: null },
        tDepth: { value: null },
        tAo: { value: null },
        tBloom0: { value: null },
        tBloom1: { value: null },
        tBloom2: { value: null },
        tAnamorphic: { value: null },
        uResolution: { value: new THREE.Vector2(width, height) },
        uNear: { value: 0.08 },
        uFar: { value: 45.0 },
        uFocusDist: { value: 3.5 },
        uFocusRange: { value: 1.8 },
        uDofStrength: { value: 0.28 },
        uAoStrength: { value: 0.44 },
        uBloomStrength: { value: 0.90 },
        uAnamorphicStrength: { value: 0.28 },
        uExposure: { value: 1.12 },
        uSaturation: { value: 1.14 },
        uContrast: { value: 1.04 },
        uVignette: { value: 0.20 },
        uGrainStrength: { value: 0.022 },
        uChromaticAberration: { value: 0.75 },
        uTime: { value: 0.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this._quadMesh = new THREE.Mesh(this._quadGeo, this._compositeMat);
    this._quadScene = new THREE.Scene();
    this._quadScene.add(this._quadMesh);

    this._buildTargets(width, height);
  }

  _buildTargets(w, h) {
    this._disposeTargets();

    const depthTex = new THREE.DepthTexture(w, h);
    depthTex.type = THREE.UnsignedIntType;

    this._sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      samples: 4,
      depthTexture: depthTex,
    });

    this._accumRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    const aoW = Math.max(16, Math.floor(w / 2));
    const aoH = Math.max(16, Math.floor(h / 2));
    const aoOpts = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this._aoRT = new THREE.WebGLRenderTarget(aoW, aoH, aoOpts);
    this._aoBlurRT = new THREE.WebGLRenderTarget(aoW, aoH, aoOpts);

    const scales = [2, 4, 8];
    this._bloomA = [];
    this._bloomB = [];
    for (const s of scales) {
      const bw = Math.max(8, Math.floor(w / s));
      const bh = Math.max(8, Math.floor(h / s));
      this._bloomA.push(new THREE.WebGLRenderTarget(bw, bh, aoOpts));
      this._bloomB.push(new THREE.WebGLRenderTarget(bw, bh, aoOpts));
    }

    // Quarter-res horizontal anamorphic flare pair
    const anW = Math.max(16, Math.floor(w / 4));
    const anH = Math.max(16, Math.floor(h / 4));
    this._anamA = new THREE.WebGLRenderTarget(anW, anH, aoOpts);
    this._anamB = new THREE.WebGLRenderTarget(anW, anH, aoOpts);
  }

  _disposeTargets() {
    if (this._sceneRT) {
      this._sceneRT.depthTexture?.dispose();
      this._sceneRT.dispose();
    }
    this._accumRT?.dispose();
    this._aoRT?.dispose();
    this._aoBlurRT?.dispose();
    this._anamA?.dispose();
    this._anamB?.dispose();
    for (const rt of this._bloomA || []) rt.dispose();
    for (const rt of this._bloomB || []) rt.dispose();
  }

  resize(width, height) {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this._buildTargets(width, height);
    this._compositeMat.uniforms.uResolution.value.set(width, height);
  }

  /**
   * Physical Shutter-Angle Render:
   * Evaluates `applyAtTime(subT)` across adaptive weighted linear-HDR subframes strictly
   * clamped inside the current scene cut window `[cutStart, cutEnd]` so fast camera moves,
   * whip pans, crash zooms, and moving props exhibit authentic 180°/240° cinema motion blur!
   * Center subframe renders LAST so `_sceneRT.depthTexture` matches exact shutter midpoint!
   */
  renderWithShutter(scene, camera, centerT, applyAtTime) {
    const r = this.renderer;
    this.params.time = centerT;

    let colorTex = this._sceneRT.texture;

    if (this.params.motionBlurEnabled) {
      const baseProfile = getShutterProfile(centerT);
      const [cutStart, cutEnd] = getCutWindow(centerT);
      const minT = cutStart + 0.0005;
      const maxT = cutEnd - 0.0005;

      // Measure instantaneous camera linear + angular + FOV velocity (zero WebGL draws!)
      // so ANY rapid Steadicam whip, orbit, crane, or crash-zoom gets automatic silky shutter boost!
      const probeDt = 0.008;
      const tA = Math.max(minT, centerT - probeDt);
      const tB = Math.min(maxT, centerT + probeDt);
      const span = Math.max(0.001, tB - tA);

      applyAtTime(tA);
      const posA = camera.position.clone();
      const quatA = camera.quaternion.clone();
      const fovA = camera.fov;

      applyAtTime(tB);
      const posB = camera.position.clone();
      const quatB = camera.quaternion.clone();
      const fovB = camera.fov;

      const posSpeed = posA.distanceTo(posB) / span;
      const angSpeed = quatA.angleTo(quatB) / span;
      const fovSpeed = Math.abs(fovB - fovA) / span;
      const camKinetic = Math.min(1.0, posSpeed * 0.44 + angSpeed * 0.78 + fovSpeed * 0.036);

      // Blend base beat shutter profile smoothly with live camera velocity boost (up to full 360° / 25 subframes!)
      const shutterAngleDeg = Math.min(360, Math.max(baseProfile.shutterAngleDeg, 245 + camKinetic * 115));
      let samples = Math.max(baseProfile.samples, Math.round(13 + camKinetic * 12));
      if (samples % 2 === 0) samples += 1; // Odd sample count guarantees exact centerT midpoint!
      samples = Math.min(25, samples);

      // Dynamic anamorphic chromatic micro-fringing + flare breathing during ultra-fast whips
      this.params.chromaticAberration = 0.80 + camKinetic * 0.85;
      const kineticAnamBoost = camKinetic * 0.14;

      const shutterDur = (shutterAngleDeg / 360) / this.params.fps;

      // Smooth feathered Gaussian-cosine optical leaf-shutter kernel (creamy silky tails + crisp hero core!)
      const weights = [];
      let wTotal = 0;
      for (let i = 0; i < samples; i++) {
        const u = (i + 0.5) / samples; // 0..1
        const w = 0.22 + 0.78 * Math.pow(Math.sin(u * Math.PI), 0.80);
        weights.push(w);
        wTotal += w;
      }
      const midIdx = Math.floor(samples / 2);

      // Build sample order with exact center frame LAST so depth buffer matches exact shutter midpoint!
      const order = [];
      for (let i = 0; i < samples; i++) {
        if (i !== midIdx) order.push(i);
      }
      order.push(midIdx);

      // Preserve renderer state & disable autoClear so additive HDR subframes truly accumulate!
      const prevAutoClear = r.autoClear;
      const prevClearColor = new THREE.Color();
      r.getClearColor(prevClearColor);
      const prevClearAlpha = r.getClearAlpha();
      r.autoClear = false;

      // Clear HDR accumulator ONCE to black before looping over shutter subframes
      r.setRenderTarget(this._accumRT);
      r.setClearColor(0x000000, 0);
      r.clear(true, false, false);

      this._quadMesh.material = this._accumMat;
      for (const idx of order) {
        const frac = (idx + 0.5) / samples - 0.5; // -0.5 .. +0.5
        const subT = Math.max(minT, Math.min(maxT, centerT + frac * shutterDur));
        applyAtTime(subT);

        r.setRenderTarget(this._sceneRT);
        r.setClearColor(prevClearColor, prevClearAlpha);
        r.clear(true, true, false);
        r.render(scene, camera);

        this._accumMat.uniforms.tSubframe.value = this._sceneRT.texture;
        this._accumMat.uniforms.uWeight.value = weights[idx] / wTotal;
        r.setRenderTarget(this._accumRT);
        r.render(this._quadScene, this._quadCam);
      }

      r.setClearColor(prevClearColor, prevClearAlpha);
      r.autoClear = prevAutoClear;

      // Re-apply exact centerT so pipeline params & camera match center cleanly, then add kinetic flare boost!
      applyAtTime(centerT);
      this.params.anamorphicStrength = (this.params.anamorphicStrength || 0.24) + kineticAnamBoost;
      colorTex = this._accumRT.texture;
    } else {
      applyAtTime(centerT);
      r.setRenderTarget(this._sceneRT);
      r.clear();
      r.render(scene, camera);
    }

    this._postComposite(colorTex, camera);
  }

  render(scene, camera) {
    const r = this.renderer;
    r.setRenderTarget(this._sceneRT);
    r.clear();
    r.render(scene, camera);
    this._postComposite(this._sceneRT.texture, camera);
  }

  _postComposite(sceneColorTex, camera) {
    const r = this.renderer;

    // 1. Half-res SSAO + Bilateral Blur (smooth Pixar/Cycles contact shadows!)
    if (this.params.aoStrength > 0.001) {
      const su = this._ssaoMat.uniforms;
      su.tDepth.value = this._sceneRT.depthTexture;
      su.uResolution.value.set(this._aoRT.width, this._aoRT.height);
      su.uNear.value = camera.near;
      su.uFar.value = camera.far;
      su.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      su.uAspect.value = camera.aspect;
      su.uAoRadius.value = this.params.aoRadius;
      this._quadMesh.material = this._ssaoMat;
      r.setRenderTarget(this._aoRT);
      r.render(this._quadScene, this._quadCam);

      // Bilateral H + V smooth blur
      const bu = this._ssaoBlurMat.uniforms;
      bu.tDepth.value = this._sceneRT.depthTexture;
      bu.uNear.value = camera.near;
      bu.uFar.value = camera.far;
      this._quadMesh.material = this._ssaoBlurMat;

      bu.tAo.value = this._aoRT.texture;
      bu.uDirection.value.set(1 / this._aoRT.width, 0);
      r.setRenderTarget(this._aoBlurRT);
      r.render(this._quadScene, this._quadCam);

      bu.tAo.value = this._aoBlurRT.texture;
      bu.uDirection.value.set(0, 1 / this._aoRT.height);
      r.setRenderTarget(this._aoRT);
      r.render(this._quadScene, this._quadCam);
    }

    // 2. Karis Bloom Prefilter -> level 0
    this._prefilterMat.uniforms.tDiffuse.value = sceneColorTex;
    this._prefilterMat.uniforms.uTexelSize.value.set(1 / this.width, 1 / this.height);
    this._prefilterMat.uniforms.uThreshold.value = this.params.bloomThreshold;
    this._prefilterMat.uniforms.uKnee.value = this.params.bloomKnee;
    this._quadMesh.material = this._prefilterMat;
    r.setRenderTarget(this._bloomA[0]);
    r.render(this._quadScene, this._quadCam);

    // 3. 3-level isotropic Gaussian blur
    this._quadMesh.material = this._blurMat;
    for (let i = 0; i < 3; i++) {
      const src = i === 0 ? this._bloomA[0] : this._bloomA[i - 1];
      const rtA = this._bloomA[i];
      const rtB = this._bloomB[i];
      const tx = 1 / rtA.width;
      const ty = 1 / rtA.height;

      this._blurMat.uniforms.tDiffuse.value = src.texture;
      this._blurMat.uniforms.uDirection.value.set(tx * 1.4, 0);
      r.setRenderTarget(rtB);
      r.render(this._quadScene, this._quadCam);

      this._blurMat.uniforms.tDiffuse.value = rtB.texture;
      this._blurMat.uniforms.uDirection.value.set(0, ty * 1.4);
      r.setRenderTarget(rtA);
      r.render(this._quadScene, this._quadCam);
    }

    // 4. Anamorphic Horizontal Lens Streak Pass (wide cinema glass flare on HDR emitters!)
    const anTx = 1 / this._anamA.width;
    this._blurMat.uniforms.tDiffuse.value = this._bloomA[1].texture;
    this._blurMat.uniforms.uDirection.value.set(anTx * 3.8, 0);
    r.setRenderTarget(this._anamA);
    r.render(this._quadScene, this._quadCam);

    this._blurMat.uniforms.tDiffuse.value = this._anamA.texture;
    this._blurMat.uniforms.uDirection.value.set(anTx * 6.5, 0);
    r.setRenderTarget(this._anamB);
    r.render(this._quadScene, this._quadCam);

    this._blurMat.uniforms.tDiffuse.value = this._anamB.texture;
    this._blurMat.uniforms.uDirection.value.set(anTx * 4.2, 0);
    r.setRenderTarget(this._anamA);
    r.render(this._quadScene, this._quadCam);

    // 5. Final Cinema Optical Composite -> Screen
    const cu = this._compositeMat.uniforms;
    cu.tScene.value = sceneColorTex;
    cu.tDepth.value = this._sceneRT.depthTexture;
    cu.tAo.value = this._aoRT.texture;
    cu.tBloom0.value = this._bloomA[0].texture;
    cu.tBloom1.value = this._bloomA[1].texture;
    cu.tBloom2.value = this._bloomA[2].texture;
    cu.tAnamorphic.value = this._anamA.texture;
    cu.uNear.value = camera.near;
    cu.uFar.value = camera.far;
    cu.uFocusDist.value = this.params.focusDist;
    cu.uFocusRange.value = this.params.focusRange;
    cu.uDofStrength.value = this.params.dofStrength;
    cu.uAoStrength.value = this.params.aoStrength;
    cu.uBloomStrength.value = this.params.bloomStrength;
    cu.uAnamorphicStrength.value = this.params.anamorphicStrength;
    cu.uExposure.value = this.params.exposure;
    cu.uSaturation.value = this.params.saturation;
    cu.uContrast.value = this.params.contrast;
    cu.uVignette.value = this.params.vignette;
    cu.uGrainStrength.value = this.params.grainStrength;
    cu.uChromaticAberration.value = this.params.chromaticAberration;
    cu.uTime.value = this.params.time;

    this._quadMesh.material = this._compositeMat;
    r.setRenderTarget(null);
    r.render(this._quadScene, this._quadCam);
  }
}
