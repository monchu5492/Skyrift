import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { getLightingPreset } from '../assets/index.js';
import { captureClientError } from './sentry.js';

export type AtmosphereTide = 'haven' | 'sunbloom';
export type SkyTideKey = 'haven' | 'sunbloom' | 'stormfront' | 'ash_drift' | 'starfall';

export interface ColorGradeConfig {
  lift: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  contrast: number;
  vignetteStrength: number;
}

export interface BloomConfig {
  threshold: number;
  strength: number;
  radius: number;
}

export interface AtmospherePreset {
  tide: AtmosphereTide;
  horizon: number;
  midSky: number;
  zenith: number;
  sunDisc: number;
  sunHalo: number;
  sunDirection: { x: number; y: number; z: number };
  beamColor: number;
  beamOpacity: number;
  mistColors: [number, number, number, number];
  mistOpacity: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  bloom: BloomConfig;
  exposure: number;
  envIntensity: number;
  grade: ColorGradeConfig;
}


const GRADES: Record<SkyTideKey, { exposure: number; envIntensity: number; grade: ColorGradeConfig }> = {
  haven: {
    exposure: 1.10,
    envIntensity: 0.70,
    grade: {
      lift: [-0.012, -0.006, 0.028],
      gain: [1.04, 1.01, 0.94],
      saturation: 1.08,
      contrast: 1.04,
      vignetteStrength: 0.16,
    },
  },
  sunbloom: {
    exposure: 1.14,
    envIntensity: 0.78,
    grade: {
      lift: [-0.016, -0.008, 0.032],
      gain: [1.06, 1.02, 0.90],
      saturation: 1.12,
      contrast: 1.07,
      vignetteStrength: 0.20,
    },
  },
  stormfront: {
    exposure: 1.02,
    envIntensity: 0.62,
    grade: {
      lift: [-0.02, -0.01, 0.04],
      gain: [0.96, 0.99, 1.06],
      saturation: 1.04,
      contrast: 1.08,
      vignetteStrength: 0.22,
    },
  },
  ash_drift: {
    exposure: 1.06,
    envIntensity: 0.66,
    grade: {
      lift: [0.01, -0.004, 0.012],
      gain: [1.05, 0.98, 0.90],
      saturation: 1.02,
      contrast: 1.06,
      vignetteStrength: 0.20,
    },
  },
  starfall: {
    exposure: 1.04,
    envIntensity: 0.68,
    grade: {
      lift: [-0.01, -0.012, 0.045],
      gain: [0.98, 0.97, 1.08],
      saturation: 1.10,
      contrast: 1.05,
      vignetteStrength: 0.18,
    },
  },
};

export function getColorGradePreset(tide: SkyTideKey): { exposure: number; envIntensity: number; grade: ColorGradeConfig } {
  const src = GRADES[tide];
  return {
    exposure: src.exposure,
    envIntensity: src.envIntensity,
    grade: {
      lift: [...src.grade.lift],
      gain: [...src.grade.gain],
      saturation: src.grade.saturation,
      contrast: src.grade.contrast,
      vignetteStrength: src.grade.vignetteStrength,
    },
  };
}

const BLOOM: BloomConfig = {
  threshold: 0.84,
  strength: 0.38,
  radius: 0.28,
};

function normalizeDir(p: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const len = Math.hypot(p.x, p.y, p.z) || 1;
  return { x: p.x / len, y: p.y / len, z: p.z / len };
}

/**
 * Panoramic atmosphere palettes per tide.
 * Fog color/near come from Vox's lighting preset. fogFar is extended in the client
 * so distant cliff-spires and airships at ~42–85 units stay softly separated
 * instead of washing into solid fog (asset fogFar is 98 / 112).
 */
export function getAtmospherePreset(tide: AtmosphereTide): AtmospherePreset {
  const lighting = getLightingPreset(tide);
  // Visual sky sun only: mirror the lighting sun into the upper-left -Z horizon
  // so the follow camera (+Z looking toward -Z) sees the disc and god rays in the vista.
  // Gameplay shadow DirectionalLight stays on getLightingPreset(tide).sunPosition.
  const sunDirection = normalizeDir({
    x: -Math.abs(lighting.sunPosition.x),
    y: Math.abs(lighting.sunPosition.y),
    z: -Math.abs(lighting.sunPosition.z),
  });

  if (tide === 'haven') {
    return {
      tide,
      horizon: 0xf0b27a, // warm golden-peach
      midSky: 0xf6e2c4, // misty sunlit cream
      zenith: 0x7eb8c9, // soft teal / sky
      sunDisc: 0xffe2a0,
      sunHalo: 0xffc878,
      sunDirection,
      beamColor: 0xffe0a8,
      beamOpacity: 0.11,
      mistColors: [0xf3e2c4, 0xe7d4ea, 0xd5c8e4, 0xc9bddc],
      mistOpacity: 0.34,
      fogColor: lighting.fogColor,
      fogNear: lighting.fogNear,
      fogFar: 168,
      bloom: { ...BLOOM },
      ...getColorGradePreset('haven'),
    };
  }

  return {
    tide,
    horizon: 0xf0b24a, // warm amber-gold
    midSky: 0xe0b56a, // sunlit ochre
    zenith: 0x7f96c4, // soft dusk-blue
    sunDisc: 0xffd56a,
    sunHalo: 0xffb43a,
    sunDirection,
    beamColor: 0xffd27a,
    beamOpacity: 0.12,
    mistColors: [0xf0d7a0, 0xe4c8b0, 0xd2c0d8, 0xc4b6d4],
    mistOpacity: 0.36,
    fogColor: lighting.fogColor,
    fogNear: lighting.fogNear,
    fogFar: 176,
    bloom: { ...BLOOM },
    ...getColorGradePreset('sunbloom'),
  };
}

export interface SkyDomeHandle {
  mesh: THREE.Mesh;
  setTide(tide: AtmosphereTide): void;
  followCamera(camera: THREE.Camera): void;
  dispose(): void;
}

export interface AnimatedAtmosphereHandle {
  group: THREE.Group;
  setTide(tide: AtmosphereTide): void;
  animate(timeSec: number): void;
  dispose(): void;
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uHorizon;
uniform vec3 uMid;
uniform vec3 uZenith;
uniform vec3 uSunColor;
uniform vec3 uHaloColor;
uniform vec3 uSunDir;
varying vec3 vDir;

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  vec3 col = mix(uHorizon * 0.78, uHorizon, smoothstep(-0.65, 0.02, h));
  col = mix(col, uMid, smoothstep(0.02, 0.32, h));
  col = mix(col, uZenith, smoothstep(0.28, 0.92, h));

  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float disc = smoothstep(0.9976, 0.99915, sunDot);
  float halo = pow(sunDot, 36.0) * 0.42;
  col += uHaloColor * halo;
  col = mix(col, uSunColor, disc);
  gl_FragColor = vec4(col, 1.0);
}
`;

function colorUniform(hex: number): THREE.Color {
  return new THREE.Color(hex);
}

export function createSkyDome(tide: AtmosphereTide = 'haven'): SkyDomeHandle {
  const preset = getAtmospherePreset(tide);
  const geometry = new THREE.SphereGeometry(210, 24, 16);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uHorizon: { value: colorUniform(preset.horizon) },
      uMid: { value: colorUniform(preset.midSky) },
      uZenith: { value: colorUniform(preset.zenith) },
      uSunColor: { value: colorUniform(preset.sunDisc) },
      uHaloColor: { value: colorUniform(preset.sunHalo) },
      uSunDir: { value: new THREE.Vector3(preset.sunDirection.x, preset.sunDirection.y, preset.sunDirection.z) },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'sky_dome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;

  return {
    mesh,
    setTide(next) {
      const p = getAtmospherePreset(next);
      material.uniforms.uHorizon.value.setHex(p.horizon);
      material.uniforms.uMid.value.setHex(p.midSky);
      material.uniforms.uZenith.value.setHex(p.zenith);
      material.uniforms.uSunColor.value.setHex(p.sunDisc);
      material.uniforms.uHaloColor.value.setHex(p.sunHalo);
      material.uniforms.uSunDir.value.set(p.sunDirection.x, p.sunDirection.y, p.sunDirection.z);
    },
    followCamera(camera) {
      mesh.position.copy(camera.position);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BEAM_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uPhase;
varying vec2 vUv;

void main() {
  float x = abs(vUv.x - 0.5) * 2.0;
  float edgeX = smoothstep(1.0, 0.12, x);
  float edgeY = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
  float shimmer = 0.86 + 0.14 * sin(uTime * 0.55 + uPhase + vUv.y * 5.0);
  float alpha = uOpacity * edgeX * edgeY * shimmer;
  gl_FragColor = vec4(uColor, alpha);
}
`;

export function createSunbeams(tide: AtmosphereTide = 'haven'): AnimatedAtmosphereHandle {
  const group = new THREE.Group();
  group.name = 'sunbeams';
  const preset = getAtmospherePreset(tide);
  const sun = new THREE.Vector3(preset.sunDirection.x, preset.sunDirection.y, preset.sunDirection.z).normalize();

  const materials: THREE.ShaderMaterial[] = [];
  const geometries: THREE.PlaneGeometry[] = [];

  // Four soft diagonal shafts. Placed high and toward the background so they
  // add depth without covering the combat floor.
  const placements = [
    { x: -18, y: 16, z: -28, w: 7.5, h: 34, opacity: 0.1, roll: 0.42 },
    { x: -10, y: 18, z: -34, w: 5.5, h: 38, opacity: 0.08, roll: 0.34 },
    { x: -24, y: 14, z: -22, w: 6.2, h: 30, opacity: 0.12, roll: 0.5 },
    { x: -4, y: 20, z: -40, w: 4.8, h: 36, opacity: 0.09, roll: 0.28 },
  ];

  placements.forEach((p, i) => {
    const geo = new THREE.PlaneGeometry(p.w, p.h, 1, 1);
    geometries.push(geo);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: colorUniform(preset.beamColor) },
        uOpacity: { value: Math.min(0.14, Math.max(0.08, p.opacity)) },
        uTime: { value: 0 },
        uPhase: { value: i * 1.7 },
      },
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    });
    materials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.x, p.y, p.z);
    // Align the shaft with the sun vector, then add a gentle diagonal roll.
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sun);
    mesh.rotateZ(p.roll);
    mesh.renderOrder = -2;
    mesh.frustumCulled = false;
    group.add(mesh);
  });

  return {
    group,
    setTide(next) {
      const p = getAtmospherePreset(next);
      for (const mat of materials) {
        mat.uniforms.uColor.value.setHex(p.beamColor);
      }
    },
    animate(timeSec) {
      for (const mat of materials) {
        mat.uniforms.uTime.value = timeSec;
      }
    },
    dispose() {
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      group.clear();
    },
  };
}

const MIST_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const MIST_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uPhase;
varying vec2 vUv;

void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;
  float falloff = smoothstep(1.0, 0.22, r);
  float veil = 0.72 + 0.28 * sin((p.x * 7.0 + p.y * 5.0) + uTime * 0.25 + uPhase);
  float alpha = uOpacity * falloff * veil;
  gl_FragColor = vec4(uColor, alpha);
}
`;

export function createCanyonMist(tide: AtmosphereTide = 'haven'): AnimatedAtmosphereHandle {
  const group = new THREE.Group();
  group.name = 'canyon_mist';
  const preset = getAtmospherePreset(tide);

  const layers = [
    { y: -4.5, radius: 46, opacity: 0.28, speed: 0.18 },
    { y: -7.5, radius: 58, opacity: 0.32, speed: 0.12 },
    { y: -10.5, radius: 70, opacity: 0.36, speed: 0.09 },
    { y: -14.0, radius: 84, opacity: 0.3, speed: 0.07 },
  ];

  const materials: THREE.ShaderMaterial[] = [];
  const geometries: THREE.CircleGeometry[] = [];
  const meshes: THREE.Mesh[] = [];
  const bases: Array<{ x: number; z: number; speed: number; phase: number }> = [];

  layers.forEach((layer, i) => {
    const geo = new THREE.CircleGeometry(layer.radius, 40);
    geo.rotateX(-Math.PI / 2);
    geometries.push(geo);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: colorUniform(preset.mistColors[i]) },
        uOpacity: { value: layer.opacity },
        uTime: { value: 0 },
        uPhase: { value: i * 1.3 },
      },
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    });
    materials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, layer.y, 0);
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    group.add(mesh);
    meshes.push(mesh);
    bases.push({ x: 0, z: 0, speed: layer.speed, phase: i * 1.1 });
  });

  return {
    group,
    setTide(next) {
      const p = getAtmospherePreset(next);
      materials.forEach((mat, i) => {
        mat.uniforms.uColor.value.setHex(p.mistColors[i]);
      });
    },
    animate(timeSec) {
      meshes.forEach((mesh, i) => {
        const b = bases[i];
        materials[i].uniforms.uTime.value = timeSec;
        mesh.position.x = b.x + Math.sin(timeSec * b.speed + b.phase) * 2.4;
        mesh.position.z = b.z + Math.cos(timeSec * b.speed * 0.8 + b.phase) * 1.8;
      });
    },
    dispose() {
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      group.clear();
    },
  };
}

export interface BloomComposerHandle {
  render(): void;
  setSize(width: number, height: number, pixelRatio: number): void;
  setGrade(grade: ColorGradeConfig): void;
  dispose(): void;
  readonly failed: boolean;
}

/**
 * Selective bloom pipeline. Returns null if the composer cannot be created,
 * so the scene can fall back to direct rendering.
 */
export function createBloomComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
): BloomComposerHandle | null {
  try {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const composer = new EffectComposer(renderer);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(Math.max(1, width), Math.max(1, height));

    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);

    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
      BLOOM.strength,
      BLOOM.radius,
      BLOOM.threshold,
    );
    composer.addPass(bloomPass);

    // OutputPass applies ACESFilmicToneMapping + sRGB conversion (three >= r154).
    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    // Grade in display space after tone mapping + sRGB, so there is no double gamma.
    const gradePass = createColorGradePass(getColorGradePreset('haven').grade);
    composer.addPass(gradePass.pass);

    let failed = false;
    return {
      get failed() {
        return failed;
      },
      render() {
        if (failed) {
          renderer.render(scene, camera);
          return;
        }
        try {
          composer.render();
        } catch (err) {
          failed = true;
          captureClientError(err, { phase: 'bloom_render' });
          renderer.render(scene, camera);
        }
      },
      setGrade(grade) {
        gradePass.setGrade(grade);
      },
      setSize(w, h, pr) {
        if (failed) return;
        try {
          composer.setPixelRatio(pr);
          composer.setSize(Math.max(1, w), Math.max(1, h));
          bloomPass.setSize(Math.max(1, w), Math.max(1, h));
        } catch (err) {
          failed = true;
          captureClientError(err, { phase: 'bloom_resize' });
        }
      },
      dispose() {
        try {
          bloomPass.dispose();
          outputPass.dispose();
          gradePass.dispose();
          composer.dispose();
        } catch {
          // Teardown must never throw.
        }
      },
    };
  } catch (err) {
    captureClientError(err, { phase: 'bloom_init' });
    return null;
  }
}

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uLift: { value: new THREE.Vector3() },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uSaturation: { value: 1 },
    uContrast: { value: 1 },
    uVignette: { value: 0.18 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 uLift;
    uniform vec3 uGain;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 c = texel.rgb;
      c = c * uGain + uLift * (1.0 - c);
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(luma), c, uSaturation);
      c = (c - 0.5) * uContrast + 0.5;
      vec2 q = vUv * (1.0 - vUv);
      float vig = pow(clamp(q.x * q.y * 16.0, 0.0, 1.0), 0.65);
      c *= mix(1.0 - uVignette, 1.0, vig);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), texel.a);
    }
  `,
};

export interface ColorGradePassHandle {
  pass: ShaderPass;
  setGrade(grade: ColorGradeConfig): void;
  dispose(): void;
}

export function createColorGradePass(grade: ColorGradeConfig): ColorGradePassHandle {
  const pass = new ShaderPass(GRADE_SHADER);
  const handle: ColorGradePassHandle = {
    pass,
    setGrade(next) {
      pass.uniforms.uLift.value.set(next.lift[0], next.lift[1], next.lift[2]);
      pass.uniforms.uGain.value.set(next.gain[0], next.gain[1], next.gain[2]);
      pass.uniforms.uSaturation.value = next.saturation;
      pass.uniforms.uContrast.value = next.contrast;
      pass.uniforms.uVignette.value = next.vignetteStrength;
    },
    dispose() {
      pass.dispose();
    },
  };
  handle.setGrade(grade);
  return handle;
}

export interface ProceduralEnvironmentHandle {
  target: THREE.WebGLRenderTarget;
  dispose(): void;
}

/**
 * Lightweight PMREM from a tiny procedural sky. Returns null if WebGL/PMREM fails.
 */
export function createProceduralEnvironment(
  renderer: THREE.WebGLRenderer,
  tide: AtmosphereTide,
): ProceduralEnvironmentHandle | null {
  let pmrem: THREE.PMREMGenerator | null = null;
  const envScene = new THREE.Scene();
  try {
    const preset = getAtmospherePreset(tide);
    const geo = new THREE.SphereGeometry(8, 16, 12);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uHorizon: { value: new THREE.Color(preset.horizon) },
        uMid: { value: new THREE.Color(preset.midSky) },
        uZenith: { value: new THREE.Color(preset.zenith) },
        uSun: { value: new THREE.Color(preset.sunDisc) },
        uSunDir: { value: new THREE.Vector3(preset.sunDirection.x, preset.sunDirection.y, preset.sunDirection.z) },
        uGround: { value: new THREE.Color(tide === 'haven' ? 0xc4a06a : 0xd2a24e) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uHorizon;
        uniform vec3 uMid;
        uniform vec3 uZenith;
        uniform vec3 uSun;
        uniform vec3 uSunDir;
        uniform vec3 uGround;
        varying vec3 vDir;
        void main() {
          vec3 dir = normalize(vDir);
          vec3 col = mix(uGround, uHorizon, smoothstep(-0.7, 0.02, dir.y));
          col = mix(col, uMid, smoothstep(0.0, 0.35, dir.y));
          col = mix(col, uZenith, smoothstep(0.3, 0.95, dir.y));
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          col += uSun * pow(sunDot, 28.0) * 1.4;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(geo, mat));
    pmrem = new THREE.PMREMGenerator(renderer);
    const target = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    pmrem = null;
    geo.dispose();
    mat.dispose();
    envScene.clear();
    return {
      target,
      dispose() {
        target.dispose();
      },
    };
  } catch (err) {
    captureClientError(err, { phase: 'pmrem_environment' });
    try { pmrem?.dispose(); } catch { /* ignore */ }
    envScene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const material = mesh.material;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material?.dispose?.();
    });
    return null;
  }
}
