import * as THREE from 'three';
import { applyPixelTextureSettings } from './palettes';

/**
 * Milestone 2 animated VFX hookups.
 *
 *  - loadVfxTexture(kind): returns an immediate crisp procedural NearestFilter
 *    DataTexture fallback, then (browser only) silently upgrades it in place
 *    when /vfx/<kind>.png loads. Missing files (404), network errors and
 *    headless Node/Vitest all keep the procedural fallback with no console
 *    noise and no uncaught rejections.
 *  - createVfxBurst(kind): pooled-friendly camera-facing pixel billboard that
 *    steps through sprite-sheet frames.
 *  - Waterfall sheets in vistaModels.ts use getWaterfallVfxTexture(), which is
 *    the shared 'waterfall' texture, so they upgrade automatically too.
 *
 * Sprite-sheet layouts match the files Voidless delivered:
 *   hit_spark    896x64  -> 14 frames of 64x64
 *   solar_burst  1024x64 -> 16 frames of 64x64
 *   waterfall    256x64  -> seamless tileable sheet (scrolls vertically)
 */

export type VfxKind = 'hit_spark' | 'solar_burst' | 'death_dissolve' | 'waterfall';
export type VfxBurstKind = 'hit_spark' | 'solar_burst' | 'death_dissolve';

export const VFX_KINDS: readonly VfxKind[] = ['hit_spark', 'solar_burst', 'death_dissolve', 'waterfall'];

export const VFX_ASSET_PATHS: Readonly<Record<VfxKind, string>> = {
  hit_spark: '/vfx/hit_spark.png',
  solar_burst: '/vfx/solar_burst.png',
  death_dissolve: '/vfx/death_dissolve.png',
  waterfall: '/vfx/waterfall.png',
};

/** Default sprite-sheet frame counts (procedural fallback layout). */
export const VFX_FRAME_COUNTS: Readonly<Record<VfxBurstKind, number>> = {
  hit_spark: 14,
  solar_burst: 16,
  death_dissolve: 12,
};

const VFX_DEFAULT_DURATION: Readonly<Record<VfxBurstKind, number>> = {
  hit_spark: 0.42,
  solar_burst: 0.8,
  death_dissolve: 0.7,
};

const VFX_DEFAULT_SIZE: Readonly<Record<VfxBurstKind, number>> = {
  hit_spark: 1.1,
  solar_burst: 3.2,
  death_dissolve: 1.8,
};

// ---------------------------------------------------------------------------
// Headless-safe image loading
// ---------------------------------------------------------------------------

export function canLoadImages(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof Image !== 'undefined' &&
    typeof fetch === 'function'
  );
}

/**
 * Fetch an image URL and hand back an HTMLImageElement. Resolves null on any
 * failure (404, network error, decode error). Never rejects, never logs.
 */
export function loadImageSilently(url: string): Promise<HTMLImageElement | null> {
  if (!canLoadImages()) return Promise.resolve(null);
  return fetch(url)
    .then((res) => {
      if (!res.ok) return null;
      const type = res.headers.get('content-type') ?? '';
      // Vite dev servers answer missing files with the SPA index.html (200).
      if (type && !type.startsWith('image/') && !type.includes('octet-stream')) return null;
      return res.blob();
    })
    .then(
      (blob) =>
        new Promise<HTMLImageElement | null>((resolve) => {
          if (!blob) {
            resolve(null);
            return;
          }
          const objUrl = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(objUrl);
            resolve(img);
          };
          img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            resolve(null);
          };
          img.src = objUrl;
        }),
    )
    .catch(() => null);
}

function configurePixel(tex: THREE.Texture): void {
  applyPixelTextureSettings(tex);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
}

// ---------------------------------------------------------------------------
// Procedural fallback sheets
// ---------------------------------------------------------------------------

type RGBA = [number, number, number, number];

class Sheet {
  readonly data: Uint8Array;
  constructor(readonly w: number, readonly h: number) {
    this.data = new Uint8Array(w * h * 4);
  }
  /** x, y in top-left origin pixel coords. */
  set(x: number, y: number, c: RGBA): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || c[3] <= 0) return;
    const row = this.h - 1 - y; // DataTexture flipY
    const o = (row * this.w + x) * 4;
    this.data[o] = c[0];
    this.data[o + 1] = c[1];
    this.data[o + 2] = c[2];
    this.data[o + 3] = c[3];
  }
  texture(): THREE.DataTexture {
    const tex = new THREE.DataTexture(this.data, this.w, this.h, THREE.RGBAFormat);
    configurePixel(tex);
    return tex;
  }
}

function hash(x: number, y: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 10000) / 10000;
}

function buildHitSpark(): THREE.DataTexture {
  const F = 64;
  const N = VFX_FRAME_COUNTS.hit_spark;
  const sh = new Sheet(F * N, F);
  for (let f = 0; f < N; f++) {
    const t = f / (N - 1);
    const ox = f * F + 32;
    const oy = 32;
    if (f === 0) {
      // bright core flash
      for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) {
        const d = Math.hypot(x, y);
        if (d < 3) sh.set(ox + x, oy + y, [255, 255, 240, 255]);
        else if (d < 5.5) sh.set(ox + x, oy + y, [255, 226, 120, 255]);
        else if (d < 7.5) sh.set(ox + x, oy + y, [255, 160, 50, 255]);
      }
    }
    const rays = 8;
    const reach = 6 + t * 24;
    const inner = 2 + t * 20;
    for (let k = 0; k < rays; k++) {
      const a = (k / rays) * Math.PI * 2 + (k % 2) * 0.0;
      const len = reach * (k % 2 === 0 ? 1 : 0.72);
      for (let r = inner; r <= len; r += 0.5) {
        const fade = (r - inner) / Math.max(1, len - inner);
        const x = ox + Math.cos(a) * r;
        const y = oy + Math.sin(a) * r;
        const w = fade < 0.5 && t < 0.6 ? 1 : 0;
        const col: RGBA = t < 0.35
          ? (fade < 0.4 ? [255, 250, 220, 255] : [255, 206, 80, 255])
          : t < 0.7
            ? (fade < 0.4 ? [255, 214, 96, 255] : [240, 140, 40, 255])
            : [214, 104, 36, 255];
        if (t > 0.8 && hash(Math.round(x), Math.round(y), f) < 0.45) continue;
        sh.set(x, y, col);
        for (let s = 1; s <= w; s++) {
          sh.set(x + -Math.sin(a) * s, y + Math.cos(a) * s, col);
          sh.set(x - -Math.sin(a) * s, y - Math.cos(a) * s, col);
        }
      }
    }
    // flying spark flecks
    if (f > 0) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.4;
        const r = 8 + t * 26 + (k % 3) * 2;
        if (t > 0.85 && k % 2) continue;
        sh.set(ox + Math.cos(a) * r, oy + Math.sin(a) * r, t < 0.6 ? [255, 240, 170, 255] : [255, 170, 60, 255]);
      }
    }
  }
  return sh.texture();
}

function buildSolarBurst(): THREE.DataTexture {
  const F = 64;
  const N = VFX_FRAME_COUNTS.solar_burst;
  const sh = new Sheet(F * N, F);
  for (let f = 0; f < N; f++) {
    const t = f / (N - 1);
    const ox = f * F + 32;
    const oy = 33;
    // expanding ring
    const ringR = 4 + t * 27;
    const ringW = t < 0.5 ? 2.2 : 1.4;
    for (let y = 0; y < F; y++) {
      for (let x = 0; x < F; x++) {
        const dx = x + 0.5 - (ox - f * F);
        const dy = (y + 0.5 - oy) * 1.0;
        const d = Math.hypot(dx, dy);
        if (Math.abs(d - ringR) < ringW && !(t > 0.75 && hash(x, y, f) < 0.4)) {
          sh.set(x, y, t < 0.6 ? [255, 236, 150, 255] : [255, 176, 60, 255]);
        }
      }
    }
    // core
    const coreR = f === 0 ? 6 : Math.max(0, 12 * (1 - t * 1.6));
    for (let y = -14; y <= 14; y++) for (let x = -14; x <= 14; x++) {
      const d = Math.hypot(x, y);
      if (d < coreR * 0.55) sh.set(ox + x, oy + y, [255, 255, 236, 255]);
      else if (d < coreR) sh.set(ox + x, oy + y, [255, 214, 90, 255]);
      else if (d < coreR + 1.5 && coreR > 0) sh.set(ox + x, oy + y, [255, 150, 40, 255]);
    }
    // radiating sun rays
    const rays = 12;
    for (let k = 0; k < rays; k++) {
      const a = (k / rays) * Math.PI * 2 + t * 0.25;
      const r0 = coreR + 2 + t * 6;
      const r1 = Math.min(30, r0 + (f === 0 ? 8 : 14 * (1 - t * 0.5)));
      if (t > 0.85) continue;
      for (let r = r0; r <= r1; r += 0.5) {
        const col: RGBA = r < (r0 + r1) / 2 ? [255, 226, 110, 255] : [250, 170, 50, 255];
        sh.set(ox + Math.cos(a) * r, oy + Math.sin(a) * r, col);
      }
    }
    // rising embers late
    if (t > 0.4) {
      for (let k = 0; k < 8; k++) {
        const a = hash(k, 1, 3) * Math.PI * 2;
        const r = 10 + hash(k, 2, 5) * 16;
        const rise = (t - 0.4) * 18;
        if (hash(k, f, 9) < 0.3) continue;
        sh.set(ox + Math.cos(a) * r, oy - Math.abs(Math.sin(a)) * r * 0.4 - rise, [255, 190, 70, 255]);
      }
    }
  }
  return sh.texture();
}

function buildDeathDissolve(): THREE.DataTexture {
  const F = 64;
  const N = VFX_FRAME_COUNTS.death_dissolve;
  const sh = new Sheet(F * N, F);
  for (let f = 0; f < N; f++) {
    const t = f / (N - 1);
    const ox = f * F;
    // a chunky pixel silhouette (roughly a body) that breaks into drifting motes
    for (let y = 8; y < 58; y++) {
      for (let x = 18; x < 46; x++) {
        const cx = x - 32;
        const cy = y - 32;
        const inHead = Math.hypot(cx, y - 16) < 7;
        const inBody = Math.abs(cx) < 10 && y >= 22 && y < 44;
        const inLegs = y >= 44 && ((cx > -9 && cx < -2) || (cx > 2 && cx < 9));
        if (!(inHead || inBody || inLegs)) continue;
        const n = hash(x, y, 17);
        // dissolve threshold rises with time, bottom-up bias
        const threshold = t * 1.25 - (58 - y) * 0.004;
        if (n < threshold) {
          // released mote drifting upward & outward
          const drift = (threshold - n) * 26;
          const mx = x + (hash(x, y, 23) - 0.5) * drift * 0.9;
          const my = y - drift;
          if (hash(x, y, f + 31) < t * 0.8) continue; // fade out
          const col: RGBA = hash(x, y, 41) > 0.5 ? [255, 214, 110, 255] : [190, 150, 230, 255];
          sh.set(ox + mx, my, col);
          continue;
        }
        const edge = n < threshold + 0.08;
        sh.set(ox + x, y, edge ? [255, 240, 190, 255] : cy < -8 ? [226, 196, 140, 255] : [176, 140, 96, 255]);
      }
    }
  }
  return sh.texture();
}

function buildWaterfall(): THREE.DataTexture {
  const W = 64;
  const H = 64;
  const sh = new Sheet(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const streak = hash(x, 0, 941);
      const n = hash(x, Math.floor(y / 3), 937);
      let c: RGBA;
      if (y > 54 && hash(x, y, 947) > 0.35) c = [240, 252, 255, 255];
      else if (streak > 0.72) c = n > 0.5 ? [242, 253, 255, 255] : [216, 244, 255, 255];
      else if (streak < 0.25) c = n > 0.5 ? [111, 184, 224, 255] : [90, 166, 212, 255];
      else c = n > 0.55 ? [169, 220, 242, 255] : [140, 203, 234, 255];
      sh.set(x, y, c);
    }
  }
  const tex = sh.texture();
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

interface VfxEntry {
  texture: THREE.Texture;
  state: 'fallback' | 'loading' | 'loaded';
  frames: number;
  listeners: Set<() => void>;
  requestedUrl: string | null;
}

const vfxCache = new Map<string, VfxEntry>();

function buildFallback(kind: VfxKind): THREE.DataTexture {
  switch (kind) {
    case 'hit_spark':
      return buildHitSpark();
    case 'solar_burst':
      return buildSolarBurst();
    case 'death_dissolve':
      return buildDeathDissolve();
    case 'waterfall':
    default:
      return buildWaterfall();
  }
}

function entryFor(kind: VfxKind, urlOverride?: string): VfxEntry {
  const key = kind;
  let e = vfxCache.get(key);
  if (!e) {
    const texture = buildFallback(kind);
    texture.name = 'vfx_' + kind + '_fallback';
    e = {
      texture,
      state: 'fallback',
      frames: kind === 'waterfall' ? 1 : VFX_FRAME_COUNTS[kind],
      listeners: new Set(),
      requestedUrl: null,
    };
    vfxCache.set(key, e);
  }
  const url = urlOverride ?? VFX_ASSET_PATHS[kind];
  if (e.state === 'fallback' && canLoadImages() && e.requestedUrl !== url) {
    e.state = 'loading';
    e.requestedUrl = url;
    const entry = e;
    void loadImageSilently(url).then((img) => {
      if (!img) {
        entry.state = 'fallback';
        return;
      }
      const tex = entry.texture;
      tex.image = img;
      if (kind === 'waterfall') {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
      } else {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (h > 0 && w >= h && w % h === 0) entry.frames = Math.max(1, Math.round(w / h));
        else if (w > 0 && h > w && h % w === 0) entry.frames = Math.max(1, Math.round(h / w));
      }
      configurePixel(tex);
      if (kind === 'waterfall') {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
      }
      tex.name = 'vfx_' + kind;
      entry.state = 'loaded';
      for (const fn of entry.listeners) fn();
    });
  }
  return e;
}

/**
 * Returns the shared crisp NearestFilter texture for a VFX kind immediately
 * (procedural fallback), upgrading in place in the browser when the PNG lands.
 * Treat as shared: clone it if you need independent UV offsets.
 */
export function loadVfxTexture(kind: VfxKind, urlOverride?: string): THREE.Texture {
  return entryFor(kind, urlOverride).texture;
}

/** Current sprite-sheet frame count for a burst kind (updates after load). */
export function getVfxFrameCount(kind: VfxBurstKind): number {
  return entryFor(kind).frames;
}

/** True once the on-disk PNG has replaced the procedural fallback. */
export function isVfxTextureLoaded(kind: VfxKind): boolean {
  return vfxCache.get(kind)?.state === 'loaded';
}

/** Shared waterfall texture (procedural until /vfx/waterfall.png loads). */
export function getWaterfallVfxTexture(): THREE.Texture {
  return loadVfxTexture('waterfall');
}

// ---------------------------------------------------------------------------
// Bursts
// ---------------------------------------------------------------------------

export interface VfxBurstOptions {
  size?: number;
  frames?: number;
  durationSec?: number;
}

export interface VfxBurstHandle {
  group: THREE.Group;
  /** Restart the effect at a world position. */
  play(x: number, y: number, z: number): void;
  /** Advance by dt seconds. Returns true while still playing, false when finished. */
  update(dt: number): boolean;
  isPlaying(): boolean;
  dispose(): void;
}

const _bObj = new THREE.Vector3();
const _bCam = new THREE.Vector3();

export function createVfxBurst(kind: VfxBurstKind, options: VfxBurstOptions = {}): VfxBurstHandle {
  const entry = entryFor(kind);
  const size = options.size ?? VFX_DEFAULT_SIZE[kind];
  const duration = Math.max(0.05, options.durationSec ?? VFX_DEFAULT_DURATION[kind]);

  const group = new THREE.Group();
  group.name = 'vfx_' + kind;
  group.visible = false;
  group.userData.vfxKind = kind;

  // Per-burst clone so pooled bursts can show different frames independently
  // while still sharing the (upgradeable) image source.
  const tex = entry.texture.clone();
  const geo = new THREE.PlaneGeometry(size, size);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.05,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'vfx_billboard';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 5;
  group.add(mesh);

  const framesNow = (): number => Math.max(1, options.frames ?? entry.frames);
  const applyFrame = (i: number): void => {
    const n = framesNow();
    tex.repeat.set(1 / n, 1);
    tex.offset.set(Math.min(n - 1, Math.max(0, i)) / n, 0);
  };
  applyFrame(0);
  const onLoaded = (): void => applyFrame(0);
  entry.listeners.add(onLoaded);

  mesh.onBeforeRender = (_r, _s, camera) => {
    group.getWorldPosition(_bObj);
    camera.getWorldPosition(_bCam);
    const ang = Math.atan2(_bCam.x - _bObj.x, _bCam.z - _bObj.z);
    mesh.rotation.set(-0.12, ang - group.rotation.y, 0);
    mesh.updateMatrixWorld(true);
    mesh.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    mesh.normalMatrix.getNormalMatrix(mesh.modelViewMatrix);
  };

  let elapsed = 0;
  let playing = false;

  return {
    group,
    play: (x, y, z) => {
      group.position.set(x, y, z);
      elapsed = 0;
      playing = true;
      group.visible = true;
      applyFrame(0);
      mesh.scale.setScalar(kind === 'solar_burst' ? 0.7 : 0.85);
    },
    update: (dt) => {
      if (!playing) return false;
      elapsed += Math.max(0, Number.isFinite(dt) ? dt : 0);
      const p = Math.min(1, elapsed / duration);
      const n = framesNow();
      applyFrame(Math.min(n - 1, Math.floor(p * n)));
      if (kind === 'solar_burst') mesh.scale.setScalar(0.7 + p * 0.45);
      else if (kind === 'hit_spark') mesh.scale.setScalar(0.85 + p * 0.25);
      if (p >= 1) {
        playing = false;
        group.visible = false;
        return false;
      }
      return true;
    },
    isPlaying: () => playing,
    dispose: () => {
      entry.listeners.delete(onLoaded);
      geo.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}
