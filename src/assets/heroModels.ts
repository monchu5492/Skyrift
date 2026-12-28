import * as THREE from 'three';
import { CLASS_PALETTES, type HeroClassId } from './palettes';
import { VoxelGrid, createContactShadow } from './voxelBuilder';
import { createSkyKnightHD2DModel } from './skyKnightSprite';
import { createGaleTamerHD2DModel } from './galeTamerSprite';
import { createRunesmithHD2DModel } from './runesmithSprite';
import { createTideWeaverHD2DModel } from './tideWeaverSprite';
import { attachHeroAnimSprite } from './heroAnimSprites';

export type { HeroClassId } from './palettes';

/**
 * Hero models. Conventions:
 *  - Feet rest on y = 0; the root group origin is between the feet.
 *  - Heroes face +Z (weapon in the right hand, which is on -X when facing +Z).
 *  - 1 voxel = 0.1 world units; heroes are ~1.7-2.1 units tall.
 */
export interface HeroModelHandle {
  group: THREE.Group;
  animate(timeSec: number, isMoving: boolean, isAttacking: boolean): void;
  flashHit(): void;
  /** Optional manual flash decay; animate() already decays the flash on its own. */
  updateFlash?(dt: number): void;
  /** Release geometries/materials owned by this model. */
  dispose?(): void;
}

export const HERO_CLASS_IDS: readonly HeroClassId[] = ['sky_knight', 'gale_tamer', 'runesmith', 'tide_weaver'];

export const VOXEL = 0.1;
const FLASH_DURATION = 0.12;
const FLASH_BOOST = 1.6;

const OUTLINE = 0x2a2233;

interface Rig {
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  extras: THREE.Object3D[];
}

function addPart(parent: THREE.Object3D, grid: VoxelGrid, name: string, pivot: [number, number, number]): THREE.Group {
  // `parent` is the joint pivot (already positioned at `pivot`); shift geometry so it rotates about the joint.
  const meshGroup = grid.buildGroup({ voxelSize: VOXEL, offset: [-pivot[0], -pivot[1], -pivot[2]] });
  meshGroup.name = name;
  parent.add(meshGroup);
  return parent as THREE.Group;
}

// ---------------------------------------------------------------------------
// Shared humanoid base
// ---------------------------------------------------------------------------

interface BaseColors {
  leg: Hex;
  boot: Hex;
  torso: Hex;
  torsoDark: Hex;
  arm: Hex;
  hand: Hex;
  skin: Hex;
  skinShade: Hex;
}
type Hex = number;

function baseLegs(c: BaseColors): { legL: VoxelGrid; legR: VoxelGrid } {
  // legs occupy y 0..5, x -3..-1 (right) and 0..2 (left)
  const legR = new VoxelGrid();
  legR.box(-3, 2, -1, -1, 5, 1, c.leg);
  legR.box(-3, 0, -1, -1, 1, 2, c.boot);
  const legL = new VoxelGrid();
  legL.box(0, 2, -1, 2, 5, 1, c.leg);
  legL.box(0, 0, -1, 2, 1, 2, c.boot);
  return { legL, legR };
}

function baseTorso(c: BaseColors): VoxelGrid {
  const t = new VoxelGrid();
  t.box(-3, 6, -2, 2, 11, 1, c.torso);
  t.box(-3, 6, -2, 2, 6, 1, c.torsoDark); // belt line
  return t;
}

function baseArms(c: BaseColors): { armL: VoxelGrid; armR: VoxelGrid } {
  const armR = new VoxelGrid();
  armR.box(-5, 7, -1, -4, 11, 1, c.arm);
  armR.box(-5, 6, -1, -4, 6, 1, c.hand);
  const armL = new VoxelGrid();
  armL.box(3, 7, -1, 4, 11, 1, c.arm);
  armL.box(3, 6, -1, 4, 6, 1, c.hand);
  return { armL, armR };
}

function baseHead(c: BaseColors): VoxelGrid {
  const h = new VoxelGrid();
  h.box(-2, 12, -2, 1, 16, 1, c.skin);
  // eyes on the front face (+Z = 1)
  h.set(-2, 14, 1, OUTLINE);
  h.set(1, 14, 1, OUTLINE);
  h.set(-1, 13, 1, c.skinShade);
  h.set(0, 13, 1, c.skinShade);
  return h;
}

// ---------------------------------------------------------------------------
// Class builders
// ---------------------------------------------------------------------------

function buildSkyKnight(rig: Rig, root: THREE.Group): void {
  const p = CLASS_PALETTES.sky_knight;
  const c: BaseColors = { leg: p.primaryDark, boot: 0x4a3a30, torso: p.primary, torsoDark: p.leather, arm: p.primary, hand: p.metal, skin: p.skin, skinShade: p.skinShade };
  const legs = baseLegs(c);
  const torso = baseTorso(c);
  // gold chest plate + trim
  torso.box(-2, 8, 1, 1, 10, 1, p.secondary);
  torso.set(-1, 9, 1, p.accent);
  torso.set(0, 9, 1, p.accent);
  torso.box(-3, 7, -2, 2, 7, 1, p.accent); // gold belt
  // pauldrons
  const arms = baseArms(c);
  arms.armR.box(-6, 10, -2, -4, 12, 2, p.metal);
  arms.armR.box(-6, 12, -2, -4, 12, 2, p.accent);
  arms.armL.box(3, 10, -2, 5, 12, 2, p.metal);
  arms.armL.box(3, 12, -2, 5, 12, 2, p.accent);

  const head = baseHead(c);
  // winged helm
  head.box(-3, 15, -2, 2, 17, 1, p.metal);
  head.box(-3, 14, -2, -3, 16, 1, p.metal);
  head.box(2, 14, -2, 2, 16, 1, p.metal);
  head.box(-2, 14, 1, 1, 14, 1, p.metalLight); // visor brow
  head.set(-2, 14, 1, OUTLINE);
  head.set(1, 14, 1, OUTLINE);
  head.box(-3, 15, 1, 2, 15, 1, p.metalLight);
  head.set(-2, 15, 1, p.metal);
  head.set(1, 15, 1, p.metal);
  // wing crests sweeping up/back on both sides
  head.box(-4, 16, -1, -4, 18, 0, p.secondary);
  head.box(-5, 18, -2, -4, 19, -1, p.secondary);
  head.box(3, 16, -1, 3, 18, 0, p.secondary);
  head.box(3, 18, -2, 4, 19, -1, p.secondary);
  head.box(-1, 18, -1, 0, 19, 0, p.accent); // gold crest spike
  head.box(-1, 20, -1, 0, 20, 0, p.trim);

  // Right hand: chunky broadsword pointing up/forward
  const sword = new VoxelGrid();
  sword.box(-5, 5, 2, -4, 5, 2, p.leather); // grip
  sword.box(-6, 6, 2, -3, 6, 2, p.accent); // crossguard
  sword.box(-5, 7, 2, -4, 14, 2, p.metalLight); // blade
  sword.box(-5, 15, 2, -4, 15, 2, p.metal);
  sword.set(-5, 8, 2, p.metal);
  arms.armR.merge(sword);

  // Left hand: kite shield
  const shield = new VoxelGrid();
  shield.box(5, 4, 1, 8, 11, 1, p.primary);
  shield.box(5, 4, 1, 5, 11, 1, p.accent);
  shield.box(8, 4, 1, 8, 11, 1, p.accent);
  shield.box(5, 11, 1, 8, 11, 1, p.accent);
  shield.box(6, 2, 1, 7, 3, 1, p.primary);
  shield.set(6, 2, 1, p.accent);
  shield.set(7, 2, 1, p.accent);
  shield.box(6, 6, 1, 7, 9, 1, p.secondary);
  shield.set(6, 7, 1, p.accent);
  shield.set(7, 8, 1, p.accent);
  arms.armL.merge(shield);

  // short cape
  const cape = new VoxelGrid();
  cape.box(-3, 5, -3, 2, 11, -3, p.primaryDark);
  cape.box(-3, 4, -3, 2, 4, -3, p.accent);
  torso.merge(cape);

  assemble(rig, root, { legs, torso, arms, head });
}

function buildGaleTamer(rig: Rig, root: THREE.Group): void {
  const p = CLASS_PALETTES.gale_tamer;
  const c: BaseColors = { leg: 0x6b4a2e, boot: 0x4a3220, torso: p.primary, torsoDark: p.leather, arm: p.primary, hand: p.skin, skin: p.skin, skinShade: p.skinShade };
  const legs = baseLegs(c);
  const torso = baseTorso(c);
  torso.box(-3, 10, -2, 2, 11, 1, p.accent); // cream collar
  torso.box(-1, 8, 1, 0, 9, 1, p.secondary); // tunic clasp
  // hooded cloak draping behind and over shoulders
  torso.box(-4, 5, -3, 3, 11, -3, p.primaryDark);
  torso.box(-4, 4, -3, 3, 4, -3, p.primary);
  torso.box(-4, 10, -2, -4, 11, 1, p.primaryDark);
  torso.box(3, 10, -2, 3, 11, 1, p.primaryDark);
  // scarf
  torso.box(-3, 11, -2, 2, 11, 2, p.accent);
  torso.box(1, 7, -3, 2, 10, -4, p.accent); // scarf tail fluttering behind

  const arms = baseArms(c);
  arms.armR.box(-5, 10, -1, -4, 11, 1, p.primaryDark);
  arms.armL.box(3, 10, -1, 4, 11, 1, p.primaryDark);

  const head = baseHead(c);
  // hood
  head.box(-3, 12, -3, 2, 17, 1, p.primary);
  head.box(-2, 13, 1, 1, 15, 1, p.skin); // face opening
  head.set(-2, 14, 1, OUTLINE);
  head.set(1, 14, 1, OUTLINE);
  head.box(-3, 17, -3, 2, 17, 0, p.primaryDark);
  head.box(-1, 18, -4, 0, 18, -3, p.primaryDark); // hood tip
  head.box(-3, 12, 1, -3, 16, 1, p.primaryDark);
  head.box(2, 12, 1, 2, 16, 1, p.primaryDark);

  // wind-bow in right hand, held vertically
  const bow = new VoxelGrid();
  bow.box(-5, 3, 3, -5, 12, 3, p.leather);
  bow.box(-5, 2, 2, -5, 2, 2, p.leather);
  bow.box(-5, 13, 2, -5, 13, 2, p.leather);
  bow.set(-5, 13, 3, p.secondary);
  bow.set(-5, 2, 3, p.secondary);
  for (let y = 3; y <= 12; y++) bow.set(-5, y, 1, p.trim); // string
  bow.box(-5, 7, 2, -5, 8, 2, p.accent);
  arms.armR.merge(bow);
  // quiver on back
  torso.box(-3, 7, -4, -2, 12, -4, p.leather);
  torso.set(-3, 13, -4, p.trim);
  torso.set(-2, 13, -4, p.secondary);

  assemble(rig, root, { legs, torso, arms, head });

  // mini perched sky-bird on the left shoulder
  const bird = new VoxelGrid();
  bird.box(0, 0, -1, 1, 1, 1, 0xf6f1dc); // body
  bird.box(0, 2, 0, 1, 3, 1, 0xfffbe8); // head
  bird.set(0, 3, 1, OUTLINE);
  bird.set(1, 3, 1, OUTLINE);
  bird.box(0, 2, 2, 1, 2, 2, 0xf2a93b); // beak
  bird.box(-1, 1, -1, -1, 1, 0, p.secondary); // wing
  bird.box(2, 1, -1, 2, 1, 0, p.secondary);
  bird.box(0, 0, -2, 1, 1, -2, p.primary); // tail
  bird.box(0, 4, 0, 1, 4, 0, p.secondary); // crest
  const birdPivot = new THREE.Group();
  birdPivot.name = 'sky_bird';
  birdPivot.position.set(3.5 * VOXEL, 12 * VOXEL, -0.5 * VOXEL);
  birdPivot.add(bird.buildGroup({ voxelSize: VOXEL }));
  rig.body.add(birdPivot);
  rig.extras.push(birdPivot);
}

function buildRunesmith(rig: Rig, root: THREE.Group): void {
  const p = CLASS_PALETTES.runesmith;
  const c: BaseColors = { leg: 0x3e3a44, boot: 0x2a2420, torso: p.secondary, torsoDark: p.leather, arm: p.skin, hand: 0x4a3a30, skin: p.skin, skinShade: p.skinShade };
  const legs = baseLegs(c);
  const torso = baseTorso(c);
  // copper apron over front
  torso.box(-3, 6, 1, 2, 10, 1, p.primary);
  torso.box(-2, 10, 1, 1, 11, 1, p.primaryDark);
  torso.set(-1, 8, 1, p.metalLight);
  torso.set(0, 8, 1, p.metalLight);
  torso.box(-3, 7, -2, 2, 7, 1, p.leather);
  torso.set(2, 7, 2, p.metalLight); // belt buckle
  // tool pouches
  torso.box(-4, 6, -1, -4, 7, 0, p.leather);
  torso.box(3, 6, -1, 3, 7, 0, p.leather);

  const arms = baseArms(c);
  // brass pauldrons
  arms.armR.box(-6, 10, -2, -4, 12, 2, p.metalLight);
  arms.armR.box(-6, 10, -2, -6, 10, 2, p.metal);
  arms.armL.box(3, 10, -2, 5, 12, 2, p.metalLight);
  arms.armL.box(5, 10, -2, 5, 10, 2, p.metal);
  // gloves
  arms.armR.box(-5, 6, -1, -4, 7, 1, 0x4a3a30);
  arms.armL.box(3, 6, -1, 4, 7, 1, 0x4a3a30);

  const head = baseHead(c);
  head.box(-2, 16, -2, 1, 17, 1, p.hair); // hair
  head.box(-3, 15, -2, -3, 16, 0, p.hair);
  head.box(2, 15, -2, 2, 16, 0, p.hair);
  // cyan-lensed goggles pushed onto forehead/eyes
  head.box(-3, 14, -2, 2, 15, 1, p.metal);
  head.box(-2, 14, 2, -1, 15, 2, p.glow, true);
  head.box(0, 14, 2, 1, 15, 2, p.glow, true);
  head.set(-3, 14, 1, p.metalLight);
  head.set(2, 14, 1, p.metalLight);
  // short beard
  head.box(-2, 12, 1, 1, 12, 1, p.hair);

  // chunky runic hammer in right hand
  const hammer = new VoxelGrid();
  hammer.box(-5, 6, 2, -4, 6, 6, p.leather); // handle forward
  hammer.box(-6, 4, 6, -3, 9, 8, p.metal); // head
  hammer.box(-6, 9, 6, -3, 9, 8, p.metalLight);
  hammer.box(-6, 4, 6, -3, 4, 8, p.metalLight);
  hammer.box(-7, 6, 7, -7, 7, 7, p.glow, true); // glowing rune
  hammer.box(-2, 6, 7, -2, 7, 7, p.glow, true);
  hammer.set(-5, 7, 8, p.glow, true);
  hammer.set(-4, 6, 8, p.glow, true);
  arms.armR.merge(hammer);

  assemble(rig, root, { legs, torso, arms, head });
}

function buildTideWeaver(rig: Rig, root: THREE.Group): void {
  const p = CLASS_PALETTES.tide_weaver;
  const c: BaseColors = { leg: p.primaryDark, boot: 0x2e2240, torso: p.primary, torsoDark: p.leather, arm: p.primary, hand: p.skin, skin: p.skin, skinShade: p.skinShade };
  const legs = baseLegs(c);
  // robe skirt covering legs
  legs.legL.box(0, 2, -2, 2, 5, 2, p.primary);
  legs.legR.box(-3, 2, -2, -1, 5, 2, p.primary);
  legs.legL.box(0, 2, -2, 2, 2, 2, p.trim);
  legs.legR.box(-3, 2, -2, -1, 2, 2, p.trim);

  const torso = baseTorso(c);
  torso.box(-3, 6, -2, 2, 8, 2, p.primary);
  torso.box(-3, 6, -2, 2, 6, 2, p.trim);
  torso.box(-1, 8, 2, 0, 10, 2, p.secondary); // robe panel
  torso.set(-1, 9, 2, p.glow, true);
  // cloak behind
  torso.box(-4, 3, -3, 3, 11, -3, p.primaryDark);
  torso.box(-4, 3, -3, 3, 3, -3, p.secondary);

  const arms = baseArms(c);
  arms.armR.box(-5, 6, -1, -4, 8, 1, p.secondary); // wide sleeves
  arms.armL.box(3, 6, -1, 4, 8, 1, p.secondary);
  arms.armR.box(-5, 6, -1, -4, 6, 1, p.trim);
  arms.armL.box(3, 6, -1, 4, 6, 1, p.trim);

  const head = baseHead(c);
  head.box(-3, 12, -3, -3, 15, 0, p.hair);
  head.box(2, 12, -3, 2, 15, 0, p.hair);
  // pointed arcane hat with star brim
  head.box(-4, 16, -4, 3, 16, 3, p.primaryDark); // wide brim
  head.box(-5, 16, -1, -5, 16, 0, p.primaryDark); // star points
  head.box(4, 16, -1, 4, 16, 0, p.primaryDark);
  head.box(-1, 16, 4, 0, 16, 4, p.primaryDark);
  head.box(-1, 16, -5, 0, 16, -5, p.primaryDark);
  head.box(-3, 17, -3, 2, 17, 1, p.trim); // gold band
  head.set(-1, 17, 2, p.glow, true);
  head.set(0, 17, 2, p.glow, true);
  head.box(-2, 18, -2, 1, 19, 0, p.primary);
  head.box(-2, 20, -2, 0, 20, -1, p.primary);
  head.box(-1, 21, -3, 0, 21, -2, p.secondary);
  head.box(0, 22, -4, 0, 22, -3, p.secondary);
  head.set(0, 23, -4, p.glow, true); // star tip

  // elemental staff in right hand
  const staff = new VoxelGrid();
  staff.box(-5, 0, 2, -5, 16, 2, p.leather);
  staff.box(-5, 9, 2, -5, 9, 2, p.trim);
  staff.box(-6, 17, 1, -4, 17, 3, p.metalLight); // claw
  staff.box(-6, 18, 1, -4, 20, 3, p.glow, true); // crystal
  staff.box(-5, 21, 2, -5, 21, 2, 0xe8ffff, true);
  staff.set(-6, 19, 2, 0xe8ffff, true);
  arms.armR.merge(staff);

  assemble(rig, root, { legs, torso, arms, head });
}

function assemble(
  rig: Rig,
  root: THREE.Group,
  parts: { legs: { legL: VoxelGrid; legR: VoxelGrid }; torso: VoxelGrid; arms: { armL: VoxelGrid; armR: VoxelGrid }; head: VoxelGrid },
): void {
  addPart(rig.legL, parts.legs.legL, 'legL_mesh', [1, 6, 0]);
  addPart(rig.legR, parts.legs.legR, 'legR_mesh', [-2, 6, 0]);
  addPart(rig.body, parts.torso, 'torso_mesh', [0, 0, 0]);
  addPart(rig.armL, parts.arms.armL, 'armL_mesh', [3, 11, 0]);
  addPart(rig.armR, parts.arms.armR, 'armR_mesh', [-4, 11, 0]);
  addPart(rig.head, parts.head, 'head_mesh', [0, 12, 0]);
  void root;
}

// ---------------------------------------------------------------------------
// Flash support (shared idea with enemies)
// ---------------------------------------------------------------------------

export type FlashMaterial = THREE.MeshLambertMaterial | THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;

export function collectFlashMaterials(root: THREE.Object3D): FlashMaterial[] {
  const mats: FlashMaterial[] = [];
  const seen = new Set<THREE.Material>();
  root.traverse((o) => {
    if (o.name === 'contact_shadow') return;
    const mesh = o as THREE.Mesh;
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of list) {
      if (!m || seen.has(m)) continue;
      if (
        (m as THREE.MeshLambertMaterial).isMeshLambertMaterial ||
        (m as THREE.MeshStandardMaterial).isMeshStandardMaterial ||
        (m as THREE.MeshBasicMaterial).isMeshBasicMaterial
      ) {
        seen.add(m);
        mats.push(m as FlashMaterial);
      }
    }
  });
  return mats;
}

export function applyFlash(mats: FlashMaterial[], amount: number): void {
  const v = 1 + FLASH_BOOST * amount;
  for (const m of mats) {
    if ((m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
      const lit = m as THREE.MeshLambertMaterial;
      lit.emissive.setRGB(amount, amount, amount);
      lit.emissiveIntensity = amount * 1.4;
      lit.color.setRGB(v, v, v);
    } else {
      m.color.setRGB(v, v, v);
    }
  }
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

export function createHeroModel(classId: HeroClassId): HeroModelHandle {
  // Procedural HD-2D rig first (Node/Vitest + pre-load fallback); in the browser it
  // silently upgrades to the class's Voidless 16-frame idle strip.
  if (classId === 'sky_knight') return attachHeroAnimSprite(createSkyKnightHD2DModel(), classId);
  if (classId === 'gale_tamer') return attachHeroAnimSprite(createGaleTamerHD2DModel(), classId);
  if (classId === 'runesmith') return attachHeroAnimSprite(createRunesmithHD2DModel(), classId);
  if (classId === 'tide_weaver') return attachHeroAnimSprite(createTideWeaverHD2DModel(), classId);

  const group = new THREE.Group();
  group.name = `hero_${classId}`;
  group.userData.facing = '+Z';
  group.userData.classId = classId;

  const rig: Rig = {
    body: new THREE.Group(),
    head: new THREE.Group(),
    armL: new THREE.Group(),
    armR: new THREE.Group(),
    legL: new THREE.Group(),
    legR: new THREE.Group(),
    extras: [],
  };
  rig.body.name = 'body';
  rig.head.name = 'head';
  rig.armL.name = 'armL';
  rig.armR.name = 'armR';
  rig.legL.name = 'legL';
  rig.legR.name = 'legR';

  // pivots
  rig.legL.position.set(1 * VOXEL, 6 * VOXEL, 0);
  rig.legR.position.set(-2 * VOXEL, 6 * VOXEL, 0);
  rig.armL.position.set(3 * VOXEL, 11 * VOXEL, 0);
  rig.armR.position.set(-4 * VOXEL, 11 * VOXEL, 0);
  rig.head.position.set(0, 12 * VOXEL, 0);

  rig.body.add(rig.head, rig.armL, rig.armR);
  group.add(rig.body, rig.legL, rig.legR);

  switch (classId) {
    case 'gale_tamer':
      buildGaleTamer(rig, group);
      break;
    case 'runesmith':
      buildRunesmith(rig, group);
      break;
    case 'tide_weaver':
      buildTideWeaver(rig, group);
      break;
    default: {
      const never: never = classId;
      throw new Error(`Unknown hero class: ${String(never)}`);
    }
  }

  const shadow = createContactShadow(0.55);
  group.add(shadow);

  const flashMats = collectFlashMaterials(group);
  let flash = 0;
  let lastTime: number | null = null;
  let attackPhase = 0;
  let walkBlend = 0;

  const decay = (dt: number): void => {
    if (flash > 0) {
      flash = Math.max(0, flash - dt / FLASH_DURATION);
      applyFlash(flashMats, flash);
    }
  };

  const animate = (timeSec: number, isMoving: boolean, isAttacking: boolean): void => {
    let dt = lastTime === null ? 0 : timeSec - lastTime;
    lastTime = timeSec;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.25) dt = 0.25;
    decay(dt);

    const target = isMoving ? 1 : 0;
    walkBlend += (target - walkBlend) * Math.min(1, dt * 12);

    const stride = timeSec * 11;
    const swing = Math.sin(stride) * 0.75 * walkBlend;
    rig.legL.rotation.x = swing;
    rig.legR.rotation.x = -swing;
    rig.armL.rotation.x = -swing * 0.8;
    rig.armR.rotation.x = swing * 0.8;

    const bob = isMoving ? Math.abs(Math.sin(stride)) * 0.06 : Math.sin(timeSec * 2.2) * 0.015;
    rig.body.position.y = bob;
    rig.legL.position.y = 6 * VOXEL + bob * 0.3;
    rig.legR.position.y = 6 * VOXEL + bob * 0.3;
    rig.head.rotation.z = isMoving ? Math.sin(stride) * 0.04 : 0;
    rig.body.rotation.x = isMoving ? 0.06 : 0;

    if (isAttacking) {
      attackPhase += dt;
      const cycle = (attackPhase % 0.36) / 0.36;
      // wind up then snap forward
      const s = cycle < 0.3 ? -cycle / 0.3 : 1 - (cycle - 0.3) / 0.7;
      const reach = cycle < 0.3 ? cycle / 0.3 : 1 - (cycle - 0.3) / 0.7;
      if (classId === 'gale_tamer' || classId === 'tide_weaver') {
        // ranged: raise arm forward and release
        rig.armR.rotation.x = -1.35 * (0.6 + 0.4 * reach);
        rig.armL.rotation.x = classId === 'gale_tamer' ? -1.2 : rig.armL.rotation.x;
      } else {
        // melee overhead/side swing
        rig.armR.rotation.x = -2.2 * reach + 0.4 * (1 - reach) * -s;
        rig.armR.rotation.z = -0.6 * reach;
        rig.body.rotation.y = -0.35 * reach;
      }
    } else {
      attackPhase = 0;
      rig.armR.rotation.z = 0;
      rig.body.rotation.y = 0;
    }

    const bird = rig.extras[0];
    if (bird) {
      bird.position.y = 12 * VOXEL + Math.sin(timeSec * 6) * 0.015;
      bird.rotation.z = Math.sin(timeSec * 3) * 0.08;
    }
  };

  return {
    group,
    animate,
    flashHit: () => {
      flash = 1;
      applyFlash(flashMats, flash);
    },
    updateFlash: (dt: number) => decay(Math.max(0, dt)),
  };
}

export * from './heroAnimSprites';
