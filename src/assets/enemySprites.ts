import * as THREE from 'three';
import type { EnemyModelHandle, EnemyAnimState } from './enemyModels';
import { PixelCanvas, SpriteFrame, createHD2DSpriteRig, createClock } from './hd2dSpriteBase';

/**
 * HD-2D enemy sprite rigs in the approved Sky-Knight pixel-art style:
 *  - Moss Sprite (~1.15u): lively forest-green mossy spirit, leaf antennae,
 *    glowing warm-yellow eyes, stubby mossy feet.
 *  - Crystal Golem (~2.35u): towering granite/slate guardian with jagged
 *    glowing amber crystal spikes and a glowing amber chest core.
 */

// ===========================================================================
// Moss Sprite
// ===========================================================================
const MW = 56;
const MH = 48;

const M = {
  ink: 0x1e1926,
  mossHi: 0xb4f06e,
  mossLt: 0x86d850,
  mossMd: 0x58ad3c,
  mossDk: 0x377d2c,
  mossDp: 0x21541f,

  leafHi: 0xd2fb8a,
  leafLt: 0x9ee85c,
  leafMd: 0x66bd42,
  leafDk: 0x3c842c,

  bellyHi: 0xe4f8a8,
  bellyLt: 0xc6ea82,
  bellyMd: 0x9ccc62,

  eyeHi: 0xffffd0,
  eyeLt: 0xfff06a,
  eyeMd: 0xffc832,
  eyeDk: 0xd8901a,
  pupil: 0x3a2a10,

  auraHi: 0xfff4b0,
  auraLt: 0xffd45a,
  auraMd: 0xff9a2e,

  cheek: 0xf29a6a,
} as const;

type MossState = 'idle' | 'walk' | 'telegraph' | 'attack';

interface MossPose {
  state: MossState;
  /** vertical offset of body (negative = up) */
  lift: number;
  squash: number;
  antenna: number;
  step: number; // -1, 0, 1 hop phase
  charge: number; // 0..1 telegraph charge
  blink: boolean;
}

function drawMossFeet(p: MossPose): PixelCanvas {
  const g = new PixelCanvas(MW, MH);
  const ground = 45;
  const l = p.lift;
  const foot = (x: number, y: number, lift: number): void => {
    g.ellipse(x, y - lift, 3.2, 2.2, M.mossDk);
    g.hline(x - 2, x + 1, y - lift - 1, M.mossMd);
  };
  if (p.state === 'walk') {
    if (p.step < 0) {
      foot(22, ground - 1, 0);
      foot(34, ground - 1, 3);
    } else if (p.step > 0) {
      foot(22, ground - 1, 3);
      foot(34, ground - 1, 0);
    } else {
      foot(22, ground - 1, 2 + Math.max(0, -l - 2));
      foot(34, ground - 1, 2 + Math.max(0, -l - 2));
    }
  } else if (p.state === 'telegraph') {
    foot(21, ground - 1, 0);
    foot(35, ground - 1, 0);
  } else if (p.state === 'attack') {
    foot(24, ground - 1, 4);
    foot(33, ground - 1, 5);
  } else {
    foot(22, ground - 1, Math.max(0, -l));
    foot(34, ground - 1, Math.max(0, -l));
  }
  return g;
}

function drawMossBody(p: MossPose): PixelCanvas {
  const g = new PixelCanvas(MW, MH);
  const cy = 31 + p.lift + (p.state === 'telegraph' ? 3 : 0);
  const rx = 13 + p.squash * 1.5;
  const ry = 11 - p.squash * 1.5;
  const lean = p.state === 'attack' ? -3 : 0;

  g.ellipse(28 + lean, cy, rx, ry, M.mossMd);
  // top-left light
  g.ellipse(25 + lean, cy - 3, rx * 0.62, ry * 0.5, M.mossLt);
  g.ellipse(23 + lean, cy - 4, rx * 0.32, ry * 0.26, M.mossHi);
  // lower-right shade
  for (let y = Math.floor(cy); y <= Math.ceil(cy + ry); y++) {
    for (let x = 28; x <= 28 + rx + 1; x++) {
      if (g.get(x, y) === ((0xff000000 | M.mossMd) >>> 0) && y > cy + ry * 0.35) g.px(x, y, M.mossDk);
    }
  }
  g.hline(28 + lean - 4, 28 + lean + rx - 2, cy + ry - 1, M.mossDp);

  // belly patch
  g.ellipse(28 + lean, cy + 4, 6, 4, M.bellyLt);
  g.ellipse(27 + lean, cy + 4, 4, 2.6, M.bellyHi);
  g.hline(24 + lean, 31 + lean, cy + 7, M.bellyMd);

  // moss tufts texture speckles
  g.px(20 + lean, cy + 2, M.mossDk);
  g.px(35 + lean, cy - 2, M.mossDk);
  g.px(33 + lean, cy + 5, M.mossDp);

  // layered leaf tufts on the sides
  g.fillPoly(
    [
      [28 - rx + 1 + lean, cy - 2],
      [28 - rx - 4 + lean, cy - 6],
      [28 - rx - 2 + lean, cy],
      [28 - rx - 5 + lean, cy + 3],
      [28 - rx + 2 + lean, cy + 3],
    ],
    M.leafMd,
  );
  g.line(28 - rx - 3 + lean, cy - 5, 28 - rx - 1 + lean, cy - 1, M.leafLt);
  g.fillPoly(
    [
      [28 + rx - 1 + lean, cy - 3],
      [28 + rx + 4 + lean, cy - 7],
      [28 + rx + 2 + lean, cy - 1],
      [28 + rx + 5 + lean, cy + 2],
      [28 + rx - 2 + lean, cy + 2],
    ],
    M.leafDk,
  );
  g.line(28 + rx + 2 + lean, cy - 5, 28 + rx + 1 + lean, cy - 2, M.leafMd);

  // eyes: glowing warm yellow
  const eyeY = cy - 1;
  const charging = p.state === 'telegraph';
  for (const ex of [23 + lean, 32 + lean]) {
    if (p.blink) {
      g.hline(ex - 1, ex + 2, eyeY + 1, M.ink);
      continue;
    }
    g.ellipse(ex + 0.5, eyeY + 0.5, charging ? 3.2 : 2.6, charging ? 3.4 : 3, charging ? M.eyeMd : M.eyeLt, true);
    g.ellipse(ex + 0.5, eyeY + 1, 1.3, 1.8, M.pupil);
    g.px(ex, eyeY - 1, M.eyeHi, true);
    if (charging) {
      g.px(ex + 1, eyeY, M.auraHi, true);
    }
  }
  // cheeks + mouth
  g.px(20 + lean, eyeY + 3, M.cheek);
  g.px(36 + lean, eyeY + 3, M.cheek);
  if (p.state === 'attack') {
    g.rect(26 + lean, eyeY + 4, 4, 2, M.ink);
    g.hline(27 + lean, 28 + lean, eyeY + 5, 0xd8505a);
  } else if (charging) {
    g.hline(26 + lean, 29 + lean, eyeY + 4, M.ink);
  } else {
    g.px(26 + lean, eyeY + 3, M.ink);
    g.hline(27 + lean, 29 + lean, eyeY + 4, M.ink);
    g.px(30 + lean, eyeY + 3, M.ink);
  }
  return g;
}

function drawMossAntennae(p: MossPose): PixelCanvas {
  const g = new PixelCanvas(MW, MH);
  const top = 20 + p.lift + (p.state === 'telegraph' ? 3 : 0);
  const a = p.antenna;
  const lean = p.state === 'attack' ? -3 : 0;
  // left antenna
  g.line(26 + lean, top + 1, 23 + lean - a, top - 6, M.mossDk);
  g.fillPoly(
    [
      [23 + lean - a, top - 6],
      [19 + lean - a * 2, top - 9],
      [20 + lean - a * 2, top - 5],
      [24 + lean - a, top - 4],
    ],
    M.leafLt,
  );
  g.px(20 + lean - a * 2, top - 8, M.leafHi);
  // right antenna
  g.line(30 + lean, top + 1, 33 + lean + a, top - 6, M.mossDk);
  g.fillPoly(
    [
      [33 + lean + a, top - 6],
      [38 + lean + a * 2, top - 8],
      [36 + lean + a * 2, top - 4],
      [32 + lean + a, top - 4],
    ],
    M.leafMd,
  );
  g.px(37 + lean + a * 2, top - 7, M.leafLt);
  // central sprout
  g.line(28 + lean, top, 28 + lean, top - 3, M.mossDk);
  g.px(28 + lean, top - 4, M.leafHi);
  return g;
}

function drawMossFx(p: MossPose): PixelCanvas | null {
  if (p.state === 'telegraph') {
    const g = new PixelCanvas(MW, MH);
    const c = p.charge;
    const r = 15 + c * 4;
    const cy = 32;
    const n = 10 + Math.round(c * 10);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + c * 2;
      const x = 28 + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r * 0.8;
      g.px(x, y, i % 2 === 0 ? M.auraLt : M.auraMd, true);
      if (c > 0.5) g.px(x + Math.cos(a) * 2, y + Math.sin(a) * 2, M.auraHi, true);
    }
    return g;
  }
  if (p.state === 'attack') {
    const g = new PixelCanvas(MW, MH);
    // pounce motion streaks behind (viewer-right)
    g.hline(42, 50, 26, M.leafLt, true);
    g.hline(44, 52, 31, M.mossHi, true);
    g.hline(42, 49, 36, M.leafMd, true);
    g.px(14, 30, M.leafHi);
    return g;
  }
  return null;
}

function renderMoss(p: MossPose): SpriteFrame {
  const c = new PixelCanvas(MW, MH);
  c.stampOutlined(drawMossFeet(p));
  c.stampOutlined(drawMossAntennae(p));
  c.stampOutlined(drawMossBody(p));
  const fx = drawMossFx(p);
  if (fx) c.stampRaw(fx);
  return c.toTextures();
}

interface MossFrames {
  idle: SpriteFrame[];
  walk: SpriteFrame[];
  telegraph: SpriteFrame[];
  attack: SpriteFrame[];
}

let mossCache: MossFrames | null = null;

function getMossFrames(): MossFrames {
  if (mossCache) return mossCache;
  const mk = (o: Partial<MossPose> & { state: MossState }): MossPose => ({
    lift: 0, squash: 0, antenna: 0, step: 0, charge: 0, blink: false, ...o,
  });
  mossCache = {
    idle: [
      mk({ state: 'idle' }),
      mk({ state: 'idle', lift: -1, antenna: 1 }),
      mk({ state: 'idle', lift: -2, antenna: 1, squash: -0.3 }),
      mk({ state: 'idle', lift: 0, antenna: -1, blink: true }),
    ].map(renderMoss),
    walk: [
      mk({ state: 'walk', lift: -4, step: 0, antenna: 1 }),
      mk({ state: 'walk', lift: 0, step: -1, squash: 0.4 }),
      mk({ state: 'walk', lift: -4, step: 0, antenna: -1 }),
      mk({ state: 'walk', lift: 0, step: 1, squash: 0.4 }),
    ].map(renderMoss),
    telegraph: [0.15, 0.45, 0.75, 1].map((charge) =>
      renderMoss(mk({ state: 'telegraph', charge, squash: 0.6 + charge * 0.6, antenna: charge > 0.5 ? 1 : -1 })),
    ),
    attack: [
      mk({ state: 'attack', lift: -3, squash: -0.4 }),
      mk({ state: 'attack', lift: -1, squash: 0.2 }),
    ].map(renderMoss),
  };
  return mossCache;
}

// ===========================================================================
// Crystal Golem
// ===========================================================================
const GW = 80;
const GH = 80;

const G = {
  ink: 0x1e1926,
  stoneHi: 0xd6cfc2,
  stoneLt: 0xb2aa9c,
  stoneMd: 0x8a8276,
  stoneDk: 0x625b52,
  stoneDp: 0x423d37,
  slateLt: 0x8e98a6,
  slateMd: 0x68717f,
  slateDk: 0x474e5a,

  mossLt: 0x8ccf52,
  mossMd: 0x5f9f38,

  ambHi: 0xfff6c0,
  ambLt: 0xffd36b,
  ambMd: 0xffb02e,
  ambDk: 0xe07f12,
  ambDp: 0xa8540a,
  hotHi: 0xffffff,
  hotLt: 0xffe7a0,
  hotMd: 0xff8a1e,
} as const;

type GolemState = 'idle' | 'walk' | 'telegraph' | 'attack';
type GLeg = 'stand' | 'front' | 'back' | 'pass';

interface GolemPose {
  state: GolemState;
  bob: number;
  lean: number;
  core: number; // 0..1 glow
  legVL: GLeg;
  legVR: GLeg;
  armSwing: number;
  arms: 'down' | 'swing' | 'raised' | 'slam';
}

function crystalSpike(g: PixelCanvas, bx: number, by: number, tx: number, ty: number, w: number, hot: boolean): void {
  const dx = tx - bx;
  const dy = ty - by;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * w;
  const ny = (dx / len) * w;
  g.fillPoly(
    [
      [bx - nx, by - ny],
      [tx, ty],
      [bx + nx, by + ny],
    ],
    hot ? G.ambLt : G.ambMd,
  );
  g.line(bx - nx * 0.4, by - ny * 0.4, tx, ty, hot ? G.ambHi : G.ambLt, true);
  g.line(bx + nx * 0.5, by + ny * 0.5, tx, ty, G.ambDk);
  g.px(tx, ty, G.ambHi, true);
}

function drawGolemLeg(hipX: number, hipY: number, role: GLeg, viewerLeft: boolean): PixelCanvas {
  const g = new PixelCanvas(GW, GH);
  const dir = viewerLeft ? -1 : 1;
  const foot = (ax: number, by: number): void => {
    g.fillPoly(
      [
        [ax - 5, by],
        [ax + 5, by],
        [ax + 6, by + 3],
        [ax + 5, by + 5],
        [ax - 6, by + 5],
        [ax - 6, by + 2],
      ],
      G.stoneMd,
    );
    g.hline(ax - 5, ax + 3, by, G.stoneLt);
    g.hline(ax - 6, ax + 5, by + 5, G.stoneDp);
    g.px(ax - 3, by + 2, G.stoneHi);
  };
  if (role === 'stand') {
    g.fillPoly(
      [
        [hipX - 4, hipY],
        [hipX + 4, hipY],
        [hipX + 5 + dir, 66],
        [hipX - 5 + dir, 66],
      ],
      G.stoneMd,
    );
    g.vline(hipX - 3, hipY + 1, 65, G.stoneLt);
    g.vline(hipX + 3, hipY + 1, 65, G.stoneDk);
    g.hline(hipX - 4, hipX + 4, hipY + 7, G.stoneDp);
    foot(hipX + dir, 65);
    return g;
  }
  if (role === 'front') {
    const ax = hipX + dir * 6;
    g.fillPoly(
      [
        [hipX - 4, hipY],
        [hipX + 4, hipY],
        [hipX + dir * 4 + 5, hipY + 8],
        [hipX + dir * 4 - 5, hipY + 8],
      ],
      G.stoneMd,
    );
    g.fillPoly(
      [
        [hipX + dir * 4 - 4, hipY + 8],
        [hipX + dir * 4 + 4, hipY + 8],
        [ax + 5, 66],
        [ax - 5, 66],
      ],
      G.stoneMd,
    );
    g.line(hipX - 3, hipY + 1, ax - 4, 65, G.stoneLt);
    foot(ax, 65);
  } else if (role === 'back') {
    const ax = hipX + dir * 7;
    g.fillPoly(
      [
        [hipX - 4, hipY],
        [hipX + 4, hipY],
        [ax + 4, 62],
        [ax - 4, 62],
      ],
      G.stoneDk,
    );
    g.line(hipX - 3, hipY + 1, ax - 3, 61, G.stoneMd);
    // lifted foot
    g.fillPoly(
      [
        [ax - 5, 60],
        [ax + 5, 60],
        [ax + 5, 64],
        [ax - 5, 65],
      ],
      G.stoneMd,
    );
    g.hline(ax - 5, ax + 4, 60, G.stoneLt);
  } else {
    const ax = hipX + dir * 2;
    g.fillPoly(
      [
        [hipX - 4, hipY],
        [hipX + 4, hipY],
        [ax + 5, hipY + 9],
        [ax - 5, hipY + 9],
      ],
      G.stoneMd,
    );
    foot(ax, hipY + 9);
  }
  return g;
}

function drawGolemBody(p: GolemPose): PixelCanvas {
  const g = new PixelCanvas(GW, GH);
  const lx = p.lean;
  const by = p.bob;
  // massive faceted torso
  g.fillPoly(
    [
      [26 + lx, 24 + by],
      [36 + lx, 20 + by],
      [48 + lx, 21 + by],
      [56 + lx, 27 + by],
      [57 + lx, 40 + by],
      [52 + lx, 52 + by],
      [30 + lx, 53 + by],
      [23 + lx, 42 + by],
      [23 + lx, 30 + by],
    ],
    G.stoneMd,
  );
  // facet planes
  g.fillPoly(
    [
      [26 + lx, 24 + by],
      [36 + lx, 20 + by],
      [38 + lx, 30 + by],
      [25 + lx, 32 + by],
      [23 + lx, 30 + by],
    ],
    G.stoneLt,
  );
  g.fillPoly(
    [
      [36 + lx, 20 + by],
      [40 + lx, 21 + by],
      [38 + lx, 30 + by],
    ],
    G.stoneHi,
  );
  g.fillPoly(
    [
      [48 + lx, 21 + by],
      [56 + lx, 27 + by],
      [57 + lx, 40 + by],
      [50 + lx, 38 + by],
    ],
    G.slateMd,
  );
  g.fillPoly(
    [
      [50 + lx, 38 + by],
      [57 + lx, 40 + by],
      [52 + lx, 52 + by],
      [46 + lx, 50 + by],
    ],
    G.stoneDk,
  );
  g.hline(30 + lx, 52 + lx, 52 + by, G.stoneDp);
  // cracks
  g.line(30 + lx, 36 + by, 33 + lx, 40 + by, G.stoneDp);
  g.line(33 + lx, 40 + by, 31 + lx, 45 + by, G.stoneDp);
  g.line(48 + lx, 30 + by, 46 + lx, 34 + by, G.stoneDk);
  // moss patches
  g.hline(27 + lx, 31 + lx, 25 + by, G.mossMd);
  g.px(29 + lx, 24 + by, G.mossLt);
  g.hline(50 + lx, 53 + lx, 24 + by, G.mossMd);

  // chest core socket + glowing amber core
  const hot = p.core > 0.6;
  g.ellipse(40 + lx, 37 + by, 6.5, 6.5, G.stoneDp);
  g.ellipse(40 + lx, 37 + by, 5, 5, hot ? G.hotMd : G.ambDk, true);
  g.ellipse(40 + lx, 37 + by, 3.4, 3.6, hot ? G.hotLt : G.ambMd, true);
  g.ellipse(39.5 + lx, 36.5 + by, 1.8, 2, hot ? G.hotHi : G.ambLt, true);
  g.px(39 + lx, 35 + by, G.ambHi, true);
  // core facets
  g.line(40 + lx, 32 + by, 40 + lx, 42 + by, hot ? G.hotLt : G.ambLt, true);

  // head: small blocky stone head sunk between shoulders
  g.fillPoly(
    [
      [34 + lx, 12 + by],
      [45 + lx, 12 + by],
      [47 + lx, 16 + by],
      [46 + lx, 22 + by],
      [33 + lx, 22 + by],
      [32 + lx, 16 + by],
    ],
    G.stoneLt,
  );
  g.hline(34 + lx, 44 + lx, 12 + by, G.stoneHi);
  g.vline(46 + lx, 16 + by, 21 + by, G.stoneDk);
  g.rect(34 + lx, 16 + by, 11, 3, G.stoneDp);
  g.rect(35 + lx, 17 + by, 3, 1, hot ? G.hotLt : G.ambLt, true);
  g.rect(41 + lx, 17 + by, 3, 1, hot ? G.hotLt : G.ambLt, true);
  g.hline(37 + lx, 42 + lx, 21 + by, G.stoneDk);
  return g;
}

function drawGolemShoulders(p: GolemPose): PixelCanvas {
  const g = new PixelCanvas(GW, GH);
  const lx = p.lean;
  const by = p.bob;
  const up = p.arms === 'raised' ? -6 : p.arms === 'slam' ? 3 : 0;
  const hot = p.core > 0.6;
  // boulder shoulders
  g.ellipse(21 + lx, 29 + by + up, 8, 7, G.stoneMd);
  g.ellipse(19 + lx, 27 + by + up, 4.5, 3.5, G.stoneLt);
  g.ellipse(22 + lx, 33 + by + up, 5, 2.5, G.stoneDk);
  g.ellipse(58 + lx, 29 + by + up, 8, 7, G.stoneMd);
  g.ellipse(56 + lx, 27 + by + up, 4.5, 3.5, G.stoneLt);
  g.ellipse(59 + lx, 33 + by + up, 5, 2.5, G.slateDk);
  // crystal spikes bursting from shoulders
  crystalSpike(g, 18 + lx, 25 + by + up, 12 + lx, 12 + by + up, 2.6, hot);
  crystalSpike(g, 22 + lx, 23 + by + up, 22 + lx, 8 + by + up, 2.4, hot);
  crystalSpike(g, 25 + lx, 24 + by + up, 30 + lx, 13 + by + up, 2.0, hot);
  crystalSpike(g, 55 + lx, 24 + by + up, 50 + lx, 12 + by + up, 2.0, hot);
  crystalSpike(g, 58 + lx, 23 + by + up, 59 + lx, 7 + by + up, 2.5, hot);
  crystalSpike(g, 62 + lx, 25 + by + up, 69 + lx, 13 + by + up, 2.6, hot);
  return g;
}

function drawGolemArms(p: GolemPose): PixelCanvas {
  const g = new PixelCanvas(GW, GH);
  const lx = p.lean;
  const by = p.bob;
  const fist = (fx: number, fy: number): void => {
    g.ellipse(fx, fy, 7, 6.5, G.stoneMd);
    g.ellipse(fx - 2, fy - 2, 3.6, 3, G.stoneLt);
    g.px(fx - 3, fy - 3, G.stoneHi);
    g.ellipse(fx + 2, fy + 3, 4, 2.2, G.stoneDk);
    g.hline(fx - 4, fx + 4, fy + 6, G.stoneDp);
    // knuckle cracks
    g.vline(fx - 1, fy - 1, fy + 2, G.stoneDk);
    g.vline(fx + 2, fy - 1, fy + 2, G.stoneDk);
  };
  if (p.arms === 'raised') {
    // both fists raised high overhead
    g.thickLine(20 + lx, 28 + by, 17 + lx, 14 + by, 3.6, G.stoneDk);
    g.thickLine(59 + lx, 28 + by, 62 + lx, 14 + by, 3.6, G.stoneDk);
    fist(16 + lx, 10 + by);
    fist(63 + lx, 10 + by);
  } else if (p.arms === 'slam') {
    g.thickLine(21 + lx, 32 + by, 25 + lx, 52 + by, 3.8, G.stoneDk);
    g.thickLine(58 + lx, 32 + by, 54 + lx, 52 + by, 3.8, G.stoneDk);
    fist(26 + lx, 58 + by);
    fist(53 + lx, 58 + by);
  } else {
    const s = p.armSwing;
    g.thickLine(19 + lx, 32 + by, 15 + lx + s, 46 + by, 3.8, G.stoneDk);
    g.line(16 + lx, 34 + by, 13 + lx + s, 45 + by, G.stoneMd);
    g.thickLine(60 + lx, 32 + by, 64 + lx - s, 46 + by, 3.8, G.stoneDk);
    fist(14 + lx + s, 51 + by);
    fist(65 + lx - s, 51 + by);
  }
  return g;
}

function drawGolemFx(p: GolemPose): PixelCanvas | null {
  if (p.state === 'telegraph') {
    const g = new PixelCanvas(GW, GH);
    const c = p.core;
    // charge motes rising around the raised fists
    const n = 6 + Math.round(c * 8);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      g.px(40 + p.lean + Math.cos(a) * 30, 22 + Math.sin(a) * 16 - c * 3, i % 2 ? G.hotLt : G.ambLt, true);
    }
    return g;
  }
  if (p.state === 'attack') {
    const g = new PixelCanvas(GW, GH);
    // amber shockwave along the ground
    for (let x = 4; x <= 76; x++) {
      const d = Math.abs(x - 40) / 36;
      const y = 70 - Math.round((1 - d) * 2) + ((x >> 1) % 2);
      g.px(x, y, d < 0.5 ? G.hotLt : G.ambMd, true);
      if (x % 3 === 0) g.px(x, y - 2 - Math.round((1 - d) * 3), G.ambLt, true);
    }
    g.hline(20, 60, 72, G.ambDk, true);
    return g;
  }
  return null;
}

function renderGolem(p: GolemPose): SpriteFrame {
  const c = new PixelCanvas(GW, GH);
  const hipY = 52 + p.bob;
  c.stampOutlined(drawGolemLeg(46, hipY, p.legVR, false));
  c.stampOutlined(drawGolemLeg(33, hipY, p.legVL, true));
  c.stampOutlined(drawGolemBody(p));
  c.stampOutlined(drawGolemArms(p));
  c.stampOutlined(drawGolemShoulders(p));
  const fx = drawGolemFx(p);
  if (fx) c.stampRaw(fx);
  return c.toTextures();
}

interface GolemFrames {
  idle: SpriteFrame[];
  walk: SpriteFrame[];
  telegraph: SpriteFrame[];
  attack: SpriteFrame[];
}

let golemCache: GolemFrames | null = null;

function getGolemFrames(): GolemFrames {
  if (golemCache) return golemCache;
  const mk = (o: Partial<GolemPose>): GolemPose => ({
    state: 'idle', bob: 0, lean: 0, core: 0.3, legVL: 'stand', legVR: 'stand', armSwing: 0, arms: 'down', ...o,
  });
  golemCache = {
    idle: [
      mk({}),
      mk({ bob: -1, core: 0.5 }),
      mk({ bob: -1, core: 0.55 }),
      mk({ core: 0.35 }),
    ].map(renderGolem),
    walk: [
      mk({ state: 'walk', bob: -1, lean: -1, legVL: 'front', legVR: 'back', armSwing: 3, arms: 'swing' }),
      mk({ state: 'walk', bob: 0, legVL: 'pass', legVR: 'pass', armSwing: 0, arms: 'swing' }),
      mk({ state: 'walk', bob: -1, lean: -1, legVL: 'back', legVR: 'front', armSwing: -3, arms: 'swing' }),
      mk({ state: 'walk', bob: 0, legVL: 'pass', legVR: 'pass', armSwing: 0, arms: 'swing' }),
    ].map(renderGolem),
    telegraph: [0.4, 0.65, 0.85, 1].map((core) =>
      mk({ state: 'telegraph', core, arms: 'raised', bob: core > 0.7 ? -1 : 0 }),
    ).map(renderGolem),
    attack: [
      mk({ state: 'attack', core: 1, arms: 'slam', bob: 1, legVL: 'stand', legVR: 'stand' }),
      mk({ state: 'attack', core: 0.7, arms: 'slam', bob: 1 }),
    ].map(renderGolem),
  };
  return golemCache;
}

// ===========================================================================
// Factories
// ===========================================================================
function enemyHandle(
  rig: ReturnType<typeof createHD2DSpriteRig>,
  frames: { idle: SpriteFrame[]; walk: SpriteFrame[]; telegraph: SpriteFrame[]; attack: SpriteFrame[] },
  rates: { idle: number; walk: number },
  glow: (t: number, state: EnemyAnimState, prog: number) => number,
): EnemyModelHandle {
  const clock = createClock();
  let stateTime = 0;
  let lastState: EnemyAnimState | null = null;
  const animate = (timeSec: number, state: EnemyAnimState = 'idle', telegraphProgress = 0): void => {
    const dt = clock(timeSec);
    rig.decayFlash(dt);
    if (state !== lastState) {
      stateTime = 0;
      lastState = state;
    } else {
      stateTime += dt;
    }
    const prog = Math.max(0, Math.min(1, telegraphProgress));
    switch (state) {
      case 'walk':
        rig.setFrame(frames.walk[Math.floor(Math.abs(timeSec) * rates.walk) % frames.walk.length]);
        break;
      case 'telegraph': {
        const idx = Math.min(frames.telegraph.length - 1, Math.floor(prog * frames.telegraph.length));
        rig.setFrame(frames.telegraph[idx]);
        break;
      }
      case 'attack':
        rig.setFrame(frames.attack[stateTime < 0.18 ? 0 : Math.min(1, frames.attack.length - 1)]);
        break;
      default:
        rig.setFrame(frames.idle[Math.floor(Math.abs(timeSec) * rates.idle) % frames.idle.length]);
    }
    rig.setGlow(glow(timeSec, state, prog));
  };
  return {
    group: rig.group,
    animate,
    flashHit: () => rig.flashHit(),
    updateFlash: (dt: number) => rig.decayFlash(Math.max(0, dt)),
  };
}

export function createMossSpriteHD2DModel(): EnemyModelHandle {
  const frames = getMossFrames();
  const rig = createHD2DSpriteRig(
    { name: 'enemy_moss_sprite', width: MW, height: MH, shadowRadius: 0.42, userData: { enemyKind: 'moss_sprite' } },
    frames.idle[0],
  );
  return enemyHandle(rig, frames, { idle: 4, walk: 9 }, (t, state, prog) => {
    if (state === 'telegraph') return 0.9 + prog * 0.5 + Math.sin(t * 18) * 0.15 * prog;
    return 0.88 + Math.sin(t * 5) * 0.12;
  });
}

export function createCrystalGolemHD2DModel(): EnemyModelHandle {
  const frames = getGolemFrames();
  const rig = createHD2DSpriteRig(
    { name: 'enemy_crystal_golem', width: GW, height: GH, shadowRadius: 0.85, userData: { enemyKind: 'crystal_golem' } },
    frames.idle[0],
  );
  return enemyHandle(rig, frames, { idle: 2.2, walk: 5 }, (t, state, prog) => {
    if (state === 'telegraph') return 0.9 + prog * 0.6 + Math.sin(t * 14) * 0.12;
    if (state === 'attack') return 1.3;
    return 0.86 + Math.sin(t * 2.6) * 0.14;
  });
}
