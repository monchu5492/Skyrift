import * as THREE from 'three';
import {
  SKY_HAVEN_PALETTE,
  SUNBLOOM_PALETTE,
  getHavenGrassTexture,
  getCobblestonePlazaTexture,
  getSunbloomMesaTexture,
  getSunbloomEarthTexture,
  getSandstoneTexture,
  getHavenCliffTexture,
  getSunbloomCliffTexture,
  getTimberTexture,
  getRoofShinglesTexture,
  getHalfTimberWallTexture,
  getMullionedWindowTexture,
  getAwningRedTexture,
  getAwningBlueTexture,
  getCrateWoodTexture,
  getBarrelWoodTexture,
  getRuinStoneTexture,
  getAmberCrystalTexture,
  getForgeBrickTexture,
  getForgeMetalTexture,
  getPixelTexturePbrMaps,
  getLeafCanopyTexture,
  getCloudTexture,
} from './palettes';
import {
  createBox,
  createTexturedBox,
  createEmissiveBox,
  type Hex,
} from './voxelBuilder';
import { upgradeSkyHavenForeground, upgradeSunbloomForeground, buildMidgroundVista } from './vistaModels';
import {
  BOSS_ALTAR_POSITION,
  buildAlchemyUpgrades,
  buildForgeUpgrades,
  buildSkiffDockUpgrades,
  createStationUpgradeRig,
  createSunbloomBossAltar,
  type HubStationId,
  type StationLevel,
} from './milestone2World';

export { BOSS_ALTAR_POSITION, BOSS_ALTAR_RADIUS, HUB_STATION_IDS, createSunbloomBossAltar, getSolarDialTexture } from './milestone2World';
export type { BossAltarHandle, HubStationId, StationLevel, StationUpgradeRig } from './milestone2World';

/**
 * Skyrift HD-2D Golden-Hour World Models:
 *  - Sky-Haven hub floating island (half-timbered Forge & Alchemy Spire,
 *    striped canvas market stalls, spinning windmills, overhead festival
 *    bunting, cobblestone & wildflower plaza, Skiff Dock at (0, -13)).
 *  - Sunbloom floating mesa island (weathered sandstone ruin pillars,
 *    glowing amber crystal outcrops, dappled wildflower mesa, Return Beacon
 *    Dock at (0, -18)).
 *  - Drifting golden-hour pixel clouds below the islands.
 *
 * All world/building/prop surfaces use lit MeshLambertMaterial with
 * castShadow / receiveShadow enabled so Kel's golden-hour directional sun
 * casts crisp diagonal shadows filled with cool indigo-violet ambient light.
 */

export interface WorldModelHandle {
  group: THREE.Group;
  animate(timeSec: number): void;
}

/**
 * Sky-Haven handle with Milestone 2 hub station upgrade controls.
 * Backward compatible with WorldModelHandle ({ group, animate }).
 * Stations start at Lv 1; tier meshes are prebuilt and toggled via .visible.
 */
export interface SkyHavenWorldHandle extends WorldModelHandle {
  setStationLevel(station: HubStationId, level: 1 | 2 | 3): void;
  applyHubLevels(levels: Partial<Record<HubStationId, number>>): void;
  getStationLevel(station: HubStationId): StationLevel;
}

export const SKIFF_DOCK_POSITION = { x: 0, z: -13 } as const;
export const RETURN_BEACON_POSITION = { x: 0, z: -18 } as const;

type AnimFn = (timeSec: number) => void;

/** Clamp dock Z inside the island radius while keeping exact target when it fits. */
function dockZ(target: number, radius: number, margin: number): number {
  const minZ = -(radius - margin);
  return target < minZ ? minZ : target;
}

// ---------------------------------------------------------------------------
// Shared HD-2D low-poly geometry helpers
// ---------------------------------------------------------------------------

function makeLitMaterial(opts: {
  map?: THREE.Texture;
  color?: Hex;
  emissive?: Hex;
  emissiveIntensity?: number;
  side?: THREE.Side;
  flatShading?: boolean;
  vertexColors?: boolean;
  roughness?: number;
  metalness?: number;
  envMapIntensity?: number;
}): THREE.MeshStandardMaterial {
  const pbr = getPixelTexturePbrMaps(opts.map);
  const normalMap = pbr?.normalMap ?? null;
  const roughnessMap = pbr?.roughnessMap ?? null;
  const normalStrength = pbr?.profile.normalStrength ?? 0.65;
  const emissive = opts.emissive ?? pbr?.profile.sssEmissive ?? 0x000000;
  const emissiveIntensity =
    opts.emissiveIntensity ?? (opts.emissive !== undefined ? 1 : (pbr?.profile.sssIntensity ?? 0));
  return new THREE.MeshStandardMaterial({
    map: opts.map ?? null,
    normalMap,
    ...(normalMap ? { normalScale: new THREE.Vector2(normalStrength, normalStrength) } : {}),
    roughnessMap,
    roughness: opts.roughness ?? (roughnessMap ? 1.0 : (pbr?.profile.roughness ?? 0.85)),
    metalness: opts.metalness ?? pbr?.profile.metalness ?? 0.0,
    envMapIntensity: opts.envMapIntensity ?? pbr?.profile.envMapIntensity ?? 0.45,
    vertexColors: opts.vertexColors ?? false,
    color: new THREE.Color(opts.color ?? 0xffffff),
    emissive: new THREE.Color(emissive),
    emissiveIntensity,
    side: opts.side ?? THREE.FrontSide,
    flatShading: opts.flatShading ?? false,
  });
}

/**
 * Create an organic multi-sided disc mesh lying on XZ at y, with crisp
 * world-space planar UVs so NearestFilter 32x32 pixel textures tile evenly.
 */
function createPlanarDisc(
  radius: number,
  segments: number,
  unitsPerTile: number,
  texture: THREE.Texture,
  opts: {
    y?: number;
    wobble?: number;
    seed?: number;
    color?: Hex;
    castShadow?: boolean;
    receiveShadow?: boolean;
    elongateZ?: number;
    rimAO?: number;
    name?: string;
  } = {},
): THREE.Mesh {
  const y = opts.y ?? 0;
  const wobble = opts.wobble ?? 0.06;
  const seed = opts.seed ?? 1;
  const elongateZ = opts.elongateZ ?? 1;
  const rimAO = Math.pow(opts.rimAO ?? 0.87, 2.2);

  const positions: number[] = [0, y, 0];
  const normals: number[] = [0, 1, 0];
  const uvs: number[] = [0, 0];
  const colors: number[] = [1, 1, 1];
  const indices: number[] = [];

  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const w = 1 + wobble * (Math.sin(a * 3 + seed) * 0.6 + Math.cos(a * 5 - seed * 1.7) * 0.4);
    const x = Math.cos(a) * radius * w;
    const z = Math.sin(a) * radius * w * elongateZ;
    positions.push(x, y, z);
    normals.push(0, 1, 0);
    uvs.push(x / unitsPerTile, z / unitsPerTile);
    colors.push(rimAO, rimAO, rimAO);
  }
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    // CCW when viewed from +Y
    indices.push(0, 1 + next, 1 + i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = makeLitMaterial({ map: texture, color: opts.color ?? 0xffffff, vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = opts.name ?? 'planar_disc';
  mesh.castShadow = opts.castShadow ?? false;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  return mesh;
}

/**
 * Create a tapered faceted ring/frustum for floating island cliff rims and
 * underside rock tiers, with clean world-scaled UVs.
 */
function createRockTier(
  topRadius: number,
  bottomRadius: number,
  topY: number,
  bottomY: number,
  segments: number,
  texture: THREE.Texture,
  opts: { wobble?: number; seed?: number; color?: Hex; unitsPerTile?: number; name?: string } = {},
): THREE.Mesh {
  const wobble = opts.wobble ?? 0.06;
  const seed = opts.seed ?? 1;
  const upt = opts.unitsPerTile ?? 2.2;
  const height = Math.abs(topY - bottomY);

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // Baked crevice AO: darkened under island overhang & underside taper
  const topAO = Math.pow(topY < -0.5 ? 0.70 : 0.80, 2.2);
  const botAO = Math.pow(0.62, 2.2);
  const capAO = Math.pow(0.52, 2.2);

  const ringPt = (i: number, r: number, y: number): [number, number, number] => {
    const a = (i / segments) * Math.PI * 2;
    const w = 1 + wobble * (Math.sin(a * 3 + seed) * 0.6 + Math.cos(a * 5 - seed * 1.7) * 0.4);
    return [Math.cos(a) * r * w, y, Math.sin(a) * r * w];
  };

  let vIdx = 0;
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    const p0 = ringPt(i, topRadius, topY);
    const p1 = ringPt(next, topRadius, topY);
    const p2 = ringPt(next, bottomRadius, bottomY);
    const p3 = ringPt(i, bottomRadius, bottomY);

    const edgeLen = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
    const uSpan = Math.max(0.5, edgeLen / upt);
    const vSpan = Math.max(0.5, height / upt);

    positions.push(...p0, ...p1, ...p2, ...p3);
    uvs.push(0, vSpan, uSpan, vSpan, uSpan, 0, 0, 0);
    colors.push(topAO, topAO, topAO, topAO, topAO, topAO, botAO, botAO, botAO, botAO, botAO, botAO);
    // Outward-facing CCW quad
    indices.push(vIdx, vIdx + 1, vIdx + 2, vIdx, vIdx + 2, vIdx + 3);
    vIdx += 4;
  }

  // Bottom cap if bottomRadius > 0.05
  if (bottomRadius > 0.05) {
    const centerIdx = vIdx;
    positions.push(0, bottomY - 0.35, 0);
    uvs.push(0.5, 0.5);
    colors.push(capAO, capAO, capAO);
    vIdx++;
    for (let i = 0; i < segments; i++) {
      const p = ringPt(i, bottomRadius, bottomY);
      positions.push(...p);
      uvs.push(p[0] / upt, p[2] / upt);
      colors.push(botAO, botAO, botAO);
    }
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      indices.push(centerIdx, centerIdx + 1 + i, centerIdx + 1 + next);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mesh = new THREE.Mesh(
    geo,
    makeLitMaterial({ map: texture, color: opts.color ?? 0xffffff, flatShading: true, vertexColors: true }),
  );
  mesh.name = opts.name ?? 'rock_tier';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Build a low-poly pitched gable roof (two shingled slopes + timber gable
 * end triangles + dark oak ridge beam) with clean NearestFilter UV tiling.
 */
function createGableRoof(
  width: number,
  depth: number,
  ridgeHeight: number,
  overhang: number,
  shingleTex: THREE.Texture,
  timberColor: Hex,
): THREE.Group {
  const roof = new THREE.Group();
  roof.name = 'gable_roof';

  const rw = width + overhang * 2;
  const rd = depth + overhang * 2;
  const halfW = rw / 2;
  const halfD = rd / 2;
  const slopeLen = Math.hypot(halfW, ridgeHeight);
  const upt = 1.6;

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const addQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    uMax: number,
    vMax: number,
  ) => {
    const base = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    uv.push(0, 0, uMax, 0, uMax, vMax, 0, vMax);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const uTile = rd / upt;
  const vTile = slopeLen / upt;

  // +X slope (outward normal +X, +Y)
  addQuad(
    [halfW, 0, halfD],
    [halfW, 0, -halfD],
    [0, ridgeHeight, -halfD],
    [0, ridgeHeight, halfD],
    uTile,
    vTile,
  );
  // -X slope (outward normal -X, +Y)
  addQuad(
    [-halfW, 0, -halfD],
    [-halfW, 0, halfD],
    [0, ridgeHeight, halfD],
    [0, ridgeHeight, -halfD],
    uTile,
    vTile,
  );

  const slopeGeo = new THREE.BufferGeometry();
  slopeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  slopeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  slopeGeo.setIndex(idx);
  slopeGeo.computeVertexNormals();
  const slopeMesh = new THREE.Mesh(
    slopeGeo,
    makeLitMaterial({ map: shingleTex, side: THREE.DoubleSide }),
  );
  slopeMesh.name = 'roof_slopes';
  slopeMesh.castShadow = true;
  slopeMesh.receiveShadow = true;
  roof.add(slopeMesh);

  // Cream plaster + timber gable triangles (front +Z and back -Z)
  const gw = width / 2;
  const gd = depth / 2;
  const gPos = [
    -gw, 0, gd, gw, 0, gd, 0, ridgeHeight - 0.08, gd,
    gw, 0, -gd, -gw, 0, -gd, 0, ridgeHeight - 0.08, -gd,
  ];
  const gUv = [0, 0, 1, 0, 0.5, 1, 0, 0, 1, 0, 0.5, 1];
  const gGeo = new THREE.BufferGeometry();
  gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
  gGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gUv, 2));
  gGeo.setIndex([0, 1, 2, 3, 4, 5]);
  gGeo.computeVertexNormals();
  const gableMesh = new THREE.Mesh(
    gGeo,
    makeLitMaterial({ map: getHalfTimberWallTexture() }),
  );
  gableMesh.name = 'roof_gables';
  gableMesh.castShadow = true;
  gableMesh.receiveShadow = true;
  roof.add(gableMesh);

  // Dark oak ridge beam & eave trims
  const ridge = createBox(0.24, 0.24, rd + 0.16, { color: timberColor });
  ridge.position.set(0, ridgeHeight + 0.04, 0);
  roof.add(ridge);

  for (const sx of [-1, 1]) {
    const eave = createBox(0.16, 0.18, rd + 0.06, { color: timberColor });
    eave.position.set(sx * halfW, -0.02, 0);
    roof.add(eave);
  }

  return roof;
}

/** Create a glowing warm-lit arched mullioned window panel mounted on a wall. */
function createLitWindow(w = 0.85, h = 1.05, glowColor: Hex = 0xffcf6e): THREE.Group {
  const g = new THREE.Group();
  g.name = 'mullioned_window';
  const pane = createTexturedBox(w, h, 0.08, getMullionedWindowTexture(), {
    unitsPerTile: Math.max(w, h),
    shaded: false,
    emissive: glowColor,
    emissiveIntensity: 0.65,
    castShadow: false,
    receiveShadow: false,
  });
  g.add(pane);
  const sill = createBox(w + 0.22, 0.12, 0.22, { color: SKY_HAVEN_PALETTE.timberDark });
  sill.position.set(0, -h / 2 - 0.05, 0.06);
  g.add(sill);
  return g;
}

/** Create a charming wooden flower box overflowing with foliage & tiny pixel blooms. */
function createFlowerBox(width = 1.1): THREE.Group {
  const g = new THREE.Group();
  g.name = 'flower_box';
  const box = createTexturedBox(width, 0.26, 0.3, getTimberTexture(), {
    unitsPerTile: 1,
    color: 0x8f5b38,
  });
  g.add(box);
  const foliage = createTexturedBox(width - 0.08, 0.2, 0.24, getLeafCanopyTexture(), {
    unitsPerTile: 0.8,
  });
  foliage.position.y = 0.18;
  g.add(foliage);
  const bloomColors = [0xc988f0, 0xfff3d4, 0xf796b8, 0xffe073];
  const count = Math.max(3, Math.round(width * 3.5));
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count - 0.5;
    const bloom = createBox(0.11, 0.11, 0.11, {
      color: bloomColors[i % bloomColors.length],
      shaded: false,
    });
    bloom.position.set(t * (width - 0.2), 0.31 + (i % 2) * 0.04, i % 2 === 0 ? 0.05 : -0.04);
    g.add(bloom);
  }
  return g;
}

/** Create a wooden balcony on timber stilts with railing & flower boxes. */
function createBalcony(width: number, depth: number, height: number): THREE.Group {
  const H = SKY_HAVEN_PALETTE;
  const timber = getTimberTexture();
  const g = new THREE.Group();
  g.name = 'wooden_balcony';

  const deck = createTexturedBox(width, 0.16, depth, timber, { unitsPerTile: 1 });
  deck.position.y = height;
  g.add(deck);

  for (const sx of [-width / 2 + 0.14, width / 2 - 0.14]) {
    const stilt = createTexturedBox(0.18, height, 0.18, timber, {
      unitsPerTile: 1,
      color: 0x7d4e2d,
    });
    stilt.position.set(sx, height / 2, depth / 2 - 0.14);
    g.add(stilt);
    const post = createBox(0.14, 0.78, 0.14, { color: H.timberDark });
    post.position.set(sx, height + 0.44, depth / 2 - 0.1);
    g.add(post);
  }

  const topRail = createBox(width, 0.1, 0.1, { color: H.timberDark });
  topRail.position.set(0, height + 0.76, depth / 2 - 0.1);
  g.add(topRail);
  const midRail = createBox(width - 0.2, 0.08, 0.08, { color: H.timber });
  midRail.position.set(0, height + 0.42, depth / 2 - 0.1);
  g.add(midRail);

  for (const sx of [-width / 2 + 0.1, width / 2 - 0.1]) {
    const sideRail = createBox(0.08, 0.1, depth, { color: H.timberDark });
    sideRail.position.set(sx, height + 0.76, 0);
    g.add(sideRail);
  }

  const balCount = Math.max(3, Math.floor(width / 0.48));
  for (let i = 1; i < balCount; i++) {
    const bx = -width / 2 + (i / balCount) * width;
    const bal = createBox(0.07, 0.65, 0.07, { color: H.timber });
    bal.position.set(bx, height + 0.4, depth / 2 - 0.1);
    g.add(bal);
  }

  const fb = createFlowerBox(Math.min(1.4, width * 0.55));
  fb.position.set(0, height + 0.62, depth / 2 + 0.08);
  g.add(fb);

  return g;
}

/** Create a small spinning wooden windmill for market stall corners. */
function createMiniWindmill(anims: AnimFn[], phase = 0): THREE.Group {
  const H = SKY_HAVEN_PALETTE;
  const g = new THREE.Group();
  g.name = 'mini_windmill';

  const mast = createBox(0.14, 1.35, 0.14, { color: H.timberDark });
  mast.position.y = 0.675;
  g.add(mast);

  const hub = new THREE.Group();
  hub.name = 'windmill_blades';
  hub.position.set(0, 1.28, 0.12);

  const axle = createBox(0.18, 0.18, 0.18, { color: H.timberDeep });
  hub.add(axle);

  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    const spar = createBox(0.07, 0.72, 0.06, { color: H.timberDark });
    spar.position.y = 0.36;
    arm.add(spar);
    const sail = createBox(0.24, 0.56, 0.03, {
      color: H.sailCream,
      doubleSide: true,
    });
    sail.position.set(0.12, 0.42, 0.01);
    arm.add(sail);
    hub.add(arm);
  }

  g.add(hub);
  anims.push((t) => {
    hub.rotation.z = -(t * 1.35 + phase);
  });
  return g;
}

/**
 * Create a striped canvas market stall with slanted awning, timber posts,
 * counter, fruit baskets, wooden crates, barrels, and optional spinning windmill.
 */
function createMarketStall(
  style: 'red' | 'blue',
  anims: AnimFn[],
  opts: { withWindmill?: boolean; windmillPhase?: number } = {},
): THREE.Group {
  const H = SKY_HAVEN_PALETTE;
  const g = new THREE.Group();
  g.name = 'market_stall';

  const awningTex = style === 'red' ? getAwningRedTexture() : getAwningBlueTexture();
  const timber = getTimberTexture();
  const crateTex = getCrateWoodTexture();
  const barrelTex = getBarrelWoodTexture();

  const w = 2.8;
  const d = 2.0;

  const postCoords: [number, number, number][] = [
    [-w / 2 + 0.12, -d / 2 + 0.12, 2.45],
    [w / 2 - 0.12, -d / 2 + 0.12, 2.45],
    [-w / 2 + 0.12, d / 2 - 0.12, 1.98],
    [w / 2 - 0.12, d / 2 - 0.12, 1.98],
  ];
  for (const [px, pz, ph] of postCoords) {
    const post = createBox(0.15, ph, 0.15, { color: H.timberDark });
    post.position.set(px, ph / 2, pz);
    g.add(post);
  }

  const awning = createTexturedBox(w + 0.36, 0.12, d + 0.44, awningTex, {
    unitsPerTile: 0.9,
    doubleSide: true,
  });
  awning.position.set(0, 2.26, 0.04);
  awning.rotation.x = 0.24;
  g.add(awning);

  const valance = createTexturedBox(w + 0.36, 0.26, 0.08, awningTex, {
    unitsPerTile: 0.9,
    doubleSide: true,
  });
  valance.position.set(0, 1.88, d / 2 + 0.2);
  g.add(valance);

  const counter = createTexturedBox(w - 0.28, 0.78, 0.85, timber, {
    unitsPerTile: 1,
    color: 0xa67044,
  });
  counter.position.set(0, 0.39, 0.25);
  g.add(counter);

  const fruitSets: [number, Hex][] = [
    [-0.78, 0xd9453a],
    [0, 0x8cc63f],
    [0.78, 0xffb336],
  ];
  for (const [fx, fcol] of fruitSets) {
    const basket = createTexturedBox(0.56, 0.24, 0.5, crateTex, { unitsPerTile: 0.6 });
    basket.position.set(fx, 0.9, 0.25);
    g.add(basket);
    for (let k = 0; k < 3; k++) {
      const fruit = createBox(0.16, 0.16, 0.16, { color: fcol });
      fruit.position.set(fx + (k - 1) * 0.15, 1.07 + (k === 1 ? 0.05 : 0), 0.25 + (k % 2 ? 0.06 : -0.05));
      g.add(fruit);
    }
  }

  const crate1 = createTexturedBox(0.7, 0.7, 0.7, crateTex, { unitsPerTile: 0.7 });
  crate1.position.set(-w / 2 - 0.42, 0.35, -0.15);
  crate1.rotation.y = 0.18;
  g.add(crate1);

  const crate2 = createTexturedBox(0.56, 0.56, 0.56, crateTex, { unitsPerTile: 0.56 });
  crate2.position.set(-w / 2 - 0.38, 0.98, -0.12);
  crate2.rotation.y = -0.25;
  g.add(crate2);

  const barrelGeo = new THREE.CylinderGeometry(0.32, 0.3, 0.78, 10);
  const barrel = new THREE.Mesh(barrelGeo, makeLitMaterial({ map: barrelTex }));
  barrel.name = 'barrel';
  barrel.position.set(w / 2 + 0.4, 0.39, -0.1);
  barrel.castShadow = true;
  barrel.receiveShadow = true;
  g.add(barrel);

  if (opts.withWindmill) {
    const mill = createMiniWindmill(anims, opts.windmillPhase ?? 0);
    mill.position.set(w / 2 - 0.12, 2.32, -d / 2 + 0.12);
    mill.rotation.y = 0.35;
    g.add(mill);
  }

  return g;
}

/**
 * Create an overhead festival bunting rope strung along a gentle catenary curve
 * with colorful triangular pixel pennants swaying softly in the breeze.
 */
function createFestivalBunting(
  start: THREE.Vector3,
  end: THREE.Vector3,
  sag: number,
  pennantCount: number,
  anims: AnimFn[],
  phase = 0,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'festival_bunting';

  const pennantColors: Hex[] = [
    0xf48fb1,
    0x7bdba6,
    0xffe073,
    0xe0584c,
    0xfff3d4,
    0x7aa4e8,
  ];

  const segs = pennantCount + 1;
  const pointAt = (t: number): THREE.Vector3 => {
    const p = new THREE.Vector3().lerpVectors(start, end, t);
    p.y -= 4 * sag * t * (1 - t);
    return p;
  };

  const ropeMat = makeLitMaterial({ color: 0x5c3c24 });
  const pennants: THREE.Mesh[] = [];

  const triGeo = new THREE.BufferGeometry();
  triGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.19, 0, 0, 0.19, 0, 0, 0, -0.44, 0], 3),
  );
  triGeo.setIndex([0, 1, 2]);
  triGeo.computeVertexNormals();

  const dir = new THREE.Vector3().subVectors(end, start);
  const ropeYaw = Math.atan2(dir.x, dir.z) + Math.PI / 2;

  for (let i = 0; i < segs; i++) {
    const p0 = pointAt(i / segs);
    const p1 = pointAt((i + 1) / segs);
    const len = p0.distanceTo(p1);
    const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
    const ropeSeg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, len), ropeMat);
    ropeSeg.position.copy(mid);
    ropeSeg.lookAt(p1);
    ropeSeg.castShadow = true;
    g.add(ropeSeg);

    if (i > 0) {
      const pMat = makeLitMaterial({
        color: pennantColors[(i - 1) % pennantColors.length],
        side: THREE.DoubleSide,
      });
      const pen = new THREE.Mesh(triGeo, pMat);
      pen.position.copy(p0);
      pen.rotation.y = ropeYaw;
      pen.castShadow = true;
      g.add(pen);
      pennants.push(pen);
    }
  }

  anims.push((t) => {
    for (let i = 0; i < pennants.length; i++) {
      pennants[i].rotation.x = 0.12 + Math.sin(t * 2.4 + phase + i * 0.55) * 0.18;
    }
  });

  return g;
}

/** Painterly low-poly pixel tree. */
function createPixelTree(scale = 1, warmAutumn = false): THREE.Group {
  const g = new THREE.Group();
  g.name = 'pixel_tree';
  const timber = getTimberTexture();
  const leaves = getLeafCanopyTexture();

  const trunk = createTexturedBox(0.52, 2.2, 0.52, timber, {
    unitsPerTile: 1,
    color: 0x7c5030,
  });
  trunk.position.y = 1.1;
  g.add(trunk);

  const tint = warmAutumn ? 0xe8b86a : 0xffffff;
  const c1 = createTexturedBox(2.4, 1.35, 2.4, leaves, { unitsPerTile: 1.4, color: tint });
  c1.position.y = 2.65;
  g.add(c1);

  const c2 = createTexturedBox(1.85, 1.15, 1.85, leaves, {
    unitsPerTile: 1.4,
    color: warmAutumn ? 0xf2c978 : 0xdff0c4,
  });
  c2.position.set(0.22, 3.55, -0.14);
  g.add(c2);

  const c3 = createTexturedBox(1.15, 0.78, 1.15, leaves, {
    unitsPerTile: 1.2,
    color: warmAutumn ? 0xffdc8a : 0xeaf8d2,
  });
  c3.position.set(-0.18, 4.2, 0.12);
  g.add(c3);

  g.scale.setScalar(scale);
  return g;
}

/** Warm golden-hour street lantern with dark iron post & glowing amber flame. */
function createLantern(anims: AnimFn[]): THREE.Group {
  const H = SKY_HAVEN_PALETTE;
  const g = new THREE.Group();
  g.name = 'lantern';

  const base = createBox(0.36, 0.24, 0.36, { color: H.lanternIron });
  base.position.y = 0.12;
  g.add(base);

  const post = createBox(0.16, 2.5, 0.16, { color: H.lanternIron, metalness: 0.78, roughness: 0.38, envMapIntensity: 1.15, aoBottom: 0.72 });
  post.position.y = 1.35;
  g.add(post);

  const arm = createBox(0.62, 0.12, 0.12, { color: H.lanternIron });
  arm.position.set(0.26, 2.52, 0);
  g.add(arm);

  const cap = createBox(0.46, 0.12, 0.46, { color: H.lanternIron });
  cap.position.set(0.52, 2.4, 0);
  g.add(cap);

  const flame = createEmissiveBox(0.32, 0.38, 0.32, H.lanternAmber);
  flame.position.set(0.52, 2.15, 0);
  g.add(flame);

  const core = createEmissiveBox(0.18, 0.22, 0.18, H.lanternGlow);
  core.position.set(0.52, 2.15, 0);
  g.add(core);

  const phase = anims.length * 1.3;
  anims.push((t) => {
    const s = 0.94 + Math.sin(t * 6.2 + phase) * 0.06;
    flame.scale.set(s, 1 / s, s);
  });

  return g;
}

/** Glowing flat portal ring for launch portal & return beacon. */
function createGlowRing(radius: number, color: Hex, thickness = 0.22, segments = 28): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.RingGeometry(radius - thickness, radius, segments);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'glow_ring';
  g.add(mesh);
  return g;
}

/** Tethered HD-2D Sky-Skiff bobbing gently beside the dock. */
function createSkySkiff(anims: AnimFn[]): THREE.Group {
  const H = SKY_HAVEN_PALETTE;
  const timber = getTimberTexture();
  const g = new THREE.Group();
  g.name = 'sky_skiff';

  const hull = createTexturedBox(2.2, 0.72, 4.2, timber, { unitsPerTile: 1.1 });
  hull.position.y = 0.45;
  g.add(hull);

  const bow = createTexturedBox(1.5, 0.62, 1.0, timber, { unitsPerTile: 1.1, color: 0xd49c66 });
  bow.position.set(0, 0.52, -2.45);
  g.add(bow);

  const stern = createTexturedBox(1.9, 0.45, 0.9, timber, { unitsPerTile: 1.1, color: 0x8f5b34 });
  stern.position.set(0, 0.95, 1.55);
  g.add(stern);

  for (const sx of [-1.05, 1.05]) {
    const rail = createBox(0.14, 0.34, 4.0, { color: H.timberDark });
    rail.position.set(sx, 0.95, 0);
    g.add(rail);
  }

  const keel = createEmissiveBox(0.7, 0.3, 2.4, H.portalGlow);
  keel.position.set(0, 0.02, 0);
  g.add(keel);

  const mast = createBox(0.18, 3.6, 0.18, { color: H.timberDark });
  mast.position.set(0, 2.2, -0.2);
  g.add(mast);

  const yard = createBox(2.6, 0.12, 0.12, { color: H.timberDark });
  yard.position.set(0, 3.5, -0.2);
  g.add(yard);

  const sail = createTexturedBox(2.3, 2.1, 0.08, getAwningBlueTexture(), {
    unitsPerTile: 1.0,
    doubleSide: true,
  });
  sail.position.set(0, 2.42, -0.32);
  sail.rotation.x = 0.08;
  g.add(sail);

  const lantern = createEmissiveBox(0.24, 0.28, 0.24, H.lanternAmber);
  lantern.position.set(0, 1.45, 2.05);
  g.add(lantern);

  anims.push((t) => {
    g.position.y = -0.75 + Math.sin(t * 1.6) * 0.16;
    g.rotation.z = Math.sin(t * 1.1) * 0.04;
    g.rotation.x = Math.cos(t * 0.9) * 0.025;
  });

  return g;
}

// ---------------------------------------------------------------------------
// Sky-Haven Hub Island (HD-2D Golden-Hour Town Square)
// ---------------------------------------------------------------------------

export function createSkyHavenIsland(radius: number): SkyHavenWorldHandle {
  const H = SKY_HAVEN_PALETTE;
  const group = new THREE.Group();
  group.name = 'sky_haven_island';
  const anims: AnimFn[] = [];
  const r = Math.max(10, radius);

  const terrain = new THREE.Group();
  terrain.name = 'terrain';

  const grassTop = createPlanarDisc(r, 20, 3.2, getHavenGrassTexture(), {
    y: 0,
    wobble: 0.045,
    seed: 1.2,
    castShadow: false,
    receiveShadow: true,
    name: 'haven_grass_deck',
  });
  terrain.add(grassTop);

  const plazaRadius = Math.min(r * 0.68, 12.2);
  const plaza = createPlanarDisc(plazaRadius, 16, 3.0, getCobblestonePlazaTexture(), {
    y: 0.015,
    wobble: 0.06,
    seed: 2.7,
    castShadow: false,
    receiveShadow: true,
    name: 'cobblestone_plaza',
  });
  terrain.add(plaza);

  const dockZPos = dockZ(SKIFF_DOCK_POSITION.z, r, 2.5);
  const pathLen = Math.max(3, Math.abs(dockZPos) - plazaRadius * 0.55);
  const dockPath = createTexturedBox(4.2, 0.03, pathLen, getCobblestonePlazaTexture(), {
    unitsPerTile: 3.0,
    shaded: false,
    castShadow: false,
    receiveShadow: true,
  });
  dockPath.name = 'dock_path';
  dockPath.position.set(0, 0.016, -(plazaRadius * 0.55 + pathLen / 2));
  terrain.add(dockPath);

  const cliffTex = getHavenCliffTexture();
  terrain.add(
    createRockTier(r, r * 0.96, 0, -1.35, 20, cliffTex, {
      wobble: 0.045,
      seed: 1.2,
      color: 0xffffff,
      name: 'cliff_rim',
    }),
  );
  terrain.add(
    createRockTier(r * 0.95, r * 0.68, -1.35, -4.4, 16, cliffTex, {
      wobble: 0.07,
      seed: 2.1,
      color: 0xd0dced,
      name: 'underside_mid',
    }),
  );
  terrain.add(
    createRockTier(r * 0.68, r * 0.24, -4.4, -Math.max(7.2, r * 0.52), 12, cliffTex, {
      wobble: 0.1,
      seed: 3.4,
      color: 0xaabbd4,
      name: 'underside_tip',
    }),
  );

  const shardAngles = [0.6, 2.1, 3.8, 5.2];
  for (let i = 0; i < shardAngles.length; i++) {
    const a = shardAngles[i];
    const sr = r * (0.78 + (i % 2) * 0.14);
    const shard = createRockTier(1.3, 0.25, -2.6 - (i % 2) * 1.1, -4.6 - (i % 2) * 1.3, 6, cliffTex, {
      wobble: 0.12,
      seed: i + 5,
      color: 0xc2d2e8,
      name: 'floating_shard',
    });
    shard.position.set(Math.cos(a) * sr, 0, Math.sin(a) * sr);
    terrain.add(shard);
  }

  group.add(terrain);

  // Skiff Dock at SKIFF_DOCK_POSITION (0, -13)
  const timber = getTimberTexture();
  const dock = new THREE.Group();
  dock.name = 'skiff_dock';
  dock.position.set(SKIFF_DOCK_POSITION.x, 0, dockZPos);

  const deck = createTexturedBox(4.4, 0.28, 5.2, timber, { unitsPerTile: 1.2 });
  deck.position.set(0, 0.14, -1.2);
  dock.add(deck);

  for (const [px, pz] of [[-2.0, -3.5], [2.0, -3.5], [-2.0, 1.1], [2.0, 1.1]] as const) {
    const post = createTexturedBox(0.32, 1.4, 0.32, timber, { unitsPerTile: 1, color: 0x8f5b38 });
    post.position.set(px, 0.35, pz);
    dock.add(post);
    const cap = createBox(0.42, 0.12, 0.42, { color: H.timberDeep });
    cap.position.set(px, 1.08, pz);
    dock.add(cap);
  }
  for (const sx of [-2.0, 2.0]) {
    const rail = createBox(0.08, 0.08, 4.6, { color: 0xe6cfa0 });
    rail.position.set(sx, 0.84, -1.2);
    dock.add(rail);
  }
  const signPost = createTexturedBox(0.16, 1.65, 0.16, timber, { unitsPerTile: 1 });
  signPost.position.set(-2.65, 0.82, 1.1);
  dock.add(signPost);
  const sign = createTexturedBox(1.15, 0.6, 0.12, timber, { unitsPerTile: 1, color: 0xf7deb0 });
  sign.position.set(-2.65, 1.48, 1.1);
  dock.add(sign);
  group.add(dock);

  const skiff = createSkySkiff(anims);
  skiff.position.set(3.8, -0.75, dockZPos - 1.7);
  skiff.rotation.y = -0.28;
  group.add(skiff);

  const tether = createBox(0.06, 0.06, 1.7, { color: 0xe6cfa0 });
  tether.position.set(2.7, 0.25, dockZPos - 1.4);
  tether.rotation.y = Math.PI / 2.6;
  group.add(tether);

  const portal = new THREE.Group();
  portal.name = 'launch_portal';
  portal.position.set(0, 0.04, dockZPos - 0.35);
  const ring = createGlowRing(2.35, H.portalGlow, 0.26, 32);
  ring.position.y = 0.03;
  portal.add(ring);
  const innerRing = createGlowRing(1.55, 0xc4f6ff, 0.12, 24);
  innerRing.position.y = 0.04;
  portal.add(innerRing);
  const pad = createTexturedBox(2.9, 0.08, 2.9, getSandstoneTexture(), {
    unitsPerTile: 1.2,
    color: 0xe4f5ff,
    castShadow: false,
    receiveShadow: true,
  });
  pad.position.y = 0.02;
  portal.add(pad);
  group.add(portal);
  anims.push((t) => {
    ring.rotation.y = t * 0.8;
    innerRing.rotation.y = -t * 1.2;
    const s = 1 + Math.sin(t * 2.5) * 0.04;
    ring.scale.set(s, 1, s);
  });

  // Half-Timbered Forge (east-southeast perimeter, facing plaza)
  const buildDist = Math.min(r - 4.2, 11.4);
  const forge = new THREE.Group();
  forge.name = 'forge';
  forge.position.set(buildDist * 0.86, 0, buildDist * 0.38);
  forge.rotation.y = -Math.PI * 0.62;

  const forgePlinth = createTexturedBox(5.6, 0.22, 4.4, getSandstoneTexture(), { unitsPerTile: 1.4 });
  forgePlinth.position.y = 0.11;
  forge.add(forgePlinth);

  const forgeBody = createTexturedBox(5.0, 3.1, 3.8, getHalfTimberWallTexture(), {
    aoTop: 0.74,
    aoBottom: 0.78,
    unitsPerTile: 2.5,
  });
  forgeBody.position.set(0, 1.75, -0.15);
  forge.add(forgeBody);

  const forgeRoof = createGableRoof(5.0, 3.8, 2.25, 0.55, getRoofShinglesTexture(), H.timberDark);
  forgeRoof.position.set(0, 3.28, -0.15);
  forge.add(forgeRoof);

  const forgeWinFront = createLitWindow(0.95, 1.15);
  forgeWinFront.position.set(-1.15, 2.05, 1.78);
  forge.add(forgeWinFront);
  const forgeWinSide = createLitWindow(0.85, 1.05);
  forgeWinSide.position.set(-2.53, 2.05, -0.15);
  forgeWinSide.rotation.y = -Math.PI / 2;
  forge.add(forgeWinSide);

  const forgeBalcony = createBalcony(2.4, 1.1, 1.4);
  forgeBalcony.position.set(-1.15, 0.22, 2.25);
  forge.add(forgeBalcony);

  const chimney = createTexturedBox(0.95, 3.0, 0.95, getForgeBrickTexture(), { unitsPerTile: 1 });
  chimney.position.set(1.55, 4.5, -1.2);
  forge.add(chimney);
  const chimneyCap = createBox(1.15, 0.2, 1.15, { color: H.forgeBrickDark });
  chimneyCap.position.set(1.55, 6.05, -1.2);
  forge.add(chimneyCap);

  const smoke: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const puff = createEmissiveBox(0.5 + i * 0.14, 0.38, 0.5 + i * 0.14, 0xf2ebe0, { opacity: 0.65 });
    puff.position.set(1.55, 6.4 + i * 0.6, -1.2);
    forge.add(puff);
    smoke.push(puff);
  }
  anims.push((t) => {
    smoke.forEach((p, i) => {
      const k = (t * 0.38 + i / 3) % 1;
      p.position.y = 6.2 + k * 2.1;
      p.position.x = 1.55 + Math.sin(t + i) * 0.16 + k * 0.45;
    });
  });

  const hearth = createTexturedBox(1.5, 1.1, 1.0, getForgeBrickTexture(), { unitsPerTile: 1 });
  hearth.position.set(1.35, 0.72, 2.05);
  forge.add(hearth);
  const embers = createEmissiveBox(1.05, 0.24, 0.65, H.forgeEmber);
  embers.position.set(1.35, 1.32, 2.1);
  forge.add(embers);
  anims.push((t) => {
    const f = 0.86 + Math.sin(t * 9) * 0.1 + Math.sin(t * 13.7) * 0.04;
    embers.scale.set(1, f, 1);
  });

  const anvilStump = createBox(0.62, 0.52, 0.52, { color: H.timberDark });
  anvilStump.position.set(1.35, 0.44, 3.2);
  forge.add(anvilStump);
  const anvil = createTexturedBox(1.12, 0.34, 0.46, getForgeMetalTexture(), { unitsPerTile: 0.7, color: 0xd0d8e4, aoBottom: 0.74 });
  anvil.position.set(1.35, 0.86, 3.2);
  forge.add(anvil);
  const horn = createTexturedBox(0.38, 0.2, 0.28, getForgeMetalTexture(), { unitsPerTile: 0.6, color: 0xe6ecf5 });
  horn.position.set(0.65, 0.84, 3.2);
  forge.add(horn);

  group.add(forge);

  // Half-Timbered Alchemy Spire (west-southwest perimeter, facing plaza)
  const spire = new THREE.Group();
  spire.name = 'alchemy_spire';
  spire.position.set(-buildDist * 0.85, 0, buildDist * 0.34);
  spire.rotation.y = Math.PI * 0.42;

  const spireBase = createTexturedBox(3.8, 0.36, 3.8, getSandstoneTexture(), { unitsPerTile: 1.4 });
  spireBase.position.y = 0.18;
  spire.add(spireBase);

  const spireLower = createTexturedBox(3.2, 3.0, 3.2, getHalfTimberWallTexture(), {
    unitsPerTile: 2.2,
    aoTop: 0.72,
    aoBottom: 0.76,
  });
  spireLower.position.y = 1.86;
  spire.add(spireLower);

  const spireUpper = createTexturedBox(3.6, 2.4, 3.6, getHalfTimberWallTexture(), {
    unitsPerTile: 2.2,
    aoTop: 0.74,
    aoBottom: 0.80,
  });
  spireUpper.position.y = 4.56;
  spire.add(spireUpper);

  const belt = createBox(3.78, 0.22, 3.78, { color: H.timberDark });
  belt.position.y = 3.36;
  spire.add(belt);

  const spireDoor = createTexturedBox(1.0, 1.85, 0.14, timber, {
    unitsPerTile: 1,
    color: 0x7c4b2b,
  });
  spireDoor.position.set(0, 1.28, 1.62);
  spire.add(spireDoor);

  for (const [wx, wz, ry] of [
    [0, 1.82, 0],
    [1.82, 0, Math.PI / 2],
    [-1.82, 0, -Math.PI / 2],
  ] as const) {
    const win = createLitWindow(0.88, 1.08);
    win.position.set(wx, 4.65, wz);
    win.rotation.y = ry;
    spire.add(win);
  }

  const spireBalcony = createBalcony(2.8, 1.05, 3.15);
  spireBalcony.position.set(0, 0.2, 2.1);
  spire.add(spireBalcony);

  const spireRoofGeo = new THREE.ConeGeometry(2.95, 3.6, 4);
  spireRoofGeo.rotateY(Math.PI / 4);
  const spireRoofMesh = new THREE.Mesh(
    spireRoofGeo,
    makeLitMaterial({ map: getRoofShinglesTexture(), roughness: 0.54, metalness: 0.16, envMapIntensity: 0.95 }),
  );
  spireRoofMesh.name = 'spire_roof';
  spireRoofMesh.position.y = 7.52;
  spireRoofMesh.castShadow = true;
  spireRoofMesh.receiveShadow = true;
  spire.add(spireRoofMesh);

  const orb = createEmissiveBox(0.68, 0.68, 0.68, H.alchemyTurquoise);
  orb.position.y = 9.75;
  orb.rotation.set(Math.PI / 4, Math.PI / 4, 0);
  spire.add(orb);
  const orbHalo = createEmissiveBox(1.02, 1.02, 1.02, 0xa2f8ee, { opacity: 0.26 });
  orbHalo.position.y = 9.75;
  spire.add(orbHalo);
  anims.push((t) => {
    orb.position.y = 9.75 + Math.sin(t * 1.8) * 0.14;
    orb.rotation.y = Math.PI / 4 + t * 0.9;
    orbHalo.position.y = orb.position.y;
    orbHalo.rotation.y = -t * 0.6;
  });

  const shelf = createTexturedBox(1.65, 0.1, 0.42, timber, { unitsPerTile: 1 });
  shelf.position.set(2.1, 1.05, 1.15);
  spire.add(shelf);
  const potionColors: Hex[] = [0xff6fa8, 0x7dffb0, 0xffd85a, 0x8fb8ff];
  potionColors.forEach((c, i) => {
    const pot = createEmissiveBox(0.22, 0.32, 0.22, c);
    pot.position.set(1.55 + i * 0.36, 1.26, 1.15);
    spire.add(pot);
  });
  group.add(spire);

  // Striped Canvas Market Stalls (4 stalls around plaza perimeter, center stays wide open!)
  const stallR = Math.min(r * 0.56, 9.6);
  const stallSpecs: { x: number; z: number; ry: number; style: 'red' | 'blue'; mill: boolean; phase: number }[] = [
    { x: -stallR * 0.78, z: -stallR * 0.56, ry: 0.68, style: 'blue', mill: true, phase: 0.2 },
    { x: stallR * 0.78, z: -stallR * 0.56, ry: -0.68, style: 'red', mill: false, phase: 1.4 },
    { x: -stallR * 0.46, z: stallR * 0.88, ry: 2.65, style: 'red', mill: true, phase: 2.7 },
    { x: stallR * 0.46, z: stallR * 0.88, ry: -2.65, style: 'blue', mill: true, phase: 4.1 },
  ];
  for (const s of stallSpecs) {
    const stall = createMarketStall(s.style, anims, { withWindmill: s.mill, windmillPhase: s.phase });
    stall.position.set(s.x, 0, s.z);
    stall.rotation.y = s.ry;
    group.add(stall);
  }

  // Overhead Festival Bunting strung high across the plaza (y = 4.7..5.6, clear of players)
  const polePositions: [number, number][] = [
    [-stallR * 0.92, -stallR * 0.78],
    [stallR * 0.92, -stallR * 0.78],
  ];
  for (const [px, pz] of polePositions) {
    const pole = createBox(0.18, 5.4, 0.18, { color: H.timberDark });
    pole.name = 'bunting_pole';
    pole.position.set(px, 2.7, pz);
    group.add(pole);
  }

  const buntingSpans: [THREE.Vector3, THREE.Vector3, number, number][] = [
    [
      new THREE.Vector3(-stallR * 0.92, 5.1, -stallR * 0.78),
      new THREE.Vector3(stallR * 0.92, 5.1, -stallR * 0.78),
      0.85,
      13,
    ],
    [
      new THREE.Vector3(-buildDist * 0.74, 5.5, buildDist * 0.25),
      new THREE.Vector3(stallR * 0.92, 5.05, -stallR * 0.78),
      0.95,
      14,
    ],
    [
      new THREE.Vector3(buildDist * 0.74, 5.2, buildDist * 0.3),
      new THREE.Vector3(-stallR * 0.92, 5.05, -stallR * 0.78),
      0.95,
      14,
    ],
  ];
  buntingSpans.forEach(([a, b, sag, count], idx) => {
    group.add(createFestivalBunting(a, b, sag, count, anims, idx * 1.1));
  });

  // Painterly Pixel Trees & Golden-Hour Street Lanterns around the lush outer grass rim
  const treeSpots: [number, number, number, boolean][] = [
    [-0.78, 0.56, 1.05, false],
    [0.78, 0.58, 1.1, true],
    [-0.86, -0.32, 0.95, false],
    [0.86, -0.3, 1.0, false],
    [-0.38, 0.84, 0.95, true],
    [0.38, 0.84, 1.0, false],
  ];
  for (const [tx, tz, sc, autumn] of treeSpots) {
    const tree = createPixelTree(sc, autumn);
    tree.position.set(tx * r, 0, tz * r);
    tree.rotation.y = tx * 3.1 + tz * 2.2;
    group.add(tree);
  }

  const lanternSpots: [number, number, number][] = [
    [-3.1, dockZPos + 2.4, 0],
    [3.1, dockZPos + 2.4, Math.PI],
    [-5.8, -0.8, 0.5],
    [5.8, -0.8, Math.PI - 0.5],
    [-4.2, 6.2, -0.8],
    [4.2, 6.2, Math.PI + 0.8],
  ];
  for (const [lx, lz, ry] of lanternSpots) {
    if (Math.hypot(lx, lz) < r - 1.2) {
      const l = createLantern(anims);
      l.position.set(lx, 0, lz);
      l.rotation.y = ry;
      group.add(l);
    }
  }

  upgradeSkyHavenForeground(group, r, anims);

  // Milestone 2: Lv 1-3 visual upgrade tiers (default Lv 1)
  const rig = createStationUpgradeRig(
    {
      forge: buildForgeUpgrades(forge, anims),
      skiff_dock: buildSkiffDockUpgrades(dock, skiff, portal, anims),
      alchemy_spire: buildAlchemyUpgrades(spire, anims),
    },
    group,
  );

  const animate = (timeSec: number): void => {
    for (const fn of anims) fn(timeSec);
  };
  return {
    group,
    animate,
    setStationLevel: rig.setStationLevel,
    applyHubLevels: rig.applyHubLevels,
    getStationLevel: rig.getStationLevel,
  };
}

// ---------------------------------------------------------------------------
// Sunbloom Mesa Island (HD-2D Golden Ruins & Amber Crystals)
// ---------------------------------------------------------------------------

function createRuinPillar(height: number, broken: boolean): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ruin_pillar';
  const stone = getRuinStoneTexture();
  const grass = getSunbloomMesaTexture();

  const plinth = createTexturedBox(1.5, 0.38, 1.5, stone, { unitsPerTile: 1.4 });
  plinth.position.y = 0.19;
  g.add(plinth);

  const subBase = createTexturedBox(1.22, 0.24, 1.22, stone, { unitsPerTile: 1.2 });
  subBase.position.y = 0.5;
  g.add(subBase);

  const shaftH = Math.max(1.2, height - 0.7);
  const shaftGeo = new THREE.CylinderGeometry(0.46, 0.5, shaftH, 8);
  const shaft = new THREE.Mesh(shaftGeo, makeLitMaterial({ map: stone, flatShading: true }));
  shaft.position.y = 0.62 + shaftH / 2;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);

  if (!broken) {
    const cap = createTexturedBox(1.42, 0.34, 1.42, stone, { unitsPerTile: 1.3 });
    cap.position.y = 0.62 + shaftH + 0.17;
    g.add(cap);
    const mossCap = createTexturedBox(1.18, 0.12, 1.18, grass, { unitsPerTile: 1.2 });
    mossCap.position.y = 0.62 + shaftH + 0.38;
    g.add(mossCap);
  } else {
    const fallenGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.25, 8);
    fallenGeo.rotateZ(Math.PI / 2);
    const fallen = new THREE.Mesh(fallenGeo, makeLitMaterial({ map: stone, flatShading: true }));
    fallen.position.set(1.25, 0.44, 0.35);
    fallen.rotation.y = 0.55;
    fallen.castShadow = true;
    fallen.receiveShadow = true;
    g.add(fallen);
  }

  return g;
}

function createSunstoneOutcrop(size: number, anims: AnimFn[]): THREE.Group {
  const g = new THREE.Group();
  g.name = 'sunstone_outcrop';
  const crystalTex = getAmberCrystalTexture();
  const stoneTex = getRuinStoneTexture();

  const rock = createTexturedBox(1.35 * size, 0.38 * size, 1.25 * size, stoneTex, {
    unitsPerTile: 1.4,
    color: 0xd4b278,
  });
  rock.position.y = 0.19 * size;
  g.add(rock);

  const crystalMat = makeLitMaterial({
    map: crystalTex,
    emissive: 0xffa824,
    emissiveIntensity: 0.48,
    flatShading: true,
  });

  const prisms: [number, number, number, number, number, number][] = [
    [0, 0, 0.32 * size, 1.85 * size, 0.06, -0.05],
    [-0.38 * size, 0.22 * size, 0.22 * size, 1.25 * size, 0.24, 0.3],
    [0.36 * size, -0.18 * size, 0.2 * size, 1.05 * size, -0.22, -0.28],
  ];

  const mainCrystal = new THREE.Group();
  for (const [cx, cz, cr, ch, rx, rz] of prisms) {
    const geo = new THREE.ConeGeometry(cr, ch, 5);
    const shard = new THREE.Mesh(geo, crystalMat);
    shard.position.set(cx, 0.22 * size + ch / 2, cz);
    shard.rotation.set(rx, cx * 2, rz);
    shard.castShadow = true;
    shard.receiveShadow = true;
    mainCrystal.add(shard);
  }
  g.add(mainCrystal);

  const phase = anims.length * 1.1;
  anims.push((t) => {
    crystalMat.emissiveIntensity = 0.42 + Math.sin(t * 2.2 + phase) * 0.14;
  });

  return g;
}

function createGrassTuft(color: Hex): THREE.Group {
  const g = new THREE.Group();
  g.name = 'grass_tuft';
  const blades: [number, number, number, number][] = [
    [0, 0, 0.38, 0],
    [-0.14, 0.08, 0.28, 0.3],
    [0.14, -0.08, 0.32, -0.28],
  ];
  for (const [bx, bz, bh, tilt] of blades) {
    const b = createBox(0.11, bh, 0.11, { color, castShadow: true, receiveShadow: true });
    b.position.set(bx, bh / 2, bz);
    b.rotation.z = tilt;
    g.add(b);
  }
  return g;
}

export function createSunbloomIsland(radius: number): WorldModelHandle {
  const S = SUNBLOOM_PALETTE;
  const group = new THREE.Group();
  group.name = 'sunbloom_island';
  const anims: AnimFn[] = [];
  const r = Math.max(12, radius);

  const terrain = new THREE.Group();
  terrain.name = 'terrain';

  const mesaTop = createPlanarDisc(r, 22, 3.2, getSunbloomMesaTexture(), {
    y: 0,
    wobble: 0.055,
    seed: 4.1,
    castShadow: false,
    receiveShadow: true,
    name: 'sunbloom_mesa_deck',
  });
  terrain.add(mesaTop);

  const clearing = createPlanarDisc(r * 0.5, 16, 3.2, getSunbloomEarthTexture(), {
    y: 0.015,
    wobble: 0.08,
    seed: 5.3,
    castShadow: false,
    receiveShadow: true,
    name: 'sunbloom_clearing',
  });
  terrain.add(clearing);

  const cliffTex = getSunbloomCliffTexture();
  terrain.add(
    createRockTier(r, r * 0.95, 0, -1.5, 22, cliffTex, {
      wobble: 0.055,
      seed: 4.1,
      color: 0xffffff,
      name: 'mesa_cliff_rim',
    }),
  );
  terrain.add(
    createRockTier(r * 0.94, r * 0.66, -1.5, -5.0, 16, cliffTex, {
      wobble: 0.08,
      seed: 5.2,
      color: 0xe6d0a8,
      name: 'mesa_underside_mid',
    }),
  );
  terrain.add(
    createRockTier(r * 0.66, r * 0.22, -5.0, -Math.max(8.5, r * 0.5), 12, cliffTex, {
      wobble: 0.11,
      seed: 6.7,
      color: 0xc2a270,
      name: 'mesa_underside_tip',
    }),
  );
  group.add(terrain);

  // Return Beacon Dock at RETURN_BEACON_POSITION (0, -18)
  const beaconZ = dockZ(RETURN_BEACON_POSITION.z, r, 3.0);
  const beaconDock = new THREE.Group();
  beaconDock.name = 'return_beacon_dock';
  beaconDock.position.set(RETURN_BEACON_POSITION.x, 0, beaconZ);

  const ruinTex = getRuinStoneTexture();
  const baseStep = createTexturedBox(5.2, 0.26, 5.2, ruinTex, { unitsPerTile: 1.6 });
  baseStep.position.y = 0.13;
  beaconDock.add(baseStep);

  const topStep = createTexturedBox(3.6, 0.24, 3.6, ruinTex, {
    unitsPerTile: 1.4,
    color: 0xfff0c8,
  });
  topStep.position.y = 0.36;
  beaconDock.add(topStep);

  for (const [cx, cz] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]] as const) {
    const ob = createTexturedBox(0.5, 2.2, 0.5, ruinTex, { unitsPerTile: 1.2 });
    ob.position.set(cx, 1.25, cz);
    beaconDock.add(ob);
    const tip = createEmissiveBox(0.32, 0.36, 0.32, S.beaconTeal);
    tip.position.set(cx, 2.55, cz);
    beaconDock.add(tip);
  }

  const bRing = createGlowRing(2.15, S.beaconTeal, 0.24, 32);
  bRing.position.y = 0.5;
  beaconDock.add(bRing);

  const bCrystal = createEmissiveBox(0.68, 1.45, 0.68, S.beaconTeal);
  bCrystal.name = 'beacon_crystal';
  bCrystal.position.y = 2.15;
  bCrystal.rotation.y = Math.PI / 4;
  beaconDock.add(bCrystal);

  const bHalo = createEmissiveBox(1.05, 1.75, 1.05, 0xc8fff4, { opacity: 0.24 });
  bHalo.position.y = 2.15;
  beaconDock.add(bHalo);

  anims.push((t) => {
    bCrystal.position.y = 2.15 + Math.sin(t * 2.1) * 0.16;
    bCrystal.rotation.y = Math.PI / 4 + t * 0.9;
    bHalo.position.y = bCrystal.position.y;
    bHalo.rotation.y = -t * 0.6;
    bRing.rotation.y = t * 0.7;
  });
  group.add(beaconDock);

  // Weathered sandstone ruin pillars around the arena perimeter
  const pillarSpecs: [number, number, number, boolean][] = [
    [-0.64, -0.34, 4.4, false],
    [0.64, -0.34, 3.3, true],
    [-0.72, 0.32, 3.1, true],
    [0.72, 0.32, 4.6, false],
    [-0.36, 0.72, 4.1, false],
    [0.36, 0.72, 3.0, true],
    [-0.28, -0.68, 3.6, false],
    [0.28, -0.68, 3.5, true],
  ];
  for (const [px, pz, h, broken] of pillarSpecs) {
    const p = createRuinPillar(h, broken);
    p.position.set(px * r, 0, pz * r);
    p.rotation.y = Math.atan2(-px, -pz);
    group.add(p);
  }

  // Glowing golden-amber crystal outcrops
  const crystalSpots: [number, number, number][] = [
    [-0.56, 0.02, 1.15],
    [0.58, 0.06, 1.05],
    [-0.52, 0.56, 0.95],
    [0.52, 0.58, 1.1],
    [0.0, 0.76, 1.2],
    [-0.5, -0.55, 0.9],
    [0.5, -0.55, 0.95],
  ];
  for (const [cx, cz, sc] of crystalSpots) {
    const c = createSunstoneOutcrop(sc, anims);
    c.position.set(cx * r, 0, cz * r);
    c.rotation.y = cx * 5 + cz * 3;
    group.add(c);
  }

  // Dappled wildflower & grass tufts
  const tuftColors: Hex[] = [S.mesaLight, S.mesa, S.goldLight, S.mossLight];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + 0.17;
    const tr = r * (0.56 + (i % 3) * 0.12);
    const tx = Math.cos(a) * tr;
    const tz = Math.sin(a) * tr;
    if (Math.hypot(tx, tz - beaconZ) < 4.5) continue;
    const tuft = createGrassTuft(tuftColors[i % tuftColors.length]);
    tuft.position.set(tx, 0, tz);
    group.add(tuft);
  }

  upgradeSunbloomForeground(group, r, anims);

  // Milestone 2: Sunstone Boss Altar focal setpiece at (0, -12)
  const altar = createSunbloomBossAltar();
  altar.group.position.set(BOSS_ALTAR_POSITION.x, 0, BOSS_ALTAR_POSITION.z);
  group.add(altar.group);
  anims.push(altar.animate);

  const animate = (timeSec: number): void => {
    for (const fn of anims) fn(timeSec);
  };
  return { group, animate };
}

// ---------------------------------------------------------------------------
// Drifting Golden-Hour 3D Pixel Clouds
// ---------------------------------------------------------------------------

export function createSkyClouds(tide: 'haven' | 'sunbloom'): WorldModelHandle {
  const group = new THREE.Group();
  group.name = 'sky_clouds_' + tide;
  const cloudTex = getCloudTexture();
  const baseTint: Hex = tide === 'haven' ? 0xffe9cf : 0xffdf9e;
  const shadeTint: Hex = tide === 'haven' ? 0xd9c2d8 : 0xe8be7d;

  interface CloudEntry {
    mesh: THREE.Group;
    baseX: number;
    baseY: number;
    speed: number;
    span: number;
    phase: number;
  }
  const clouds: CloudEntry[] = [];

  const specs: [number, number, number, number, number][] = [
    [-26, -7.2, -18, 1.35, 0.55],
    [22, -8.5, -14, 1.25, 0.42],
    [-16, -6.4, 20, 1.15, 0.62],
    [28, -9.2, 16, 1.45, 0.36],
    [0, -10.5, -30, 1.6, 0.3],
    [-32, -8.0, 4, 1.3, 0.48],
    [14, -7.0, 28, 1.2, 0.52],
    [-8, -9.8, -6, 1.1, 0.4],
  ];

  specs.forEach(([x, y, z, scale, speed], idx) => {
    const c = new THREE.Group();
    c.name = 'cloud';
    c.position.set(x, y, z);

    const main = createTexturedBox(5.6, 1.35, 3.2, cloudTex, {
      unitsPerTile: 3,
      color: baseTint,
      castShadow: false,
      receiveShadow: true,
    });
    c.add(main);

    const topPuff = createTexturedBox(3.4, 1.1, 2.3, cloudTex, {
      unitsPerTile: 3,
      color: 0xfff6e6,
      castShadow: false,
      receiveShadow: true,
    });
    topPuff.position.set(-0.4, 0.95, 0.1);
    c.add(topPuff);

    const sidePuff = createTexturedBox(2.6, 0.9, 2.1, cloudTex, {
      unitsPerTile: 3,
      color: shadeTint,
      castShadow: false,
      receiveShadow: true,
    });
    sidePuff.position.set(2.1, -0.15, -0.2);
    c.add(sidePuff);

    c.scale.setScalar(scale);
    group.add(c);
    clouds.push({ mesh: c, baseX: x, baseY: y, speed, span: 48, phase: idx * 0.9 });
  });

  const vistaAnims: ((timeSec: number) => void)[] = [];
  group.add(buildMidgroundVista(tide, vistaAnims));

  const animate = (timeSec: number): void => {
    for (const c of clouds) {
      const wrapped = (((c.baseX + timeSec * c.speed + c.span) % (c.span * 2)) + c.span * 2) % (c.span * 2) - c.span;
      c.mesh.position.x = wrapped;
      c.mesh.position.y = c.baseY + Math.sin(timeSec * 0.6 + c.phase) * 0.25;
    }
    for (const fn of vistaAnims) fn(timeSec);
  };

  return { group, animate };
}
