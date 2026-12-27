import * as THREE from 'three';
import type { HeroModelHandle } from './heroModels';
import { PixelCanvas, SpriteFrame, createHD2DSpriteRig, createClock } from './hd2dSpriteBase';

/**
 * Tide-Weaver — HD-2D pixel-art sprite rig in the approved Sky-Knight style.
 * Mystic arcanist (~2.05u incl. hat): wide pointed wizard hat with gold
 * star/rim trim, flowing violet & deep-teal gold-trimmed robes, and a tall
 * gilded staff topped with a glowing aqua crystal orb.
 */

const W = 72;
const H = 72;

const C = {
  ink: 0x1e1926,

  vioHi: 0xc49af0,
  vioLt: 0x9d6fd8,
  vioMd: 0x7449b0,
  vioDk: 0x51307f,
  vioDp: 0x351e57,

  tealHi: 0x7fe6dc,
  tealLt: 0x45bfb8,
  tealMd: 0x2a8c8c,
  tealDk: 0x1b5e64,

  goldHi: 0xfff0a0,
  goldLt: 0xf5c95a,
  goldMd: 0xc8902e,
  goldDk: 0x845a18,

  skinHi: 0xffe2c4,
  skinLt: 0xf4c8a2,
  skinMd: 0xd49e78,
  skinDk: 0xa06e50,

  hairHi: 0xf4f0ff,
  hairLt: 0xd8d2ee,
  hairMd: 0xa9a2c8,

  bootLt: 0x6a4a78,
  bootMd: 0x4a3058,
  bootDk: 0x2e1c3a,

  woodLt: 0xb98a58,
  woodMd: 0x8a6038,
  woodDk: 0x5a3c20,

  aquaHi: 0xeaffff,
  aquaLt: 0x8ffcf4,
  aquaMd: 0x3fd8e0,
  aquaDk: 0x1c98b0,
} as const;

type LegRole = 'stand' | 'front' | 'back' | 'passFront' | 'passBack';
type StaffMode = 'idle' | 'raise' | 'cast' | 'follow';

interface TidePose {
  bobY: number;
  leanX: number;
  hemWave: number;
  hatSway: number;
  orbBright: boolean;
  legVL: LegRole;
  legVR: LegRole;
  staff: StaffMode;
  staffSwing: number;
}

/** Boots peeking out beneath the flowing robe hem. */
function drawBoot(hipX: number, role: LegRole, viewerLeft: boolean, hemY: number): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const dir = viewerLeft ? -1 : 1;
  const bootShape = (ax: number, by: number): void => {
    if (viewerLeft) {
      g.fillPoly(
        [
          [ax - 2, by],
          [ax + 2, by],
          [ax + 2, by + 4],
          [ax - 5, by + 4],
          [ax - 6, by + 3],
          [ax - 4, by + 1],
        ],
        C.bootMd,
      );
      g.line(ax - 4, by + 2, ax - 1, by + 1, C.bootLt);
      g.hline(ax - 5, ax + 2, by + 4, C.bootDk);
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
        C.bootMd,
      );
      g.line(ax - 1, by + 1, ax + 4, by + 2, C.bootLt);
      g.hline(ax - 2, ax + 5, by + 4, C.bootDk);
    }
    g.hline(ax - 2, ax + 2, by, C.goldMd);
  };

  if (role === 'stand') {
    bootShape(hipX + dir * 2, 66);
    // slim trouser glimpse
    g.rect(hipX + dir * 2 - 2, hemY, 4, 66 - hemY, C.vioDp);
    return g;
  }
  const front = role === 'front' || role === 'passFront';
  const peak = role === 'front' || role === 'back';
  if (front) {
    const reach = peak ? 6 : 3;
    const ax = hipX + dir * reach;
    g.fillPoly(
      [
        [hipX - 2, hemY - 2],
        [hipX + 2, hemY - 2],
        [ax + 2, 66],
        [ax - 2, 66],
      ],
      C.vioDp,
    );
    bootShape(ax, 66);
  } else if (role === 'back') {
    const ax = hipX + dir * 6;
    g.fillPoly(
      [
        [hipX - 2, hemY - 2],
        [hipX + 2, hemY - 2],
        [ax + 2, 63],
        [ax - 2, 63],
      ],
      C.vioDp,
    );
    // lifted trailing boot, toe down
    if (viewerLeft) {
      g.fillPoly(
        [
          [ax - 2, 61],
          [ax + 2, 62],
          [ax + 3, 65],
          [ax + 1, 67],
          [ax - 2, 65],
        ],
        C.bootMd,
      );
    } else {
      g.fillPoly(
        [
          [ax + 2, 61],
          [ax - 2, 62],
          [ax - 3, 65],
          [ax - 1, 67],
          [ax + 2, 65],
        ],
        C.bootMd,
      );
    }
    g.px(ax, 62, C.goldMd);
  } else {
    const ax = hipX + dir * 2;
    g.rect(ax - 2, hemY - 1, 4, 4, C.vioDp);
    bootShape(ax, hemY + 2);
  }
  return g;
}

function drawRobe(p: TidePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  const hw = p.hemWave;
  const hem = 62 + by;
  // flowing robe, flared toward the hem
  g.fillPoly(
    [
      [31 + lx, 29 + by],
      [44 + lx, 29 + by],
      [46 + lx, 40 + by],
      [49 + lx + hw, hem],
      [45 + lx + hw, hem + 1],
      [30 + lx - hw, hem + 1],
      [26 + lx - hw, hem],
      [29 + lx, 40 + by],
    ],
    C.vioMd,
  );
  // deep teal front panel
  g.fillPoly(
    [
      [35 + lx, 31 + by],
      [41 + lx, 31 + by],
      [43 + lx, hem],
      [33 + lx, hem],
    ],
    C.tealMd,
  );
  g.vline(36 + lx, 33 + by, hem - 1, C.tealLt);
  g.vline(41 + lx, 34 + by, hem - 1, C.tealDk);
  // fold shading
  g.line(30 + lx, 40 + by, 28 + lx - hw, hem - 1, C.vioLt);
  g.line(31 + lx, 41 + by, 30 + lx - hw, hem - 2, C.vioHi);
  g.line(45 + lx, 40 + by, 47 + lx + hw, hem - 1, C.vioDk);
  g.line(44 + lx, 42 + by, 45 + lx + hw, hem - 2, C.vioDp);
  // gold hem trim
  g.hline(27 + lx - hw, 48 + lx + hw, hem, C.goldMd);
  g.hline(29 + lx - hw, 46 + lx + hw, hem - 1, C.goldLt);
  g.px(37 + lx, hem - 1, C.goldHi);
  // gold sash
  g.rect(30 + lx, 41 + by, 16, 2, C.goldMd);
  g.hline(30 + lx, 45 + lx, 41 + by, C.goldLt);
  g.rect(37 + lx, 40 + by, 3, 3, C.goldHi);
  // sash tails
  g.line(38 + lx, 43 + by, 37 + lx + hw, 50 + by, C.goldMd);
  g.px(37 + lx + hw, 51 + by, C.goldLt);
  // collar
  g.fillPoly(
    [
      [32 + lx, 28 + by],
      [44 + lx, 28 + by],
      [42 + lx, 32 + by],
      [34 + lx, 32 + by],
    ],
    C.tealDk,
  );
  g.line(34 + lx, 31 + by, 38 + lx, 33 + by, C.goldLt);
  g.line(38 + lx, 33 + by, 42 + lx, 31 + by, C.goldMd);
  return g;
}

function drawSleeves(p: TidePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  // viewer-left sleeve (free hand)
  g.fillPoly(
    [
      [30 + lx, 31 + by],
      [26 + lx, 34 + by],
      [25 + lx, 42 + by],
      [30 + lx, 43 + by],
      [32 + lx, 35 + by],
    ],
    C.vioMd,
  );
  g.line(27 + lx, 35 + by, 26 + lx, 41 + by, C.vioLt);
  g.hline(25 + lx, 30 + lx, 42 + by, C.goldMd);
  g.rect(26 + lx, 43 + by, 3, 3, C.skinLt);

  // viewer-right sleeve holding staff
  let hx = 47 + lx;
  let hy = 41 + by;
  if (p.staff === 'raise') {
    hx = 48 + lx;
    hy = 33 + by;
  } else if (p.staff === 'cast' || p.staff === 'follow') {
    hx = 46 + lx;
    hy = 35 + by;
  }
  g.fillPoly(
    [
      [44 + lx, 31 + by],
      [48 + lx, 33 + by],
      [hx + 3, hy],
      [hx - 2, hy + 2],
      [43 + lx, 36 + by],
    ],
    C.vioMd,
  );
  g.line(47 + lx, 34 + by, hx + 2, hy, C.vioDk);
  g.rect(hx - 1, hy - 1, 3, 3, C.skinLt);
  g.px(hx - 1, hy - 1, C.skinHi);
  return g;
}

function drawHead(p: TidePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  const hs = p.hatSway;

  // silver hair framing the face
  g.fillPoly(
    [
      [32 + lx, 17 + by],
      [44 + lx, 17 + by],
      [45 + lx, 27 + by],
      [43 + lx, 30 + by],
      [42 + lx, 24 + by],
      [34 + lx, 24 + by],
      [33 + lx, 30 + by],
      [31 + lx, 27 + by],
    ],
    C.hairLt,
  );
  g.vline(32 + lx, 20 + by, 28 + by, C.hairHi);
  g.vline(44 + lx, 20 + by, 28 + by, C.hairMd);
  // face
  g.fillPoly(
    [
      [34 + lx, 18 + by],
      [42 + lx, 18 + by],
      [42 + lx, 25 + by],
      [38 + lx, 28 + by],
      [34 + lx, 25 + by],
    ],
    C.skinLt,
  );
  g.vline(34 + lx, 19 + by, 24 + by, C.skinHi);
  g.vline(42 + lx, 19 + by, 25 + by, C.skinMd);
  g.rect(35 + lx, 21 + by, 2, 2, C.ink);
  g.rect(39 + lx, 21 + by, 2, 2, C.ink);
  g.px(35 + lx, 21 + by, C.aquaLt);
  g.px(39 + lx, 21 + by, C.aquaLt);
  g.hline(37 + lx, 39 + lx, 25 + by, C.skinDk);

  // wide pointed hat: brim + tall bent cone
  g.fillPoly(
    [
      [25 + lx, 18 + by],
      [30 + lx, 15 + by],
      [46 + lx, 15 + by],
      [52 + lx, 18 + by],
      [46 + lx, 20 + by],
      [30 + lx, 20 + by],
    ],
    C.vioMd,
  );
  g.hline(27 + lx, 50 + lx, 18 + by, C.vioLt);
  g.hline(30 + lx, 46 + lx, 19 + by, C.goldMd); // gold rim trim
  g.px(26 + lx, 18 + by, C.goldLt);
  g.px(51 + lx, 18 + by, C.goldMd);

  g.fillPoly(
    [
      [31 + lx, 16 + by],
      [33 + lx, 9 + by],
      [36 + lx + hs, 4 + by],
      [40 + lx + hs * 2, 2 + by],
      [39 + lx + hs, 6 + by],
      [42 + lx, 10 + by],
      [45 + lx, 16 + by],
    ],
    C.vioLt,
  );
  g.line(33 + lx, 14 + by, 35 + lx, 8 + by, C.vioHi);
  g.line(36 + lx + hs, 5 + by, 39 + lx + hs * 2, 3 + by, C.vioHi);
  g.line(43 + lx, 11 + by, 44 + lx, 15 + by, C.vioDk);
  // gold hat band
  g.fillPoly(
    [
      [31 + lx, 16 + by],
      [45 + lx, 16 + by],
      [45 + lx, 14 + by],
      [32 + lx, 14 + by],
    ],
    C.goldMd,
  );
  g.hline(32 + lx, 44 + lx, 14 + by, C.goldLt);
  // gold star on band
  g.px(38 + lx, 13 + by, C.goldHi);
  g.hline(37 + lx, 39 + lx, 15 + by, C.goldHi);
  g.px(38 + lx, 16 + by, C.goldLt);
  // small star near tip
  g.px(37 + lx + hs, 8 + by, C.goldLt);
  return g;
}

function staffGrip(p: TidePose): { hx: number; hy: number } {
  const lx = p.leanX;
  const by = p.bobY;
  if (p.staff === 'raise') return { hx: 48 + lx, hy: 33 + by };
  if (p.staff === 'cast' || p.staff === 'follow') return { hx: 46 + lx, hy: 35 + by };
  return { hx: 47 + lx, hy: 41 + by };
}

function drawStaff(p: TidePose): { staff: PixelCanvas; fx: PixelCanvas | null } {
  const g = new PixelCanvas(W, H);
  let fx: PixelCanvas | null = null;
  const by = p.bobY;
  const { hx, hy } = staffGrip(p);
  const swing = p.staffSwing;

  let topX: number;
  let topY: number;
  let botX: number;
  let botY: number;
  if (p.staff === 'raise') {
    topX = hx + 3;
    topY = 8 + by;
    botX = hx - 2;
    botY = 62 + by;
  } else if (p.staff === 'cast') {
    topX = hx - 8;
    topY = 18 + by;
    botX = hx + 6;
    botY = 60 + by;
  } else if (p.staff === 'follow') {
    topX = hx - 6;
    topY = 20 + by;
    botX = hx + 5;
    botY = 62 + by;
  } else {
    topX = hx + 2 + swing;
    topY = 14 + by;
    botX = hx - 1;
    botY = 69 + by;
  }
  g.thickLine(botX, botY, topX, topY, 1.1, C.woodMd);
  g.line(botX - 1, botY, topX - 1, topY, C.woodLt);
  // gilded bands
  const mid = (t: number): [number, number] => [botX + (topX - botX) * t, botY + (topY - botY) * t];
  for (const t of [0.35, 0.7]) {
    const [mx, my] = mid(t);
    g.hline(mx - 1, mx + 1, my, C.goldMd);
  }
  // gnarled crown holding the orb
  g.line(topX, topY + 2, topX - 3, topY - 1, C.woodDk);
  g.line(topX, topY + 2, topX + 3, topY - 1, C.goldMd);
  g.px(topX - 3, topY - 2, C.goldLt);
  g.px(topX + 3, topY - 2, C.goldMd);

  // glowing aqua crystal orb
  const ox = topX;
  const oy = topY - 4;
  const bright = p.orbBright || p.staff === 'raise' || p.staff === 'cast';
  g.ellipse(ox, oy, 3.6, 3.8, bright ? C.aquaLt : C.aquaMd, true);
  g.ellipse(ox - 0.5, oy - 0.5, 2, 2.2, C.aquaLt, true);
  g.px(ox - 1, oy - 2, C.aquaHi, true);
  g.px(ox + 2, oy + 2, C.aquaDk, true);
  if (bright) {
    g.px(ox - 5, oy, C.aquaLt, true);
    g.px(ox + 5, oy, C.aquaMd, true);
    g.px(ox, oy - 5, C.aquaLt, true);
  }

  if (p.staff === 'cast' || p.staff === 'follow') {
    fx = new PixelCanvas(W, H);
    const far = p.staff === 'follow';
    const bx = ox - (far ? 12 : 7);
    const bcy = oy + (far ? 4 : 2);
    // arcane wave: crescent arcs sweeping viewer-left
    for (let k = 0; k < (far ? 3 : 2); k++) {
      const r = 6 + k * 3;
      for (let a = -1.25; a <= 1.25; a += 0.1) {
        const x = bx - Math.cos(a) * r * 0.6 - k * 2;
        const y = bcy + Math.sin(a) * r;
        fx.px(x, y, Math.abs(a) < 0.5 ? C.aquaHi : C.aquaLt, true);
        if (k === 0) fx.px(x + 1, y, C.aquaMd, true);
      }
    }
    // bolt core
    fx.ellipse(bx, bcy, 2.2, 1.8, C.aquaLt, true);
    fx.px(bx - 1, bcy, C.aquaHi, true);
    // sparkles
    fx.px(bx - 2, bcy - 8, C.aquaHi, true);
    fx.px(bx + 1, bcy + 8, C.aquaLt, true);
    fx.px(bx - 6, bcy - 3, C.aquaMd, true);
  }
  return { staff: g, fx };
}

function renderTideFrame(p: TidePose): SpriteFrame {
  const canvas = new PixelCanvas(W, H);
  const hemY = 65 + p.bobY;
  canvas.stampOutlined(drawBoot(41, p.legVR, false, hemY));
  canvas.stampOutlined(drawBoot(34, p.legVL, true, hemY));
  canvas.stampOutlined(drawRobe(p));
  canvas.stampOutlined(drawSleeves(p));
  canvas.stampOutlined(drawHead(p));
  const { staff, fx } = drawStaff(p);
  canvas.stampOutlined(staff);
  if (fx) canvas.stampRaw(fx);
  return canvas.toTextures();
}

interface TideFrames {
  idle: SpriteFrame[];
  walk: SpriteFrame[];
  attack: SpriteFrame[];
}

let cache: TideFrames | null = null;

function base(over: Partial<TidePose>): TidePose {
  return {
    bobY: 0,
    leanX: 0,
    hemWave: 0,
    hatSway: 0,
    orbBright: false,
    legVL: 'stand',
    legVR: 'stand',
    staff: 'idle',
    staffSwing: 0,
    ...over,
  };
}

export function getTideWeaverFrames(): TideFrames {
  if (cache) return cache;
  const idle = [
    base({}),
    base({ bobY: -1, hemWave: 1, orbBright: true }),
    base({ bobY: -1, hemWave: 1, hatSway: 1, orbBright: true }),
    base({ hemWave: 0, hatSway: 0 }),
  ].map(renderTideFrame);
  const walk = [
    base({ bobY: -2, leanX: -2, hemWave: 2, hatSway: 1, legVL: 'front', legVR: 'back', staffSwing: -1, orbBright: true }),
    base({ bobY: -1, leanX: -1, hemWave: 1, hatSway: 0, legVL: 'passFront', legVR: 'passBack' }),
    base({ bobY: -2, leanX: -2, hemWave: 2, hatSway: 1, legVL: 'back', legVR: 'front', staffSwing: 1, orbBright: true }),
    base({ bobY: -1, leanX: -1, hemWave: 1, legVL: 'passBack', legVR: 'passFront' }),
  ].map(renderTideFrame);
  const attack = [
    base({ bobY: -1, leanX: 1, hemWave: 1, staff: 'raise', orbBright: true }),
    base({ bobY: 0, leanX: -2, hemWave: 2, hatSway: 1, staff: 'cast', orbBright: true }),
    base({ bobY: 0, leanX: -1, hemWave: 1, staff: 'follow' }),
  ].map(renderTideFrame);
  cache = { idle, walk, attack };
  return cache;
}

export function createTideWeaverHD2DModel(): HeroModelHandle {
  const frames = getTideWeaverFrames();
  const rig = createHD2DSpriteRig(
    { name: 'hero_tide_weaver', width: W, height: H, shadowRadius: 0.58, userData: { classId: 'tide_weaver' } },
    frames.idle[0],
  );
  const clock = createClock();
  let attackPhase = 0;
  const animate = (timeSec: number, isMoving: boolean, isAttacking: boolean): void => {
    const dt = clock(timeSec);
    rig.decayFlash(dt);
    if (isAttacking) {
      attackPhase += dt;
      const cycle = (attackPhase % 0.36) / 0.36;
      rig.setFrame(frames.attack[cycle < 0.34 ? 0 : cycle < 0.68 ? 1 : 2]);
    } else {
      attackPhase = 0;
      if (isMoving) rig.setFrame(frames.walk[Math.floor(Math.abs(timeSec) * 8) % 4]);
      else rig.setFrame(frames.idle[Math.floor(Math.abs(timeSec) * 3.2) % 4]);
    }
    rig.setGlow(0.86 + Math.sin(timeSec * 3.8) * 0.14);
  };
  return {
    group: rig.group,
    animate,
    flashHit: () => rig.flashHit(),
    updateFlash: (dt: number) => rig.decayFlash(Math.max(0, dt)),
    dispose: () => rig.dispose(),
  };
}
