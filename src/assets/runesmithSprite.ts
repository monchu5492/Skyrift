import * as THREE from 'three';
import type { HeroModelHandle } from './heroModels';
import { PixelCanvas, SpriteFrame, createHD2DSpriteRig, createClock } from './hd2dSpriteBase';

/**
 * Runesmith — HD-2D pixel-art sprite rig in the approved Sky-Knight style.
 * Stocky armored artificer (~1.85u): broad brass/copper pauldrons, heavy
 * leather smithing apron, glowing cyan visor goggles and a chunky rune-forged
 * warhammer with a glowing cyan runic core.
 */

const W = 72;
const H = 72;

const C = {
  ink: 0x1e1926,

  brassHi: 0xffe39a,
  brassLt: 0xf0b955,
  brassMd: 0xc8872f,
  brassDk: 0x8a5418,
  brassDp: 0x5a3410,

  copperLt: 0xe08a55,
  copperMd: 0xb5623a,
  copperDk: 0x7c3d24,

  ironHi: 0xd5dbe4,
  ironLt: 0xaab3c2,
  ironMd: 0x7c8698,
  ironDk: 0x535c6e,
  ironDp: 0x363d4c,

  apronHi: 0xb07a48,
  apronLt: 0x8e5c32,
  apronMd: 0x6c4322,
  apronDk: 0x472a14,

  shirtLt: 0x6a5a70,
  shirtMd: 0x4c4054,
  shirtDk: 0x322a3a,

  pantsLt: 0x5d5666,
  pantsMd: 0x433d4c,
  pantsDk: 0x2c2834,

  bootLt: 0x6e4a30,
  bootMd: 0x4e3320,
  bootDk: 0x301e12,

  skinHi: 0xffdcb4,
  skinLt: 0xefb98a,
  skinMd: 0xcc8e62,
  skinDk: 0x9a6242,

  hairLt: 0xc8643a,
  hairMd: 0x9c4526,
  hairDk: 0x6a2c18,

  cyanHi: 0xeaffff,
  cyanLt: 0x7ef9ff,
  cyanMd: 0x2cc4ff,
  cyanDk: 0x1480c8,

  sparkHi: 0xfff6c8,
  sparkLt: 0xffc85a,
} as const;

type LegRole = 'stand' | 'front' | 'back' | 'passFront' | 'passBack' | 'brace';
type HammerMode = 'idle' | 'windup' | 'slam' | 'recover';

interface RunePose {
  bobY: number;
  leanX: number;
  glowBright: boolean;
  legVL: LegRole;
  legVR: LegRole;
  hammer: HammerMode;
  hammerSwing: number;
  armSwing: number;
}

function drawLeg(hipX: number, hipY: number, role: LegRole, viewerLeft: boolean): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const dir = viewerLeft ? -1 : 1;

  const boot = (ax: number, by: number): void => {
    if (viewerLeft) {
      g.fillPoly(
        [
          [ax - 3, by],
          [ax + 3, by],
          [ax + 3, by + 5],
          [ax - 6, by + 5],
          [ax - 7, by + 4],
          [ax - 5, by + 1],
        ],
        C.bootMd,
      );
      g.hline(ax - 3, ax + 3, by, C.ironMd); // iron toe-cap band
      g.line(ax - 5, by + 2, ax - 1, by + 1, C.bootLt);
      g.hline(ax - 6, ax + 3, by + 5, C.bootDk);
      g.px(ax - 6, by + 3, C.ironLt);
    } else {
      g.fillPoly(
        [
          [ax - 3, by],
          [ax + 3, by],
          [ax + 5, by + 1],
          [ax + 7, by + 4],
          [ax + 6, by + 5],
          [ax - 3, by + 5],
        ],
        C.bootMd,
      );
      g.hline(ax - 3, ax + 3, by, C.ironMd);
      g.line(ax - 1, by + 1, ax + 5, by + 2, C.bootLt);
      g.hline(ax - 3, ax + 6, by + 5, C.bootDk);
      g.px(ax + 6, by + 3, C.ironLt);
    }
  };

  if (role === 'stand' || role === 'brace') {
    const splay = dir * (role === 'brace' ? 4 : 3);
    g.fillPoly(
      [
        [hipX - 3, hipY],
        [hipX + 3, hipY],
        [hipX + 3 + splay * 0.5, hipY + 10],
        [hipX - 3 + splay * 0.5, hipY + 10],
      ],
      C.pantsMd,
    );
    g.line(hipX - 3, hipY + 1, hipX - 3 + splay * 0.5, hipY + 9, C.pantsLt);
    g.line(hipX + 2, hipY + 1, hipX + 2 + splay * 0.5, hipY + 9, C.pantsDk);
    const ax = hipX + splay;
    // iron knee plate
    g.rect(hipX - 2 + splay * 0.4, hipY + 5, 5, 3, C.ironMd);
    g.hline(hipX - 2 + splay * 0.4, hipX + 1 + splay * 0.4, hipY + 5, C.ironLt);
    // Continue the trouser shin down into the boot cuff so the boot never floats
    // below a transparent gap (stand + brace/attack stances).
    const shinTop = hipY + 9;
    const shinBot = 65;
    g.fillPoly(
      [
        [hipX - 3 + splay * 0.5, shinTop],
        [hipX + 3 + splay * 0.5, shinTop],
        [ax + 3, shinBot],
        [ax - 3, shinBot],
      ],
      C.pantsMd,
    );
    g.line(hipX - 3 + splay * 0.5, shinTop + 1, ax - 3, shinBot - 1, C.pantsLt);
    g.line(hipX + 2 + splay * 0.5, shinTop + 1, ax + 2, shinBot - 1, C.pantsDk);
    boot(ax, 64);
    return g;
  }

  const front = role === 'front' || role === 'passFront';
  const peak = role === 'front' || role === 'back';
  if (front) {
    const reach = peak ? 6 : 3;
    const kneeX = hipX + dir * (peak ? 4 : 2);
    const kneeY = hipY + 6;
    const ankleX = hipX + dir * reach;
    g.fillPoly(
      [
        [hipX - 3, hipY],
        [hipX + 3, hipY],
        [kneeX + 3, kneeY + 1],
        [kneeX - 3, kneeY + 1],
      ],
      C.pantsMd,
    );
    g.line(hipX - 2, hipY + 1, kneeX - 2, kneeY, C.pantsLt);
    g.rect(kneeX - 2, kneeY - 1, 5, 3, C.ironMd);
    g.hline(kneeX - 2, kneeX + 2, kneeY - 1, C.ironLt);
    g.fillPoly(
      [
        [kneeX - 3, kneeY + 2],
        [kneeX + 3, kneeY + 2],
        [ankleX + 3, 65],
        [ankleX - 3, 65],
      ],
      C.pantsMd,
    );
    g.line(kneeX - 3, kneeY + 3, ankleX - 3, 64, C.pantsLt);
    boot(ankleX, 64);
  } else if (role === 'back') {
    const kneeX = hipX - dir * 3;
    const kneeY = hipY + 6;
    const ankleX = hipX + dir * 7;
    const ankleY = 62;
    g.fillPoly(
      [
        [hipX - 3, hipY],
        [hipX + 3, hipY],
        [kneeX + 3, kneeY + 1],
        [kneeX - 3, kneeY],
      ],
      C.pantsDk,
    );
    g.fillPoly(
      [
        [kneeX - 3, kneeY],
        [kneeX + 2, kneeY + 1],
        [ankleX + 2, ankleY + 2],
        [ankleX - 2, ankleY + 2],
      ],
      C.pantsMd,
    );
    g.line(kneeX - 2, kneeY + 1, ankleX - 1, ankleY + 1, C.pantsLt);
    // heavy boot lifted, toe pointing down
    const bx = ankleX;
    if (viewerLeft) {
      g.fillPoly(
        [
          [bx - 3, ankleY - 1],
          [bx + 2, ankleY],
          [bx + 4, ankleY + 3],
          [bx + 2, ankleY + 6],
          [bx - 2, ankleY + 4],
        ],
        C.bootMd,
      );
      g.px(bx + 2, ankleY + 5, C.bootDk);
      g.hline(bx - 2, bx + 2, ankleY, C.ironMd);
    } else {
      g.fillPoly(
        [
          [bx + 3, ankleY - 1],
          [bx - 2, ankleY],
          [bx - 4, ankleY + 3],
          [bx - 2, ankleY + 6],
          [bx + 2, ankleY + 4],
        ],
        C.bootMd,
      );
      g.px(bx - 2, ankleY + 5, C.bootDk);
      g.hline(bx - 2, bx + 2, ankleY, C.ironMd);
    }
  } else {
    const kneeX = hipX - dir * 1;
    const ankleX = hipX + dir * 3;
    g.fillPoly(
      [
        [hipX - 3, hipY],
        [hipX + 3, hipY],
        [kneeX + 3, hipY + 6],
        [kneeX - 3, hipY + 6],
      ],
      C.pantsMd,
    );
    g.line(hipX - 3, hipY + 1, kneeX - 3, hipY + 5, C.pantsLt);
    g.fillPoly(
      [
        [kneeX - 3, hipY + 6],
        [kneeX + 3, hipY + 6],
        [ankleX + 3, hipY + 11],
        [ankleX - 3, hipY + 11],
      ],
      C.pantsDk,
    );
    boot(ankleX, hipY + 10);
  }
  return g;
}

function drawTorso(p: RunePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  // broad barrel chest in dark work shirt
  g.fillPoly(
    [
      [28 + lx, 31 + by],
      [46 + lx, 31 + by],
      [48 + lx, 40 + by],
      [46 + lx, 49 + by],
      [28 + lx, 49 + by],
      [26 + lx, 40 + by],
    ],
    C.shirtMd,
  );
  g.vline(28 + lx, 33 + by, 47 + by, C.shirtLt);
  g.vline(46 + lx, 33 + by, 47 + by, C.shirtDk);

  // heavy leather smithing apron
  g.fillPoly(
    [
      [32 + lx, 32 + by],
      [42 + lx, 32 + by],
      [44 + lx, 36 + by],
      [46 + lx, 52 + by],
      [28 + lx, 52 + by],
      [30 + lx, 36 + by],
    ],
    C.apronMd,
  );
  g.vline(31 + lx, 37 + by, 51 + by, C.apronLt);
  g.vline(32 + lx, 38 + by, 46 + by, C.apronHi);
  g.vline(44 + lx, 37 + by, 51 + by, C.apronDk);
  g.hline(28 + lx, 46 + lx, 52 + by, C.apronDk);
  // apron straps
  g.line(33 + lx, 32 + by, 32 + lx, 28 + by, C.apronDk);
  g.line(41 + lx, 32 + by, 42 + lx, 28 + by, C.apronDk);
  // apron pocket + brass rivets
  g.rect(34 + lx, 43 + by, 7, 5, C.apronDk);
  g.hline(34 + lx, 40 + lx, 43 + by, C.apronLt);
  g.px(30 + lx, 37 + by, C.brassLt);
  g.px(44 + lx, 37 + by, C.brassMd);
  // tool belt
  g.rect(27 + lx, 47 + by, 20, 3, C.bootDk);
  g.hline(27 + lx, 46 + lx, 47 + by, C.bootLt);
  g.rect(36 + lx, 47 + by, 3, 3, C.brassLt);
  g.px(37 + lx, 48 + by, C.cyanMd, p.glowBright);
  // small hanging hammer loop / tongs
  g.vline(30 + lx, 50 + by, 53 + by, C.ironMd);
  return g;
}

function drawArmFree(p: RunePose): PixelCanvas {
  // viewer-left arm (off hand), swings opposite the hammer
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  const sx = 27 + lx;
  const sy = 34 + by;
  let hx = 25 + lx + p.armSwing;
  let hy = 45 + by;
  if (p.hammer === 'windup') {
    hx = 24 + lx;
    hy = 40 + by;
  } else if (p.hammer === 'slam') {
    hx = 26 + lx;
    hy = 44 + by;
  }
  // rolled sleeve
  g.thickLine(sx, sy, (sx + hx) / 2, (sy + hy) / 2, 2.8, C.shirtMd);
  g.thickLine((sx + hx) / 2, (sy + hy) / 2, hx, hy, 2.6, C.skinMd);
  g.line(sx - 2, sy + 1, hx - 2, hy - 1, C.skinLt);
  // leather bracer
  g.thickLine((sx + hx) / 2 + 0.5, (sy + hy) / 2 + 1, hx, hy - 1, 2.6, C.apronMd);
  // big fist
  g.rect(hx - 2, hy - 1, 5, 4, C.skinLt);
  g.hline(hx - 2, hx + 2, hy + 2, C.skinDk);
  g.px(hx - 2, hy - 1, C.skinHi);
  return g;
}

function hammerAnchor(p: RunePose): { hx: number; hy: number; mode: HammerMode } {
  const lx = p.leanX;
  const by = p.bobY;
  switch (p.hammer) {
    case 'windup':
      return { hx: 50 + lx, hy: 24 + by, mode: p.hammer };
    case 'slam':
      return { hx: 50 + lx, hy: 50 + by, mode: p.hammer };
    case 'recover':
      return { hx: 51 + lx, hy: 46 + by, mode: p.hammer };
    default:
      return { hx: 51 + lx - p.hammerSwing, hy: 44 + by, mode: p.hammer };
  }
}

function drawHammerArm(p: RunePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  const sx = 47 + lx;
  const sy = 34 + by;
  const { hx, hy } = hammerAnchor(p);
  g.thickLine(sx, sy, (sx + hx) / 2, (sy + hy) / 2, 2.9, C.shirtMd);
  g.thickLine((sx + hx) / 2, (sy + hy) / 2, hx, hy, 2.6, C.skinMd);
  g.line(sx + 2, sy + 1, hx + 2, hy, C.skinDk);
  g.thickLine((sx + hx) / 2, (sy + hy) / 2 + 1, hx, hy - 1, 2.5, C.apronMd);
  g.rect(hx - 2, hy - 2, 5, 4, C.skinLt);
  g.px(hx - 2, hy - 2, C.skinHi);
  return g;
}

function drawPauldrons(p: RunePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  const lift = p.hammer === 'windup' ? -2 : 0;
  // viewer-left pauldron
  g.fillPoly(
    [
      [22 + lx, 32 + by],
      [26 + lx, 28 + by],
      [32 + lx, 29 + by],
      [33 + lx, 34 + by],
      [30 + lx, 37 + by],
      [23 + lx, 36 + by],
    ],
    C.brassMd,
  );
  g.line(24 + lx, 31 + by, 27 + lx, 29 + by, C.brassHi);
  g.hline(25 + lx, 31 + lx, 30 + by, C.brassLt);
  g.hline(23 + lx, 31 + lx, 36 + by, C.brassDk);
  g.px(25 + lx, 34 + by, C.brassLt);
  g.px(30 + lx, 33 + by, C.copperLt);
  // viewer-right pauldron
  g.fillPoly(
    [
      [42 + lx, 29 + by + lift],
      [48 + lx, 28 + by + lift],
      [52 + lx, 32 + by + lift],
      [51 + lx, 36 + by + lift],
      [44 + lx, 37 + by + lift],
      [41 + lx, 34 + by + lift],
    ],
    C.brassMd,
  );
  g.hline(43 + lx, 49 + lx, 30 + by + lift, C.brassLt);
  g.px(44 + lx, 29 + by + lift, C.brassHi);
  g.hline(43 + lx, 51 + lx, 36 + by + lift, C.brassDk);
  g.px(49 + lx, 33 + by + lift, C.copperLt);
  // rivets
  g.px(27 + lx, 33 + by, C.ironHi);
  g.px(47 + lx, 33 + by + lift, C.ironHi);
  return g;
}

function drawHead(p: RunePose): PixelCanvas {
  const g = new PixelCanvas(W, H);
  const lx = p.leanX;
  const by = p.bobY;
  // head
  g.fillPoly(
    [
      [32 + lx, 17 + by],
      [42 + lx, 17 + by],
      [43 + lx, 22 + by],
      [42 + lx, 28 + by],
      [38 + lx, 30 + by],
      [33 + lx, 28 + by],
      [31 + lx, 22 + by],
    ],
    C.skinLt,
  );
  g.vline(32 + lx, 20 + by, 26 + by, C.skinHi);
  g.vline(42 + lx, 20 + by, 27 + by, C.skinMd);
  // ruddy beard
  g.fillPoly(
    [
      [33 + lx, 24 + by],
      [42 + lx, 24 + by],
      [42 + lx, 28 + by],
      [38 + lx, 31 + by],
      [33 + lx, 28 + by],
    ],
    C.hairMd,
  );
  g.hline(34 + lx, 36 + lx, 25 + by, C.hairLt);
  g.px(38 + lx, 26 + by, C.skinMd); // mouth
  g.hline(36 + lx, 40 + lx, 29 + by, C.hairDk);
  // hair at sides
  g.rect(31 + lx, 18 + by, 2, 6, C.hairMd);
  g.rect(42 + lx, 18 + by, 2, 6, C.hairDk);

  // leather cap under goggles
  g.fillPoly(
    [
      [31 + lx, 17 + by],
      [33 + lx, 13 + by],
      [41 + lx, 13 + by],
      [44 + lx, 17 + by],
      [43 + lx, 19 + by],
      [31 + lx, 19 + by],
    ],
    C.apronMd,
  );
  g.hline(33 + lx, 40 + lx, 14 + by, C.apronLt);
  g.hline(31 + lx, 43 + lx, 18 + by, C.apronDk);

  // brass goggle strap
  g.hline(31 + lx, 43 + lx, 20 + by, 0x3a2616);
  // glowing cyan visor goggles
  const glow = p.glowBright;
  g.rect(32 + lx, 19 + by, 11, 5, C.brassDk);
  g.rect(33 + lx, 20 + by, 4, 3, glow ? C.cyanLt : C.cyanMd, true);
  g.rect(38 + lx, 20 + by, 4, 3, glow ? C.cyanLt : C.cyanMd, true);
  g.px(33 + lx, 20 + by, C.cyanHi, true);
  g.px(38 + lx, 20 + by, C.cyanHi, true);
  g.px(36 + lx, 21 + by, C.cyanLt, true);
  g.hline(32 + lx, 42 + lx, 19 + by, C.brassLt);
  g.vline(37 + lx, 20 + by, 22 + by, C.brassMd);
  return g;
}

function drawHammer(p: RunePose): { hammer: PixelCanvas; fx: PixelCanvas | null } {
  const g = new PixelCanvas(W, H);
  let fx: PixelCanvas | null = null;
  const { hx, hy } = hammerAnchor(p);
  const glow = p.glowBright || p.hammer === 'windup' || p.hammer === 'slam';

  if (p.hammer === 'windup') {
    // raised overhead: handle goes up-left from hand to head above
    g.thickLine(hx, hy, hx - 6, hy - 14, 1.3, C.apronMd);
    g.line(hx - 1, hy, hx - 7, hy - 14, C.apronLt);
    const cx = hx - 7;
    const cy = hy - 17;
    g.rect(cx - 7, cy - 4, 15, 9, C.ironMd);
    g.hline(cx - 7, cx + 7, cy - 4, C.ironHi);
    g.hline(cx - 7, cx + 7, cy + 4, C.ironDp);
    g.vline(cx - 7, cy - 3, cy + 3, C.ironLt);
    g.vline(cx + 7, cy - 3, cy + 3, C.ironDk);
    g.rect(cx - 2, cy - 2, 5, 5, C.brassMd);
    g.rect(cx - 1, cy - 1, 3, 3, C.cyanLt, true);
    g.px(cx, cy, C.cyanHi, true);
    // brass bands
    g.vline(cx - 4, cy - 3, cy + 3, C.brassLt);
    g.vline(cx + 4, cy - 3, cy + 3, C.brassMd);
  } else if (p.hammer === 'slam') {
    // slammed down in front: handle diagonal down-left to head near ground
    g.thickLine(hx, hy, hx - 9, hy + 9, 1.3, C.apronMd);
    g.line(hx - 1, hy, hx - 10, hy + 9, C.apronLt);
    const cx = hx - 11;
    const cy = hy + 12;
    g.rect(cx - 7, cy - 4, 15, 9, C.ironMd);
    g.hline(cx - 7, cx + 7, cy - 4, C.ironHi);
    g.hline(cx - 7, cx + 7, cy + 4, C.ironDp);
    g.rect(cx - 2, cy - 2, 5, 5, C.brassMd);
    g.rect(cx - 1, cy - 1, 3, 3, C.cyanLt, true);
    g.px(cx, cy, C.cyanHi, true);
    g.vline(cx - 4, cy - 3, cy + 3, C.brassLt);
    g.vline(cx + 4, cy - 3, cy + 3, C.brassMd);
    // cyan spark burst
    fx = new PixelCanvas(W, H);
    const sx = cx;
    const sy = cy + 5;
    const rays: [number, number][] = [
      [-9, -2], [-7, -6], [-3, -8], [3, -8], [7, -6], [10, -2], [-11, 1], [12, 1],
    ];
    for (const [dx, dy] of rays) {
      fx.line(sx + dx * 0.4, sy + dy * 0.4, sx + dx, sy + dy, C.cyanLt, true);
      fx.px(sx + dx, sy + dy, C.cyanHi, true);
    }
    fx.hline(sx - 12, sx + 13, sy + 1, C.cyanMd, true);
    fx.px(sx - 5, sy - 4, C.sparkHi, true);
    fx.px(sx + 6, sy - 5, C.sparkLt, true);
    fx.px(sx + 1, sy - 7, C.sparkHi, true);
  } else {
    // held down at side: long haft from the fist down to a chunky rune-forged head
    const down = p.hammer === 'recover' ? 1 : 0;
    const swing = p.hammerSwing;
    g.thickLine(hx, hy - 8, hx + 2 + swing, hy + 14 + down, 1.4, C.apronMd);
    g.line(hx - 1, hy - 8, hx + 1 + swing, hy + 14 + down, C.apronLt);
    g.px(hx, hy - 9, C.brassLt);
    const cx = hx + 2 + swing;
    const cy = hy + 17 + down;
    // hammer head: wide iron block with brass cheeks and glowing cyan rune core
    g.fillPoly(
      [
        [cx - 9, cy - 5],
        [cx + 9, cy - 5],
        [cx + 10, cy - 3],
        [cx + 10, cy + 4],
        [cx + 9, cy + 5],
        [cx - 9, cy + 5],
        [cx - 10, cy + 4],
        [cx - 10, cy - 3],
      ],
      C.ironMd,
    );
    g.hline(cx - 9, cx + 9, cy - 5, C.ironHi);
    g.hline(cx - 8, cx + 4, cy - 4, C.ironLt);
    g.hline(cx - 9, cx + 9, cy + 5, C.ironDp);
    g.vline(cx - 10, cy - 3, cy + 4, C.ironLt);
    g.vline(cx + 10, cy - 3, cy + 4, C.ironDk);
    // brass cheek bands
    g.rect(cx - 7, cy - 4, 2, 9, C.brassMd);
    g.vline(cx - 7, cy - 4, cy + 3, C.brassLt);
    g.rect(cx + 6, cy - 4, 2, 9, C.brassMd);
    g.vline(cx + 6, cy - 4, cy + 3, C.brassDk);
    // rune core
    g.rect(cx - 3, cy - 3, 6, 7, C.brassDk);
    g.rect(cx - 2, cy - 2, 4, 5, glow ? C.cyanLt : C.cyanMd, true);
    g.vline(cx - 1, cy - 2, cy + 2, glow ? C.cyanHi : C.cyanLt, true);
    g.px(cx, cy, C.cyanHi, true);
  }
  return { hammer: g, fx };
}

function renderRuneFrame(p: RunePose): SpriteFrame {
  const canvas = new PixelCanvas(W, H);
  const hipY = 50 + p.bobY;
  canvas.stampOutlined(drawLeg(42, hipY, p.legVR, false));
  canvas.stampOutlined(drawLeg(32, hipY, p.legVL, true));
  canvas.stampOutlined(drawTorso(p));
  canvas.stampOutlined(drawArmFree(p));
  canvas.stampOutlined(drawHammerArm(p));
  if (p.hammer !== 'windup') {
    const { hammer, fx } = drawHammer(p);
    canvas.stampOutlined(hammer);
    if (fx) canvas.stampRaw(fx);
  }
  canvas.stampOutlined(drawPauldrons(p));
  canvas.stampOutlined(drawHead(p));
  if (p.hammer === 'windup') {
    const { hammer } = drawHammer(p);
    canvas.stampOutlined(hammer);
  }
  return canvas.toTextures();
}

interface RuneFrames {
  idle: SpriteFrame[];
  walk: SpriteFrame[];
  attack: SpriteFrame[];
}

let cache: RuneFrames | null = null;

function base(over: Partial<RunePose>): RunePose {
  return {
    bobY: 0,
    leanX: 0,
    glowBright: false,
    legVL: 'stand',
    legVR: 'stand',
    hammer: 'idle',
    hammerSwing: 0,
    armSwing: 0,
    ...over,
  };
}

export function getRunesmithFrames(): RuneFrames {
  if (cache) return cache;
  const idle = [
    base({}),
    base({ bobY: -1, glowBright: true }),
    base({ bobY: -1, glowBright: true }),
    base({ glowBright: false }),
  ].map(renderRuneFrame);
  const walk = [
    base({ bobY: -1, leanX: -2, legVL: 'front', legVR: 'back', hammerSwing: -2, armSwing: 2, glowBright: true }),
    base({ bobY: 0, leanX: -1, legVL: 'passFront', legVR: 'passBack', hammerSwing: 0, armSwing: 0 }),
    base({ bobY: -1, leanX: -2, legVL: 'back', legVR: 'front', hammerSwing: 2, armSwing: -2, glowBright: true }),
    base({ bobY: 0, leanX: -1, legVL: 'passBack', legVR: 'passFront', hammerSwing: 0, armSwing: 0 }),
  ].map(renderRuneFrame);
  const attack = [
    base({ bobY: -1, leanX: 1, legVL: 'brace', legVR: 'brace', hammer: 'windup', glowBright: true }),
    base({ bobY: 1, leanX: -2, legVL: 'brace', legVR: 'brace', hammer: 'slam', glowBright: true }),
    base({ bobY: 0, leanX: -1, legVL: 'stand', legVR: 'stand', hammer: 'recover' }),
  ].map(renderRuneFrame);
  cache = { idle, walk, attack };
  return cache;
}

export function createRunesmithHD2DModel(): HeroModelHandle {
  const frames = getRunesmithFrames();
  const rig = createHD2DSpriteRig(
    { name: 'hero_runesmith', width: W, height: H, shadowRadius: 0.66, userData: { classId: 'runesmith' } },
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
      rig.setFrame(frames.attack[cycle < 0.36 ? 0 : cycle < 0.7 ? 1 : 2]);
    } else {
      attackPhase = 0;
      if (isMoving) rig.setFrame(frames.walk[Math.floor(Math.abs(timeSec) * 7) % 4]);
      else rig.setFrame(frames.idle[Math.floor(Math.abs(timeSec) * 3.0) % 4]);
    }
    rig.setGlow(0.84 + Math.sin(timeSec * 4.2) * 0.16);
  };
  return {
    group: rig.group,
    animate,
    flashHit: () => rig.flashHit(),
    updateFlash: (dt: number) => rig.decayFlash(Math.max(0, dt)),
    dispose: () => rig.dispose(),
  };
}
