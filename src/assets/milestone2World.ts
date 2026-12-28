import * as THREE from 'three';
import {
  SKY_HAVEN_PALETTE,
  SUNBLOOM_PALETTE,
  applyPixelTextureSettings,
  getAmberCrystalTexture,
  getForgeBrickTexture,
  getRuinStoneTexture,
  getSandstoneTexture,
  getTimberTexture,
  getPixelTexturePbrMaps,
} from './palettes';
import { bakeVerticalAO, createBox, createEmissiveBox, createTexturedBox, type Hex } from './voxelBuilder';

/**
 * Milestone 2 world setpieces:
 *  - Sunbloom Boss Altar at (0, -12): stepped octagonal golden-sandstone dais,
 *    inlaid solar-rune dial, 4 amber braziers, floating pulsing sunstone core.
 *  - Sky-Haven Lv 1-3 visual upgrade tiers for Forge, Skiff Dock, Alchemy Spire.
 *    All tier meshes are built once and toggled with .visible.
 */

export type AnimFn = (timeSec: number) => void;

export const BOSS_ALTAR_POSITION = { x: 0, z: -12 } as const;
export const BOSS_ALTAR_RADIUS = 2.6;

export type HubStationId = 'forge' | 'skiff_dock' | 'alchemy_spire';
export type StationLevel = 1 | 2 | 3;
export const HUB_STATION_IDS: readonly HubStationId[] = ['forge', 'skiff_dock', 'alchemy_spire'];

// ---------------------------------------------------------------------------
// Solar dial texture (32x32, crisp pixel sun-rune ring)
// ---------------------------------------------------------------------------

let dialTex: THREE.DataTexture | null = null;

export function getSolarDialTexture(): THREE.DataTexture {
  if (dialTex) return dialTex;
  const N = 32;
  const data = new Uint8Array(N * N * 4);
  const put = (x: number, y: number, hex: number): void => {
    const row = N - 1 - y;
    const o = (row * N + x) * 4;
    data[o] = (hex >> 16) & 255;
    data[o + 1] = (hex >> 8) & 255;
    data[o + 2] = hex & 255;
    data[o + 3] = 255;
  };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = x + 0.5 - 16;
      const dy = y + 0.5 - 16;
      const d = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      let c = 0xdcb25c;
      if ((x * 7 + y * 3) % 11 === 0) c = 0xd2a652;
      if (d > 14.2) c = 0xb2843c;
      else if (d > 12.6) c = 0xf4d68c;
      else if (d > 11.4) c = 0xa5721f;
      // tick marks
      const tick = Math.abs(((a / (Math.PI * 2)) * 16) % 1 - 0.5) < 0.12;
      if (d > 9.2 && d <= 11.4 && tick) c = 0x8a5a22;
      if (d > 7.6 && d <= 8.6) c = 0xc9963e;
      // 8-point sun rays
      const ray = Math.abs(Math.cos(a * 4));
      if (d <= 7.2 && d > 3.2 && ray > 0.86) c = 0xffc94a;
      if (d <= 3.2) c = 0xffb02e;
      if (d <= 1.8) c = 0xfff0a8;
      put(x, y, c);
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  applyPixelTextureSettings(tex);
  dialTex = tex;
  return tex;
}

function pbrMat(opts: {
  map?: THREE.Texture;
  color?: Hex;
  emissive?: Hex;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  envMapIntensity?: number;
  vertexColors?: boolean;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
}): THREE.MeshStandardMaterial {
  const pbr = getPixelTexturePbrMaps(opts.map);
  const normalMap = pbr?.normalMap ?? null;
  const roughnessMap = pbr?.roughnessMap ?? null;
  const ns = pbr?.profile.normalStrength ?? 0.7;
  return new THREE.MeshStandardMaterial({
    map: opts.map ?? null,
    normalMap,
    ...(normalMap ? { normalScale: new THREE.Vector2(ns, ns) } : {}),
    roughnessMap,
    roughness: opts.roughness ?? (roughnessMap ? 1.0 : (pbr?.profile.roughness ?? 0.82)),
    metalness: opts.metalness ?? pbr?.profile.metalness ?? 0.0,
    envMapIntensity: opts.envMapIntensity ?? pbr?.profile.envMapIntensity ?? 0.5,
    vertexColors: opts.vertexColors ?? false,
    color: new THREE.Color(opts.color ?? 0xffffff),
    emissive: new THREE.Color(opts.emissive ?? 0x000000),
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
}

function shadow(mesh: THREE.Mesh, cast = true, receive = true): THREE.Mesh {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

function litRing(inner: number, outer: number, color: Hex, opacity = 1): THREE.Mesh {
  const geo = new THREE.RingGeometry(inner, outer, 20);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color),
    side: THREE.DoubleSide,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
  });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'glow_ring';
  return m;
}

// ---------------------------------------------------------------------------
// Boss altar
// ---------------------------------------------------------------------------

export interface BossAltarHandle {
  group: THREE.Group;
  animate(timeSec: number): void;
  /** Boss-spawn pulse: brightens the core, braziers and rune ring. */
  setActive(active: boolean): void;
  isActive(): boolean;
}

export function createSunbloomBossAltar(): BossAltarHandle {
  const S = SUNBLOOM_PALETTE;
  const g = new THREE.Group();
  g.name = 'boss_altar';
  g.userData.altarRadius = BOSS_ALTAR_RADIUS;

  const ruin = getRuinStoneTexture();
  const sand = getSandstoneTexture();

  // Stepped octagonal dais (low: top ~0.3u)
  const step1 = shadow(new THREE.Mesh(bakeVerticalAO(new THREE.CylinderGeometry(BOSS_ALTAR_RADIUS, BOSS_ALTAR_RADIUS + 0.15, 0.12, 8), 0.72, 1.0), pbrMat({ map: ruin, vertexColors: true })));
  step1.name = 'altar_step_lower';
  step1.rotation.y = Math.PI / 8;
  step1.position.y = 0.06;
  g.add(step1);

  const step2 = shadow(new THREE.Mesh(bakeVerticalAO(new THREE.CylinderGeometry(2.15, 2.25, 0.1, 8), 0.74, 1.0), pbrMat({ map: sand, color: 0xfff0c8, vertexColors: true })));
  step2.name = 'altar_step_upper';
  step2.rotation.y = Math.PI / 8;
  step2.position.y = 0.17;
  g.add(step2);

  const step3 = shadow(new THREE.Mesh(bakeVerticalAO(new THREE.CylinderGeometry(1.7, 1.78, 0.08, 8), 0.76, 1.0), pbrMat({ map: ruin, vertexColors: true })));
  step3.name = 'altar_step_top';
  step3.rotation.y = Math.PI / 8;
  step3.position.y = 0.26;
  g.add(step3);

  // Inlaid solar rune dial
  const dialGeo = new THREE.CircleGeometry(1.5, 32);
  dialGeo.rotateX(-Math.PI / 2);
  const dial = new THREE.Mesh(
    dialGeo,
    pbrMat({
      map: getSolarDialTexture(),
      emissive: S.amber,
      emissiveIntensity: 0.22,
      roughness: 0.56,
      metalness: 0.22,
      envMapIntensity: 0.95,
    }),
  );
  dial.name = 'altar_solar_dial';
  dial.position.y = 0.305;
  dial.receiveShadow = true;
  g.add(dial);
  const dialMat = dial.material as THREE.MeshStandardMaterial;

  const runeRing = litRing(1.52, 1.64, S.amberLight, 0.8);
  runeRing.name = 'altar_rune_ring';
  runeRing.position.y = 0.31;
  g.add(runeRing);

  // 4 short amber braziers on the rim
  const flames: THREE.Mesh[] = [];
  const flameMats: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const bx = Math.cos(a) * 2.25;
    const bz = Math.sin(a) * 2.25;
    const base = createTexturedBox(0.5, 0.18, 0.5, ruin, { unitsPerTile: 1 });
    base.position.set(bx, 0.21, bz);
    g.add(base);
    const post = createTexturedBox(0.26, 0.55, 0.26, sand, { unitsPerTile: 1, color: 0xe8c98a });
    post.position.set(bx, 0.55, bz);
    g.add(post);
    const bowl = shadow(new THREE.Mesh(bakeVerticalAO(new THREE.CylinderGeometry(0.34, 0.2, 0.22, 6), 0.72, 1.0), pbrMat({ map: getForgeBrickTexture(), vertexColors: true })));
    bowl.position.set(bx, 0.92, bz);
    g.add(bowl);
    const flame = createEmissiveBox(0.26, 0.42, 0.26, S.amber);
    flame.name = 'altar_brazier_flame';
    flame.position.set(bx, 1.2, bz);
    flame.rotation.y = Math.PI / 4;
    g.add(flame);
    flames.push(flame);
    flameMats.push(flame.material as THREE.MeshBasicMaterial);
    const tip = createEmissiveBox(0.12, 0.22, 0.12, S.amberGlow);
    tip.position.set(bx, 1.46, bz);
    g.add(tip);
    flames.push(tip);
  }

  // Floating sunstone core + aura
  const core = createEmissiveBox(0.62, 0.62, 0.62, S.amberLight, { texture: getAmberCrystalTexture() });
  core.name = 'altar_sunstone_core';
  core.position.y = 1.55;
  core.rotation.set(Math.PI / 4, Math.PI / 4, 0);
  g.add(core);
  const aura = createEmissiveBox(0.98, 0.98, 0.98, 0xffe6a0, { opacity: 0.26 });
  aura.name = 'altar_core_aura';
  aura.position.y = 1.55;
  g.add(aura);
  const auraMat = aura.material as THREE.MeshBasicMaterial;

  let active = false;
  const animate = (t: number): void => {
    const boost = active ? 1.6 : 1;
    const pulse = 0.5 + Math.sin(t * (active ? 4.2 : 2.0)) * 0.5;
    core.position.y = 1.55 + Math.sin(t * 1.6) * 0.12 + (active ? 0.15 : 0);
    core.rotation.y = Math.PI / 4 + t * (active ? 1.4 : 0.7);
    aura.position.y = core.position.y;
    aura.rotation.y = -t * 0.5;
    const s = (1 + pulse * 0.12) * boost;
    aura.scale.setScalar(s);
    auraMat.opacity = Math.min(0.6, (0.2 + pulse * 0.12) * boost);
    dialMat.emissiveIntensity = (0.14 + pulse * 0.12) * boost;
    runeRing.rotation.y = t * 0.25;
    flames.forEach((f, i) => {
      const k = 0.9 + Math.sin(t * 9 + i * 1.7) * 0.12;
      f.scale.set(1, k * (active ? 1.25 : 1), 1);
    });
    flameMats.forEach((m) => m.color.setHex(active ? 0xffd060 : S.amber));
  };

  return {
    group: g,
    animate,
    setActive: (v) => {
      active = !!v;
      g.userData.altarActive = active;
    },
    isActive: () => active,
  };
}

// ---------------------------------------------------------------------------
// Sky-Haven station upgrade tiers
// ---------------------------------------------------------------------------

export interface StationUpgradeRig {
  setStationLevel(station: HubStationId, level: number): void;
  applyHubLevels(levels: Partial<Record<HubStationId, number>>): void;
  getStationLevel(station: HubStationId): StationLevel;
}

interface TierSets {
  lv2: THREE.Object3D;
  lv3: THREE.Object3D;
}

function tierGroup(name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.visible = false;
  return g;
}

function clampLevel(level: number): StationLevel {
  if (!Number.isFinite(level)) return 1;
  const l = Math.round(level);
  return l <= 1 ? 1 : l >= 3 ? 3 : 2;
}

function pennant(color: Hex, length = 0.9): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  // triangle in XY plane
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0.18, 0, 0, -0.18, 0, length, 0, 0], 3),
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0.5], 2));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(
    geo,
    pbrMat({ color, side: THREE.DoubleSide, roughness: 0.90, metalness: 0.0, envMapIntensity: 0.28 }),
  );
  m.castShadow = true;
  return m;
}

const GOLD = 0xe8b84a;
const GOLD_HI = 0xffe08a;
const BRASS = 0xc9963e;

export function buildForgeUpgrades(forge: THREE.Group, anims: AnimFn[]): TierSets {
  const H = SKY_HAVEN_PALETTE;
  const lv2 = tierGroup('forge_upgrade_lv2');
  const lv3 = tierGroup('forge_upgrade_lv3');

  // Lv2: glowing golden runic forge-hood over the hearth
  const hood = createTexturedBox(1.9, 0.22, 1.3, getForgeBrickTexture(), { unitsPerTile: 1, color: GOLD });
  hood.position.set(1.35, 2.35, 2.05);
  lv2.add(hood);
  const hoodSlope = createBox(1.6, 0.7, 0.18, { color: BRASS });
  hoodSlope.position.set(1.35, 2.0, 2.62);
  hoodSlope.rotation.x = -0.5;
  lv2.add(hoodSlope);
  for (let i = 0; i < 4; i++) {
    const rune = createEmissiveBox(0.12, 0.14, 0.04, 0xfff0a8);
    rune.position.set(0.75 + i * 0.4, 2.35, 2.72);
    lv2.add(rune);
  }
  const flue = createTexturedBox(0.5, 1.2, 0.5, getForgeBrickTexture(), { unitsPerTile: 1, color: 0xd8a050 });
  flue.position.set(1.35, 3.0, 1.8);
  lv2.add(flue);

  // twin weapon/shield display racks
  for (const rx of [-2.35, 2.55]) {
    const rack = new THREE.Group();
    rack.name = 'forge_display_rack';
    rack.position.set(rx, 0, 2.35);
    for (const px of [-0.55, 0.55]) {
      const post = createTexturedBox(0.12, 1.5, 0.12, getTimberTexture(), { unitsPerTile: 1 });
      post.position.set(px, 0.75, 0);
      rack.add(post);
    }
    const bar = createBox(1.25, 0.1, 0.1, { color: H.timberDark });
    bar.position.set(0, 1.3, 0);
    rack.add(bar);
    const shield = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 8), pbrMat({ color: 0x7c9ed8, metalness: 0.85, roughness: 0.28, envMapIntensity: 1.35 })));
    shield.rotation.x = Math.PI / 2;
    shield.position.set(-0.22, 0.9, 0.08);
    rack.add(shield);
    const boss = createEmissiveBox(0.12, 0.12, 0.06, GOLD_HI);
    boss.position.set(-0.22, 0.9, 0.14);
    rack.add(boss);
    const blade = createBox(0.1, 1.05, 0.04, { color: 0xc8d2dc });
    blade.position.set(0.25, 0.85, 0.08);
    rack.add(blade);
    const guard = createBox(0.36, 0.07, 0.06, { color: GOLD });
    guard.position.set(0.25, 1.3, 0.08);
    rack.add(guard);
    lv2.add(rack);
  }

  // brighter molten hearth embers
  const molten = createEmissiveBox(1.2, 0.3, 0.78, 0xffa030);
  molten.name = 'forge_molten_embers';
  molten.position.set(1.35, 1.36, 2.1);
  lv2.add(molten);
  const moltenCore = createEmissiveBox(0.8, 0.32, 0.5, 0xfff0a0);
  moltenCore.position.set(1.35, 1.38, 2.1);
  lv2.add(moltenCore);

  // reinforced stone base
  const base = createTexturedBox(6.0, 0.34, 4.8, getSandstoneTexture(), { unitsPerTile: 1.2, color: 0xc9c2b4 });
  base.name = 'forge_reinforced_base';
  base.position.y = 0.17;
  lv2.add(base);
  for (const [cx, cz] of [[-2.9, 2.3], [2.9, 2.3], [-2.9, -2.3], [2.9, -2.3]] as const) {
    const block = createTexturedBox(0.5, 0.6, 0.5, getSandstoneTexture(), { unitsPerTile: 1, color: 0xb8b0a2 });
    block.position.set(cx, 0.3, cz);
    lv2.add(block);
  }

  anims.push((t) => {
    if (!lv2.visible) return;
    const f = 1 + Math.sin(t * 11) * 0.08;
    molten.scale.set(1, f, 1);
  });

  // Lv3: gilded anvil banner
  const bannerPole = createBox(0.08, 2.4, 0.08, { color: BRASS });
  bannerPole.position.set(0.1, 1.2, 3.6);
  lv3.add(bannerPole);
  const banner = createBox(0.7, 1.3, 0.04, { color: 0x8e2a2a, doubleSide: true });
  banner.name = 'forge_anvil_banner';
  banner.position.set(0.5, 1.75, 3.6);
  lv3.add(banner);
  const bannerTrim = createBox(0.74, 0.08, 0.05, { color: GOLD_HI });
  bannerTrim.position.set(0.5, 2.36, 3.6);
  lv3.add(bannerTrim);
  const anvilGlyph = createEmissiveBox(0.36, 0.14, 0.05, GOLD_HI);
  anvilGlyph.position.set(0.5, 1.8, 3.63);
  lv3.add(anvilGlyph);
  const anvilGlyphBase = createEmissiveBox(0.16, 0.2, 0.05, GOLD_HI);
  anvilGlyphBase.position.set(0.5, 1.64, 3.63);
  lv3.add(anvilGlyphBase);

  // rooftop sunstone forge-crystal spire
  const spireBase = createBox(0.5, 0.3, 0.5, { color: BRASS });
  spireBase.position.set(0, 5.6, -0.15);
  lv3.add(spireBase);
  const crystal = createEmissiveBox(0.42, 1.1, 0.42, 0xffb830, { texture: getAmberCrystalTexture() });
  crystal.name = 'forge_sunstone_spire';
  crystal.position.set(0, 6.25, -0.15);
  crystal.rotation.y = Math.PI / 4;
  lv3.add(crystal);

  // glowing rune-inscribed chimney crown
  const crown = createBox(1.35, 0.26, 1.35, { color: GOLD });
  crown.name = 'forge_chimney_crown';
  crown.position.set(1.55, 6.2, -1.2);
  lv3.add(crown);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const rune = createEmissiveBox(0.16, 0.14, 0.05, 0x7ff0ff);
    rune.position.set(1.55 + Math.sin(a) * 0.69, 6.2, -1.2 + Math.cos(a) * 0.69);
    rune.rotation.y = a;
    lv3.add(rune);
  }

  // pulsing forge aura
  const aura = litRing(3.0, 3.35, 0xffb040, 0.45);
  aura.name = 'forge_aura';
  aura.position.y = 0.05;
  lv3.add(aura);
  const auraInner = litRing(2.6, 2.72, 0xffe08a, 0.5);
  auraInner.position.y = 0.05;
  lv3.add(auraInner);
  anims.push((t) => {
    if (!lv3.visible) return;
    crystal.rotation.y = Math.PI / 4 + t * 0.8;
    crystal.position.y = 6.25 + Math.sin(t * 1.7) * 0.08;
    const k = 1 + Math.sin(t * 2.4) * 0.04;
    aura.scale.set(k, 1, k);
    aura.rotation.y = t * 0.4;
    banner.rotation.y = Math.sin(t * 2.2) * 0.12;
  });

  forge.add(lv2, lv3);
  return { lv2, lv3 };
}

export function buildSkiffDockUpgrades(
  dock: THREE.Group,
  skiff: THREE.Group,
  portal: THREE.Group,
  anims: AnimFn[],
): TierSets {
  const lv2 = tierGroup('skiff_dock_upgrade_lv2');
  const lv3 = tierGroup('skiff_dock_upgrade_lv3');
  const timber = getTimberTexture();

  // Lv2: gilded mooring bollards
  for (const [px, pz] of [[-2.0, -3.5], [2.0, -3.5], [-2.0, 1.1], [2.0, 1.1]] as const) {
    const cap = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.22, 6), pbrMat({ color: GOLD, metalness: 0.84, roughness: 0.28, envMapIntensity: 1.35 })));
    cap.name = 'gilded_bollard';
    cap.position.set(px, 1.24, pz);
    lv2.add(cap);
    const knob = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), pbrMat({ color: GOLD_HI, metalness: 0.88, roughness: 0.22, envMapIntensity: 1.45 }));
    knob.position.set(px, 1.42, pz);
    lv2.add(knob);
  }

  // twin fluttering sky-blue harbor pennants
  const pennants: THREE.Mesh[] = [];
  for (const sx of [-2.0, 2.0]) {
    const pole = createTexturedBox(0.08, 1.8, 0.08, timber, { unitsPerTile: 1, color: 0x6a4428 });
    pole.position.set(sx, 2.0, -3.5);
    lv2.add(pole);
    const p = pennant(0x5aa8f0, 1.0);
    p.name = 'harbor_pennant';
    p.position.set(sx + 0.04, 2.7, -3.5);
    p.rotation.y = Math.PI / 2;
    lv2.add(p);
    pennants.push(p);
    const stripe = pennant(0xf7eed8, 0.55);
    stripe.position.set(sx + 0.05, 2.7, -3.5);
    stripe.rotation.y = Math.PI / 2;
    stripe.scale.set(1, 0.35, 1);
    lv2.add(stripe);
    pennants.push(stripe);
  }

  // reinforced stone dock pilings
  for (const [px, pz] of [[-2.25, -3.6], [2.25, -3.6], [-2.25, 1.15], [2.25, 1.15]] as const) {
    const pile = createTexturedBox(0.5, 1.3, 0.5, getSandstoneTexture(), { unitsPerTile: 1, color: 0xc4c8d0 });
    pile.name = 'stone_dock_piling';
    pile.position.set(px, -0.35, pz);
    lv2.add(pile);
  }

  // brighter double-ring launch portal (attached to portal so it shares placement)
  const lv2Portal = tierGroup('launch_portal_lv2');
  const dbl1 = litRing(2.55, 2.72, 0x9ff0ff, 0.95);
  dbl1.position.y = 0.05;
  lv2Portal.add(dbl1);
  const dbl2 = litRing(1.2, 1.32, 0xe8fbff, 0.9);
  dbl2.position.y = 0.055;
  lv2Portal.add(dbl2);
  portal.add(lv2Portal);
  lv2.userData.linked = lv2Portal;

  anims.push((t) => {
    if (!lv2.visible) return;
    pennants.forEach((p, i) => {
      p.rotation.z = Math.sin(t * 4 + i) * 0.12;
      p.scale.x = 1 + Math.sin(t * 5 + i * 0.7) * 0.06;
    });
    dbl1.rotation.y = -t * 0.9;
    dbl2.rotation.y = t * 1.4;
  });

  // Lv3: ornate brass sky-archway over the dock
  const arch = new THREE.Group();
  arch.name = 'brass_sky_archway';
  for (const sx of [-2.3, 2.3]) {
    const col = shadow(new THREE.Mesh(bakeVerticalAO(new THREE.CylinderGeometry(0.16, 0.2, 3.4, 6), 0.72, 1.0), pbrMat({ color: BRASS, metalness: 0.82, roughness: 0.32, envMapIntensity: 1.30, vertexColors: true })));
    col.position.set(sx, 1.7, 1.0);
    arch.add(col);
    const foot = createTexturedBox(0.6, 0.3, 0.6, getSandstoneTexture(), { unitsPerTile: 1 });
    foot.position.set(sx, 0.15, 1.0);
    arch.add(foot);
  }
  const archGeo = new THREE.TorusGeometry(2.3, 0.13, 3, 12, Math.PI);
  const archMesh = shadow(new THREE.Mesh(archGeo, pbrMat({ color: GOLD, metalness: 0.86, roughness: 0.26, envMapIntensity: 1.40 })));
  archMesh.position.set(0, 3.4, 1.0);
  arch.add(archMesh);
  const keystone = createEmissiveBox(0.36, 0.36, 0.3, 0x9ff0ff);
  keystone.position.set(0, 5.7, 1.0);
  keystone.rotation.z = Math.PI / 4;
  arch.add(keystone);
  lv3.add(arch);

  // upgraded gold-trimmed Sky-Skiff sails/wings + glowing wind-lanterns
  const lv3Skiff = tierGroup('sky_skiff_lv3');
  const sailTrimTop = createBox(0.06, 0.08, 2.0, { color: GOLD_HI });
  sailTrimTop.position.set(0, 3.42, -0.32);
  lv3Skiff.add(sailTrimTop);
  const sailTrimBot = createBox(0.06, 0.08, 2.0, { color: GOLD });
  sailTrimBot.position.set(0, 1.5, -0.32);
  lv3Skiff.add(sailTrimBot);
  for (const sx of [-1, 1]) {
    const wing = createBox(1.5, 0.08, 0.7, { color: 0xf7eed8, doubleSide: true });
    wing.name = 'skiff_gold_wing';
    wing.position.set(sx * 1.25, 0.9, 0.2);
    wing.rotation.z = sx * 0.35;
    lv3Skiff.add(wing);
    const wingTrim = createBox(1.5, 0.05, 0.1, { color: GOLD });
    wingTrim.position.set(sx * 1.25, 0.9, 0.55);
    wingTrim.rotation.z = sx * 0.35;
    lv3Skiff.add(wingTrim);
    const lantern = createEmissiveBox(0.22, 0.3, 0.22, 0x9ff0ff);
    lantern.name = 'skiff_wind_lantern';
    lantern.position.set(sx * 1.9, 0.75, 0.2);
    lv3Skiff.add(lantern);
  }
  const bowTrim = createBox(0.9, 0.08, 0.08, { color: GOLD_HI });
  bowTrim.position.set(0, 0.8, -2.2);
  lv3Skiff.add(bowTrim);
  skiff.add(lv3Skiff);

  // grand swirling arcane beacon ring
  const lv3Portal = tierGroup('launch_portal_lv3');
  const grand = litRing(2.85, 3.1, 0x7fe3ff, 0.75);
  grand.name = 'arcane_beacon_ring';
  grand.position.y = 0.07;
  lv3Portal.add(grand);
  const swirl = new THREE.Group();
  swirl.name = 'arcane_swirl';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const mote = createEmissiveBox(0.22, 0.06, 0.5, i % 2 ? 0xe8fbff : 0x9ff0ff);
    mote.position.set(Math.cos(a) * 2.95, 0.09, Math.sin(a) * 2.95);
    mote.rotation.y = -a + 0.6;
    swirl.add(mote);
  }
  lv3Portal.add(swirl);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 1.1, 5.5, 6, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x9ff0ff, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }),
  );
  beam.name = 'arcane_beacon_beam';
  beam.position.y = 2.8;
  lv3Portal.add(beam);
  portal.add(lv3Portal);

  anims.push((t) => {
    if (!lv3.visible) return;
    swirl.rotation.y = t * 1.1;
    grand.rotation.y = -t * 0.5;
    keystone.rotation.y = t * 1.5;
  });

  dock.add(lv2, lv3);

  // Link visibility: tier groups on portal/skiff follow their dock tier.
  // Tier pieces parented to the portal / skiff mirror their dock tier's visibility.
  lv2.userData.linkedTiers = [lv2Portal];
  lv3.userData.linkedTiers = [lv3Skiff, lv3Portal];

  return { lv2, lv3 };
}

export function buildAlchemyUpgrades(spire: THREE.Group, anims: AnimFn[]): TierSets {
  const H = SKY_HAVEN_PALETTE;
  const lv2 = tierGroup('alchemy_spire_upgrade_lv2');
  const lv3 = tierGroup('alchemy_spire_upgrade_lv3');
  const timber = getTimberTexture();

  // Lv2: exterior bubbling potion-vat balcony rack
  const rack = new THREE.Group();
  rack.name = 'potion_vat_rack';
  rack.position.set(2.15, 0, -0.4);
  const shelf = createTexturedBox(0.7, 0.12, 2.4, timber, { unitsPerTile: 1 });
  shelf.position.set(0, 1.0, 0);
  rack.add(shelf);
  for (const pz of [-1.0, 1.0]) {
    const leg = createTexturedBox(0.12, 1.0, 0.12, timber, { unitsPerTile: 1 });
    leg.position.set(0, 0.5, pz);
    rack.add(leg);
  }
  const bubbles: THREE.Mesh[] = [];
  [-0.7, 0.7].forEach((pz, i) => {
    const vat = shadow(new THREE.Mesh(bakeVerticalAO(new THREE.CylinderGeometry(0.34, 0.28, 0.55, 6), 0.72, 1.0), pbrMat({ color: 0x5a4636, roughness: 0.84, metalness: 0.12, envMapIntensity: 0.48, vertexColors: true })));
    vat.position.set(0, 1.34, pz);
    rack.add(vat);
    const brew = createEmissiveBox(0.5, 0.06, 0.5, i === 0 ? 0x7dffb0 : 0xc07dff);
    brew.position.set(0, 1.6, pz);
    rack.add(brew);
    const bub = createEmissiveBox(0.1, 0.1, 0.1, 0xe8fff0);
    bub.position.set(0.05, 1.72, pz);
    rack.add(bub);
    bubbles.push(bub);
  });
  lv2.add(rack);

  // glowing amber/teal glass alembics
  const alembicColors: Hex[] = [0xffb84a, 0x4fe0d0, 0xffb84a];
  alembicColors.forEach((c, i) => {
    const flask = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      pbrMat({ color: c, emissive: c, emissiveIntensity: 0.65, roughness: 0.16, metalness: 0.12, envMapIntensity: 1.40, transparent: true, opacity: 0.86 }),
    );
    flask.name = 'glass_alembic';
    flask.castShadow = true;
    flask.position.set(-1.2 + i * 0.5, 3.75, 1.95);
    lv2.add(flask);
    const neck = createEmissiveBox(0.06, 0.22, 0.06, c);
    neck.position.set(-1.2 + i * 0.5, 4.0, 1.95);
    lv2.add(neck);
  });
  const alembicShelf = createTexturedBox(1.6, 0.08, 0.4, timber, { unitsPerTile: 1 });
  alembicShelf.position.set(-0.7, 3.52, 1.95);
  lv2.add(alembicShelf);

  // illuminated arcane window trim
  for (const [wx, wz, ry] of [
    [0, 1.84, 0],
    [1.84, 0, Math.PI / 2],
    [-1.84, 0, -Math.PI / 2],
  ] as const) {
    const trim = new THREE.Group();
    trim.position.set(wx, 4.65, wz);
    trim.rotation.y = ry;
    const col = H.alchemyTurquoise;
    const top = createEmissiveBox(1.1, 0.07, 0.05, col);
    top.position.set(0, 0.62, 0.04);
    trim.add(top);
    const bot = createEmissiveBox(1.1, 0.07, 0.05, col);
    bot.position.set(0, -0.62, 0.04);
    trim.add(bot);
    for (const sx of [-0.52, 0.52]) {
      const side = createEmissiveBox(0.07, 1.3, 0.05, col);
      side.position.set(sx, 0, 0.04);
      trim.add(side);
    }
    lv2.add(trim);
  }

  anims.push((t) => {
    if (!lv2.visible) return;
    bubbles.forEach((b, i) => {
      const k = (t * 0.9 + i * 0.5) % 1;
      b.position.y = 1.66 + k * 0.4;
      b.scale.setScalar(1 - k * 0.5);
    });
  });

  // Lv3: orbiting miniature floating astral crystal rings around the finial
  const orbit = new THREE.Group();
  orbit.name = 'astral_crystal_rings';
  orbit.position.y = 9.75;
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.045, 3, 14), new THREE.MeshBasicMaterial({ color: 0xa2f8ee }));
  ringA.rotation.x = Math.PI / 2.4;
  orbit.add(ringA);
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.04, 3, 14), new THREE.MeshBasicMaterial({ color: GOLD_HI }));
  ringB.rotation.set(Math.PI / 1.8, 0.6, 0);
  orbit.add(ringB);
  const crystals: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const c = createEmissiveBox(0.18, 0.34, 0.18, i % 2 ? 0xc07dff : 0x4fe0d0);
    c.position.set(Math.cos(a) * 1.4, Math.sin(a * 2) * 0.2, Math.sin(a) * 1.4);
    c.rotation.y = a;
    orbit.add(c);
    crystals.push(c);
  }
  lv3.add(orbit);

  // golden star-vane crown
  const vane = new THREE.Group();
  vane.name = 'golden_star_vane';
  vane.position.y = 10.55;
  const rod = createBox(0.06, 0.7, 0.06, { color: GOLD });
  rod.position.y = 0.2;
  vane.add(rod);
  const starShape: [number, number, number][] = [
    [0.34, 0.08, 0],
    [0.08, 0.34, Math.PI / 2],
  ];
  for (const [w, h] of starShape) {
    const arm = createEmissiveBox(w * 2, h * 2, 0.05, GOLD_HI);
    arm.position.y = 0.62;
    vane.add(arm);
  }
  const diag1 = createEmissiveBox(0.42, 0.08, 0.05, GOLD);
  diag1.position.y = 0.62;
  diag1.rotation.z = Math.PI / 4;
  vane.add(diag1);
  const diag2 = createEmissiveBox(0.42, 0.08, 0.05, GOLD);
  diag2.position.y = 0.62;
  diag2.rotation.z = -Math.PI / 4;
  vane.add(diag2);
  lv3.add(vane);

  // glowing rune circle at the tower base
  const runeCircle = litRing(2.35, 2.6, 0x8f7dff, 0.7);
  runeCircle.name = 'alchemy_rune_circle';
  runeCircle.position.y = 0.04;
  lv3.add(runeCircle);
  const runeInner = litRing(1.95, 2.05, 0x4fe0d0, 0.65);
  runeInner.position.y = 0.045;
  lv3.add(runeInner);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const glyph = createEmissiveBox(0.16, 0.03, 0.16, 0xd8ccff);
    glyph.position.set(Math.cos(a) * 2.47, 0.05, Math.sin(a) * 2.47);
    glyph.rotation.y = -a;
    lv3.add(glyph);
  }

  anims.push((t) => {
    if (!lv3.visible) return;
    orbit.rotation.y = t * 0.7;
    ringA.rotation.z = t * 0.5;
    crystals.forEach((c, i) => {
      c.rotation.y = t * 1.5 + i;
    });
    vane.rotation.y = Math.sin(t * 0.6) * 0.8;
    runeCircle.rotation.y = -t * 0.3;
  });

  spire.add(lv2, lv3);
  return { lv2, lv3 };
}

export function createStationUpgradeRig(
  tiers: Record<HubStationId, TierSets>,
  root: THREE.Object3D,
): StationUpgradeRig {
  const levels: Record<HubStationId, StationLevel> = { forge: 1, skiff_dock: 1, alchemy_spire: 1 };
  const setTier = (tier: THREE.Object3D, visible: boolean): void => {
    tier.visible = visible;
    const linked = tier.userData.linkedTiers as THREE.Object3D[] | undefined;
    if (linked) for (const l of linked) l.visible = visible;
  };
  const apply = (station: HubStationId): void => {
    const t = tiers[station];
    setTier(t.lv2, levels[station] >= 2);
    setTier(t.lv3, levels[station] >= 3);
  };
  const sync = (): void => {
    root.userData.stationLevels = { ...levels };
  };
  for (const s of HUB_STATION_IDS) apply(s);
  sync();
  return {
    setStationLevel: (station, level) => {
      if (!HUB_STATION_IDS.includes(station)) return;
      levels[station] = clampLevel(level);
      apply(station);
      sync();
    },
    applyHubLevels: (incoming) => {
      if (!incoming) return;
      for (const s of HUB_STATION_IDS) {
        const v = incoming[s];
        if (typeof v === 'number') {
          levels[s] = clampLevel(v);
          apply(s);
        }
      }
      sync();
    },
    getStationLevel: (station) => levels[station],
  };
}
