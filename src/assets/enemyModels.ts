import * as THREE from 'three';
import { SUNBLOOM_PALETTE, VFX_PALETTE, SKY_HAVEN_PALETTE, CLASS_PALETTES } from './palettes';
import { VoxelGrid, createContactShadow, createEmissiveBox } from './voxelBuilder';
import { applyFlash, collectFlashMaterials, VOXEL } from './heroModels';
import { createMossSpriteHD2DModel, createCrystalGolemHD2DModel } from './enemySprites';

export type EnemyKind = 'moss_sprite' | 'crystal_golem';
export type EnemyAnimState = 'idle' | 'walk' | 'telegraph' | 'attack';
export type DeployableKind = 'arc_pylon' | 'mending_beacon' | 'bulwark_banner';

export interface EnemyModelHandle {
  group: THREE.Group;
  animate(timeSec: number, state?: EnemyAnimState, telegraphProgress?: number): void;
  flashHit(): void;
  updateFlash?(dt: number): void;
}

export interface AnimatedModelHandle {
  group: THREE.Group;
  animate(timeSec: number): void;
}

export const ENEMY_KINDS: readonly EnemyKind[] = ['moss_sprite', 'crystal_golem'];
export const DEPLOYABLE_KINDS: readonly DeployableKind[] = ['arc_pylon', 'mending_beacon', 'bulwark_banner'];

const FLASH_DURATION = 0.12;

class FlashState {
  private mats: ReturnType<typeof collectFlashMaterials>;
  private flash = 0;
  private last: number | null = null;
  constructor(root: THREE.Object3D) {
    this.mats = collectFlashMaterials(root);
  }
  hit(): void {
    this.flash = 1;
    applyFlash(this.mats, 1);
  }
  /** Call once per animate with current time; returns dt. */
  step(timeSec: number): number {
    let dt = this.last === null ? 0 : timeSec - this.last;
    this.last = timeSec;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.25) dt = 0.25;
    this.decay(dt);
    return dt;
  }
  decay(dt: number): void {
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt / FLASH_DURATION);
      applyFlash(this.mats, this.flash);
    }
  }
}

function voxelPart(grid: VoxelGrid, name: string, pivot: [number, number, number] = [0, 0, 0]): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(pivot[0] * VOXEL, pivot[1] * VOXEL, pivot[2] * VOXEL);
  g.add(grid.buildGroup({ voxelSize: VOXEL, offset: [-pivot[0], -pivot[1], -pivot[2]] }));
  return g;
}

// ---------------------------------------------------------------------------
// Moss Sprite
// ---------------------------------------------------------------------------

function createMossSprite(): EnemyModelHandle {
  const S = SUNBLOOM_PALETTE;
  const group = new THREE.Group();
  group.name = 'enemy_moss_sprite';
  group.userData.facing = '+Z';

  const bodyGrid = new VoxelGrid();
  // rounded blob: layers
  bodyGrid.box(-3, 0, -3, 2, 0, 2, S.mossDark);
  bodyGrid.box(-4, 1, -4, 3, 4, 3, S.moss);
  bodyGrid.box(-3, 5, -3, 2, 5, 2, S.moss);
  bodyGrid.box(-2, 6, -2, 1, 6, 1, S.mossLight);
  // highlight speckles
  bodyGrid.set(-3, 4, 3, S.mossLight);
  bodyGrid.set(-2, 3, 3, S.mossLight);
  bodyGrid.set(2, 2, 3, S.mossDark);
  bodyGrid.set(-4, 2, 0, S.mossDark);
  bodyGrid.set(3, 3, -1, S.mossLight);
  // belly
  bodyGrid.box(-2, 1, 3, 1, 2, 3, S.mossLight);
  // eyes (front +Z)
  bodyGrid.box(-3, 3, 3, -2, 4, 3, S.spriteEye, true);
  bodyGrid.box(1, 3, 3, 2, 4, 3, S.spriteEye, true);
  bodyGrid.set(-2, 3, 3, S.spriteEyeDark);
  bodyGrid.set(1, 3, 3, S.spriteEyeDark);
  // cheeks
  bodyGrid.set(-4, 2, 3, 0xf28c6a);
  bodyGrid.set(3, 2, 3, 0xf28c6a);

  const sprout = new VoxelGrid();
  sprout.box(0, 7, 0, 0, 8, 0, 0x4f8a2c);
  sprout.box(-2, 8, 0, -1, 8, 0, S.mesaLight);
  sprout.box(-3, 9, -1, -2, 9, 0, S.mossLight);
  sprout.box(1, 8, 0, 2, 9, 0, S.mesaLight);
  sprout.box(2, 9, 0, 3, 9, 1, S.mossLight);
  bodyGrid.merge(sprout);

  const body = voxelPart(bodyGrid, 'sprite_body');
  group.add(body);
  group.add(createContactShadow(0.5));

  const flash = new FlashState(group);
  const animate = (timeSec: number, state: EnemyAnimState = 'idle', telegraphProgress?: number): void => {
    flash.step(timeSec);
    let sx = 1, sy = 1, hop = 0;
    let lean = 0;
    switch (state) {
      case 'walk': {
        const t = Math.sin(timeSec * 9);
        hop = Math.max(0, t) * 0.18;
        sy = 1 + t * 0.12;
        sx = 1 - t * 0.08;
        lean = 0.12;
        break;
      }
      case 'telegraph': {
        const p = telegraphProgress ?? (0.5 + 0.5 * Math.sin(timeSec * 14));
        // squash down, swell wider, shiver
        sy = 1 - 0.28 * p;
        sx = 1 + 0.22 * p;
        body.position.x = Math.sin(timeSec * 40) * 0.02 * p;
        break;
      }
      case 'attack': {
        sy = 1.25;
        sx = 0.85;
        hop = 0.25;
        lean = 0.3;
        break;
      }
      case 'idle':
      default: {
        const t = Math.sin(timeSec * 3);
        sy = 1 + t * 0.05;
        sx = 1 - t * 0.035;
        break;
      }
    }
    if (state !== 'telegraph') body.position.x = 0;
    body.scale.set(sx, sy, sx);
    body.position.y = hop;
    body.rotation.x = lean;
  };

  return { group, animate, flashHit: () => flash.hit(), updateFlash: (dt) => flash.decay(Math.max(0, dt)) };
}

// ---------------------------------------------------------------------------
// Crystal Golem
// ---------------------------------------------------------------------------

function createCrystalGolem(): EnemyModelHandle {
  const S = SUNBLOOM_PALETTE;
  const group = new THREE.Group();
  group.name = 'enemy_crystal_golem';
  group.userData.facing = '+Z';

  const torsoGrid = new VoxelGrid();
  // legs / base
  torsoGrid.box(-5, 0, -3, -2, 3, 2, S.golemStoneDark);
  torsoGrid.box(1, 0, -3, 4, 3, 2, S.golemStoneDark);
  torsoGrid.box(-5, 0, -3, -2, 0, 3, S.golemStone);
  torsoGrid.box(1, 0, -3, 4, 0, 3, S.golemStone);
  // body
  torsoGrid.box(-5, 4, -3, 4, 12, 3, S.golemStone);
  torsoGrid.box(-4, 13, -3, 3, 13, 2, S.quartzDark);
  // quartz patches
  torsoGrid.box(-5, 9, -3, -4, 12, -1, S.quartz);
  torsoGrid.box(3, 5, 1, 4, 8, 3, S.quartz);
  torsoGrid.box(-2, 4, 3, 1, 5, 3, S.quartzDark);
  // glowing amber chest core
  torsoGrid.box(-2, 7, 3, 1, 10, 3, S.amber, true);
  torsoGrid.box(-1, 8, 3, 0, 9, 3, S.amberGlow, true);
  torsoGrid.box(-2, 7, 4, 1, 10, 4, S.amberLight, true);
  torsoGrid.box(-1, 8, 4, 0, 9, 4, S.amberGlow, true);
  // head
  torsoGrid.box(-3, 14, -2, 2, 17, 2, S.quartzDark);
  torsoGrid.box(-3, 14, -2, 2, 14, 2, S.golemStoneDark);
  torsoGrid.box(-2, 15, 2, -1, 16, 2, S.amber, true); // eyes
  torsoGrid.box(0, 15, 2, 1, 16, 2, S.amber, true);
  // shoulder crystal spikes
  torsoGrid.box(-8, 12, -1, -6, 13, 1, S.quartz);
  torsoGrid.box(5, 12, -1, 7, 13, 1, S.quartz);
  const spike = (x: number, dir: number) => {
    torsoGrid.box(x, 13, -1, x + dir, 15, 0, S.amberLight, true);
    torsoGrid.box(x, 16, -1, x, 17, 0, S.amberGlow, true);
    torsoGrid.box(x + dir * 2, 13, -2, x + dir * 2, 14, -1, S.amber, true);
  };
  spike(-7, -1);
  spike(6, 1);
  torsoGrid.box(-1, 13, -3, 0, 15, -3, S.amber, true); // back crystal

  const body = voxelPart(torsoGrid, 'golem_body');
  group.add(body);

  const fist = (side: 1 | -1) => {
    const g = new VoxelGrid();
    g.box(-2, -3, -2, 2, 2, 2, S.golemStone);
    g.box(-2, 2, -2, 2, 2, 2, S.quartz);
    g.box(-1, -3, 2, 1, -1, 2, S.quartzDark);
    g.set(0, 0, 2, S.amber, true);
    g.box(-2, -1, -2, -2, 1, -2, S.golemStoneDark);
    const pivot: [number, number, number] = side === 1 ? [8, 10, 0] : [-9, 10, 0];
    // build fist centered at pivot
    const part = new THREE.Group();
    part.name = side === 1 ? 'fistL' : 'fistR';
    part.position.set(pivot[0] * VOXEL, pivot[1] * VOXEL, pivot[2] * VOXEL);
    part.add(g.buildGroup({ voxelSize: VOXEL }));
    return part;
  };
  const fistL = fist(1);
  const fistR = fist(-1);
  group.add(fistL, fistR);
  group.add(createContactShadow(1.0));

  const flash = new FlashState(group);
  const animate = (timeSec: number, state: EnemyAnimState = 'idle', telegraphProgress?: number): void => {
    flash.step(timeSec);
    const floatBase = Math.sin(timeSec * 2.4) * 0.04;
    fistL.rotation.set(0, 0, 0);
    fistR.rotation.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    body.position.y = 0;
    let lY = floatBase;
    let rY = -floatBase;
    let lZ = 0;
    let rZ = 0;

    switch (state) {
      case 'walk': {
        const t = timeSec * 5;
        body.position.y = Math.abs(Math.sin(t)) * 0.08;
        body.rotation.z = Math.sin(t) * 0.06;
        lZ = Math.sin(t) * 0.25;
        rZ = -Math.sin(t) * 0.25;
        break;
      }
      case 'telegraph': {
        const p = Math.min(1, Math.max(0, telegraphProgress ?? Math.min(1, (timeSec * 1.2) % 1)));
        // raise both fists overhead, lean back, glow pulse via scale
        lY = 0.9 * p;
        rY = 0.9 * p;
        lZ = -0.3 * p;
        rZ = -0.3 * p;
        body.rotation.x = -0.12 * p;
        const pulse = 1 + 0.06 * p * (0.5 + 0.5 * Math.sin(timeSec * 18));
        fistL.scale.setScalar(pulse);
        fistR.scale.setScalar(pulse);
        break;
      }
      case 'attack': {
        lY = -0.55;
        rY = -0.55;
        lZ = 0.6;
        rZ = 0.6;
        body.rotation.x = 0.18;
        body.position.y = -0.05;
        break;
      }
      case 'idle':
      default:
        break;
    }
    if (state !== 'telegraph') {
      fistL.scale.setScalar(1);
      fistR.scale.setScalar(1);
    }
    fistL.position.y = 10 * VOXEL + lY;
    fistR.position.y = 10 * VOXEL + rY;
    fistL.position.z = lZ;
    fistR.position.z = rZ;
  };

  return { group, animate, flashHit: () => flash.hit(), updateFlash: (dt) => flash.decay(Math.max(0, dt)) };
}

export function createEnemyModel(kind: EnemyKind): EnemyModelHandle {
  switch (kind) {
    case 'moss_sprite':
      return createMossSpriteHD2DModel();
    case 'crystal_golem':
      return createCrystalGolemHD2DModel();
    default: {
      const never: never = kind;
      throw new Error(`Unknown enemy kind: ${String(never)}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Relic drop: Sunstone Shard
// ---------------------------------------------------------------------------

export function createRelicDropModel(): AnimatedModelHandle {
  const S = SUNBLOOM_PALETTE;
  const group = new THREE.Group();
  group.name = 'relic_sunstone_shard';

  const crystal = new VoxelGrid();
  // elongated octahedron-ish shard
  const layers: [number, number][] = [
    [0, 0], [1, 1], [2, 2], [3, 2], [4, 2], [5, 2], [6, 1], [7, 1], [8, 0],
  ];
  for (const [y, r] of layers) {
    const col = y >= 6 ? S.amberGlow : y >= 3 ? S.amberLight : S.amber;
    if (r === 0) crystal.set(0, y, 0, col, true);
    else crystal.box(-r + 1, y, -r + 1, r, y, r, col, true);
  }
  crystal.set(0, 4, 2, S.amberGlow, true);
  crystal.set(1, 3, 2, 0xffffff, true);

  const shard = new THREE.Group();
  shard.name = 'shard';
  shard.add(crystal.buildGroup({ voxelSize: VOXEL }));
  shard.position.y = 0.45;
  group.add(shard);

  // glowing base ring (flat pixel ring of small boxes)
  const ring = new THREE.Group();
  ring.name = 'base_ring';
  const ringGrid = new VoxelGrid();
  const R = 5;
  for (let x = -R; x <= R; x++) {
    for (let z = -R; z <= R; z++) {
      const d = Math.sqrt(x * x + z * z);
      if (d > R - 1.2 && d <= R + 0.3) ringGrid.set(x, 0, z, S.amberLight, true);
    }
  }
  ring.add(ringGrid.buildGroup({ voxelSize: 0.08 }));
  ring.position.y = 0.03;
  group.add(ring);

  // orbiting pixel motes
  const motes = new THREE.Group();
  motes.name = 'motes';
  for (let i = 0; i < 4; i++) {
    const m = createEmissiveBox(0.08, 0.08, 0.08, i % 2 ? VFX_PALETTE.mote : S.amberGlow);
    const a = (i / 4) * Math.PI * 2;
    m.position.set(Math.cos(a) * 0.5, 0.6 + (i % 2) * 0.3, Math.sin(a) * 0.5);
    motes.add(m);
  }
  group.add(motes);

  const animate = (timeSec: number): void => {
    shard.rotation.y = timeSec * 1.6;
    shard.position.y = 0.45 + Math.sin(timeSec * 2.2) * 0.08;
    motes.rotation.y = -timeSec * 2.4;
    const pulse = 1 + Math.sin(timeSec * 3) * 0.08;
    ring.scale.set(pulse, 1, pulse);
  };
  return { group, animate };
}

// ---------------------------------------------------------------------------
// Deployables
// ---------------------------------------------------------------------------

function createArcPylon(): AnimatedModelHandle {
  const p = CLASS_PALETTES.runesmith;
  const group = new THREE.Group();
  group.name = 'deployable_arc_pylon';

  const base = new VoxelGrid();
  base.box(-3, 0, -3, 2, 0, 2, 0x4a505a);
  base.box(-2, 1, -2, 1, 1, 1, p.metal);
  base.box(-1, 2, -1, 0, 7, 0, p.primary); // copper column
  base.set(-1, 4, 1, p.glow, true);
  base.set(0, 5, 1, p.glow, true);
  base.box(-2, 8, -2, 1, 8, 1, p.metalLight); // cradle
  base.box(-3, 8, 0, -3, 10, 0, p.metalLight);
  base.box(2, 8, 0, 2, 10, 0, p.metalLight);
  group.add(base.buildGroup({ voxelSize: VOXEL }));

  const coilGrid = new VoxelGrid();
  coilGrid.box(-1, 0, -1, 0, 3, 0, VFX_PALETTE.arc, true);
  coilGrid.set(-1, 1, 0, VFX_PALETTE.arcCore, true);
  coilGrid.set(0, 2, -1, VFX_PALETTE.arcCore, true);
  coilGrid.box(-2, 1, 0, -2, 2, 0, 0x9ff6ff, true);
  coilGrid.box(1, 1, -1, 1, 2, -1, 0x9ff6ff, true);
  coilGrid.set(-1, 4, 0, VFX_PALETTE.arcCore, true);
  coilGrid.set(0, -1, -1, VFX_PALETTE.arc, true);
  const coil = new THREE.Group();
  coil.name = 'crystal_coil';
  coil.add(coilGrid.buildGroup({ voxelSize: VOXEL, offset: [0.5, 0, 0.5] }));
  coil.position.y = 1.15;
  group.add(coil);

  const animate = (timeSec: number): void => {
    coil.rotation.y = timeSec * 3;
    coil.position.y = 1.15 + Math.sin(timeSec * 4) * 0.05;
  };
  return { group, animate };
}

function createMendingBeacon(): AnimatedModelHandle {
  const group = new THREE.Group();
  group.name = 'deployable_mending_beacon';

  const totem = new VoxelGrid();
  totem.box(-2, 0, -2, 1, 0, 1, SKY_HAVEN_PALETTE.sandstoneDark);
  totem.box(-1, 1, -1, 0, 8, 0, SKY_HAVEN_PALETTE.timber);
  totem.box(-2, 4, 0, 1, 4, 0, SKY_HAVEN_PALETTE.timberDark); // cross arm
  totem.box(-2, 9, -2, 1, 9, 1, VFX_PALETTE.bannerGold);
  totem.box(-2, 10, -2, 1, 12, 1, 0x3f6b4a); // lantern frame corners
  totem.box(-1, 10, -1, 0, 12, 0, VFX_PALETTE.heal, true); // glowing core
  // replace frame sides with glass: carve by overwriting faces
  totem.box(-1, 10, -2, 0, 12, -2, VFX_PALETTE.healGlow, true);
  totem.box(-1, 10, 1, 0, 12, 1, VFX_PALETTE.healGlow, true);
  totem.box(-2, 10, -1, -2, 12, 0, VFX_PALETTE.healGlow, true);
  totem.box(1, 10, -1, 1, 12, 0, VFX_PALETTE.healGlow, true);
  totem.box(-2, 13, -2, 1, 13, 1, VFX_PALETTE.bannerGold);
  totem.box(-1, 14, -1, 0, 14, 0, VFX_PALETTE.bannerGold);
  // emerald pennants
  totem.box(-3, 6, 0, -3, 8, 0, 0x3fbf6a);
  totem.box(2, 6, 0, 2, 8, 0, 0x3fbf6a);
  group.add(totem.buildGroup({ voxelSize: VOXEL }));

  const ring = new THREE.Group();
  ring.name = 'aura_ring';
  const rg = new VoxelGrid();
  const R = 9;
  for (let x = -R; x <= R; x++)
    for (let z = -R; z <= R; z++) {
      const d = Math.sqrt(x * x + z * z);
      if (d > R - 1.1 && d <= R + 0.2) rg.set(x, 0, z, VFX_PALETTE.heal, true);
    }
  ring.add(rg.buildGroup({ voxelSize: 0.1 }));
  ring.position.y = 0.03;
  group.add(ring);

  const animate = (timeSec: number): void => {
    const pulse = 1 + Math.sin(timeSec * 2.5) * 0.06;
    ring.scale.set(pulse, 1, pulse);
    ring.rotation.y = timeSec * 0.6;
  };
  return { group, animate };
}

function createBulwarkBanner(): AnimatedModelHandle {
  const p = CLASS_PALETTES.sky_knight;
  const group = new THREE.Group();
  group.name = 'deployable_bulwark_banner';

  const pole = new VoxelGrid();
  pole.box(-2, 0, -2, 1, 0, 1, SKY_HAVEN_PALETTE.sandstoneDark);
  pole.box(-1, 0, -1, 0, 0, 0, p.accent);
  pole.box(0, 1, 0, 0, 20, 0, SKY_HAVEN_PALETTE.timberDark);
  pole.box(-4, 19, 0, 3, 19, 0, p.accent); // crossbar
  pole.set(0, 21, 0, p.trim, true); // finial
  pole.box(-1, 20, 0, 1, 20, 0, p.accent);
  group.add(pole.buildGroup({ voxelSize: VOXEL }));

  // flag cloth: columns that wave
  const flag = new THREE.Group();
  flag.name = 'flag';
  const cols: THREE.Group[] = [];
  const W = 7;
  for (let i = 0; i < W; i++) {
    const cg = new VoxelGrid();
    for (let y = 0; y < 8; y++) {
      // swallowtail notch at the end
      if (i >= W - 2 && y >= 3 && y <= 4) continue;
      let col: number = p.primary;
      if (y === 0 || y === 7) col = p.accent;
      // kite shield emblem
      const ex = i - 3;
      const ey = y - 4;
      if (Math.abs(ex) <= 1 && ey >= -1 && ey <= 2) col = p.secondary;
      if (Math.abs(ex) <= 1 && ey === -2) col = p.secondary;
      if (ex === 0 && ey === 0) col = p.accent;
      if (ex === 0 && ey === -3 + 0) col = p.secondary;
      cg.set(0, y, 0, col);
    }
    const col = new THREE.Group();
    col.add(cg.buildGroup({ voxelSize: VOXEL }));
    col.position.x = (i + 1) * VOXEL;
    flag.add(col);
    cols.push(col);
  }
  flag.position.set(0, 11 * VOXEL, 0.5 * VOXEL);
  group.add(flag);

  const animate = (timeSec: number): void => {
    for (let i = 0; i < cols.length; i++) {
      cols[i].position.z = Math.sin(timeSec * 6 - i * 0.7) * 0.025 * (i + 1) * 0.5;
    }
  };
  return { group, animate };
}

export function createDeployableModel(kind: DeployableKind): AnimatedModelHandle {
  switch (kind) {
    case 'arc_pylon':
      return createArcPylon();
    case 'mending_beacon':
      return createMendingBeacon();
    case 'bulwark_banner':
      return createBulwarkBanner();
    default: {
      const never: never = kind;
      throw new Error(`Unknown deployable kind: ${String(never)}`);
    }
  }
}
