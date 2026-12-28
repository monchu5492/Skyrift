import * as THREE from 'three';
import {
  SKY_HAVEN_PALETTE,
  SUNBLOOM_PALETTE,
  getMossyStoneTexture,
  getCherryBlossomTexture,
  getPineNeedlesTexture,
  getWaterfallTexture,
  getPagodaRoofTexture,
  getVistaRockTexture,
  getAirshipHullTexture,
  getHavenCliffTexture,
  getSunbloomCliffTexture,
  getTimberTexture,
  getHavenGrassTexture,
  getSunbloomMesaTexture,
  getCloudTexture,
  getSandstoneTexture,
  getAmberCrystalTexture,
  getPixelNormalMap,
  getPixelRoughnessMap,
  getPixelTexturePbrMaps,
  getWaterShimmerTexture,
} from './palettes';
import { bakeVerticalAO, createBox, createTexturedBox, createEmissiveBox, type Hex } from './voxelBuilder';
import { mergeStaticMeshes } from './meshMerge';
import { getWaterfallVfxTexture } from './vfxModels';

/**
 * Layered Vertical-Vista upgrade pieces (Tanner's vertical sky-canyon reference):
 *  - Sky-Haven foreground: terraced mossy cliff walls with hanging ivy, mossy
 *    stone balustrades around the non-dock rim, cherry-blossom & voxel pine
 *    trees, animated rim waterfalls with mist puffs, glowing sky-rune signs.
 *  - Sunbloom foreground: terraced sandstone rim, dramatic amber crystal
 *    spires, golden waterfall + mist edge.
 *  - Midground sky-vista (attached inside createSkyClouds): towering terraced
 *    cliff-spires & pagoda islands, drifting airships, an arched viaduct with a
 *    moving sky-train (haven), and canyon mist layers below y = -4.
 *
 * All surfaces are lit MeshLambertMaterial with crisp NearestFilter pixel
 * textures; background silhouettes are deliberately low-poly for mobile 60fps.
 */

const SKIP_ANIMATED: ReadonlySet<string> = new Set(['waterfall_mist', 'waterfall_sheet', 'waterfall_shimmer', 'waterfall_crest_pool', 'sky_rune_glyph', 'airship_propeller', 'vista_airship', 'vista_sky_train', 'canyon_mist', 'canyon_mist_bank']);

export type AnimFn = (timeSec: number) => void;

const litCache = new Map<string, THREE.MeshStandardMaterial>();

function lit(opts: {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  color?: Hex;
  emissive?: Hex;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  envMapIntensity?: number;
  normalScale?: number;
  vertexColors?: boolean;
  flatShading?: boolean;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  depthWrite?: boolean;
}): THREE.MeshStandardMaterial {
  const pbr = getPixelTexturePbrMaps(opts.map);
  const normalMap = opts.normalMap ?? pbr?.normalMap ?? null;
  const roughnessMap = opts.roughnessMap ?? pbr?.roughnessMap ?? null;
  const roughness = opts.roughness ?? (roughnessMap ? 1.0 : (pbr?.profile.roughness ?? 0.85));
  const metalness = opts.metalness ?? pbr?.profile.metalness ?? 0.0;
  const envMapIntensity = opts.envMapIntensity ?? pbr?.profile.envMapIntensity ?? 0.45;
  const normalScale = opts.normalScale ?? pbr?.profile.normalStrength ?? 0.65;
  const emissive = opts.emissive ?? pbr?.profile.sssEmissive ?? 0x000000;
  const emissiveIntensity =
    opts.emissiveIntensity ?? (opts.emissive !== undefined ? 1 : (pbr?.profile.sssIntensity ?? 0));

  const key = [
    opts.map?.uuid ?? "none",
    normalMap?.uuid ?? "none",
    roughnessMap?.uuid ?? "none",
    opts.color ?? 0xffffff,
    emissive,
    emissiveIntensity,
    roughness,
    metalness,
    envMapIntensity,
    normalScale,
    opts.vertexColors ? 1 : 0,
    opts.flatShading ? 1 : 0,
    opts.transparent ? 1 : 0,
    opts.opacity ?? 1,
    opts.side ?? THREE.FrontSide,
    opts.depthWrite === false ? 0 : 1,
  ].join("|");
  const cached = litCache.get(key);
  if (cached) return cached;
  const created = new THREE.MeshStandardMaterial({
    map: opts.map ?? null,
    normalMap,
    ...(normalMap ? { normalScale: new THREE.Vector2(normalScale, normalScale) } : {}),
    roughnessMap,
    roughness,
    metalness,
    envMapIntensity,
    vertexColors: opts.vertexColors ?? false,
    color: new THREE.Color(opts.color ?? 0xffffff),
    emissive: new THREE.Color(emissive),
    emissiveIntensity,
    flatShading: opts.flatShading ?? false,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    depthWrite: opts.depthWrite ?? true,
  });
  litCache.set(key, created);
  return created;
}

function shadow(mesh: THREE.Mesh, cast = true, receive = true): THREE.Mesh {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

/** Faceted tapered rock column (low segment count). */
function rockColumn(
  rTop: number,
  rBottom: number,
  height: number,
  segments: number,
  texture: THREE.Texture,
  color: Hex = 0xffffff,
): THREE.Mesh {
  const geo = bakeVerticalAO(new THREE.CylinderGeometry(rTop, rBottom, height, segments, 1), 0.72, 0.94);
  const mesh = new THREE.Mesh(geo, lit({ map: texture, color, flatShading: true, vertexColors: true }));
  return shadow(mesh);
}

// ---------------------------------------------------------------------------
// Foreground: terraced cliff walls under the rim
// ---------------------------------------------------------------------------
function addTerracedCliffWalls(
  parent: THREE.Group,
  r: number,
  texture: THREE.Texture,
  mossTex: THREE.Texture,
  opts: { tint: Hex; mossTint: Hex; skipAngle?: number; skipHalfWidth?: number; name: string },
): void {
  const group = new THREE.Group();
  group.name = opts.name;
  const count = 14;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.21;
    if (opts.skipAngle !== undefined) {
      let d = Math.abs(a - opts.skipAngle) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      if (d < (opts.skipHalfWidth ?? 0.3)) continue;
    }
    const tier = new THREE.Group();
    const w = r * (0.26 + (i % 3) * 0.05);
    const depth = 1.6 + (i % 2) * 0.6;
    const h1 = 2.2 + (i % 3) * 0.5;
    const b1 = createTexturedBox(w, h1, depth, texture, { unitsPerTile: 2.2, color: opts.tint, aoTop: 0.70, aoBottom: 0.76 });
    b1.position.y = -0.9 - h1 / 2;
    tier.add(b1);
    const moss = createTexturedBox(w * 0.92, 0.22, depth * 0.9, mossTex, { unitsPerTile: 1.6, color: opts.mossTint });
    moss.position.set(0, -0.9 - h1 - 0.05, depth * 0.08);
    tier.add(moss);

    const h2 = 2.6 + ((i + 1) % 3) * 0.6;
    const b2 = createTexturedBox(w * 0.74, h2, depth * 0.72, texture, { unitsPerTile: 2.2, color: opts.tint, aoTop: 0.72, aoBottom: 0.72 });
    b2.position.set((i % 2 === 0 ? 0.3 : -0.3), -0.9 - h1 - h2 / 2, -depth * 0.18);
    tier.add(b2);

    const h3 = 2.4 + (i % 2) * 1.0;
    const b3 = createTexturedBox(w * 0.46, h3, depth * 0.5, texture, { unitsPerTile: 2.2, color: opts.tint });
    b3.position.set(0, -0.9 - h1 - h2 - h3 / 2 + 0.1, -depth * 0.3);
    tier.add(b3);

    // hanging vines / ivy strands
    const vines = 2 + (i % 2);
    for (let v = 0; v < vines; v++) {
      const vh = 1.2 + ((i + v) % 3) * 0.7;
      const vine = createBox(0.16, vh, 0.1, { color: v % 2 ? 0x4f8a36 : 0x3f732c, castShadow: false });
      vine.position.set(-w * 0.35 + (v * w * 0.7) / Math.max(1, vines - 1), -0.9 - vh / 2 + 0.1, depth / 2 + 0.06);
      tier.add(vine);
      const leaf = createBox(0.34, 0.22, 0.12, { color: 0x6aa844, castShadow: false });
      leaf.position.set(vine.position.x + 0.08, -0.9 - vh + 0.1, depth / 2 + 0.08);
      tier.add(leaf);
    }

    const rr = r * 0.9;
    tier.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    tier.rotation.y = -a + Math.PI / 2;
    group.add(tier);
  }
  parent.add(group);
}

// ---------------------------------------------------------------------------
// Foreground: stone balustrade
// ---------------------------------------------------------------------------
function addBalustrade(
  parent: THREE.Group,
  r: number,
  openAngle: number,
  openHalfWidth: number,
): void {
  const group = new THREE.Group();
  group.name = 'stone_balustrade';
  const stone = getMossyStoneTexture();
  const rr = r - 0.75;
  const segments = 40;
  const step = (Math.PI * 2) / segments;
  const isOpen = (a: number): boolean => {
    let d = Math.abs(a - openAngle) % (Math.PI * 2);
    if (d > Math.PI) d = Math.PI * 2 - d;
    return d < openHalfWidth;
  };

  for (let i = 0; i < segments; i++) {
    const a = i * step;
    if (isOpen(a)) continue;
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;

    const post = createTexturedBox(0.42, 1.05, 0.42, stone, { unitsPerTile: 1.0 });
    post.name = 'balustrade_post';
    post.position.set(x, 0.525, z);
    post.rotation.y = -a;
    group.add(post);
    const cap = createTexturedBox(0.56, 0.14, 0.56, stone, { unitsPerTile: 1.0, color: 0xf1ebdd });
    cap.position.set(x, 1.12, z);
    cap.rotation.y = -a;
    group.add(cap);

    // rail + balusters to next post if next isn't open
    const a2 = (i + 1) * step;
    if (isOpen(a2) || isOpen(a + step / 2)) continue;
    const x2 = Math.cos(a2) * rr;
    const z2 = Math.sin(a2) * rr;
    const len = Math.hypot(x2 - x, z2 - z);
    const mx = (x + x2) / 2;
    const mz = (z + z2) / 2;
    const rot = -Math.atan2(z2 - z, x2 - x);
    const rail = createTexturedBox(len, 0.18, 0.36, stone, { unitsPerTile: 1.0, color: 0xf4efe2 });
    rail.name = 'balustrade_rail';
    rail.position.set(mx, 0.98, mz);
    rail.rotation.y = rot;
    group.add(rail);
    const base = createTexturedBox(len, 0.16, 0.4, stone, { unitsPerTile: 1.0, color: 0xcfc7b6 });
    base.position.set(mx, 0.08, mz);
    base.rotation.y = rot;
    group.add(base);
    for (const t of [0.33, 0.66]) {
      const bx = x + (x2 - x) * t;
      const bz = z + (z2 - z) * t;
      const bal = createTexturedBox(0.16, 0.78, 0.16, stone, { unitsPerTile: 0.8 });
      bal.position.set(bx, 0.52, bz);
      bal.rotation.y = rot;
      group.add(bal);
    }
  }
  parent.add(group);
}

// ---------------------------------------------------------------------------
// Trees
// ---------------------------------------------------------------------------
export function createCherryBlossomTree(scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.name = 'cherry_blossom_tree';
  const timber = getTimberTexture();
  const blossom = getCherryBlossomTexture();

  const trunk = createTexturedBox(0.46, 2.4, 0.46, timber, { unitsPerTile: 1, color: 0x6a4330 });
  trunk.position.y = 1.2;
  g.add(trunk);
  const branchL = createTexturedBox(1.2, 0.22, 0.22, timber, { unitsPerTile: 1, color: 0x6a4330 });
  branchL.position.set(-0.6, 2.2, 0.1);
  branchL.rotation.z = 0.5;
  g.add(branchL);
  const branchR = createTexturedBox(1.1, 0.22, 0.22, timber, { unitsPerTile: 1, color: 0x6a4330 });
  branchR.position.set(0.62, 2.35, -0.1);
  branchR.rotation.z = -0.55;
  g.add(branchR);

  const puffs: [number, number, number, number, number, number, Hex][] = [
    [0, 3.0, 0, 2.9, 1.3, 2.7, 0xffffff],
    [-1.25, 2.75, 0.25, 1.7, 1.05, 1.6, 0xf6d0de],
    [1.3, 2.9, -0.2, 1.75, 1.1, 1.65, 0xffe2ec],
    [0.2, 3.85, 0.1, 1.9, 0.95, 1.8, 0xfff0f5],
    [-0.55, 3.45, -0.75, 1.4, 0.85, 1.3, 0xfbd8e4],
    [0.75, 3.35, 0.8, 1.35, 0.8, 1.25, 0xffffff],
  ];
  for (const [x, y, z, w, h, d, tint] of puffs) {
    const puff = createTexturedBox(w, h, d, blossom, { unitsPerTile: 1.3, color: tint, aoBottom: 0.74, emissive: 0xffa8bc, emissiveIntensity: 0.22 });
    puff.position.set(x, y, z);
    g.add(puff);
  }
  g.scale.setScalar(scale);
  return g;
}

export function createVoxelPineTree(scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.name = 'voxel_pine_tree';
  const timber = getTimberTexture();
  const needles = getPineNeedlesTexture();
  const trunk = createTexturedBox(0.42, 1.6, 0.42, timber, { unitsPerTile: 1, color: 0x5e3b24 });
  trunk.position.y = 0.8;
  g.add(trunk);
  const tiers: [number, number, number, Hex][] = [
    [2.7, 1.0, 1.25, 0xffffff],
    [2.15, 0.95, 2.05, 0xe4f0d0],
    [1.55, 0.9, 2.8, 0xffffff],
    [0.95, 0.85, 3.5, 0xeaf4d8],
  ];
  for (const [w, h, y, tint] of tiers) {
    const t = createTexturedBox(w, h, w, needles, { unitsPerTile: 1.2, color: tint, aoBottom: 0.72, emissive: 0x8bc448, emissiveIntensity: 0.15 });
    t.position.y = y;
    g.add(t);
  }
  const tip = createTexturedBox(0.42, 0.6, 0.42, needles, { unitsPerTile: 1, color: 0xf0f8dc });
  tip.position.y = 4.15;
  g.add(tip);
  g.scale.setScalar(scale);
  return g;
}

// ---------------------------------------------------------------------------
// Waterfalls + mist
// ---------------------------------------------------------------------------
function createWaterfall(
  width: number,
  drop: number,
  tint: Hex,
  anims: AnimFn[],
  name = 'waterfall',
): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const tex = getWaterfallVfxTexture().clone();
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(Math.max(1, width / 1.6), Math.max(1, drop / 3.2));
  tex.needsUpdate = true;

  // lip that juts out from the rim
  const lip = createTexturedBox(width + 0.6, 0.3, 1.2, getMossyStoneTexture(), { unitsPerTile: 1.2 });
  lip.position.set(0, -0.1, 0.2);
  g.add(lip);

  const sheetMat = lit({
    map: tex,
    normalMap: getPixelNormalMap("waterfall"),
    roughnessMap: getPixelRoughnessMap("waterfall"),
    roughness: 0.20,
    metalness: 0.12,
    envMapIntensity: 1.45,
    normalScale: 0.65,
    color: tint,
    emissive: tint,
    emissiveIntensity: 0.26,
    side: THREE.DoubleSide,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, drop), sheetMat);
  sheet.name = "waterfall_sheet";
  sheet.position.set(0, -0.2 - drop / 2, 0.55);
  sheet.receiveShadow = true;
  g.add(sheet);

  // Stylized sky-shimmer specular highlight overlay (2 tris, no planar reflection pass)
  const shimmerTex = getWaterShimmerTexture().clone();
  shimmerTex.wrapS = THREE.RepeatWrapping;
  shimmerTex.wrapT = THREE.RepeatWrapping;
  shimmerTex.repeat.set(Math.max(1, width / 1.8), Math.max(1, drop / 3.6));
  shimmerTex.needsUpdate = true;
  const shimmerMat = new THREE.MeshBasicMaterial({
    map: shimmerTex,
    color: new THREE.Color(tint),
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const shimmer = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.94, drop), shimmerMat);
  shimmer.name = "waterfall_shimmer";
  shimmer.position.set(0, -0.2 - drop / 2, 0.59);
  g.add(shimmer);

  // Crest water pool at the rim lip catching HDRI sky reflection (2 tris)
  const poolGeo = new THREE.PlaneGeometry(width, 0.9);
  poolGeo.rotateX(-Math.PI / 2);
  const pool = new THREE.Mesh(poolGeo, sheetMat);
  pool.name = "waterfall_crest_pool";
  pool.position.set(0, 0.06, 0.16);
  pool.receiveShadow = true;
  g.add(pool);

  // side foam edges
  for (const sx of [-1, 1]) {
    const edge = createEmissiveBox(0.18, drop, 0.12, 0xe8fbff, { opacity: 0.85 });
    edge.position.set((sx * width) / 2, -0.2 - drop / 2, 0.58);
    g.add(edge);
  }

  // mist puffs at the base
  const mist = new THREE.Group();
  mist.name = 'waterfall_mist';
  const cloudTex = getCloudTexture();
  const puffs: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const s = 0.9 + (i % 2) * 0.5;
    const puff = new THREE.Mesh(
      new THREE.BoxGeometry(1.6 * s, 0.7 * s, 1.3 * s),
      lit({ map: cloudTex, color: 0xfff6ea, transparent: true, opacity: 0.62, depthWrite: false }),
    );
    puff.position.set(-width * 0.45 + (i * width * 0.9) / 3, -0.2 - drop + 0.2 + (i % 2) * 0.3, 0.7 + (i % 2) * 0.4);
    mist.add(puff);
    puffs.push(puff);
  }
  g.add(mist);

  const phase = anims.length * 0.77;
  anims.push((t) => {
    tex.offset.y = (t * 0.85 + phase) % 1;
    shimmerTex.offset.y = (t * 1.18 + phase * 1.3) % 1;
    shimmerMat.opacity = 0.62 + Math.sin(t * 3.1 + phase) * 0.18;
    puffs.forEach((p, i) => {
      const k = Math.sin(t * 1.3 + i * 1.7 + phase);
      p.scale.set(1 + k * 0.12, 1 - k * 0.08, 1 + k * 0.1);
      p.position.y = -0.2 - drop + 0.2 + (i % 2) * 0.3 + Math.sin(t * 0.9 + i) * 0.15;
    });
  });
  return g;
}

function placeOnRim(obj: THREE.Object3D, r: number, angle: number, outward = 0.2): void {
  const rr = r + outward;
  obj.position.set(Math.cos(angle) * rr, 0, Math.sin(angle) * rr);
  // local +Z points outward
  obj.rotation.y = Math.PI / 2 - angle;
}

// ---------------------------------------------------------------------------
// Glowing sky-rune shop signs
// ---------------------------------------------------------------------------
function createRuneSign(color: Hex, anims: AnimFn[]): THREE.Group {
  const g = new THREE.Group();
  g.name = 'sky_rune_sign';
  const timber = getTimberTexture();
  const bracket = createTexturedBox(0.9, 0.12, 0.12, timber, { unitsPerTile: 1, color: 0x4a3020 });
  bracket.position.set(0.35, 0, 0);
  g.add(bracket);
  const board = createTexturedBox(0.62, 1.5, 0.14, timber, { unitsPerTile: 1, color: 0x3a2a2e });
  board.position.set(0.72, -0.85, 0);
  g.add(board);
  const frame = createBox(0.7, 0.08, 0.16, { color: 0xcaa25a });
  frame.position.set(0.72, -0.08, 0);
  g.add(frame);

  const glyph = new THREE.Group();
  glyph.name = 'sky_rune_glyph';
  const strokes: [number, number, number, number][] = [
    [0, 0.42, 0.3, 0.08],
    [0, 0.12, 0.08, 0.34],
    [-0.1, -0.1, 0.22, 0.08],
    [0.08, -0.36, 0.08, 0.3],
    [0, -0.52, 0.26, 0.08],
  ];
  for (const [x, y, w, h] of strokes) {
    const s = createEmissiveBox(w, h, 0.04, color);
    s.position.set(0.72 + x, -0.85 + y, 0.09);
    glyph.add(s);
    const s2 = s.clone();
    s2.position.z = -0.09;
    glyph.add(s2);
  }
  g.add(glyph);
  const phase = anims.length * 1.9;
  anims.push((t) => {
    const k = 0.92 + Math.sin(t * 2.4 + phase) * 0.08;
    glyph.scale.setScalar(k);
  });
  return g;
}

// ---------------------------------------------------------------------------
// Public foreground upgrades
// ---------------------------------------------------------------------------
export function upgradeSkyHavenForeground(group: THREE.Group, r: number, anims: AnimFn[]): void {
  const dockAngle = -Math.PI / 2; // Skiff Dock sits at (0, -r)

  addTerracedCliffWalls(group, r, getHavenCliffTexture(), getHavenGrassTexture(), {
    tint: 0xd8e2f0,
    mossTint: 0xffffff,
    skipAngle: dockAngle,
    skipHalfWidth: 0.34,
    name: 'terraced_mossy_cliff_walls',
  });

  // Balustrade around the rim, leaving the Skiff Dock entrance open.
  addBalustrade(group, r, dockAngle, 0.2);

  // Cherry-blossom & layered voxel pine trees along the outer grass rim
  const trees: [number, number, 'cherry' | 'pine', number][] = [
    [-0.62, 0.66, 'cherry', 1.05],
    [0.64, 0.66, 'pine', 1.0],
    [-0.9, 0.12, 'pine', 0.95],
    [0.9, 0.14, 'cherry', 1.0],
    [0.2, 0.9, 'cherry', 0.9],
    [-0.2, -0.9, 'pine', 0.85],
  ];
  for (const [tx, tz, kind, sc] of trees) {
    const tree = kind === 'cherry' ? createCherryBlossomTree(sc) : createVoxelPineTree(sc);
    tree.position.set(tx * r, 0, tz * r);
    tree.rotation.y = tx * 2.3 + tz;
    group.add(tree);
  }

  // Animated waterfalls spilling off the rim (kept away from the dock)
  const falls: [number, number, number][] = [
    [Math.PI * 0.12, 3.2, 9.5],
    [Math.PI * 0.86, 2.6, 8.0],
    [Math.PI * 1.3, 2.8, 8.8],
  ];
  for (const [a, w, drop] of falls) {
    const wf = createWaterfall(w, drop, 0xdff6ff, anims);
    placeOnRim(wf, r, a, -0.1);
    group.add(wf);
  }

  // Glowing sky-rune shop signs near the Forge / Alchemy Spire / plaza edges
  const buildDist = Math.min(r - 4.2, 11.4);
  const signs: [number, number, number, Hex][] = [
    [buildDist * 0.86 - 3.4, buildDist * 0.38 + 1.2, 0.4, 0x4fe3ff],
    [-buildDist * 0.8 + 3.2, buildDist * 0.42 + 1.6, -0.3, 0xff5fd0],
    [-r * 0.62, -r * 0.5, 0.9, 0xffb347],
  ];
  for (const [x, z, ry, col] of signs) {
    if (Math.hypot(x, z) > r - 1.4) continue;
    const s = createRuneSign(col, anims);
    s.position.set(x, 3.1, z);
    s.rotation.y = ry;
    group.add(s);
  }

  for (const n of ['stone_balustrade', 'terraced_mossy_cliff_walls', 'cherry_blossom_tree', 'voxel_pine_tree', 'waterfall', 'sky_rune_sign']) {
    group.children.filter((c) => c.name === n).forEach((c) => mergeStaticMeshes(c, SKIP_ANIMATED));
  }
}

export function upgradeSunbloomForeground(group: THREE.Group, r: number, anims: AnimFn[]): void {
  const S = SUNBLOOM_PALETTE;
  addTerracedCliffWalls(group, r, getSunbloomCliffTexture(), getSunbloomMesaTexture(), {
    tint: 0xffe2b0,
    mossTint: 0xd8f0a0,
    name: 'terraced_sandstone_cliff_rim',
  });

  // Dramatic glowing amber crystal spires near the outer perimeter
  const spires: [number, number, number][] = [
    [-0.84, 0.2, 1.35],
    [0.82, 0.26, 1.25],
    [-0.3, 0.86, 1.45],
    [0.36, -0.84, 1.15],
    [-0.62, -0.62, 1.2],
  ];
  for (const [sx, sz, sc] of spires) {
    const spire = createAmberCrystalSpire(sc, anims);
    spire.position.set(sx * r, 0, sz * r);
    spire.rotation.y = sx * 4 + sz * 2;
    group.add(spire);
  }

  // Golden waterfall + mist edge on the east rim
  const wf = createWaterfall(4.6, 11.5, 0xffe3a0, anims, "golden_waterfall");
  placeOnRim(wf, r, Math.PI * 0.22, -0.1);
  group.add(wf);
  void S;
  for (const n of ['terraced_sandstone_cliff_rim', 'amber_crystal_spire', 'golden_waterfall']) {
    group.children.filter((c) => c.name === n).forEach((c) => mergeStaticMeshes(c, SKIP_ANIMATED));
  }
}

function createAmberCrystalSpire(scale: number, anims: AnimFn[]): THREE.Group {
  const g = new THREE.Group();
  g.name = 'amber_crystal_spire';
  const base = createTexturedBox(2.2 * scale, 0.5 * scale, 2.0 * scale, getSandstoneTexture(), { unitsPerTile: 1.4 });
  base.position.y = 0.25 * scale;
  g.add(base);
  const mat = new THREE.MeshStandardMaterial({
    map: getAmberCrystalTexture(),
    normalMap: getPixelNormalMap("amber_crystal"),
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: getPixelRoughnessMap("amber_crystal"),
    roughness: 0.24,
    metalness: 0.18,
    envMapIntensity: 1.45,
    vertexColors: true,
    color: new THREE.Color(0xffc24d),
    emissive: new THREE.Color(0xff9c24),
    emissiveIntensity: 0.58,
    flatShading: true,
  });
  const shards: [number, number, number, number, number, number][] = [
    [0, 0, 0.55, 4.6, 0.04, -0.03],
    [-0.6, 0.2, 0.36, 3.1, 0.1, 0.32],
    [0.62, -0.15, 0.34, 2.8, -0.08, -0.34],
    [0.2, 0.55, 0.28, 2.2, -0.3, 0.05],
    [-0.25, -0.55, 0.26, 1.9, 0.32, 0.1],
  ];
  for (const [x, z, rad, h, rx, rz] of shards) {
    const geo = bakeVerticalAO(new THREE.ConeGeometry(rad * scale, h * scale, 6), 0.72, 1.0);
    const shard = new THREE.Mesh(geo, mat);
    shard.position.set(x * scale, 0.4 * scale + (h * scale) / 2, z * scale);
    shard.rotation.set(rx, x * 3, rz);
    shard.castShadow = true;
    shard.receiveShadow = true;
    g.add(shard);
  }
  const phase = anims.length * 0.9;
  anims.push((t) => {
    mat.emissiveIntensity = 0.48 + Math.sin(t * 1.8 + phase) * 0.16;
  });
  return g;
}

// ---------------------------------------------------------------------------
// Midground sky-vista
// ---------------------------------------------------------------------------
function createPagodaTier(width: number, roofTex: THREE.Texture, wallColor: Hex): THREE.Group {
  const g = new THREE.Group();
  const wall = createTexturedBox(width * 0.62, 1.6, width * 0.62, getTimberTexture(), { unitsPerTile: 1.4, color: wallColor });
  wall.position.y = 0.8;
  g.add(wall);
  // warm window dots
  for (const [wx, wz, ry] of [[0, width * 0.31 + 0.02, 0], [width * 0.31 + 0.02, 0, Math.PI / 2]] as const) {
    const win = createEmissiveBox(0.42, 0.5, 0.06, 0xffc868);
    win.position.set(wx, 0.9, wz);
    win.rotation.y = ry;
    g.add(win);
  }
  const roofGeo = new THREE.ConeGeometry(width * 0.78, 1.1, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roof = new THREE.Mesh(roofGeo, lit({ map: roofTex, flatShading: true }));
  roof.position.y = 2.1;
  roof.scale.z = 1;
  shadow(roof);
  g.add(roof);
  // upturned eave corners
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const eave = createBox(0.5, 0.16, 0.5, { color: 0x2a5056 });
    eave.position.set(cx * width * 0.52, 1.72, cz * width * 0.52);
    eave.rotation.z = cx * -0.3;
    g.add(eave);
  }
  return g;
}

function createCliffSpire(
  height: number,
  width: number,
  opts: { pagoda: boolean; waterfall: boolean; tint: Hex; anims: AnimFn[] },
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'vista_cliff_spire';
  const rock = getVistaRockTexture();
  const tiers = 4;
  let y = 0;
  let w = width;
  for (let i = 0; i < tiers; i++) {
    const h = height / tiers;
    const col = rockColumn(w * 0.46, w * 0.56, h, 5, rock, opts.tint);
    col.position.y = y - h / 2;
    col.rotation.y = i * 0.4;
    g.add(col);
    // mossy terrace ledge
    const ledge = rockColumn(w * 0.58, w * 0.5, 0.5, 5, rock, 0xcfe0b0);
    ledge.position.y = y - 0.2;
    g.add(ledge);
    y -= h;
    w *= 0.8;
  }
  // grassy cap
  const cap = rockColumn(width * 0.5, width * 0.47, 0.6, 5, rock, 0xbcd89a);
  cap.position.y = 0.1;
  g.add(cap);

  if (opts.pagoda) {
    const roofTex = getPagodaRoofTexture();
    const t1 = createPagodaTier(width * 0.8, roofTex, 0xd8c4a0);
    t1.position.y = 0.4;
    g.add(t1);
    const t2 = createPagodaTier(width * 0.58, roofTex, 0xd8c4a0);
    t2.position.y = 0.4 + 2.6;
    g.add(t2);
    const finial = createEmissiveBox(0.2, 0.7, 0.2, 0xffd27a);
    finial.position.y = 0.4 + 5.4;
    g.add(finial);
  } else {
    // a couple of pines on top
  }

  if (opts.waterfall) {
    const tex = getWaterfallVfxTexture().clone();
    tex.wrapT = THREE.RepeatWrapping;
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(1, 3);
    tex.needsUpdate = true;
    const drop = height * 0.7;
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 0.22, drop),
      lit({ map: tex, color: 0xdff4ff, emissive: 0xbfe8ff, emissiveIntensity: 0.15 }),
    );
    sheet.name = 'vista_waterfall';
    sheet.position.set(width * 0.12, -drop / 2 - 0.2, width * 0.5);
    g.add(sheet);
    opts.anims.push((t) => {
      tex.offset.y = (t * 0.6) % 1;
    });
  }
  return g;
}

function createAirship(tint: Hex): THREE.Group {
  const g = new THREE.Group();
  g.name = 'vista_airship';
  const hullTex = getAirshipHullTexture();
  const hullGeo = new THREE.SphereGeometry(1, 8, 5);
  const hull = new THREE.Mesh(hullGeo, lit({ map: hullTex, color: tint, flatShading: true }));
  hull.scale.set(4.2, 1.35, 1.35);
  shadow(hull, true, false);
  g.add(hull);

  // envelope stripes
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.02, 0.5, 8), lit({ color: 0xb8453a, flatShading: true }));
  band.rotation.z = Math.PI / 2;
  band.scale.set(1.36, 1, 1.36);
  g.add(band);

  // tail fins
  for (const rot of [0, Math.PI / 2]) {
    const fin = createBox(1.4, 0.12, 1.2, { color: 0x8a5a34 });
    fin.position.x = -4.0;
    fin.rotation.x = rot;
    if (rot === 0) fin.scale.set(1, 1, 0.1), (fin.scale.z = 1), (fin.scale.y = 0.1);
    g.add(fin);
  }

  const gondola = createTexturedBox(2.2, 0.7, 0.9, getTimberTexture(), { unitsPerTile: 1, color: 0x9a6840 });
  gondola.position.y = -1.75;
  g.add(gondola);
  for (const sx of [-0.6, 0.6]) {
    const win = createEmissiveBox(0.3, 0.26, 0.04, 0xffd27a);
    win.position.set(sx, -1.7, 0.47);
    g.add(win);
  }
  for (const sx of [-0.8, 0.8]) {
    const rope = createBox(0.05, 0.7, 0.05, { color: 0x3a2a20, castShadow: false });
    rope.position.set(sx, -1.25, 0);
    g.add(rope);
  }
  // propeller
  const prop = new THREE.Group();
  prop.name = 'airship_propeller';
  const blade = createBox(0.08, 1.1, 0.16, { color: 0x5a3c24, castShadow: false });
  prop.add(blade);
  prop.position.set(-4.5, 0, 0);
  g.add(prop);
  return g;
}

function createViaduct(anims: AnimFn[], tint: Hex): THREE.Group {
  const g = new THREE.Group();
  g.name = 'vista_viaduct';
  const rock = getVistaRockTexture();
  const span = 34;
  const deckY = 0;
  const deck = createTexturedBox(span, 0.9, 2.6, rock, { unitsPerTile: 3, color: tint });
  deck.position.y = deckY;
  g.add(deck);
  const railA = createBox(span, 0.3, 0.2, { color: 0x5a5048 });
  railA.position.set(0, deckY + 0.6, 1.2);
  g.add(railA);
  const railB = railA.clone();
  railB.position.z = -1.2;
  g.add(railB);

  // arches beneath
  const arches = 5;
  for (let i = 0; i < arches; i++) {
    const x = -span / 2 + (span / arches) * (i + 0.5);
    const pier = createTexturedBox(1.4, 9, 2.2, rock, { unitsPerTile: 3, color: tint });
    pier.position.set(x - span / arches / 2, deckY - 4.9, 0);
    g.add(pier);
    const archGeo = new THREE.TorusGeometry(span / arches / 2 - 0.7, 0.55, 4, 8, Math.PI);
    const arch = new THREE.Mesh(archGeo, lit({ map: rock, color: tint, flatShading: true }));
    arch.position.set(x, deckY - 0.45, 1.0);
    shadow(arch);
    g.add(arch);
    const arch2 = arch.clone();
    arch2.position.z = -1.0;
    g.add(arch2);
  }
  const pierEnd = createTexturedBox(1.4, 9, 2.2, rock, { unitsPerTile: 3, color: tint });
  pierEnd.position.set(span / 2, deckY - 4.9, 0);
  g.add(pierEnd);

  // tiny lit 3-car sky-train
  const train = new THREE.Group();
  train.name = 'vista_sky_train';
  for (let c = 0; c < 3; c++) {
    const car = createTexturedBox(3.0, 1.3, 1.4, getTimberTexture(), {
      unitsPerTile: 1.2,
      color: c === 0 ? 0xb8503e : 0xc86a4a,
    });
    car.position.set(-c * 3.4, 1.15, 0);
    train.add(car);
    const roof = createTexturedBox(3.1, 0.22, 1.5, getPagodaRoofTexture(), { unitsPerTile: 1.2 });
    roof.position.set(-c * 3.4, 1.9, 0);
    train.add(roof);
    for (const wx of [-0.9, 0, 0.9]) {
      const win = createEmissiveBox(0.5, 0.42, 0.05, 0xffd98a);
      win.position.set(-c * 3.4 + wx, 1.25, 0.72);
      train.add(win);
    }
  }
  train.position.y = deckY + 0.45;
  g.add(train);
  anims.push((t) => {
    const period = 26;
    const k = ((t % period) / period) * 2 - 1; // -1..1
    train.position.x = k * (span / 2 + 6);
  });
  return g;
}

function createMistLayer(width: number, depth: number, color: Hex, opacity: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, depth);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ map: getCloudTexture(), color: new THREE.Color(color), transparent: true, opacity: Math.min(0.8, opacity + 0.12), depthWrite: false, side: THREE.DoubleSide }),
  );
  mesh.name = 'canyon_mist';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

export function buildMidgroundVista(tide: 'haven' | 'sunbloom', anims: AnimFn[]): THREE.Group {
  const vista = new THREE.Group();
  vista.name = 'midground_sky_vista';
  const haven = tide === 'haven';
  const rockTint: Hex = haven ? 0xd9d2cc : 0xf0d2a0;
  const warmRock: Hex = haven ? 0xcfc4c8 : 0xf6d6a2;

  // Towering terraced cliff-spires & pagoda islands around the horizon
  const spires: [number, number, number, number, boolean, boolean][] = [
    // angle(deg), radius, height, width, pagoda, waterfall
    [200, 62, 40, 11, true, true],
    [160, 70, 34, 9, false, true],
    [122, 58, 46, 12, true, false],
    [70, 66, 30, 9, false, true],
    [28, 74, 38, 10, true, true],
    [-18, 64, 26, 8, false, false],
    [-62, 72, 36, 10, true, true],
    [-112, 60, 32, 9, false, true],
    [-150, 78, 44, 12, true, false],
    [238, 82, 28, 8, false, false],
  ];
  spires.forEach(([deg, radius, height, width, pagoda, waterfall], i) => {
    const a = (deg * Math.PI) / 180;
    const spire = createCliffSpire(height, width, {
      pagoda,
      waterfall,
      tint: i % 2 === 0 ? rockTint : warmRock,
      anims,
    });
    // tops vary from y=-4 up to +24; bases sink into the mist
    const topY = 6 + ((i * 7) % 19) - 4;
    spire.position.set(Math.cos(a) * radius, topY, Math.sin(a) * radius);
    spire.rotation.y = a;
    vista.add(spire);
  });

  // Distant pagoda islands floating at mid heights
  const islands: [number, number, number][] = [
    [100, 48, 9],
    [-40, 52, -2],
    [185, 46, 3],
  ];
  for (const [deg, radius, y] of islands) {
    const a = (deg * Math.PI) / 180;
    const isl = new THREE.Group();
    isl.name = 'vista_pagoda_island';
    const rock = rockColumn(5.2, 1.2, 7, 6, getVistaRockTexture(), rockTint);
    rock.position.y = -3.5;
    isl.add(rock);
    const top = rockColumn(5.6, 5.2, 0.6, 6, getVistaRockTexture(), 0xbcd89a);
    isl.add(top);
    const pag = createPagodaTier(5.2, getPagodaRoofTexture(), 0xd8c4a0);
    pag.position.y = 0.3;
    isl.add(pag);
    isl.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
    vista.add(isl);
  }

  // Viaduct + sky-train (haven only), spanning between two distant spires behind the plaza
  if (haven) {
    const via = createViaduct(anims, 0xcfc6c0);
    via.position.set(-6, 9, -58);
    via.rotation.y = 0.12;
    vista.add(via);
  }

  // Drifting miniature airships on wide elliptical orbits
  const ships: [number, number, number, number, number, Hex][] = [
    // orbit radius x, z, height, speed, phase, tint
    [56, 50, 14, 0.045, 0.4, 0xffffff],
    [66, 60, 6, -0.035, 2.6, 0xf4e2c4],
    [48, 58, 19, 0.03, 4.4, 0xfff2dc],
  ];
  ships.forEach(([rx, rz, y, speed, phase, tint]) => {
    const ship = createAirship(tint);
    ship.scale.setScalar(1.7);
    vista.add(ship);
    const prop = ship.getObjectByName('airship_propeller')!;
    anims.push((t) => {
      const a = phase + t * speed;
      ship.position.set(Math.cos(a) * rx, y + Math.sin(t * 0.5 + phase) * 0.6, Math.sin(a) * rz);
      // face along the tangent
      const tx = -Math.sin(a) * rx * Math.sign(speed);
      const tz = Math.cos(a) * rz * Math.sign(speed);
      ship.rotation.y = Math.atan2(-tz, tx);
      prop.rotation.x = t * 9;
    });
  });

  // soft voxel cloud banks drifting through the chasm
  const mistColor: Hex = haven ? 0xf6e2cc : 0xf8e2b0;
  const cloudTex = getCloudTexture();
  for (let i = 0; i < 9; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5;
    const rr = 27 + (i % 3) * 9;
    const bank = new THREE.Group();
    bank.name = 'canyon_mist_bank';
    const main = createTexturedBox(9, 1.6, 5, cloudTex, { unitsPerTile: 3, color: mistColor, castShadow: false });
    bank.add(main);
    const puff = createTexturedBox(5, 1.4, 3.6, cloudTex, { unitsPerTile: 3, color: 0xfff6e8, castShadow: false });
    puff.position.set(-1, 1.1, 0.3);
    bank.add(puff);
    const bx = Math.cos(a) * rr;
    const by = -8 - (i % 3) * 3.2;
    const bz = Math.sin(a) * rr;
    bank.position.set(bx, by, bz);
    vista.add(bank);
    anims.push((t) => {
      bank.position.x = bx + Math.sin(t * 0.12 + i) * 3;
      bank.position.y = by + Math.sin(t * 0.4 + i * 0.8) * 0.3;
    });
  }

  mergeStaticMeshes(vista, SKIP_ANIMATED);
  for (const c of vista.children) {
    if (c.name === 'vista_airship' || c.name === 'vista_sky_train') mergeStaticMeshes(c, SKIP_ANIMATED);
  }
  return vista;
}
