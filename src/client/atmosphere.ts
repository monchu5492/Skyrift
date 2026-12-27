import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { getLightingPreset } from '../assets/index.js';
import { captureClientError } from './sentry.js';

export type AtmosphereTide = 'haven' | 'sunbloom';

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
