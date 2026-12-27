import * as THREE from 'three';
import type { HeroModelHandle } from './heroModels';
import { PixelCanvas, SpriteFrame, createHD2DSpriteRig, createClock } from './hd2dSpriteBase';

/**
 * Gale-Tamer — HD-2D pixel-art sprite rig in the approved Sky-Knight style.
 * Hooded emerald wind-ranger, leather tunic & bracers, recurve longbow,
 * perched golden-brown sky-falcon on the (viewer-right) shoulder and a
 * billowing teal/cream wind-swept scarf.
 */

const W = 72;
const H = 72;

const C = {
  ink: 0x1e1926,

  hoodHi: 0x8fdc6a,
  hoodLt: 0x5cb84e,
  hoodMd: 0x3a8f3c,
  hoodDk: 0x25652e,
  hoodDp: 0x174523,

  cloakHi: 0x6cc95a,
  cloakLt: 0x47a247,
  cloakMd: 0x2f7c39,
  cloakDk: 0x1f572b,

  tunicHi: 0xd9a868,
  tunicLt: 0xb9854a,
  tunicMd: 0x94622f,
  tunicDk: 0x66401d,

  leathLt: 0x8a5a34,
  leathMd: 0x64401f,
  leathDk: 0x422812,

  pantsLt: 0x6d6a58,
  pantsMd: 0x504e40,
  pantsDk: 0x36342b,

  skinHi: 0xffe0bd,
  skinLt: 0xf2c49a,
  skinMd: 0xd39c72,
  skinDk: 0xa06c4c,

  scarfHi: 0xd8fbf4,
  scarfLt: 0x8fe3d6,
  scarfMd: 0x4fbcb4,
  scarfDk: 0x2c8484,
  creamHi: 0xfff8e4,
  creamLt: 0xf1e2bd,
  creamMd: 0xd2bf95,

  falcHi: 0xf0c27a,
  falcLt: 0xd39a52,
  falcMd: 0xa86f34,
  falcDk: 0x74471f,
  falcWhite: 0xfbf6ea,
  falcWhiteDk: 0xd9cfbd,
  beak: 0xf2b632,

  bowHi: 0xe0b070,
  bowLt: 0xbc8446,
  bowMd: 0x8c5a2a,
  bowDk: 0x5c3818,

  windHi: 0xf0fff0,
  windLt: 0xa8ffb0,
  windMd: 0x4fe07a,
  windDk: 0x22a856,

  goldLt: 0xf5c95a,
  goldMd: 0xc8902e,
} as const;

type LegRole = 'stand' | 'front' | 'back' | 'passFront' | 'passBack' | 'brace';
type BowMode = 'idle' | 'draw' | 'release' | 'follow';

interface GalePose {
  bobY: number;
  leanX: number;
  scarfWave: number;
  scarfTrail: number;
  falconBob: number;
  falconWing: number;
  hoodTail: number;
  legVL: LegRole;
  legVR: LegRole;
  bowMode: BowMode;
  bowDx: number;
  bowDy: number;
  armSwing: number;
}

// ---------------------------------------------------------------------------
// Legs (leather boots + wrapped trousers)
// ---------------------------------------------------------------------------
function drawLeg(hipX: number, hipY: number, role: LegRole, viewerLeft: boolean): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const dir = viewerLeft ? -1 : 1;
  const sole = 70;

  const boot = (ax: number, by: number, lifted: boolean, toeUp: boolean): void => {
    // by = top of boot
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
        C.leathMd,
      );
      g.hline(ax - 2, ax + 2, by, C.leathLt);
      g.line(ax - 4, by + 2, ax - 1, by + 1, C.leathLt);
      g.hline(ax - 5, ax + 2, by + 4, C.leathDk);
      g.px(ax - 5, by + 3, C.tunicMd);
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
        C.leathMd,
      );
      g.hline(ax - 2, ax + 2, by, C.leathLt);
      g.line(ax - 1, by + 1, ax + 4, by + 2, C.leathLt);
      g.hline(ax - 2, ax + 5, by + 4, C.leathDk);
      g.px(ax + 5, by + 3, C.tunicMd);
    }
    void lifted;
    void toeUp;
  };

  if (role === 'stand' || role === 'brace') {
    const splay = dir * (role === 'brace' ? 3 : 2);
    const x = hipX;
    g.fillPoly(
      [
        [x - 2, hipY],
        [x + 2, hipY],
        [x + 2 + splay * 0.5, hipY + 12],
        [x - 2 + splay * 0.5, hipY + 12],
      ],
      C.pantsMd,
    );
    g.line(x - 2, hipY + 1, x - 2 + splay * 0.5, hipY + 11, C.pantsLt);
    g.line(x + 2, hipY + 1, x + 2 + splay * 0.5, hipY + 11, C.pantsDk);
    // leather knee wrap
    g.hline(x - 2 + splay * 0.3, x + 2 + splay * 0.3, hipY + 6, C.leathLt);
    g.hline(x - 2 + splay * 0.3, x + 2 + splay * 0.3, hipY + 7, C.leathDk);
    const ax = x + splay;
    boot(ax, 62, false, false);
    // boot cuff
    g.hline(ax - 2, ax + 2, 62, C.leathLt);
    return g;
  }

  const front = role === 'front' || role === 'passFront';
  const peak = role === 'front' || role === 'back';

  if (front) {
    const reach = peak ? 5 : 2;
    const kneeX = hipX + dir * (peak ? 3 : 1);
    const kneeY = hipY + 7;
    const ankleX = hipX + dir * reach;
    g.fillPoly(
      [
        [hipX - 2, hipY],
        [hipX + 3, hipY],
        [kneeX + 3, kneeY + 1],
        [kneeX - 2, kneeY + 1],
      ],
      C.pantsMd,
    );
    g.line(hipX - 1, hipY + 1, kneeX - 1, kneeY, C.pantsLt);
    // knee wrap
    g.hline(kneeX - 2, kneeX + 3, kneeY, C.leathLt);
    // shin
    g.fillPoly(
      [
        [kneeX - 2, kneeY + 1],
        [kneeX + 2, kneeY + 1],
        [ankleX + 2, 63],
        [ankleX - 2, 63],
      ],
      C.pantsMd,
    );
    g.line(kneeX - 2, kneeY + 2, ankleX - 2, 65, C.pantsLt);
    g.line(kneeX + 2, kneeY + 2, ankleX + 2, 65, C.pantsDk);
    boot(ankleX, 62, false, false);
    g.hline(ankleX - 2, ankleX + 2, 62, C.leathLt);
  } else if (role === 'back') {
    // Trailing leg stretched behind, up on the toe.
    const kneeX = hipX - dir * 3;
    const kneeY = hipY + 7;
    const ankleX = hipX + dir * 6;
    const ankleY = 64;
    g.fillPoly(
      [
        [hipX - 3, hipY],
        [hipX + 2, hipY],
        [kneeX + 2, kneeY + 1],
        [kneeX - 2, kneeY],
      ],
      C.pantsDk,
    );
    g.fillPoly(
      [
        [kneeX - 2, kneeY],
        [kneeX + 2, kneeY + 1],
        [ankleX + 2, ankleY + 1],
        [ankleX - 1, ankleY + 2],
      ],
      C.pantsMd,
    );
    g.line(kneeX - 2, kneeY + 1, ankleX - 1, ankleY + 1, C.pantsLt);
    // toe-down boot, lifted off the ground
    const bx = ankleX;
    const by = ankleY;
    if (viewerLeft) {
      // trailing toward viewer-right
      g.fillPoly(
        [
          [bx - 2, by - 1],
          [bx + 2, by],
          [bx + 3, by + 3],
          [bx + 1, by + 5],
          [bx - 2, by + 3],
        ],
        C.leathMd,
      );
      g.px(bx + 1, by + 4, C.leathDk);
      g.px(bx, by, C.leathLt);
    } else {
      g.fillPoly(
        [
          [bx + 2, by - 1],
          [bx - 2, by],
          [bx - 3, by + 3],
          [bx - 1, by + 5],
          [bx + 2, by + 3],
        ],
        C.leathMd,
      );
      g.px(bx - 1, by + 4, C.leathDk);
      g.px(bx, by, C.leathLt);
    }
  } else {
    // passBack: trailing leg swinging through, lifted and bent
    const kneeX = hipX - dir * 1;
    const ankleX = hipX + dir * 2;
    g.fillPoly(
      [
        [hipX - 2, hipY],
        [hipX + 2, hipY],
        [kneeX + 2, hipY + 7],
        [kneeX - 2, hipY + 7],
      ],
      C.pantsMd,
    );
    g.line(hipX - 2, hipY + 1, kneeX - 2, hipY + 6, C.pantsLt);
    g.fillPoly(
      [
        [kneeX - 2, hipY + 7],
        [kneeX + 2, hipY + 7],
        [ankleX + 2, hipY + 12],
        [ankleX - 2, hipY + 12],
      ],
      C.pantsDk,
    );
    boot(ankleX, hipY + 11, true, false);
  }
  void sole;
  return g;
}

// ---------------------------------------------------------------------------
// Scarf (billowing behind, streaming back when moving)
// ---------------------------------------------------------------------------
function drawScarf(p: GalePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  const w = p.scarfWave;
  const t = p.scarfTrail;
  // neck wrap
  g.fillPoly(
    [
      [31 + lx, 27 + by],
      [45 + lx, 27 + by],
      [46 + lx, 31 + by],
      [30 + lx, 31 + by],
    ],
    C.scarfMd,
  );
  g.hline(31 + lx, 44 + lx, 28 + by, C.scarfLt);
  g.hline(31 + lx, 45 + lx, 30 + by, C.scarfDk);
  // flowing tail streaming to viewer-right / behind
  const tail: [number, number][] = [
    [43 + lx, 29 + by],
    [50 + lx + t, 28 + by - w],
    [57 + lx + t * 1.5, 30 + by + w],
    [63 + lx + t * 2, 27 + by - w + Math.round(t * 0.5)],
    [62 + lx + t * 2, 31 + by - w + Math.round(t * 0.5)],
    [56 + lx + t * 1.5, 34 + by + w],
    [49 + lx + t, 33 + by],
    [44 + lx, 32 + by],
  ];
  g.fillPoly(tail, C.scarfLt);
  g.line(50 + lx + t, 29 + by - w, 57 + lx + t * 1.5, 31 + by + w, C.scarfHi);
  g.line(49 + lx + t, 32 + by, 56 + lx + t * 1.5, 33 + by + w, C.scarfMd);
  g.line(57 + lx + t * 1.5, 33 + by + w, 62 + lx + t * 2, 30 + by - w, C.scarfDk);
  // cream stripe band near the tip
  g.line(58 + lx + t * 1.5, 29 + by + w, 59 + lx + t * 1.5, 33 + by + w, C.creamLt);
  g.px(63 + lx + t * 2, 29 + by - w, C.creamHi);
  // front hanging scarf tail
  g.fillPoly(
    [
      [34 + lx, 31 + by],
      [38 + lx, 31 + by],
      [38 + lx + Math.round(w * 0.5), 38 + by],
      [35 + lx + Math.round(w * 0.5), 39 + by],
      [34 + lx, 36 + by],
    ],
    C.scarfMd,
  );
  g.vline(35 + lx, 32 + by, 36 + by, C.scarfLt);
  g.hline(35 + lx, 37 + lx, 37 + by, C.creamLt);
  return g;
}

// ---------------------------------------------------------------------------
// Torso, tunic, cloak
// ---------------------------------------------------------------------------
function drawTorso(p: GalePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;

  // cloak hanging behind the body (sides)
  g.fillPoly(
    [
      [30 + lx, 30 + by],
      [46 + lx, 30 + by],
      [49 + lx, 50 + by],
      [46 + lx, 52 + by],
      [30 + lx, 52 + by],
      [27 + lx, 50 + by],
    ],
    C.cloakMd,
  );
  g.vline(28 + lx, 36 + by, 49 + by, C.cloakLt);
  g.vline(48 + lx, 36 + by, 49 + by, C.cloakDk);
  g.hline(30 + lx, 46 + lx, 51 + by, C.cloakDk);

  // leather tunic
  g.fillPoly(
    [
      [32 + lx, 31 + by],
      [44 + lx, 31 + by],
      [45 + lx, 46 + by],
      [31 + lx, 46 + by],
    ],
    C.tunicMd,
  );
  g.vline(33 + lx, 32 + by, 45 + by, C.tunicLt);
  g.vline(34 + lx, 33 + by, 40 + by, C.tunicHi);
  g.vline(43 + lx, 32 + by, 45 + by, C.tunicDk);
  // laced front
  g.vline(38 + lx, 32 + by, 38 + by, C.tunicDk);
  g.px(37 + lx, 33 + by, C.creamLt);
  g.px(39 + lx, 35 + by, C.creamLt);
  g.px(37 + lx, 37 + by, C.creamLt);
  // belt
  g.rect(31 + lx, 42 + by, 14, 3, C.leathDk);
  g.hline(31 + lx, 44 + lx, 42 + by, C.leathLt);
  g.rect(37 + lx, 42 + by, 3, 3, C.goldLt);
  g.px(38 + lx, 43 + by, C.goldMd);
  // tunic skirt hem
  g.fillPoly(
    [
      [31 + lx, 45 + by],
      [45 + lx, 45 + by],
      [46 + lx, 50 + by],
      [30 + lx, 50 + by],
    ],
    C.tunicMd,
  );
  g.hline(30 + lx, 46 + lx, 50 + by, C.tunicDk);
  g.vline(32 + lx, 46 + by, 49 + by, C.tunicLt);
  // cloak clasp
  g.px(32 + lx, 31 + by, C.goldLt);
  g.px(44 + lx, 31 + by, C.goldMd);
  return g;
}

// ---------------------------------------------------------------------------
// Arms
// ---------------------------------------------------------------------------
function drawBowArm(p: GalePose): PixelCanvas {
  // viewer-left arm holding the bow forward
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  const sx = 31 + lx;
  const sy = 32 + by;
  let hx = 24 + lx + p.bowDx;
  let hy = 40 + by + p.bowDy;
  if (p.bowMode === 'draw') {
    hx = 23 + lx;
    hy = 36 + by;
  } else if (p.bowMode === 'release' || p.bowMode === 'follow') {
    hx = 22 + lx;
    hy = 35 + by;
  }
  g.thickLine(sx, sy, hx, hy, 2.2, C.cloakMd);
  g.line(sx - 1, sy + 1, hx - 1, hy, C.cloakLt);
  // bracer
  const bx = Math.round(sx + (hx - sx) * 0.7);
  const bry = Math.round(sy + (hy - sy) * 0.7);
  g.thickLine(bx, bry, hx, hy, 2.3, C.leathMd);
  g.px(bx - 1, bry, C.leathLt);
  // hand
  g.rect(hx - 1, hy - 1, 3, 3, C.skinLt);
  g.px(hx - 1, hy - 1, C.skinHi);
  return g;
}

function drawDrawArm(p: GalePose): PixelCanvas {
  // viewer-right arm; draws the string on attack
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  const sx = 45 + lx;
  const sy = 32 + by;
  let hx = 46 + lx - p.armSwing;
  let hy = 41 + by;
  if (p.bowMode === 'draw') {
    hx = 40 + lx;
    hy = 35 + by;
  } else if (p.bowMode === 'release') {
    hx = 47 + lx;
    hy = 33 + by;
  } else if (p.bowMode === 'follow') {
    hx = 49 + lx;
    hy = 35 + by;
  }
  g.thickLine(sx, sy, hx, hy, 2.2, C.cloakMd);
  g.line(sx + 1, sy + 1, hx + 1, hy, C.cloakDk);
  const bx = Math.round(sx + (hx - sx) * 0.65);
  const bry = Math.round(sy + (hy - sy) * 0.65);
  g.thickLine(bx, bry, hx, hy, 2.2, C.leathMd);
  g.rect(hx - 1, hy - 1, 3, 3, C.skinLt);
  g.px(hx, hy - 1, C.skinHi);
  return g;
}

// ---------------------------------------------------------------------------
// Hood & face
// ---------------------------------------------------------------------------
function drawHead(p: GalePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  const ht = p.hoodTail;

  // hood tail / cowl peak swept back to viewer-right
  g.fillPoly(
    [
      [40 + lx, 9 + by],
      [47 + lx + ht, 8 + by - Math.round(ht * 0.3)],
      [50 + lx + ht, 11 + by],
      [45 + lx, 14 + by],
    ],
    C.hoodMd,
  );
  g.line(42 + lx, 9 + by, 48 + lx + ht, 9 + by, C.hoodLt);

  // hood dome
  g.fillPoly(
    [
      [36 + lx, 7 + by],
      [41 + lx, 8 + by],
      [45 + lx, 12 + by],
      [46 + lx, 20 + by],
      [45 + lx, 27 + by],
      [31 + lx, 27 + by],
      [30 + lx, 20 + by],
      [31 + lx, 12 + by],
    ],
    C.hoodLt,
  );
  g.fillPoly(
    [
      [35 + lx, 8 + by],
      [33 + lx, 12 + by],
      [32 + lx, 20 + by],
      [32 + lx, 26 + by],
      [31 + lx, 26 + by],
      [30 + lx, 20 + by],
      [31 + lx, 12 + by],
    ],
    C.hoodHi,
  );
  g.vline(44 + lx, 13 + by, 26 + by, C.hoodMd);
  g.vline(45 + lx, 15 + by, 26 + by, C.hoodDk);
  g.px(37 + lx, 7 + by, C.hoodHi);

  // face opening (shadowed inside hood)
  g.fillPoly(
    [
      [34 + lx, 14 + by],
      [42 + lx, 14 + by],
      [43 + lx, 18 + by],
      [42 + lx, 25 + by],
      [34 + lx, 25 + by],
      [33 + lx, 18 + by],
    ],
    C.hoodDp,
  );
  // face
  g.fillPoly(
    [
      [35 + lx, 16 + by],
      [41 + lx, 16 + by],
      [41 + lx, 23 + by],
      [38 + lx, 25 + by],
      [35 + lx, 23 + by],
    ],
    C.skinLt,
  );
  g.vline(35 + lx, 17 + by, 22 + by, C.skinHi);
  g.vline(41 + lx, 17 + by, 23 + by, C.skinMd);
  g.hline(35 + lx, 41 + lx, 16 + by, C.skinMd); // hood shadow on brow
  // eyes — sharp ranger gaze
  g.rect(36 + lx, 19 + by, 2, 2, C.ink);
  g.rect(39 + lx, 19 + by, 2, 2, C.ink);
  g.px(36 + lx, 19 + by, 0x6fe08a);
  g.px(39 + lx, 19 + by, 0x6fe08a);
  // mouth / chin shade
  g.hline(37 + lx, 39 + lx, 23 + by, C.skinDk);
  // hood rim highlight around face
  g.line(33 + lx, 15 + by, 34 + lx, 25 + by, C.hoodMd);
  g.line(43 + lx, 15 + by, 42 + lx, 25 + by, C.hoodDk);
  return g;
}

// ---------------------------------------------------------------------------
// Sky-falcon companion perched on viewer-right shoulder
// ---------------------------------------------------------------------------
function drawFalcon(p: GalePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY + p.falconBob;
  const wing = p.falconWing;
  const cx = 49 + lx;

  // tail feathers
  g.fillPoly(
    [
      [cx + 1, by + 30],
      [cx + 5, by + 35],
      [cx + 7, by + 36],
      [cx + 3, by + 31],
    ],
    C.falcMd,
  );
  // body
  g.ellipse(cx + 1, by + 28, 4, 5, C.falcLt);
  g.ellipse(cx, by + 29, 2.4, 3.4, C.falcWhite);
  g.px(cx - 1, by + 28, C.falcWhiteDk);
  g.px(cx + 1, by + 30, C.falcWhiteDk);
  // folded wing
  g.fillPoly(
    [
      [cx + 1, by + 25],
      [cx + 5, by + 26 + wing],
      [cx + 5, by + 31 + wing],
      [cx + 2, by + 32],
    ],
    C.falcMd,
  );
  g.line(cx + 3, by + 27 + wing, cx + 4, by + 30 + wing, C.falcDk);
  g.px(cx + 2, by + 26, C.falcHi);
  // head
  g.ellipse(cx, by + 22, 3, 3, C.falcLt);
  g.hline(cx - 2, cx + 1, by + 20, C.falcHi);
  // dark falcon eye-stripe
  g.px(cx - 2, by + 22, C.ink);
  g.px(cx - 1, by + 23, C.falcDk);
  // hooked beak
  g.px(cx - 3, by + 22, C.beak);
  g.px(cx - 4, by + 23, C.beak);
  g.px(cx - 3, by + 23, C.goldMd);
  // feet gripping the pauldron
  g.px(cx - 1, by + 33, C.beak);
  g.px(cx + 1, by + 33, C.beak);
  return g;
}

function drawPauldron(p: GalePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  // leather shoulder guard under the falcon
  g.fillPoly(
    [
      [45 + lx, 30 + by],
      [51 + lx, 30 + by],
      [53 + lx, 33 + by],
      [51 + lx, 35 + by],
      [45 + lx, 35 + by],
    ],
    C.leathMd,
  );
  g.hline(46 + lx, 51 + lx, 30 + by, C.leathLt);
  g.hline(46 + lx, 52 + lx, 34 + by, C.leathDk);
  return g;
}

// ---------------------------------------------------------------------------
// Longbow + wind arrow
// ---------------------------------------------------------------------------
function drawBow(p: GalePose): { bow: PixelCanvas; fx: PixelCanvas | null } {
  const g = new PixelCanvas(W, H);
  let fx: PixelCanvas | null = null;
  const lx = p.leanX;
  const by = p.bobY;
  let gx = 23 + lx + p.bowDx;
  let gy = 40 + by + p.bowDy;
  if (p.bowMode !== 'idle') {
    gx = p.bowMode === 'draw' ? 23 + lx : 22 + lx;
    gy = p.bowMode === 'draw' ? 36 + by : 35 + by;
  }
  const topY = gy - 15;
  const botY = gy + 15;

  // recurve limbs (curved toward viewer-left at tips)
  const limb = (y0: number, y1: number): void => {
    const steps = Math.abs(y1 - y0);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const y = y0 + (y1 - y0) * t;
      const curve = Math.sin(t * Math.PI) * 3.2 - Math.pow(t, 3) * 1.5;
      const x = gx - curve;
      g.px(x, y, C.bowLt);
      g.px(x + 1, y, C.bowMd);
      g.px(x - 1, y, C.bowHi);
    }
  };
  limb(gy - 2, topY + 2);
  limb(gy + 2, botY - 2);
  // recurve tips curling forward
  g.line(gx - 1, topY + 2, gx + 1, topY, C.bowMd);
  g.px(gx + 1, topY - 1, C.goldLt);
  g.line(gx - 1, botY - 2, gx + 1, botY, C.bowMd);
  g.px(gx + 1, botY + 1, C.goldLt);
  // grip
  g.rect(gx - 1, gy - 2, 3, 5, C.leathDk);
  g.vline(gx - 1, gy - 2, gy + 2, C.leathLt);

  const tipTop: [number, number] = [gx + 1, topY - 1];
  const tipBot: [number, number] = [gx + 1, botY + 1];

  if (p.bowMode === 'draw') {
    const nx = 40 + lx;
    const ny = 35 + by;
    g.line(tipTop[0], tipTop[1], nx, ny, C.windLt, true);
    g.line(nx, ny, tipBot[0], tipBot[1], C.windLt, true);
    // nocked arrow pointing viewer-left
    g.hline(gx - 2, nx, ny, C.creamLt);
    g.px(gx - 3, ny, C.windHi, true);
    g.px(gx - 4, ny, C.windLt, true);
    g.px(nx, ny - 1, C.windMd, true);
    g.px(nx, ny + 1, C.windMd, true);
  } else {
    g.line(tipTop[0], tipTop[1], tipBot[0], tipBot[1], C.creamMd);
  }

  if (p.bowMode === 'release' || p.bowMode === 'follow') {
    fx = new PixelCanvas(W, H);
    const ay = gy - 1;
    const ax = p.bowMode === 'release' ? gx - 8 : gx - 14;
    // wind arrow in flight
    fx.hline(ax, ax + 7, ay, C.creamLt);
    fx.px(ax - 1, ay, C.windHi, true);
    fx.px(ax - 2, ay, C.windLt, true);
    fx.px(ax - 1, ay - 1, C.windMd, true);
    fx.px(ax - 1, ay + 1, C.windMd, true);
    fx.px(ax + 7, ay - 1, C.windLt, true);
    fx.px(ax + 7, ay + 1, C.windLt, true);
    // wind gust arc sweeping out ahead of the arrow
    const r = p.bowMode === 'release' ? 7 : 10;
    for (let a = -1.2; a <= 1.2; a += 0.12) {
      const x = ax - 3 - Math.cos(a) * r * 0.55;
      const y = ay + Math.sin(a) * r;
      fx.px(x, y, Math.abs(a) < 0.6 ? C.windHi : C.windLt, true);
      fx.px(x + 1, y, C.windMd, true);
    }
    // trailing wind streaks
    fx.hline(ax + 2, ax + 9, ay - 3, C.windLt, true);
    fx.hline(ax + 3, ax + 8, ay + 3, C.windMd, true);
    if (p.bowMode === 'follow') {
      fx.hline(ax + 6, ax + 14, ay - 5, C.windMd, true);
      fx.hline(ax + 7, ax + 13, ay + 5, C.windDk, true);
    }
  }
  return { bow: g, fx };
}

// ---------------------------------------------------------------------------
// Frame composition
// ---------------------------------------------------------------------------
function renderGaleFrame(p: GalePose): SpriteFrame {
  const canvas = new PixelCanvas(W, H);
  canvas.stampOutlined(drawScarf(p));
  const hipY = 48 + p.bobY;
  canvas.stampOutlined(drawLeg(41, hipY, p.legVR, false));
  canvas.stampOutlined(drawLeg(34, hipY, p.legVL, true));
  canvas.stampOutlined(drawTorso(p));
  canvas.stampOutlined(drawDrawArm(p));
  canvas.stampOutlined(drawBowArm(p));
  canvas.stampOutlined(drawPauldron(p));
  canvas.stampOutlined(drawHead(p));
  canvas.stampOutlined(drawFalcon(p));
  const { bow, fx } = drawBow(p);
  canvas.stampOutlined(bow);
  if (fx) canvas.stampRaw(fx);
  return canvas.toTextures();
}

interface GaleFrames {
  idle: SpriteFrame[];
  walk: SpriteFrame[];
  attack: SpriteFrame[];
}

let cache: GaleFrames | null = null;

function base(over: Partial<GalePose>): GalePose {
  return {
    bobY: 0,
    leanX: 0,
    scarfWave: 0,
    scarfTrail: 0,
    falconBob: 0,
    falconWing: 0,
    hoodTail: 0,
    legVL: 'stand',
    legVR: 'stand',
    bowMode: 'idle',
    bowDx: 0,
    bowDy: 0,
    armSwing: 0,
    ...over,
  };
}

export function getGaleTamerFrames(): GaleFrames {
  if (cache) return cache;
  const idle = [
    base({}),
    base({ bobY: -1, scarfWave: 1, falconBob: -1, bowDy: -1, hoodTail: 1 }),
    base({ bobY: -1, scarfWave: 2, falconBob: 0, falconWing: -1, bowDy: -1, hoodTail: 1 }),
    base({ scarfWave: 1, falconBob: 0, hoodTail: 0 }),
  ].map(renderGaleFrame);

  const walk = [
    base({
      bobY: -2, leanX: -2, scarfWave: 1, scarfTrail: 2, hoodTail: 2, falconBob: -1,
      legVL: 'front', legVR: 'back', bowDx: -1, bowDy: 1, armSwing: -2,
    }),
    base({
      bobY: -1, leanX: -1, scarfWave: 0, scarfTrail: 2, hoodTail: 1,
      legVL: 'passFront', legVR: 'passBack', armSwing: 0,
    }),
    base({
      bobY: -2, leanX: -2, scarfWave: 2, scarfTrail: 3, hoodTail: 2, falconBob: -1, falconWing: -1,
      legVL: 'back', legVR: 'front', bowDx: 1, bowDy: -1, armSwing: 2,
    }),
    base({
      bobY: -1, leanX: -1, scarfWave: 1, scarfTrail: 2, hoodTail: 1,
      legVL: 'passBack', legVR: 'passFront', armSwing: 0,
    }),
  ].map(renderGaleFrame);

  const attack = [
    base({ bobY: -1, leanX: 1, scarfWave: 1, legVL: 'brace', legVR: 'brace', bowMode: 'draw', falconWing: -1 }),
    base({ bobY: 0, leanX: -1, scarfWave: 2, scarfTrail: 1, legVL: 'brace', legVR: 'brace', bowMode: 'release', falconWing: -2, hoodTail: 1 }),
    base({ bobY: 0, leanX: -1, scarfWave: 1, legVL: 'stand', legVR: 'stand', bowMode: 'follow', hoodTail: 1 }),
  ].map(renderGaleFrame);

  cache = { idle, walk, attack };
  return cache;
}

export function createGaleTamerHD2DModel(): HeroModelHandle {
  const frames = getGaleTamerFrames();
  const rig = createHD2DSpriteRig(
    { name: 'hero_gale_tamer', width: W, height: H, shadowRadius: 0.58, userData: { classId: 'gale_tamer' } },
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
    rig.setGlow(0.86 + Math.sin(timeSec * 5.0) * 0.14);
  };

  return {
    group: rig.group,
    animate,
    flashHit: () => rig.flashHit(),
    updateFlash: (dt: number) => rig.decayFlash(Math.max(0, dt)),
    dispose: () => rig.dispose(),
  };
}
