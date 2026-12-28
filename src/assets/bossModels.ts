import * as THREE from 'three';
import {
  INK,
  PixelCanvas,
  createClock,
  createHD2DSpriteRig,
  type SpriteFrame,
} from './hd2dSpriteBase';
import { applyPixelTextureSettings } from './palettes';
import { loadImageSilently } from './vfxModels';

/**
 * Milestone 2 Tide Boss: The Sunstone Colossus (HD-2D sprite rig).
 *
 * Procedural 96x96 HD-2D frames (crisp NearestFilter, 1px #1e1926 ink outline,
 * sun-gold & granite body, glowing solar chest core, twin destructible amber
 * crystal weakpoints on the left shoulder and chest, Phase 2 solar overdrive
 * aura) drawn headlessly. In the browser the rig silently upgrades to
 * /sprites/sunstone_colossus.png (or the optional animation sheet
 * /sprites/sunstone_colossus_anim.png) when present; 404 / Node keeps the
 * procedural fallback.
 *
 * Weakpoints: ARCHITECTURE.md §5 places them on the LEFT SHOULDER and CHEST.
 * setWeakpoints(leftAlive, rightAlive) maps left -> left shoulder,
 * right -> chest crystal.
 */

export type BossKind = 'sunstone_colossus';
export const BOSS_KINDS = ['sunstone_colossus'] as const;

export type BossAnimState =
  | 'idle'
  | 'walk'
  | 'slam_telegraph'
  | 'slam'
  | 'beam_telegraph'
  | 'beam'
  | 'staggered'
  | 'telegraph'
  | 'attack';

export const BOSS_ANIM_STATES: readonly BossAnimState[] = [
  'idle',
  'walk',
  'slam_telegraph',
  'slam',
  'beam_telegraph',
  'beam',
  'staggered',
];

export interface BossAnimateOptions {
  phase?: 1 | 2;
  telegraphProgress?: number;
  beamAngleRad?: number;
}

export interface BossModelHandle {
  group: THREE.Group;
  animate(timeSec: number, state?: BossAnimState, options?: BossAnimateOptions): void;
  setPhase(phase: 1 | 2): void;
  setWeakpoints(leftAlive: boolean, rightAlive: boolean): void;
  flashHit(): void;
  updateFlash?(dt: number): void;
  dispose?(): void;
}

export interface BossModelOptions {
  spriteUrl?: string;
  animSpriteUrl?: string;
}

export const BOSS_SPRITE_PATHS = {
  sunstone_colossus: '/sprites/sunstone_colossus.png',
  sunstone_colossus_anim: '/sprites/sunstone_colossus_anim.png',
} as const;

const BW = 96;
const BH = 96;
/** 96 px * 0.04 = 3.84 world units tall quad (boss reads ~3.7u tall). */
const BOSS_PIXEL_WORLD = 0.04;

// Palette
const C = {
  goldHi: 0xf6d27a,
  gold: 0xd9a24a,
  goldMid: 0xb9803a,
  goldDark: 0x8a5a28,
  goldDeep: 0x5e3c1c,
  granHi: 0xb8ad9a,
  gran: 0x8f8574,
  granDark: 0x655d52,
  moss: 0x5f9a3c,
  mossDark: 0x3f6f2a,
  mossLight: 0x86c454,
  coreHi: 0xfffbe0,
  core: 0xffd24a,
  coreMid: 0xff9a22,
  coreDeep: 0xe0641a,
  amberHi: 0xfff0a8,
  amber: 0xffb830,
  amberDeep: 0xd8781a,
  eye: 0xfff4a0,
  aura: 0xffb43a,
  auraHot: 0xffe08a,
  auraDeep: 0xff6a1e,
  crack: 0x3a2a22,
  shard: 0x7a6a58,
};

type Leg = 'stand' | 'front' | 'back' | 'pass';
type Arms = 'down' | 'swing' | 'raised' | 'slam' | 'point' | 'beam' | 'limp';
type CoreState = 'normal' | 'hot' | 'beam';

interface BossPose {
  bob: number;
  lean: number;
  legL: Leg; // viewer's left leg
  legR: Leg;
  armSwing: number;
  arms: Arms;
  core: number; // 0..1 brightness
  coreState: CoreState;
  aura: number; // 0 none, else intensity
  headDrop: number;
  shake: number;
}

const basePose = (): BossPose => ({
  bob: 0,
  lean: 0,
  legL: 'stand',
  legR: 'stand',
  armSwing: 0,
  arms: 'down',
  core: 0.45,
  coreState: 'normal',
  aura: 0,
  headDrop: 0,
  shake: 0,
});

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function drawLeg(g: PixelCanvas, hipX: number, role: Leg, viewerLeft: boolean, bob: number): void {
  const top = 66 + bob;
  const dir = viewerLeft ? -1 : 1;
  let footShift = 0;
  let lift = 0;
  if (role === 'front') {
    footShift = dir * 5;
    lift = 2;
  } else if (role === 'back') {
    footShift = -dir * 5;
  } else if (role === 'pass') {
    lift = 1;
  }
  const x0 = hipX - 7;
  // thigh
  g.rect(x0 + footShift * 0.4, top, 14, 10, C.goldMid);
  g.rect(x0 + footShift * 0.4, top, 3, 10, C.gold);
  // knee
  const kneeY = top + 10 - lift;
  g.rect(x0 + footShift * 0.7 - 1, kneeY, 16, 6, C.gold);
  g.rect(x0 + footShift * 0.7 - 1, kneeY, 16, 1, C.goldHi);
  g.rect(x0 + footShift * 0.7 + 4, kneeY + 2, 6, 3, C.goldDark);
  // shin
  const shinY = kneeY + 6;
  g.rect(x0 + footShift + 1, shinY, 12, 8, C.goldMid);
  g.rect(x0 + footShift + 1, shinY, 3, 8, C.gold);
  // foot
  const footY = 88 - lift;
  const fx = x0 + footShift - 2 + (viewerLeft ? -1 : 0);
  g.rect(fx, footY, 18, 6, C.goldDark);
  g.rect(fx, footY, 18, 2, C.gold);
  g.hline(fx, fx + 17, footY + 5, C.goldDeep);
  // toes
  for (let i = 0; i < 3; i++) g.vline(fx + 4 + i * 5, footY + 3, footY + 5, C.goldDeep);
  if (role === 'back') {
    // heel lifted: trim bottom corner
    g.rect(fx + (viewerLeft ? 12 : 0), footY + 4, 6, 2, C.goldDeep);
  }
}

function drawArm(g: PixelCanvas, side: -1 | 1, p: BossPose): void {
  const sx = side < 0 ? 1 : -1; // outward direction? side -1 = viewer left
  const shoulderX = side < 0 ? 22 : 74;
  let swing = p.arms === 'swing' ? p.armSwing * (side < 0 ? 1 : -1) : 0;
  const out = side < 0 ? -1 : 1;
  void sx;

  if (p.arms === 'raised') {
    // upper arm out, forearm up with fist overhead
    g.fillPoly(
      [
        [shoulderX - 5, 30 + p.bob],
        [shoulderX + 6, 28 + p.bob],
        [shoulderX + out * 8 + 5, 16 + p.bob],
        [shoulderX + out * 8 - 5, 14 + p.bob],
      ],
      C.goldMid,
    );
    const fx = shoulderX + out * 9;
    g.rect(fx - 5, 4 + p.bob, 10, 13, C.gold);
    g.rect(fx - 6, 2 + p.bob, 12, 8, C.goldMid);
    g.rect(fx - 6, 2 + p.bob, 12, 2, C.goldHi);
    g.hline(fx - 3, fx + 3, 6 + p.bob, C.goldDark);
    return;
  }
  if (p.arms === 'slam') {
    // arms driven down in front, fists near the ground
    g.fillPoly(
      [
        [shoulderX - 5, 32 + p.bob],
        [shoulderX + 5, 32 + p.bob],
        [shoulderX - out * 6 + 5, 66 + p.bob],
        [shoulderX - out * 6 - 5, 66 + p.bob],
      ],
      C.goldMid,
    );
    const fx = shoulderX - out * 7;
    g.rect(fx - 6, 64 + p.bob, 13, 12, C.goldMid);
    g.rect(fx - 6, 64 + p.bob, 13, 2, C.gold);
    g.hline(fx - 3, fx + 4, 71 + p.bob, C.goldDark);
    return;
  }
  if ((p.arms === 'point' || p.arms === 'beam') && side > 0) {
    // viewer's right arm thrust forward/out, palm glowing
    const ext = p.arms === 'beam' ? 4 : 0;
    g.rect(shoulderX - 2, 36 + p.bob, 16 + ext, 9, C.goldMid);
    g.rect(shoulderX - 2, 36 + p.bob, 16 + ext, 2, C.gold);
    const hx = shoulderX + 13 + ext;
    g.rect(hx, 33 + p.bob, 9, 13, C.gold);
    g.rect(hx + 6, 35 + p.bob, 3, 9, p.arms === 'beam' ? C.coreHi : C.core, true);
    return;
  }

  // hanging arm
  const ax = shoulderX - 6 + swing * 0.3;
  const limp = p.arms === 'limp' ? 3 : 0;
  g.rect(ax, 31 + p.bob, 12, 14, C.goldMid);
  g.rect(ax + (side < 0 ? 0 : 9), 31 + p.bob, 3, 14, side < 0 ? C.gold : C.goldDark);
  // bracer
  g.rect(ax - 1 + swing * 0.5, 45 + p.bob + limp, 14, 6, C.gran);
  g.rect(ax - 1 + swing * 0.5, 45 + p.bob + limp, 14, 1, C.granHi);
  // fist
  const fx = ax - 1 + swing;
  g.rect(fx, 51 + p.bob + limp, 14, 13, C.gold);
  g.rect(fx, 51 + p.bob + limp, 3, 13, C.goldHi);
  g.rect(fx + 11, 51 + p.bob + limp, 3, 13, C.goldDark);
  g.hline(fx + 3, fx + 11, 58 + p.bob + limp, C.goldDark);
  g.vline(fx + 7, 53 + p.bob + limp, 57 + p.bob + limp, C.goldDark);
}

function drawBody(g: PixelCanvas, p: BossPose): void {
  const b = p.bob;
  const lean = p.lean;
  // hips / moss skirt
  g.fillPoly(
    [
      [30, 56 + b],
      [66, 56 + b],
      [70, 70 + b],
      [26, 70 + b],
    ],
    C.moss,
  );
  g.fillPoly(
    [
      [30, 56 + b],
      [66, 56 + b],
      [66, 60 + b],
      [30, 60 + b],
    ],
    C.mossDark,
  );
  for (let x = 28; x <= 68; x += 5) {
    g.line(x, 62 + b, x - 1, 69 + b, C.mossDark);
    g.px(x + 1, 64 + b, C.mossLight);
  }
  // belt slab
  g.rect(29, 55 + b, 38, 4, C.goldDeep);
  g.rect(45, 54 + b, 7, 6, C.amber, true);

  // torso (broad, tapering to waist)
  g.fillPoly(
    [
      [26 + lean, 26 + b],
      [70 + lean, 26 + b],
      [66, 56 + b],
      [30, 56 + b],
    ],
    C.gold,
  );
  // left light / right shade
  g.fillPoly(
    [
      [26 + lean, 26 + b],
      [36 + lean, 26 + b],
      [38, 56 + b],
      [30, 56 + b],
    ],
    C.goldHi,
  );
  g.fillPoly(
    [
      [62 + lean, 26 + b],
      [70 + lean, 26 + b],
      [66, 56 + b],
      [59, 56 + b],
    ],
    C.goldMid,
  );
  // pectoral slabs
  g.rect(31 + lean, 29 + b, 14, 8, C.goldHi);
  g.rect(51 + lean, 29 + b, 14, 8, C.goldMid);
  g.hline(31 + lean, 44 + lean, 37 + b, C.goldDark);
  g.hline(51 + lean, 64 + lean, 37 + b, C.goldDark);
  // abs plates
  g.hline(36, 60, 47 + b, C.goldDark);
  g.hline(37, 59, 52 + b, C.goldDark);
  g.vline(48, 45 + b, 55 + b, C.goldDark);
  // granite cracks
  g.line(33 + lean, 40 + b, 36, 44 + b, C.goldDeep);
  g.line(62 + lean, 41 + b, 60, 46 + b, C.goldDeep);
  // moss patches
  g.rect(28 + lean, 42 + b, 3, 5, C.moss);
  g.rect(66 + lean, 48 + b, 3, 4, C.mossDark);

  // solar chest core
  const cx = 48 + lean * 0.5;
  const cy = 38 + b;
  const hot = p.core;
  g.ellipse(cx, cy, 8, 8, C.goldDeep);
  g.ellipse(cx, cy, 6.5, 6.5, hot > 0.6 ? C.coreMid : C.coreDeep, true);
  g.ellipse(cx, cy, 4.5, 4.5, C.core, true);
  g.ellipse(cx, cy, 2.2 + hot * 1.2, 2.2 + hot * 1.2, C.coreHi, true);
  // rune ticks around core
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    g.px(cx + Math.cos(a) * 9.5, cy + Math.sin(a) * 9.5, hot > 0.5 ? C.core : C.goldDark, hot > 0.5);
  }
  if (p.coreState === 'beam') {
    g.hline(cx - 12, cx + 12, cy, C.coreHi, true);
    g.vline(cx, cy - 11, cy + 11, C.coreHi, true);
  }

  // neck
  g.rect(42 + lean, 21 + b + p.headDrop, 12, 6, C.goldDark);

  // head (blocky sun-idol face)
  const hy = b + p.headDrop;
  const hx = lean;
  g.rect(35 + hx, 6 + hy, 26, 17, C.gold);
  g.rect(35 + hx, 6 + hy, 4, 17, C.goldHi);
  g.rect(57 + hx, 6 + hy, 4, 17, C.goldMid);
  g.rect(35 + hx, 6 + hy, 26, 2, C.goldHi);
  // brow
  g.rect(37 + hx, 11 + hy, 22, 3, C.goldDark);
  // eyes
  g.rect(39 + hx, 14 + hy, 6, 3, C.eye, true);
  g.rect(51 + hx, 14 + hy, 6, 3, C.eye, true);
  // nose + mouth slit
  g.rect(47 + hx, 15 + hy, 2, 4, C.goldMid);
  g.hline(42 + hx, 54 + hx, 20 + hy, C.goldDeep);
  // sun crown ridges
  for (let i = 0; i < 5; i++) {
    const x = 36 + i * 6 + hx;
    const hgt = i === 2 ? 5 : i % 2 === 0 ? 3 : 4;
    g.rect(x, 6 - hgt + hy, 4, hgt, i === 2 ? C.amber : C.goldMid, i === 2 && p.core > 0.7);
  }
}

function crystalSpike(g: PixelCanvas, bx: number, by: number, tx: number, ty: number, w: number): void {
  const dx = tx - bx;
  const dy = ty - by;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * w;
  const ny = (dx / len) * w;
  g.fillPoly(
    [
      [bx + nx, by + ny],
      [tx, ty],
      [bx - nx, by - ny],
      [bx - nx * 0.4 + dx * 0.3, by - ny * 0.4 + dy * 0.3],
    ],
    C.amber,
    true,
  );
  g.line(bx, by, tx, ty, C.amberHi, true);
  g.line(bx - nx * 0.6, by - ny * 0.6, tx, ty, C.amberDeep, true);
}

function drawShoulders(g: PixelCanvas, p: BossPose, leftCrystal: boolean, chestCrystal: boolean): void {
  const b = p.bob;
  const lean = p.lean;
  // viewer-left shoulder = boss left shoulder
  for (const side of [-1, 1] as const) {
    const cx = side < 0 ? 21 + lean : 75 + lean;
    g.ellipse(cx, 27 + b, 12, 9, side < 0 ? C.gold : C.goldMid);
    g.ellipse(cx - 2, 24 + b, 8, 5, side < 0 ? C.goldHi : C.gold);
    g.rect(cx - 9, 31 + b, 18, 2, C.goldDark);
    // granite band
    g.rect(cx - 10, 28 + b, 3, 5, C.gran);
    g.rect(cx + 7, 28 + b, 3, 5, C.granDark);
  }
  if (leftCrystal) {
    crystalSpike(g, 20 + lean, 24 + b, 12 + lean, 8 + b, 4);
    crystalSpike(g, 24 + lean, 22 + b, 26 + lean, 9 + b, 3);
  } else if (p.aura >= 0) {
    // shattered socket
    g.ellipse(21 + lean, 22 + b, 4, 2.5, C.crack);
    g.px(18 + lean, 20 + b, C.shard);
  }
  if (chestCrystal) {
    crystalSpike(g, 60 + lean, 50 + b, 67 + lean, 42 + b, 3);
    crystalSpike(g, 57 + lean, 51 + b, 56 + lean, 44 + b, 2.2);
  }
}

function drawAura(g: PixelCanvas, p: BossPose): void {
  if (p.aura <= 0) return;
  const cx = 48;
  const cy = 50;
  const flick = p.aura;
  // radiating flame tongues behind the silhouette (outline stamping keeps them outside)
  const tongues = 22;
  for (let k = 0; k < tongues; k++) {
    const a = (k / tongues) * Math.PI * 2;
    const up = -Math.sin(a); // screen up is negative y
    const base = 30 + (k % 3) * 2;
    const len = base + 8 + up * 8 + ((k * 7) % 5) * flick;
    const wob = Math.sin(k * 2.3 + flick * 6) * 2;
    const x0 = cx + Math.cos(a) * (base - 6);
    const y0 = cy + Math.sin(a) * (base - 6) * 1.15;
    const x1 = cx + Math.cos(a) * len + wob;
    const y1 = cy + Math.sin(a) * len * 1.1 - up * 3;
    g.thickLine(x0, y0, x1, y1, 2.2, k % 2 ? C.aura : C.auraDeep, true);
    g.line(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2, C.auraHot, true);
  }
}

function drawFx(g: PixelCanvas, p: BossPose): void {
  if (p.arms === 'slam') {
    // impact shards at the ground
    for (const [x, y] of [[14, 90], [22, 86], [74, 86], [82, 90], [48, 93]] as const) {
      g.rect(x, y + p.bob * 0, 3, 2, C.goldHi);
      g.px(x + 1, y - 2, C.core, true);
    }
  }
  if (p.arms === 'beam') {
    const hx = 90;
    g.ellipse(hx, 39 + p.bob, 4, 4, C.coreHi, true);
    g.hline(hx - 2, 95, 39 + p.bob, C.core, true);
  }
}

function renderBoss(p: BossPose, leftCrystal: boolean, chestCrystal: boolean): SpriteFrame {
  const c = new PixelCanvas(BW, BH);
  const shakeX = p.shake;
  const layer = new PixelCanvas(BW, BH);
  drawAura(layer, p);
  if (p.aura > 0) c.stampRaw(layer);
  const body = new PixelCanvas(BW, BH);
  drawLeg(body, 39 + shakeX, p.legL, true, p.bob);
  drawLeg(body, 57 + shakeX, p.legR, false, p.bob);
  drawArm(body, -1, p);
  drawArm(body, 1, p);
  drawBody(body, p);
  drawShoulders(body, p, leftCrystal, chestCrystal);
  c.stampOutlined(body, INK);
  const fx = new PixelCanvas(BW, BH);
  drawFx(fx, p);
  c.stampRaw(fx);
  return c.toTextures();
}

// ---------------------------------------------------------------------------
// Frame cache
// ---------------------------------------------------------------------------

interface BossFrames {
  idle: SpriteFrame[][];
  walk: SpriteFrame[][];
  slam_telegraph: SpriteFrame[][];
  slam: SpriteFrame[][];
  beam_telegraph: SpriteFrame[][];
  beam: SpriteFrame[][];
  staggered: SpriteFrame[][];
}

let cache: BossFrames[] | null = null; // index = phase - 1

function variantIndex(left: boolean, chest: boolean): number {
  return (left ? 0 : 2) + (chest ? 0 : 1);
}

function buildPhase(phase: 1 | 2): BossFrames {
  const aura = phase === 2 ? 1 : 0;
  const mk = (o: Partial<BossPose>): BossPose => ({ ...basePose(), aura, core: aura ? 0.7 : 0.45, ...o });
  const variants = (poses: BossPose[]): SpriteFrame[][] =>
    [ [true, true], [true, false], [false, true], [false, false] ].map(([l, ch]) =>
      poses.map((p) => renderBoss(p, phase === 2 && l, phase === 2 && ch)),
    );
  return {
    idle: variants([
      mk({}),
      mk({ bob: -1, core: aura ? 0.85 : 0.55 }),
      mk({ bob: -1, core: aura ? 0.9 : 0.6 }),
      mk({ core: aura ? 0.75 : 0.5 }),
    ]),
    walk: variants([
      mk({ bob: -1, lean: -1, legL: 'front', legR: 'back', armSwing: 3, arms: 'swing' }),
      mk({ legL: 'pass', legR: 'pass', arms: 'swing' }),
      mk({ bob: -1, lean: -1, legL: 'back', legR: 'front', armSwing: -3, arms: 'swing' }),
      mk({ legL: 'pass', legR: 'pass', arms: 'swing' }),
    ]),
    slam_telegraph: variants(
      [0.45, 0.65, 0.85, 1].map((k, i) =>
        mk({ arms: 'raised', core: k, coreState: 'hot', bob: k > 0.7 ? -2 : -1, shake: i === 3 ? 1 : 0 }),
      ),
    ),
    slam: variants([
      mk({ arms: 'slam', core: 1, coreState: 'hot', bob: 2 }),
      mk({ arms: 'slam', core: 0.75, bob: 2 }),
      mk({ arms: 'down', core: 0.6, bob: 1 }),
    ]),
    beam_telegraph: variants(
      [0.5, 0.75, 1].map((k) => mk({ arms: 'point', core: k, coreState: 'beam', lean: 1 })),
    ),
    beam: variants([
      mk({ arms: 'beam', core: 1, coreState: 'beam', lean: 1 }),
      mk({ arms: 'beam', core: 0.85, coreState: 'beam', lean: 1, shake: 1 }),
    ]),
    staggered: variants([
      mk({ arms: 'limp', headDrop: 3, bob: 2, lean: -2, core: 0.2, shake: -1 }),
      mk({ arms: 'limp', headDrop: 3, bob: 2, lean: -2, core: 0.3, shake: 1 }),
    ]),
  };
}

function getFrames(phase: 1 | 2): BossFrames {
  if (!cache) cache = [buildPhase(1), buildPhase(2)];
  return cache[phase - 1];
}

/** Exposed for tests/previews: render the procedural fallback frame set lazily. */
export function getSunstoneColossusFallbackFrames(): { width: number; height: number } {
  getFrames(1);
  return { width: BW, height: BH };
}

// ---------------------------------------------------------------------------
// Telegraph helpers for Kel
// ---------------------------------------------------------------------------

export interface BossSlamTelegraphHandle {
  group: THREE.Group;
  /** progress 0..1 grows the ring from startRadius to radius. */
  update(progress: number, timeSec?: number): void;
  setRadius(radius: number): void;
  dispose(): void;
}

/** Expanding amber ring telegraph (Ground Slam: 1.5 -> 7.0 over 1300 ms). */
export function createBossSlamTelegraph(radius = 7, startRadius = 1.5): BossSlamTelegraphHandle {
  const group = new THREE.Group();
  group.name = 'boss_slam_telegraph';
  const SEG = 48;
  const outerGeo = new THREE.RingGeometry(0.9, 1.0, SEG);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xffb02e,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const outer = new THREE.Mesh(outerGeo, outerMat);
  outer.name = 'slam_ring_edge';
  outer.position.y = 0.05;
  group.add(outer);

  const fillGeo = new THREE.CircleGeometry(1, SEG);
  fillGeo.rotateX(-Math.PI / 2);
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0xff8a2a,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const fill = new THREE.Mesh(fillGeo, fillMat);
  fill.name = 'slam_ring_fill';
  fill.position.y = 0.04;
  group.add(fill);

  let maxR = radius;
  return {
    group,
    update: (progress, timeSec = 0) => {
      const p = Math.max(0, Math.min(1, progress));
      const r = Math.max(0.2, startRadius + (maxR - startRadius) * p);
      outer.scale.set(r, 1, r);
      fill.scale.set(r, 1, r);
      fillMat.opacity = 0.16 + p * 0.22 + Math.sin(timeSec * 16) * 0.04 * p;
      outerMat.color.setHex(p > 0.85 ? 0xfff0a8 : 0xffb02e);
    },
    setRadius: (r) => {
      maxR = r;
    },
    dispose: () => {
      outerGeo.dispose();
      fillGeo.dispose();
      outerMat.dispose();
      fillMat.dispose();
    },
  };
}

export interface BossBeamMeshHandle {
  group: THREE.Group;
  /** Show telegraph (thin sweep line) vs live beam. */
  setTelegraph(isTelegraph: boolean): void;
  /** Rotate the beam around +Y (world angle, radians). */
  setAngle(angleRad: number): void;
  update(timeSec: number): void;
  dispose(): void;
}

/** Rotating solar beam: extends along local +X from the origin, length x width. */
export function createBossBeamMesh(length = 22, width = 1.6): BossBeamMeshHandle {
  const group = new THREE.Group();
  group.name = 'boss_solar_beam';
  const geo = new THREE.PlaneGeometry(length, width);
  geo.rotateX(-Math.PI / 2);
  geo.translate(length / 2, 0, 0);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffc23a,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(geo, mat);
  beam.name = 'solar_beam_body';
  beam.position.y = 0.06;
  group.add(beam);

  const coreGeo = new THREE.PlaneGeometry(length, width * 0.35);
  coreGeo.rotateX(-Math.PI / 2);
  coreGeo.translate(length / 2, 0, 0);
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xfffbe0,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.name = 'solar_beam_core';
  core.position.y = 0.07;
  group.add(core);

  let telegraph = false;
  return {
    group,
    setTelegraph: (v) => {
      telegraph = v;
      core.visible = !v;
      mat.opacity = v ? 0.45 : 0.85;
      beam.scale.z = v ? 0.25 : 1;
    },
    setAngle: (a) => {
      group.rotation.y = -a;
    },
    update: (t) => {
      if (!telegraph) {
        const k = 0.9 + Math.sin(t * 24) * 0.1;
        coreMat.opacity = k;
      } else {
        mat.opacity = 0.35 + (Math.sin(t * 12) * 0.5 + 0.5) * 0.25;
      }
    },
    dispose: () => {
      geo.dispose();
      coreGeo.dispose();
      mat.dispose();
      coreMat.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// External sprite upgrade
// ---------------------------------------------------------------------------

interface LoadedSheet {
  texture: THREE.Texture;
  frames: number;
  vertical: boolean;
}

function textureFromImage(img: HTMLImageElement): LoadedSheet {
  const tex = new THREE.Texture(img);
  applyPixelTextureSettings(tex);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  let frames = 1;
  let vertical = false;
  if (h > 0 && w > h && w % h === 0) frames = w / h;
  else if (w > 0 && h > w * 1.5 && h % w === 0) {
    frames = h / w;
    vertical = true;
  }
  return { texture: tex, frames, vertical };
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

function normalizeState(s: BossAnimState | undefined): Exclude<BossAnimState, 'telegraph' | 'attack'> {
  switch (s) {
    case 'telegraph':
      return 'slam_telegraph';
    case 'attack':
      return 'slam';
    case 'walk':
    case 'slam_telegraph':
    case 'slam':
    case 'beam_telegraph':
    case 'beam':
    case 'staggered':
      return s;
    default:
      return 'idle';
  }
}

export function createBossModel(kind: BossKind = 'sunstone_colossus', options: BossModelOptions = {}): BossModelHandle {
  if (kind !== 'sunstone_colossus') throw new Error('Unknown boss kind: ' + String(kind));

  const frames1 = getFrames(1);
  const rig = createHD2DSpriteRig(
    {
      name: 'boss_sunstone_colossus',
      width: BW,
      height: BH,
      pixelWorld: BOSS_PIXEL_WORLD,
      shadowRadius: 1.7,
      userData: { bossKind: 'sunstone_colossus', phase: 1 },
    },
    frames1.idle[0][0],
  );
  const group = rig.group;
  const sprite = group.getObjectByName('boss_sunstone_colossus_sprite') as THREE.Mesh;
  const emissive = group.getObjectByName('boss_sunstone_colossus_emissive') as THREE.Mesh;
  const spriteMat = sprite.material as THREE.MeshLambertMaterial;
  const depthMat = sprite.customDepthMaterial as THREE.MeshDepthMaterial;

  // Weakpoint overlay markers (used when an external sprite replaces the
  // procedural frames, which otherwise bake the crystals in).
  const markerTex = (() => {
    const c = new PixelCanvas(16, 16);
    crystalSpike(c, 7, 14, 5, 2, 3.2);
    crystalSpike(c, 10, 14, 12, 5, 2.2);
    const o = new PixelCanvas(16, 16);
    o.stampOutlined(c, INK);
    return o.toTextures();
  })();
  const markerGeo = new THREE.PlaneGeometry(16 * BOSS_PIXEL_WORLD, 16 * BOSS_PIXEL_WORLD);
  const markerMat = new THREE.MeshBasicMaterial({
    map: markerTex.colorTex,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });
  const pivot = group.getObjectByName('sprite_pivot')!;
  const mkMarker = (name: string, x: number, y: number): THREE.Mesh => {
    const m = new THREE.Mesh(markerGeo, markerMat);
    m.name = name;
    m.position.set(x, y, 0.03);
    m.visible = false;
    pivot.add(m);
    return m;
  };
  // Quad spans y in [0, 3.84]; pixel rows measured from top.
  const pxToLocal = (px: number, py: number): [number, number] => [
    (px - BW / 2) * BOSS_PIXEL_WORLD,
    (BH - py) * BOSS_PIXEL_WORLD,
  ];
  const [lx, ly] = pxToLocal(20, 18);
  const [rx, ry] = pxToLocal(62, 46);
  const leftMarker = mkMarker('weakpoint_left_shoulder', lx, ly);
  const chestMarker = mkMarker('weakpoint_chest', rx, ry);

  // Warm backlit SSS rim-glow halos behind the Phase 2 crystal weakpoints (2 tris each)
  const rimTex = (() => {
    const N = 16;
    const data = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = (x + 0.5 - N / 2) / (N / 2);
        const dy = (y + 0.5 - N / 2) / (N / 2);
        const r = Math.hypot(dx, dy);
        const a = r < 0.35 ? 0.95 : r < 0.65 ? 0.55 : r < 0.95 ? 0.22 : 0;
        const o = (y * N + x) * 4;
        data[o] = 255;
        data[o + 1] = r < 0.45 ? 236 : 178;
        data[o + 2] = r < 0.45 ? 168 : 58;
        data[o + 3] = Math.round(a * 255);
      }
    }
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    applyPixelTextureSettings(t);
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  })();
  const rimGeo = new THREE.PlaneGeometry(22 * BOSS_PIXEL_WORLD, 22 * BOSS_PIXEL_WORLD);
  const rimMat = new THREE.MeshBasicMaterial({
    map: rimTex,
    color: 0xffc852,
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mkRim = (name: string, x: number, y: number): THREE.Mesh => {
    const m = new THREE.Mesh(rimGeo, rimMat);
    m.name = name;
    m.position.set(x, y, 0.025);
    m.visible = false;
    pivot.add(m);
    return m;
  };
  const leftRim = mkRim('weakpoint_left_sss_rim', lx, ly);
  const chestRim = mkRim('weakpoint_chest_sss_rim', rx, ry);

  // Phase 2 aura ring on the ground (cheap, readable from the gameplay camera)
  const auraGeo = new THREE.RingGeometry(1.5, 2.1, 32);
  auraGeo.rotateX(-Math.PI / 2);
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0xffa030,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const auraRing = new THREE.Mesh(auraGeo, auraMat);
  auraRing.name = 'phase2_solar_aura';
  auraRing.position.y = 0.035;
  auraRing.visible = false;
  group.add(auraRing);

  let phase: 1 | 2 = 1;
  let leftAlive = true;
  let chestAlive = true;
  let external: LoadedSheet | null = null;
  let disposed = false;

  const clock = createClock();
  let stateTime = 0;
  let lastState: string | null = null;

  const applyExternalFrame = (idx: number): void => {
    if (!external) return;
    const n = external.frames;
    const i = ((idx % n) + n) % n;
    if (n <= 1) return;
    if (external.vertical) {
      external.texture.repeat.set(1, 1 / n);
      external.texture.offset.set(0, 1 - (i + 1) / n);
    } else {
      external.texture.repeat.set(1 / n, 1);
      external.texture.offset.set(i / n, 0);
    }
  };

  const syncExternal = (): void => {
    const useMarkers = external !== null && phase === 2;
    leftMarker.visible = useMarkers && leftAlive;
    chestMarker.visible = useMarkers && chestAlive;
    leftRim.visible = phase === 2 && leftAlive;
    chestRim.visible = phase === 2 && chestAlive;
  };

  const tryUpgrade = (): void => {
    const animUrl = options.animSpriteUrl ?? BOSS_SPRITE_PATHS.sunstone_colossus_anim;
    const staticUrl = options.spriteUrl ?? BOSS_SPRITE_PATHS.sunstone_colossus;
    void loadImageSilently(animUrl)
      .then((anim) => (anim ? anim : loadImageSilently(staticUrl)))
      .then((img) => {
        if (!img || disposed) return;
        external = textureFromImage(img);
        spriteMat.map = external.texture;
        depthMat.map = external.texture;
        spriteMat.needsUpdate = true;
        emissive.visible = false; // procedural glow mask no longer matches
        group.userData.spriteSource = 'external';
        syncExternal();
      })
      .catch(() => undefined);
  };
  group.userData.spriteSource = 'procedural';
  tryUpgrade();

  const animate = (timeSec: number, state?: BossAnimState, opts?: BossAnimateOptions): void => {
    const dt = clock(timeSec);
    rig.decayFlash(dt);
    if (opts?.phase && opts.phase !== phase) setPhase(opts.phase);
    const st = normalizeState(state);
    if (st !== lastState) {
      stateTime = 0;
      lastState = st;
    } else {
      stateTime += dt;
    }
    const prog = Math.max(0, Math.min(1, opts?.telegraphProgress ?? stateTime / 1.2));
    const frames = getFrames(phase);
    const vi = phase === 2 ? variantIndex(leftAlive, chestAlive) : 0;
    let list: SpriteFrame[];
    let idx: number;
    switch (st) {
      case 'walk':
        list = frames.walk[vi];
        idx = Math.floor(Math.abs(timeSec) * 4.5) % list.length;
        break;
      case 'slam_telegraph':
        list = frames.slam_telegraph[vi];
        idx = Math.min(list.length - 1, Math.floor(prog * list.length));
        break;
      case 'slam':
        list = frames.slam[vi];
        idx = stateTime < 0.16 ? 0 : stateTime < 0.5 ? 1 : Math.min(2, list.length - 1);
        break;
      case 'beam_telegraph':
        list = frames.beam_telegraph[vi];
        idx = Math.min(list.length - 1, Math.floor(prog * list.length));
        break;
      case 'beam':
        list = frames.beam[vi];
        idx = Math.floor(stateTime * 8) % list.length;
        break;
      case 'staggered':
        list = frames.staggered[vi];
        idx = Math.floor(stateTime * 6) % list.length;
        break;
      default:
        list = frames.idle[vi];
        idx = Math.floor(Math.abs(timeSec) * 2) % list.length;
    }
    if (external) {
      applyExternalFrame(external.frames > 1 ? Math.floor(Math.abs(timeSec) * 8) : 0);
    } else {
      rig.setFrame(list[idx]);
    }

    let glow = 0.88 + Math.sin(timeSec * 2.4) * 0.12;
    if (phase === 2) glow += 0.25 + Math.sin(timeSec * 7) * 0.1;
    if (st === 'slam_telegraph' || st === 'beam_telegraph') glow = 0.9 + prog * 0.7;
    if (st === 'slam' || st === 'beam') glow = 1.4;
    if (st === 'staggered') glow = 0.5;
    rig.setGlow(glow);

    auraRing.visible = phase === 2;
    if (phase === 2) {
      const k = 1 + Math.sin(timeSec * 3.2) * 0.06;
      auraRing.scale.set(k, 1, k);
      auraRing.rotation.y = timeSec * 0.6;
      auraMat.opacity = st === 'staggered' ? 0.25 : 0.45 + Math.sin(timeSec * 5) * 0.12;
      const rimPulse = 0.94 + Math.sin(timeSec * 5.2) * 0.1;
      rimMat.opacity = st === 'staggered' ? 0.35 : 0.58 + Math.sin(timeSec * 6.4) * 0.18;
      leftRim.scale.setScalar(rimPulse);
      chestRim.scale.setScalar(rimPulse);
    }
    if (opts?.beamAngleRad !== undefined && st === 'beam') {
      group.userData.beamAngleRad = opts.beamAngleRad;
    }
    group.userData.bossState = st;
  };

  const setPhase = (p: 1 | 2): void => {
    phase = p === 2 ? 2 : 1;
    group.userData.phase = phase;
    auraRing.visible = phase === 2;
    syncExternal();
  };

  const setWeakpoints = (left: boolean, right: boolean): void => {
    leftAlive = !!left;
    chestAlive = !!right;
    group.userData.weakpoints = { leftShoulder: leftAlive, chest: chestAlive };
    syncExternal();
  };

  return {
    group,
    animate,
    setPhase,
    setWeakpoints,
    flashHit: () => rig.flashHit(),
    updateFlash: (dt: number) => rig.decayFlash(Math.max(0, dt)),
    dispose: () => {
      disposed = true;
      rig.dispose();
      markerGeo.dispose();
      markerMat.dispose();
      markerTex.colorTex.dispose();
      markerTex.emissiveTex.dispose();
      rimGeo.dispose();
      rimMat.dispose();
      rimTex.dispose();
      auraGeo.dispose();
      auraMat.dispose();
      external?.texture.dispose();
    },
  };
}
