import * as THREE from 'three';
import { createContactShadow } from './voxelBuilder';

/**
 * Shared HD-2D sprite foundation for the Milestone 1 cast.
 *
 * Mirrors the approved Sky-Knight benchmark rig (skyKnightSprite.ts) without
 * modifying it: headless pixel canvas (Node/Vitest safe), crisp 1px #1e1926
 * ink outlines via painter's-order stamping, Y-billboarding + auto flip,
 * MeshLambertMaterial (alphaTest 0.5, castShadow) with a frame-synced
 * MeshDepthMaterial, an emissive accent overlay, grounded contact shadow and
 * smooth flashHit() recovery.
 *
 * Pixel coordinates: x grows right, y grows DOWN the sprite (row 0 = top).
 */

export const INK = 0x1e1926;
export const HD2D_PIXEL_WORLD = 0.0325;

export class PixelCanvas {
  readonly w: number;
  readonly h: number;
  readonly color: Uint32Array;
  readonly glow: Uint32Array;

  constructor(w = 72, h = 72) {
    this.w = w;
    this.h = h;
    this.color = new Uint32Array(w * h);
    this.glow = new Uint32Array(w * h);
  }

  px(x: number, y: number, hex: number, emissive = false): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const i = iy * this.w + ix;
    const val = (0xff000000 | (hex & 0xffffff)) >>> 0;
    this.color[i] = val;
    if (emissive) this.glow[i] = val;
  }

  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.color[y * this.w + x];
  }

  rect(x: number, y: number, w: number, h: number, hex: number, emissive = false): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) this.px(x0 + dx, y0 + dy, hex, emissive);
    }
  }

  hline(x0: number, x1: number, y: number, hex: number, emissive = false): void {
    const a = Math.round(Math.min(x0, x1));
    const b = Math.round(Math.max(x0, x1));
    for (let x = a; x <= b; x++) this.px(x, y, hex, emissive);
  }

  vline(x: number, y0: number, y1: number, hex: number, emissive = false): void {
    const a = Math.round(Math.min(y0, y1));
    const b = Math.round(Math.max(y0, y1));
    for (let y = a; y <= b; y++) this.px(x, y, hex, emissive);
  }

  line(x0: number, y0: number, x1: number, y1: number, hex: number, emissive = false): void {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;
    while (true) {
      this.px(ix0, iy0, hex, emissive);
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = err * 2;
      if (e2 > -dy) {
        err -= dy;
        ix0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        iy0 += sy;
      }
    }
  }

  thickLine(x0: number, y0: number, x1: number, y1: number, radius: number, hex: number, emissive = false): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
    const r2 = radius * radius;
    const rCeil = Math.ceil(radius);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      for (let dy = -rCeil; dy <= rCeil; dy++) {
        for (let dx = -rCeil; dx <= rCeil; dx++) {
          if (dx * dx + dy * dy <= r2) this.px(cx + dx, cy + dy, hex, emissive);
        }
      }
    }
  }

  /** Filled ellipse centered at (cx, cy). */
  ellipse(cx: number, cy: number, rx: number, ry: number, hex: number, emissive = false): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - (cx + 0.5)) / rx;
        const ny = (y + 0.5 - (cy + 0.5)) / ry;
        if (nx * nx + ny * ny <= 1.0) this.px(x, y, hex, emissive);
      }
    }
  }

  fillPoly(pts: ReadonlyArray<[number, number]>, hex: number, emissive = false): void {
    if (pts.length < 3) return;
    let minY = this.h;
    let maxY = 0;
    for (const [, y] of pts) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.h - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y++) {
      const xs: number[] = [];
      const sy = y + 0.5;
      for (let i = 0; i < pts.length; i++) {
        const [xA, yA] = pts[i];
        const [xB, yB] = pts[(i + 1) % pts.length];
        if ((yA <= sy && yB > sy) || (yB <= sy && yA > sy)) {
          const t = (sy - yA) / (yB - yA);
          xs.push(xA + t * (xB - xA));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.floor(xs[k]));
        const b = Math.min(this.w - 1, Math.ceil(xs[k + 1]));
        for (let x = a; x <= b; x++) this.px(x, y, hex, emissive);
      }
    }
  }

  /** Stamp a child layer with a crisp 1px dark ink outline (back-to-front). */
  stampOutlined(layer: PixelCanvas, outlineHex: number = INK): void {
    const outVal = (0xff000000 | (outlineHex & 0xffffff)) >>> 0;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x;
        if (layer.color[i] !== 0) continue;
        const hasNeighbor =
          (x > 0 && layer.color[i - 1] !== 0) ||
          (x + 1 < this.w && layer.color[i + 1] !== 0) ||
          (y > 0 && layer.color[i - this.w] !== 0) ||
          (y + 1 < this.h && layer.color[i + this.w] !== 0);
        if (hasNeighbor) {
          this.color[i] = outVal;
          this.glow[i] = 0;
        }
      }
    }
    for (let i = 0; i < this.color.length; i++) {
      if (layer.color[i] !== 0) {
        this.color[i] = layer.color[i];
        this.glow[i] = layer.glow[i];
      }
    }
  }

  stampRaw(layer: PixelCanvas): void {
    for (let i = 0; i < this.color.length; i++) {
      if (layer.color[i] !== 0) {
        this.color[i] = layer.color[i];
        if (layer.glow[i] !== 0) this.glow[i] = layer.glow[i];
      }
    }
  }

  toTextures(): SpriteFrame {
    const makeTex = (src: Uint32Array): THREE.DataTexture => {
      const rgba = new Uint8Array(this.w * this.h * 4);
      for (let y = 0; y < this.h; y++) {
        const dstRow = this.h - 1 - y;
        for (let x = 0; x < this.w; x++) {
          const val = src[y * this.w + x];
          const off = (dstRow * this.w + x) * 4;
          if (val === 0) {
            rgba[off] = 0;
            rgba[off + 1] = 0;
            rgba[off + 2] = 0;
            rgba[off + 3] = 0;
          } else {
            rgba[off] = (val >> 16) & 0xff;
            rgba[off + 1] = (val >> 8) & 0xff;
            rgba[off + 2] = val & 0xff;
            rgba[off + 3] = 255;
          }
        }
      }
      const tex = new THREE.DataTexture(rgba, this.w, this.h, THREE.RGBAFormat);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      return tex;
    };
    return { colorTex: makeTex(this.color), emissiveTex: makeTex(this.glow) };
  }
}

export interface SpriteFrame {
  colorTex: THREE.DataTexture;
  emissiveTex: THREE.DataTexture;
}

// ---------------------------------------------------------------------------
// Rig
// ---------------------------------------------------------------------------

export interface HD2DSpriteRigOptions {
  name: string;
  width: number;
  height: number;
  pixelWorld?: number;
  shadowRadius: number;
  userData?: Record<string, unknown>;
  /** Vertical offset of the quad bottom above y=0 (usually 0). */
  baseY?: number;
}

export interface HD2DSpriteRig {
  group: THREE.Group;
  setFrame(frame: SpriteFrame): void;
  currentFrame(): SpriteFrame;
  /** Advance flash decay by dt seconds. */
  decayFlash(dt: number): void;
  flashHit(): void;
  /** Pulse the emissive overlay brightness. */
  setGlow(v: number): void;
  dispose(): void;
}

const _objPos = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _rotMat = new THREE.Matrix4();

const FLASH_DURATION = 0.12;

export function createHD2DSpriteRig(opts: HD2DSpriteRigOptions, initial: SpriteFrame): HD2DSpriteRig {
  const pw = opts.pixelWorld ?? HD2D_PIXEL_WORLD;
  const quadW = opts.width * pw;
  const quadH = opts.height * pw;

  const group = new THREE.Group();
  group.name = opts.name;
  group.userData.facing = '+Z';
  group.userData.renderStyle = 'hd2d_sprite';
  if (opts.userData) Object.assign(group.userData, opts.userData);

  const contactShadow = createContactShadow(opts.shadowRadius);
  contactShadow.position.y = 0.012;
  group.add(contactShadow);

  const spritePivot = new THREE.Group();
  spritePivot.name = 'sprite_pivot';
  group.add(spritePivot);

  const baseY = opts.baseY ?? 0;
  const spriteGeo = new THREE.PlaneGeometry(quadW, quadH);
  const spriteMat = new THREE.MeshLambertMaterial({
    map: initial.colorTex,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    transparent: false,
  });
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: initial.colorTex,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });
  const spriteMesh = new THREE.Mesh(spriteGeo, spriteMat);
  spriteMesh.name = opts.name.replace(/^(hero|enemy)_/, '') + '_sprite';
  spriteMesh.position.set(0, baseY + quadH / 2, 0);
  spriteMesh.castShadow = true;
  spriteMesh.receiveShadow = false;
  spriteMesh.customDepthMaterial = depthMat;
  spritePivot.add(spriteMesh);

  const emissiveGeo = new THREE.PlaneGeometry(quadW, quadH);
  const emissiveMat = new THREE.MeshBasicMaterial({
    map: initial.emissiveTex,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    transparent: false,
    color: 0xffffff,
  });
  const emissiveMesh = new THREE.Mesh(emissiveGeo, emissiveMat);
  emissiveMesh.name = opts.name.replace(/^(hero|enemy)_/, '') + '_emissive';
  emissiveMesh.position.set(0, baseY + quadH / 2, 0.015);
  emissiveMesh.castShadow = false;
  emissiveMesh.receiveShadow = false;
  spritePivot.add(emissiveMesh);

  let flipSign = 1;
  const orientToCamera = (camera: THREE.Camera, targetMesh: THREE.Mesh): void => {
    group.getWorldPosition(_objPos);
    camera.getWorldPosition(_camPos);
    const camAngle = Math.atan2(_camPos.x - _objPos.x, _camPos.z - _objPos.z);
    _rotMat.extractRotation(group.matrixWorld);
    _fwd.set(0, 0, 1).applyMatrix4(_rotMat);
    const facingAngle = Math.atan2(_fwd.x, _fwd.z);
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      const rightDot = _fwd.x * _camRight.x + _fwd.z * _camRight.z;
      flipSign = rightDot > 0.15 ? -1 : 1;
    }
    spritePivot.rotation.set(-0.14, camAngle - facingAngle, 0);
    spritePivot.scale.set(flipSign, 1, 1);
    spritePivot.updateMatrixWorld(true);
    targetMesh.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, targetMesh.matrixWorld);
    targetMesh.normalMatrix.getNormalMatrix(targetMesh.modelViewMatrix);
  };
  spriteMesh.onBeforeRender = (_r, _s, camera) => orientToCamera(camera, spriteMesh);
  emissiveMesh.onBeforeRender = (_r, _s, camera) => orientToCamera(camera, emissiveMesh);

  let current: SpriteFrame = initial;
  let flash = 0;

  const applyFlash = (): void => {
    if (flash <= 0.001) {
      spriteMat.emissive.setRGB(0, 0, 0);
      spriteMat.color.setRGB(1, 1, 1);
    } else {
      const c = 1 + flash * 0.6;
      spriteMat.color.setRGB(c, c, c);
      spriteMat.emissive.setRGB(flash * 0.9, flash * 0.9, flash * 0.9);
    }
  };

  return {
    group,
    setFrame: (frame) => {
      if (frame === current) return;
      current = frame;
      spriteMat.map = frame.colorTex;
      depthMat.map = frame.colorTex;
      emissiveMat.map = frame.emissiveTex;
    },
    currentFrame: () => current,
    decayFlash: (dt) => {
      if (flash > 0) {
        flash = Math.max(0, flash - dt / FLASH_DURATION);
        applyFlash();
      }
    },
    flashHit: () => {
      flash = 1;
      applyFlash();
    },
    setGlow: (v) => emissiveMat.color.setRGB(v, v, v),
    dispose: () => {
      spriteGeo.dispose();
      emissiveGeo.dispose();
      spriteMat.dispose();
      depthMat.dispose();
      emissiveMat.dispose();
    },
  };
}

/** Frame-to-frame dt helper matching the Sky-Knight rig's clamping. */
export function createClock(): (timeSec: number) => number {
  let last: number | null = null;
  return (timeSec: number): number => {
    let dt = last === null ? 0 : timeSec - last;
    last = timeSec;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.25) dt = 0.25;
    return dt;
  };
}
