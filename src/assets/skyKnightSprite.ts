import * as THREE from 'three';
import { createContactShadow } from './voxelBuilder';
import type { HeroModelHandle } from './heroModels';

const W = 72;
const H = 72;
const PIXEL_WORLD = 0.0325; // 72 * 0.0325 = 2.34 world units quad; knight ~2.05 tall
const QUAD_W = W * PIXEL_WORLD;
const QUAD_H = H * PIXEL_WORLD;

const FLASH_DURATION = 0.12;

// ---------------------------------------------------------------------------
// Sky-Knight HD-2D Multi-Tone Palette (tuned to Tanner's Sky-Knight reference)
// ---------------------------------------------------------------------------
const C = {
  ink: 0x1e1926,

  // Bright silver-steel plate armor (crisp contrast against blue tabard/cape)
  steelHi: 0xf8fbff,
  steelLt: 0xdde5f0,
  steelMd: 0xabb6c9,
  steelDk: 0x738099,
  steelDp: 0x4c566e,

  // Rich warm gold armor trim, helm crest, chest emblem, crossguard
  goldHi: 0xfff099,
  goldLt: 0xf5be49,
  goldMd: 0xcc8827,
  goldDk: 0x875016,

  // Dark charcoal under-armor (arms, waist, inner thighs)
  underLt: 0x544d61,
  underMd: 0x3a3445,
  underDk: 0x25202e,

  // Crisp white feathered wing pauldrons & flowing silver-white plume
  feathHi: 0xffffff,
  feathLt: 0xeef4fc,
  feathMd: 0xc3d3e8,
  feathDk: 0x879bb8,

  // Deep sky-blue cape & tabard
  blueHi: 0x62add4,
  blueLt: 0x3f87b5,
  blueMd: 0x28628f,
  blueDk: 0x1a4266,
  blueDp: 0x102c47,

  // Leather hilt & belt
  leathLt: 0x945c34,
  leathDk: 0x5e351c,

  // Greatsword icy-steel blade
  bladeHi: 0xf5fdff,
  bladeLt: 0xc7e8f7,
  bladeMd: 0x87bad9,
  bladeDk: 0x4e7fa6,

  // Glowing cyan runes, guard gem, cleave slash arc
  runeHi: 0xeaffff,
  runeLt: 0x7ef9ff,
  runeMd: 0x2cc4ff,
} as const;

// ---------------------------------------------------------------------------
// Crisp Headless Pixel Canvas (Node/Vitest + Browser safe, zero DOM canvas)
// ---------------------------------------------------------------------------
class PixelCanvas {
  readonly w: number;
  readonly h: number;
  readonly color: Uint32Array;
  readonly glow: Uint32Array;

  constructor(w = W, h = H) {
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

  /**
   * Stamp a child layer onto this canvas with a crisp 1px dark ink outline around
   * the layer's silhouette (back-to-front painter's order).
   */
  stampOutlined(layer: PixelCanvas, outlineHex: number = C.ink): void {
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

  toTextures(): { colorTex: THREE.DataTexture; emissiveTex: THREE.DataTexture } {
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

// ---------------------------------------------------------------------------
// Pose Parameters
// ---------------------------------------------------------------------------
interface KnightPose {
  bobY: number;
  leanX: number;
  capeWave: number;
  plumeWave: number;
  legR: [number, number];
  legL: [number, number];
  armL: [number, number];
  swordMode: 'idle' | 'windup' | 'cleave' | 'follow';
  runeBright: boolean;
  /**
   * Walk-cycle only. Omitted on idle/attack so those frames stay pixel-identical.
   * Roles are from the viewer's left/right legs.
   */
  walk?: {
    legViewerLeft: WalkLegRole;
    legViewerRight: WalkLegRole;
    swordDx: number;
    swordDy: number;
    capeTrail: number;
    plumeTrail: number;
  };
}

type WalkLegRole = 'front' | 'back' | 'passFront' | 'passBack';

// ---------------------------------------------------------------------------
// Layered Sky-Knight Painter (72x72, heroic 6.5-head proportions)
// ---------------------------------------------------------------------------
function drawCape(pose: KnightPose): PixelCanvas {
  const g = new PixelCanvas();
  const lx = pose.leanX;
  const by = pose.bobY;
  const cw = pose.capeWave + (pose.walk?.capeTrail ?? 0);

  const pts: [number, number][] = [
    [40 + lx, 30 + by],
    [49 + lx, 31 + by],
    [57 + lx + cw, 39 + by],
    [65 + lx + cw, 47 + by],
    [69 + lx + cw, 54 + by],
    [66 + lx + cw, 58 + by],
    [61 + lx + cw, 55 + by],
    [55 + lx + cw, 59 + by],
    [49 + lx, 56 + by],
    [43 + lx, 58 + by],
    [35 + lx, 55 + by],
    [37 + lx, 41 + by],
  ];
  g.fillPoly(pts, C.blueMd);

  // Deep inner shadow fold behind legs
  g.fillPoly(
    [
      [36 + lx, 46 + by],
      [48 + lx, 48 + by],
      [53 + lx + cw, 57 + by],
      [43 + lx, 58 + by],
      [35 + lx, 55 + by],
    ],
    C.blueDp,
  );

  // Drapery shadow folds
  g.thickLine(47 + lx, 35 + by, 59 + lx + cw, 54 + by, 1.3, C.blueDk);
  g.thickLine(43 + lx, 39 + by, 50 + lx + cw, 56 + by, 1.3, C.blueDk);

  // Sunlit sky-blue upper folds
  g.thickLine(49 + lx, 34 + by, 64 + lx + cw, 50 + by, 1.5, C.blueLt);
  g.line(51 + lx, 34 + by, 65 + lx + cw, 49 + by, C.blueHi);
  g.thickLine(45 + lx, 36 + by, 56 + lx + cw, 51 + by, 1.1, C.blueLt);

  // Gold embroidered hem
  const hem: [number, number][] = [
    [65 + lx + cw, 47 + by],
    [69 + lx + cw, 54 + by],
    [66 + lx + cw, 57 + by],
    [61 + lx + cw, 54 + by],
    [55 + lx + cw, 58 + by],
    [49 + lx, 55 + by],
    [43 + lx, 57 + by],
  ];
  for (let i = 0; i < hem.length - 1; i++) {
    g.line(hem[i][0], hem[i][1] - 1, hem[i + 1][0], hem[i + 1][1] - 1, C.goldLt);
    g.line(hem[i][0], hem[i][1], hem[i + 1][0], hem[i + 1][1], C.goldMd);
  }
  g.px(64 + lx + cw, 52 + by, C.goldHi);
  g.px(65 + lx + cw, 53 + by, C.goldLt);
  g.px(63 + lx + cw, 53 + by, C.goldMd);

  return g;
}

function drawPlume(pose: KnightPose): PixelCanvas {
  const g = new PixelCanvas();
  const lx = pose.leanX;
  const by = pose.bobY;
  const pw = pose.plumeWave;
  const pt = pose.walk?.plumeTrail ?? 0;

  // Sweeping continuous S-curve silver-white plume emerging from helm crest (39, 14)
  const pts: [number, number][] = [
    [39 + lx, 14 + by],
    [41 + lx, 10 + by],
    [45 + lx, 8 + by + Math.min(0, pw)],
    [51 + lx, 9 + by + pw],
    [56 + lx + pt, 12 + by + pw - Math.round(pt * 0.35)],
    [60 + lx + pt, 11 + by + pw - Math.round(pt * 0.45)],
    [57 + lx + pt, 15 + by + pw - Math.round(pt * 0.25)],
    [51 + lx + Math.round(pt * 0.4), 15 + by + pw],
    [46 + lx, 13 + by],
    [41 + lx, 15 + by],
  ];
  g.fillPoly(pts, C.feathMd);

  // Crisp white top highlight ribbon
  g.thickLine(41 + lx, 11 + by, 46 + lx, 9 + by + Math.min(0, pw), 1.1, C.feathHi);
  g.line(46 + lx, 9 + by + Math.min(0, pw), 54 + lx + Math.round(pt * 0.5), 11 + by + pw, C.feathHi);
  g.line(54 + lx + Math.round(pt * 0.5), 11 + by + pw, 59 + lx + pt, 11 + by + pw - Math.round(pt * 0.4), C.feathLt);
  // Lower cool shadow contour
  g.line(43 + lx, 12 + by, 52 + lx, 14 + by + pw, C.feathDk);
  g.line(52 + lx, 14 + by + pw, 57 + lx + pt, 14 + by + pw - Math.round(pt * 0.25), C.feathDk);

  return g;
}

function drawLeg(hipX: number, hipY: number, dx: number, dy: number, isViewerLeft: boolean): PixelCanvas {
  const g = new PixelCanvas();
  const x = hipX + dx;
  const y = hipY + dy;
  const splay = isViewerLeft ? -2 : 2; // subtle heroic A-stance splay from hip to boot

  // 1) Dark under-armor thigh (y..y+8)
  g.fillPoly(
    [
      [x - 2, y],
      [x + 2, y],
      [x + 2 + Math.round(splay * 0.4), y + 8],
      [x - 2 + Math.round(splay * 0.4), y + 8],
    ],
    C.underMd,
  );
  g.line(x - 2, y, x - 2 + Math.round(splay * 0.4), y + 8, C.underLt);
  g.line(x + 2, y, x + 2 + Math.round(splay * 0.4), y + 8, C.underDk);

  // 2) Pointed silver-steel & gold-rimmed knee guard (poleyn)
  const kx = x + Math.round(splay * 0.5);
  const ky = y + 7;
  g.fillPoly(
    [
      [kx, ky - 2],
      [kx + 3, ky + 1],
      [kx, ky + 4],
      [kx - 3, ky + 1],
    ],
    C.steelLt,
  );
  g.px(kx - 1, ky, C.steelHi);
  g.px(kx, ky, C.steelHi);
  g.px(kx, ky - 2, C.goldHi);
  g.px(kx - 2, ky + 1, C.goldLt);
  g.px(kx + 2, ky + 1, C.goldMd);
  g.px(kx, ky + 3, C.goldDk);

  // 3) Sculpted tapered silver-steel greave / shin
  const sx = kx;
  const sy = ky + 3;
  const ax = x + splay;
  const ay = sy + 9;
  g.fillPoly(
    [
      [sx - 2, sy],
      [sx + 2, sy],
      [ax + 2, ay],
      [ax - 2, ay],
    ],
    C.steelMd,
  );
  g.line(sx - 2, sy, ax - 2, ay, C.steelLt);
  g.line(sx - 1, sy + 1, ax - 1, ay - 1, C.steelHi);
  g.line(sx + 1, sy, ax + 1, ay, C.steelDk);
  g.line(sx + 2, sy, ax + 2, ay, C.steelDp);
  // Subtle gold shin ridge
  g.line(sx, sy + 1, ax, ay - 2, C.goldMd);

  // 4) Pointed armored sabaton / boot resting solidly on y = 70
  const by = ay - 1;
  if (isViewerLeft) {
    g.fillPoly(
      [
        [ax - 2, by],
        [ax + 2, by],
        [ax + 2, by + 4],
        [ax - 5, by + 4],
        [ax - 6, by + 3],
        [ax - 4, by + 1],
      ],
      C.steelLt,
    );
    g.line(ax - 4, by + 2, ax - 1, by + 1, C.steelHi);
    g.hline(ax - 5, ax + 2, by + 4, C.steelDp);
    g.px(ax - 2, by + 1, C.goldLt);
  } else {
    g.fillPoly(
      [
        [ax - 2, by],
        [ax + 2, by],
        [ax + 4, by + 1],
        [ax + 6, by + 3],
        [ax + 5, by + 4],
        [ax - 2, by + 4],
      ],
      C.steelLt,
    );
    g.line(ax - 1, by + 1, ax + 4, by + 2, C.steelHi);
    g.hline(ax - 2, ax + 5, by + 4, C.steelDp);
    g.px(ax + 1, by + 1, C.goldLt);
  }

  return g;
}


/** Walk-only leg shapes. Idle/attack keep using drawLeg unchanged. */
function drawWalkLeg(hipX: number, hipY: number, role: WalkLegRole, isViewerLeft: boolean): PixelCanvas {
  const g = new PixelCanvas();
  const dir = isViewerLeft ? -1 : 1;
  const front = role === 'front' || role === 'passFront';
  const peak = role === 'front' || role === 'back';

  if (front) {
    // Leading leg: knee bent, shin stepping out, sabaton planted forward.
    const reach = peak ? 5 : 2;
    const kneeX = hipX + dir * (peak ? 3 : 1);
    const kneeY = hipY + 7;
    const ankleX = hipX + dir * reach;
    const ankleY = 66;
    const sole = 70;

    g.fillPoly(
      [
        [hipX - 2, hipY],
        [hipX + 3, hipY],
        [kneeX + 3, kneeY],
        [kneeX - 2, kneeY + 1],
      ],
      C.underMd,
    );
    g.line(hipX - 1, hipY + 1, kneeX - 1, kneeY, C.underLt);

    g.fillPoly(
      [
        [kneeX, kneeY - 3],
        [kneeX + 4, kneeY],
        [kneeX, kneeY + 4],
        [kneeX - 3, kneeY],
      ],
      C.steelLt,
    );
    g.px(kneeX, kneeY, C.steelHi);
    g.px(kneeX - 1, kneeY - 1, C.goldHi);
    g.px(kneeX + 2, kneeY + 1, C.goldMd);

    g.fillPoly(
      [
        [kneeX - 2, kneeY + 3],
        [kneeX + 3, kneeY + 3],
        [ankleX + 2, ankleY + 1],
        [ankleX - 2, ankleY + 1],
      ],
      C.steelMd,
    );
    g.line(kneeX - 1, kneeY + 4, ankleX - 1, ankleY, C.steelHi);
    g.line(kneeX + 2, kneeY + 4, ankleX + 2, ankleY, C.steelDk);
    g.line(kneeX, kneeY + 4, ankleX, ankleY, C.goldMd);

    if (isViewerLeft) {
      g.fillPoly(
        [
          [ankleX - 2, ankleY],
          [ankleX + 3, ankleY],
          [ankleX + 3, sole],
          [ankleX - 6, sole],
          [ankleX - 7, sole - 1],
          [ankleX - 5, ankleY + 1],
        ],
        C.steelLt,
      );
      g.line(ankleX - 5, sole - 2, ankleX, ankleY + 1, C.steelHi);
      g.hline(ankleX - 6, ankleX + 3, sole, C.steelDp);
      g.px(ankleX - 2, ankleY + 1, C.goldLt);
    } else {
      g.fillPoly(
        [
          [ankleX - 3, ankleY],
          [ankleX + 2, ankleY],
          [ankleX + 5, ankleY + 1],
          [ankleX + 7, sole - 1],
          [ankleX + 6, sole],
          [ankleX - 3, sole],
        ],
        C.steelLt,
      );
      g.line(ankleX - 1, ankleY + 1, ankleX + 5, sole - 2, C.steelHi);
      g.hline(ankleX - 3, ankleX + 6, sole, C.steelDp);
      g.px(ankleX + 1, ankleY + 1, C.goldLt);
    }
    return g;
  }

  // Trailing leg: knee bent, lifted, boot tipped onto the toe.
  const trail = peak ? 6 : 3;
  const kneeX = hipX + dir * (peak ? 3 : 1);
  const kneeY = hipY + 5;
  const ankleX = hipX + dir * trail;
  const ankleY = peak ? 59 : 62;
  const toeY = peak ? 66 : 68;

  g.fillPoly(
    [
      [hipX - 2, hipY],
      [hipX + 2, hipY],
      [kneeX + 2, kneeY + 2],
      [kneeX - 2, kneeY + 2],
    ],
    C.underMd,
  );

  g.fillPoly(
    [
      [kneeX, kneeY - 2],
      [kneeX + 3, kneeY + 1],
      [kneeX, kneeY + 4],
      [kneeX - 3, kneeY + 1],
    ],
    C.steelLt,
  );
  g.px(kneeX, kneeY, C.goldLt);
  g.px(kneeX - 1, kneeY + 1, C.steelHi);

  g.fillPoly(
    [
      [kneeX - 2, kneeY + 3],
      [kneeX + 2, kneeY + 3],
      [ankleX + 2, ankleY + 1],
      [ankleX - 2, ankleY + 1],
    ],
    C.steelMd,
  );
  g.line(kneeX - 1, kneeY + 4, ankleX - 1, ankleY, C.steelHi);
  g.line(kneeX + 1, kneeY + 4, ankleX + 1, ankleY, C.steelDk);

  // Heel raised, toe down — reads as pushing off the ball of the foot.
  if (isViewerLeft) {
    g.fillPoly(
      [
        [ankleX + 2, ankleY - 2],
        [ankleX + 3, ankleY + 1],
        [ankleX - 1, toeY - 1],
        [ankleX - 5, toeY],
        [ankleX - 6, toeY - 1],
        [ankleX - 3, ankleY],
        [ankleX - 1, ankleY - 2],
      ],
      C.steelLt,
    );
    g.line(ankleX - 4, toeY - 2, ankleX, ankleY, C.steelHi);
    g.hline(ankleX - 5, ankleX - 2, toeY, C.steelDp);
    g.px(ankleX - 1, ankleY - 1, C.goldLt);
  } else {
    g.fillPoly(
      [
        [ankleX - 2, ankleY - 2],
        [ankleX - 3, ankleY + 1],
        [ankleX + 1, toeY - 1],
        [ankleX + 5, toeY],
        [ankleX + 6, toeY - 1],
        [ankleX + 3, ankleY],
        [ankleX + 1, ankleY - 2],
      ],
      C.steelLt,
    );
    g.line(ankleX + 4, toeY - 2, ankleX, ankleY, C.steelHi);
    g.hline(ankleX + 2, ankleX + 5, toeY, C.steelDp);
    g.px(ankleX + 1, ankleY - 1, C.goldLt);
  }
  return g;
}

function drawTorsoAndTabard(pose: KnightPose): PixelCanvas {
  const g = new PixelCanvas();
  const lx = pose.leanX;
  const by = pose.bobY;

  // 1) Sky-blue gold-trimmed front tabard hanging down center (y 44..59)
  const tabPts: [number, number][] = [
    [36 + lx, 44 + by],
    [42 + lx, 44 + by],
    [43 + lx, 55 + by],
    [39 + lx, 59 + by],
    [35 + lx, 55 + by],
  ];
  g.fillPoly(tabPts, C.blueMd);
  g.vline(37 + lx, 45 + by, 55 + by, C.blueLt);
  g.vline(38 + lx, 45 + by, 56 + by, C.blueHi);
  g.vline(41 + lx, 45 + by, 55 + by, C.blueDk);
  // Crisp gold tabard border
  g.vline(35 + lx, 45 + by, 55 + by, C.goldLt);
  g.vline(43 + lx, 45 + by, 55 + by, C.goldMd);
  g.line(35 + lx, 55 + by, 39 + lx, 59 + by, C.goldLt);
  g.line(43 + lx, 55 + by, 39 + lx, 59 + by, C.goldMd);
  g.px(39 + lx, 58 + by, C.goldHi);

  // 2) Flared silver-steel & gold-trimmed hip tassets
  g.fillPoly(
    [
      [30 + lx, 43 + by],
      [36 + lx, 44 + by],
      [35 + lx, 51 + by],
      [29 + lx, 49 + by],
    ],
    C.steelLt,
  );
  g.vline(32 + lx, 44 + by, 49 + by, C.steelHi);
  g.line(30 + lx, 43 + by, 29 + lx, 49 + by, C.goldLt);
  g.line(29 + lx, 49 + by, 35 + lx, 51 + by, C.goldMd);

  g.fillPoly(
    [
      [42 + lx, 44 + by],
      [48 + lx, 43 + by],
      [49 + lx, 49 + by],
      [43 + lx, 51 + by],
    ],
    C.steelMd,
  );
  g.vline(44 + lx, 45 + by, 49 + by, C.steelLt);
  g.line(48 + lx, 43 + by, 49 + lx, 49 + by, C.goldMd);
  g.line(43 + lx, 51 + by, 49 + lx, 49 + by, C.goldDk);

  // 3) Dark under-armor waist gusset
  g.rect(33 + lx, 39 + by, 13, 4, C.underMd);

  // 4) Bright sculpted silver-steel & gold-emblem cuirass (y 28..41)
  const chestPts: [number, number][] = [
    [32 + lx, 29 + by],
    [46 + lx, 29 + by],
    [45 + lx, 38 + by],
    [39 + lx, 41 + by],
    [33 + lx, 38 + by],
  ];
  g.fillPoly(chestPts, C.steelLt);
  // Bright sunlit silver-white left breastplate plane
  g.fillPoly(
    [
      [33 + lx, 30 + by],
      [39 + lx, 30 + by],
      [39 + lx, 39 + by],
      [34 + lx, 37 + by],
    ],
    C.steelHi,
  );
  // Cool slate shadow on right side of cuirass
  g.vline(42 + lx, 30 + by, 38 + by, C.steelMd);
  g.vline(44 + lx, 30 + by, 37 + by, C.steelDk);
  g.vline(45 + lx, 30 + by, 37 + by, C.steelDp);

  // Bold golden winged-V chest emblem (just like Tanner's reference!)
  g.line(33 + lx, 31 + by, 39 + lx, 35 + by, C.goldHi);
  g.line(39 + lx, 35 + by, 45 + lx, 31 + by, C.goldLt);
  g.line(33 + lx, 32 + by, 39 + lx, 36 + by, C.goldLt);
  g.line(39 + lx, 36 + by, 45 + lx, 32 + by, C.goldMd);
  g.line(34 + lx, 33 + by, 39 + lx, 37 + by, C.goldMd);
  // Lower cuirass gold rim
  g.line(33 + lx, 38 + by, 39 + lx, 41 + by, C.goldLt);
  g.line(39 + lx, 41 + by, 45 + lx, 38 + by, C.goldMd);

  // 5) Sky-blue mantle/scarf under the helm with gold clasps
  g.fillPoly(
    [
      [34 + lx, 27 + by],
      [44 + lx, 27 + by],
      [43 + lx, 30 + by],
      [39 + lx, 31 + by],
      [35 + lx, 30 + by],
    ],
    C.blueLt,
  );
  g.hline(36 + lx, 42 + lx, 28 + by, C.blueHi);
  g.hline(36 + lx, 42 + lx, 30 + by, C.blueDk);
  g.px(35 + lx, 29 + by, C.goldHi);
  g.px(43 + lx, 29 + by, C.goldLt);

  // 6) Leather belt & gold diamond buckle (y 41..44)
  g.rect(32 + lx, 41 + by, 15, 3, C.leathLt);
  g.hline(32 + lx, 46 + lx, 43 + by, C.leathDk);
  g.fillPoly(
    [
      [39 + lx, 40 + by],
      [41 + lx, 42 + by],
      [39 + lx, 44 + by],
      [37 + lx, 42 + by],
    ],
    C.goldLt,
  );
  g.px(39 + lx, 41 + by, C.goldHi);
  g.px(39 + lx, 43 + by, C.goldDk);

  return g;
}

function drawLeftArm(pose: KnightPose): PixelCanvas {
  const g = new PixelCanvas();
  const lx = pose.leanX + pose.armL[0];
  const by = pose.bobY + pose.armL[1];

  g.rect(46 + lx, 34 + by, 4, 6, C.underMd);
  g.vline(46 + lx, 34 + by, 39 + by, C.underLt);
  g.vline(49 + lx, 34 + by, 39 + by, C.underDk);

  g.fillPoly(
    [
      [46 + lx, 39 + by],
      [51 + lx, 39 + by],
      [50 + lx, 46 + by],
      [46 + lx, 46 + by],
    ],
    C.steelLt,
  );
  g.vline(47 + lx, 40 + by, 45 + by, C.steelHi);
  g.vline(50 + lx, 40 + by, 45 + by, C.steelDk);
  g.hline(46 + lx, 51 + lx, 39 + by, C.goldLt);
  g.hline(46 + lx, 50 + lx, 45 + by, C.goldMd);

  g.rect(46 + lx, 46 + by, 4, 4, C.steelMd);
  g.rect(46 + lx, 46 + by, 3, 2, C.steelHi);
  g.px(49 + lx, 49 + by, C.steelDp);

  return g;
}

function drawRightArm(pose: KnightPose): PixelCanvas {
  const g = new PixelCanvas();
  const lx = pose.leanX + (pose.walk?.swordDx ?? 0);
  const by = pose.bobY + (pose.walk?.swordDy ?? 0);

  if (pose.swordMode === 'windup') {
    g.thickLine(31 + lx, 34 + by, 26 + lx, 28 + by, 1.8, C.underMd);
    g.thickLine(26 + lx, 28 + by, 24 + lx, 24 + by, 1.8, C.steelLt);
    g.px(25 + lx, 26 + by, C.goldLt);
    g.rect(22 + lx, 22 + by, 4, 4, C.steelHi);
    return g;
  }

  g.thickLine(31 + lx, 34 + by, 29 + lx, 39 + by, 1.8, C.underMd);
  g.thickLine(29 + lx, 39 + by, 27 + lx, 44 + by, 1.9, C.steelLt);
  g.line(28 + lx, 39 + by, 26 + lx, 43 + by, C.steelHi);
  g.hline(27 + lx, 31 + lx, 39 + by, C.goldLt);
  g.hline(26 + lx, 29 + lx, 43 + by, C.goldMd);
  g.rect(25 + lx, 44 + by, 4, 4, C.steelLt);
  g.px(26 + lx, 44 + by, C.steelHi);
  g.px(28 + lx, 47 + by, C.steelDk);

  return g;
}

function drawWingPauldron(side: 'left' | 'right', pose: KnightPose): PixelCanvas {
  const g = new PixelCanvas();
  const lx = pose.leanX;
  const by = pose.bobY;

  if (side === 'left') {
    const wingPts: [number, number][] = [
      [33 + lx, 29 + by],
      [27 + lx, 31 + by],
      [22 + lx, 25 + by],
      [21 + lx, 17 + by],
      [25 + lx, 21 + by],
      [26 + lx, 18 + by],
      [29 + lx, 23 + by],
      [31 + lx, 21 + by],
      [34 + lx, 27 + by],
    ];
    g.fillPoly(wingPts, C.feathLt);
    // Crisp white leading feather tips
    g.line(21 + lx, 17 + by, 24 + lx, 26 + by, C.feathHi);
    g.line(26 + lx, 18 + by, 28 + lx, 26 + by, C.feathHi);
    g.line(31 + lx, 21 + by, 32 + lx, 27 + by, C.feathHi);
    // Soft blue-grey feather shadow vanes
    g.line(24 + lx, 22 + by, 27 + lx, 29 + by, C.feathMd);
    g.line(28 + lx, 23 + by, 31 + lx, 29 + by, C.feathDk);
    g.hline(25 + lx, 32 + lx, 29 + by, C.feathDk);

    // Gold-trimmed shoulder cup
    g.fillPoly(
      [
        [27 + lx, 30 + by],
        [34 + lx, 29 + by],
        [34 + lx, 33 + by],
        [27 + lx, 34 + by],
      ],
      C.goldLt,
    );
    g.hline(28 + lx, 33 + lx, 30 + by, C.goldHi);
    g.hline(27 + lx, 33 + lx, 33 + by, C.goldDk);
  } else {
    const wingPts: [number, number][] = [
      [44 + lx, 29 + by],
      [51 + lx, 31 + by],
      [56 + lx, 25 + by],
      [58 + lx, 17 + by],
      [53 + lx, 21 + by],
      [52 + lx, 18 + by],
      [49 + lx, 23 + by],
      [47 + lx, 21 + by],
      [44 + lx, 27 + by],
    ];
    g.fillPoly(wingPts, C.feathLt);
    g.line(57 + lx, 17 + by, 53 + lx, 26 + by, C.feathHi);
    g.line(52 + lx, 18 + by, 50 + lx, 26 + by, C.feathHi);
    g.line(47 + lx, 21 + by, 46 + lx, 27 + by, C.feathHi);
    g.line(54 + lx, 22 + by, 50 + lx, 29 + by, C.feathMd);
    g.line(50 + lx, 23 + by, 47 + lx, 29 + by, C.feathDk);
    g.hline(45 + lx, 52 + lx, 29 + by, C.feathDk);

    g.fillPoly(
      [
        [44 + lx, 29 + by],
        [52 + lx, 30 + by],
        [52 + lx, 34 + by],
        [44 + lx, 33 + by],
      ],
      C.goldLt,
    );
    g.hline(45 + lx, 51 + lx, 30 + by, C.goldHi);
    g.hline(44 + lx, 51 + lx, 33 + by, C.goldDk);
    g.px(44 + lx, 31 + by, C.goldHi);
  }

  return g;
}

function drawHelm(pose: KnightPose): PixelCanvas {
  const g = new PixelCanvas();
  const lx = pose.leanX;
  const by = pose.bobY;

  // Golden side cheek-wings
  g.fillPoly(
    [
      [34 + lx, 19 + by],
      [32 + lx, 14 + by],
      [31 + lx, 20 + by],
      [34 + lx, 23 + by],
    ],
    C.goldLt,
  );
  g.line(32 + lx, 14 + by, 33 + lx, 20 + by, C.goldHi);
  g.line(31 + lx, 20 + by, 34 + lx, 22 + by, C.goldDk);

  g.fillPoly(
    [
      [44 + lx, 19 + by],
      [47 + lx, 14 + by],
      [47 + lx, 20 + by],
      [44 + lx, 23 + by],
    ],
    C.goldLt,
  );
  g.line(46 + lx, 14 + by, 45 + lx, 20 + by, C.goldHi);
  g.line(47 + lx, 20 + by, 44 + lx, 22 + by, C.goldDk);

  // Silver-steel knight helm dome & faceplate
  const helmPts: [number, number][] = [
    [35 + lx, 17 + by],
    [39 + lx, 15 + by],
    [43 + lx, 17 + by],
    [44 + lx, 24 + by],
    [39 + lx, 27 + by],
    [34 + lx, 24 + by],
  ];
  g.fillPoly(helmPts, C.steelLt);
  g.fillPoly(
    [
      [35 + lx, 18 + by],
      [38 + lx, 16 + by],
      [38 + lx, 25 + by],
      [35 + lx, 23 + by],
    ],
    C.steelHi,
  );
  g.vline(42 + lx, 18 + by, 24 + by, C.steelMd);
  g.vline(43 + lx, 19 + by, 24 + by, C.steelDk);

  // Prominent gold brow & vertical visor ridge
  g.line(35 + lx, 19 + by, 38 + lx, 21 + by, C.goldHi);
  g.line(38 + lx, 21 + by, 43 + lx, 19 + by, C.goldLt);
  g.vline(38 + lx, 15 + by, 21 + by, C.goldHi);
  g.vline(39 + lx, 15 + by, 20 + by, C.goldMd);
  g.rect(38 + lx, 14 + by, 3, 2, C.goldLt);

  // Crisp dark T-slit visor
  g.hline(35 + lx, 42 + lx, 22 + by, C.ink);
  g.vline(38 + lx, 22 + by, 26 + by, C.ink);
  g.px(36 + lx, 24 + by, C.steelDp);
  g.px(40 + lx, 24 + by, C.steelDp);
  g.px(41 + lx, 24 + by, C.steelDp);

  return g;
}

function drawGreatsword(pose: KnightPose): { sword: PixelCanvas; slash: PixelCanvas | null } {
  const g = new PixelCanvas();
  const lx = pose.leanX + (pose.walk?.swordDx ?? 0);
  const by = pose.bobY + (pose.walk?.swordDy ?? 0);
  const runeCol = pose.runeBright ? C.runeHi : C.runeLt;
  const runeEdge = pose.runeBright ? C.runeLt : C.runeMd;

  if (pose.swordMode === 'windup') {
    g.line(23 + lx, 24 + by, 27 + lx, 28 + by, C.leathLt);
    g.px(28 + lx, 29 + by, C.goldLt);
    g.thickLine(18 + lx, 25 + by, 25 + lx, 19 + by, 1.1, C.goldLt);
    g.px(22 + lx, 22 + by, C.runeHi, true);
    g.fillPoly(
      [
        [20 + lx, 21 + by],
        [22 + lx, 19 + by],
        [10 + lx, 6 + by],
        [6 + lx, 5 + by],
        [7 + lx, 9 + by],
      ],
      C.bladeLt,
    );
    g.line(21 + lx, 20 + by, 8 + lx, 7 + by, C.bladeHi);
    g.line(19 + lx, 20 + by, 9 + lx, 9 + by, C.bladeDk);
    for (let i = 0; i < 4; i++) {
      g.px(18 - i * 3 + lx, 18 - i * 3 + by, runeCol, true);
      g.px(17 - i * 3 + lx, 17 - i * 3 + by, runeEdge, true);
    }
    return { sword: g, slash: null };
  }

  if (pose.swordMode === 'cleave') {
    g.line(28 + lx, 44 + by, 32 + lx, 43 + by, C.leathLt);
    g.px(33 + lx, 43 + by, C.goldLt);
    g.thickLine(25 + lx, 41 + by, 25 + lx, 48 + by, 1.1, C.goldLt);
    g.px(25 + lx, 44 + by, C.runeHi, true);
    g.fillPoly(
      [
        [24 + lx, 42 + by],
        [24 + lx, 46 + by],
        [7 + lx, 47 + by],
        [2 + lx, 45 + by],
        [7 + lx, 42 + by],
      ],
      C.bladeLt,
    );
    g.line(23 + lx, 43 + by, 5 + lx, 44 + by, C.bladeHi);
    g.line(23 + lx, 46 + by, 7 + lx, 46 + by, C.bladeDk);
    for (let x = 21; x >= 9; x -= 3) {
      g.px(x + lx, 44 + by, C.runeHi, true);
      g.px(x - 1 + lx, 45 + by, C.runeLt, true);
    }

    // Bold tapered 3-tone glowing cyan crescent slash-arc sweeping across the blade path!
    const slash = new PixelCanvas();
    for (let deg = 135; deg <= 235; deg += 2) {
      const rad = (deg * Math.PI) / 180;
      const t = (deg - 135) / 100; // 0..1 along arc
      const thick = Math.sin(t * Math.PI); // tapers cleanly at both ends
      const rOuter = 23;
      const cx = 25 + lx;
      const cy = 44 + by;
      const ox = cx + Math.cos(rad) * rOuter;
      const oy = cy + Math.sin(rad) * rOuter;
      slash.px(ox, oy, C.runeHi, true);
      if (thick > 0.25) {
        slash.px(cx + Math.cos(rad) * (rOuter - 1.5), cy + Math.sin(rad) * (rOuter - 1.5), C.runeLt, true);
      }
      if (thick > 0.5) {
        slash.px(cx + Math.cos(rad) * (rOuter - 3.2), cy + Math.sin(rad) * (rOuter - 3.2), C.runeMd, true);
      }
    }
    // Crisp cyan motion sparks
    slash.px(5 + lx, 33 + by, C.runeHi, true);
    slash.px(3 + lx, 49 + by, C.runeLt, true);
    slash.px(10 + lx, 57 + by, C.runeHi, true);
    return { sword: g, slash };
  }

  // Heroic diagonal stance matching Tanner's Sky-Knight reference
  const followDrop = pose.swordMode === 'follow' ? 3 : 0;
  g.line(28 + lx, 44 + by, 31 + lx, 41 + by, C.leathLt);
  g.line(28 + lx, 45 + by, 31 + lx, 42 + by, C.leathDk);
  g.px(32 + lx, 40 + by, C.goldLt);

  const tipX = 4 + lx;
  const tipY = 62 + by + followDrop;
  const bladePts: [number, number][] = [
    [23 + lx, 45 + by],
    [25 + lx, 48 + by],
    [9 + lx, 61 + by + followDrop],
    [tipX, tipY],
    [7 + lx, 57 + by + followDrop],
  ];
  g.fillPoly(bladePts, C.bladeLt);
  g.line(22 + lx, 46 + by, tipX + 2, tipY - 2, C.bladeHi);
  g.line(22 + lx, 47 + by, tipX + 3, tipY - 2, C.bladeHi);
  g.line(24 + lx, 49 + by, tipX + 4, tipY, C.bladeDk);
  g.line(23 + lx, 49 + by, tipX + 5, tipY - 1, C.bladeMd);

  // Glowing cyan runes along the blade fuller (emissive!)
  const runes: [number, number][] = [
    [21, 49],
    [18, 51],
    [15, 53],
    [12, 56],
    [9, 58],
  ];
  for (const [rx, ry] of runes) {
    g.px(rx + lx, ry + by + Math.round(followDrop * 0.5), runeCol, true);
    g.px(rx - 1 + lx, ry + 1 + by + Math.round(followDrop * 0.5), runeEdge, true);
  }
  g.px(tipX + 2, tipY - 1, C.runeLt, true);

  // Flared gold crossguard + glowing sky-blue diamond gem
  g.fillPoly(
    [
      [21 + lx, 43 + by],
      [24 + lx, 44 + by],
      [28 + lx, 49 + by],
      [27 + lx, 51 + by],
      [24 + lx, 48 + by],
      [20 + lx, 45 + by],
    ],
    C.goldLt,
  );
  g.line(21 + lx, 43 + by, 24 + lx, 45 + by, C.goldHi);
  g.line(25 + lx, 48 + by, 27 + lx, 50 + by, C.goldDk);
  g.px(24 + lx, 46 + by, C.runeHi, true);
  g.px(25 + lx, 46 + by, C.runeLt, true);
  g.px(24 + lx, 47 + by, C.runeMd, true);

  return { sword: g, slash: null };
}

function renderKnightFrame(pose: KnightPose): { colorTex: THREE.DataTexture; emissiveTex: THREE.DataTexture } {
  const canvas = new PixelCanvas(W, H);

  canvas.stampOutlined(drawCape(pose));
  canvas.stampOutlined(drawPlume(pose));
  if (pose.walk) {
    canvas.stampOutlined(drawWalkLeg(44, 48, pose.walk.legViewerRight, false));
    canvas.stampOutlined(drawWalkLeg(34, 48, pose.walk.legViewerLeft, true));
  } else {
    canvas.stampOutlined(drawLeg(44, 48, pose.legL[0], pose.legL[1], false));
    canvas.stampOutlined(drawLeg(34, 48, pose.legR[0], pose.legR[1], true));
  }
  canvas.stampOutlined(drawTorsoAndTabard(pose));
  canvas.stampOutlined(drawLeftArm(pose));
  canvas.stampOutlined(drawRightArm(pose));
  canvas.stampOutlined(drawWingPauldron('left', pose));
  canvas.stampOutlined(drawWingPauldron('right', pose));
  canvas.stampOutlined(drawHelm(pose));

  const { sword, slash } = drawGreatsword(pose);
  canvas.stampOutlined(sword);
  if (slash) canvas.stampRaw(slash);

  return canvas.toTextures();
}

// ---------------------------------------------------------------------------
// Cached Sprite Frame Atlas
// ---------------------------------------------------------------------------
interface FramePair {
  colorTex: THREE.DataTexture;
  emissiveTex: THREE.DataTexture;
}

interface SkyKnightFrameSet {
  idle: FramePair[];
  walk: FramePair[];
  attack: FramePair[];
}

let cachedFrames: SkyKnightFrameSet | null = null;

function getSkyKnightFrames(): SkyKnightFrameSet {
  if (cachedFrames) return cachedFrames;

  const idlePoses: KnightPose[] = [
    { bobY: 0, leanX: 0, capeWave: 0, plumeWave: 0, legR: [0, 0], legL: [0, 0], armL: [0, 0], swordMode: 'idle', runeBright: false },
    { bobY: -1, leanX: 0, capeWave: 1, plumeWave: -1, legR: [0, 0], legL: [0, 0], armL: [0, -1], swordMode: 'idle', runeBright: true },
    { bobY: -1, leanX: 0, capeWave: 2, plumeWave: 0, legR: [0, 0], legL: [0, 0], armL: [0, -1], swordMode: 'idle', runeBright: true },
    { bobY: 0, leanX: 0, capeWave: 1, plumeWave: 1, legR: [0, 0], legL: [0, 0], armL: [0, 0], swordMode: 'idle', runeBright: false },
  ];

  const walkPoses: KnightPose[] = [
    // Peak: viewer-left leg stepped forward, viewer-right leg trailing on the toe
    {
      bobY: -2, leanX: -3, capeWave: 3, plumeWave: 1, legR: [0, 0], legL: [0, 0], armL: [4, -3], swordMode: 'idle', runeBright: true,
      walk: { legViewerLeft: 'front', legViewerRight: 'back', swordDx: -4, swordDy: 2, capeTrail: 2, plumeTrail: 6 },
    },
    // Passing: trailing leg swings through, lifted
    {
      bobY: -2, leanX: -1, capeWave: 2, plumeWave: 1, legR: [0, 0], legL: [0, 0], armL: [1, 0], swordMode: 'idle', runeBright: false,
      walk: { legViewerLeft: 'passFront', legViewerRight: 'passBack', swordDx: -1, swordDy: 0, capeTrail: 2, plumeTrail: 3 },
    },
    // Peak: viewer-right leg stepped forward, viewer-left leg trailing on the toe
    {
      bobY: -2, leanX: 2, capeWave: 3, plumeWave: 1, legR: [0, 0], legL: [0, 0], armL: [-4, -2], swordMode: 'idle', runeBright: true,
      walk: { legViewerLeft: 'back', legViewerRight: 'front', swordDx: 3, swordDy: -2, capeTrail: 3, plumeTrail: 6 },
    },
    // Passing
    {
      bobY: -2, leanX: 1, capeWave: 2, plumeWave: 0, legR: [0, 0], legL: [0, 0], armL: [-1, 0], swordMode: 'idle', runeBright: false,
      walk: { legViewerLeft: 'passBack', legViewerRight: 'passFront', swordDx: 1, swordDy: -1, capeTrail: 2, plumeTrail: 4 },
    },
  ];

  const attackPoses: KnightPose[] = [
    { bobY: -1, leanX: 1, capeWave: 2, plumeWave: -1, legR: [1, 0], legL: [1, 0], armL: [1, -1], swordMode: 'windup', runeBright: true },
    { bobY: 1, leanX: -2, capeWave: 3, plumeWave: 1, legR: [-2, 0], legL: [2, 0], armL: [2, 0], swordMode: 'cleave', runeBright: true },
    { bobY: 0, leanX: -1, capeWave: 2, plumeWave: 1, legR: [-1, 0], legL: [1, 0], armL: [1, 0], swordMode: 'follow', runeBright: false },
  ];

  cachedFrames = {
    idle: idlePoses.map(renderKnightFrame),
    walk: walkPoses.map(renderKnightFrame),
    attack: attackPoses.map(renderKnightFrame),
  };
  return cachedFrames;
}

// ---------------------------------------------------------------------------
// HD-2D Sky-Knight Three.js Rig Factory
// ---------------------------------------------------------------------------
const _objPos = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _rotMat = new THREE.Matrix4();

export function createSkyKnightHD2DModel(): HeroModelHandle {
  const frames = getSkyKnightFrames();

  const group = new THREE.Group();
  group.name = 'hero_sky_knight';
  group.userData.facing = '+Z';
  group.userData.classId = 'sky_knight';
  group.userData.renderStyle = 'hd2d_sprite';

  const contactShadow = createContactShadow(0.62);
  contactShadow.position.y = 0.012;
  group.add(contactShadow);

  const spritePivot = new THREE.Group();
  spritePivot.name = 'sprite_pivot';
  group.add(spritePivot);

  const spriteGeo = new THREE.PlaneGeometry(QUAD_W, QUAD_H);
  const spriteMat = new THREE.MeshLambertMaterial({
    map: frames.idle[0].colorTex,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    transparent: false,
  });

  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: frames.idle[0].colorTex,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });

  const spriteMesh = new THREE.Mesh(spriteGeo, spriteMat);
  spriteMesh.name = 'sky_knight_sprite';
  spriteMesh.position.set(0, QUAD_H / 2, 0);
  spriteMesh.castShadow = true;
  // Disable self-shadowing on the flat HD-2D billboard quad so directional sun
  // always lights the pixel art cleanly while still casting a crisp knight shadow!
  spriteMesh.receiveShadow = false;
  spriteMesh.customDepthMaterial = depthMat;
  spritePivot.add(spriteMesh);

  const emissiveGeo = new THREE.PlaneGeometry(QUAD_W, QUAD_H);
  const emissiveMat = new THREE.MeshBasicMaterial({
    map: frames.idle[0].emissiveTex,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    transparent: false,
    color: 0xffffff,
  });
  const emissiveMesh = new THREE.Mesh(emissiveGeo, emissiveMat);
  emissiveMesh.name = 'sky_knight_runes_emissive';
  emissiveMesh.position.set(0, QUAD_H / 2, 0.015);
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

  spriteMesh.onBeforeRender = (_renderer, _scene, camera) => {
    orientToCamera(camera, spriteMesh);
  };

  emissiveMesh.onBeforeRender = (_renderer, _scene, camera) => {
    orientToCamera(camera, emissiveMesh);
  };

  let currentFrame: FramePair = frames.idle[0];
  let flash = 0;
  let lastTime: number | null = null;
  let attackPhase = 0;

  const setFrame = (frame: FramePair): void => {
    if (frame === currentFrame) return;
    currentFrame = frame;
    spriteMat.map = frame.colorTex;
    depthMat.map = frame.colorTex;
    emissiveMat.map = frame.emissiveTex;
  };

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

  const decayFlash = (dt: number): void => {
    if (flash > 0) {
      flash = Math.max(0, flash - dt / FLASH_DURATION);
      applyFlash();
    }
  };

  const animate = (timeSec: number, isMoving: boolean, isAttacking: boolean): void => {
    let dt = lastTime === null ? 0 : timeSec - lastTime;
    lastTime = timeSec;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.25) dt = 0.25;
    decayFlash(dt);

    if (isAttacking) {
      attackPhase += dt;
      const cycle = (attackPhase % 0.36) / 0.36;
      const idx = cycle < 0.28 ? 0 : cycle < 0.66 ? 1 : 2;
      setFrame(frames.attack[idx]);
    } else {
      attackPhase = 0;
      if (isMoving) {
        const idx = Math.floor(Math.abs(timeSec) * 8) % frames.walk.length;
        setFrame(frames.walk[idx]);
      } else {
        const idx = Math.floor(Math.abs(timeSec) * 3.2) % frames.idle.length;
        setFrame(frames.idle[idx]);
      }
    }

    const pulse = 0.88 + Math.sin(timeSec * 4.5) * 0.12;
    emissiveMat.color.setRGB(pulse, pulse, pulse);
  };

  return {
    group,
    animate,
    flashHit: () => {
      flash = 1;
      applyFlash();
    },
    updateFlash: (dt: number) => decayFlash(Math.max(0, dt)),
    dispose: () => {
      spriteGeo.dispose();
      emissiveGeo.dispose();
      spriteMat.dispose();
      depthMat.dispose();
      emissiveMat.dispose();
    },
  };
}
