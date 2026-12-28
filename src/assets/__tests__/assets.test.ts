import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  HERO_CLASS_IDS,
  ENEMY_KINDS,
  DEPLOYABLE_KINDS,
  PIXEL_TEXTURE_NAMES,
  createHeroModel,
  createEnemyModel,
  createRelicDropModel,
  createDeployableModel,
  createSkyHavenIsland,
  createSunbloomIsland,
  createSkyClouds,
  createPixelTexture,
  getPixelTexture,
  getPixelNormalMap,
  getPixelRoughnessMap,
  getPixelMaterialProfile,
  getWaterShimmerTexture,
  getLightingPreset,
  countTriangles,
  countDrawCalls,
  createContactShadow,
  HERO_ANIM_SPRITES,
  HERO_ANIM_FRAME_COUNT,
  HERO_ANIM_FPS,
  heroAnimFrameIndex,
  applyHeroAnimStrip,
  SKIFF_DOCK_POSITION,
  RETURN_BEACON_POSITION,
} from '../index';

function geometries(root: THREE.Object3D): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if ((m as unknown as { isMesh?: boolean }).isMesh && m.geometry) out.push(m.geometry);
  });
  return out;
}

function expectValidGeometry(root: THREE.Object3D): void {
  const geos = geometries(root);
  expect(geos.length).toBeGreaterThan(0);
  let verts = 0;
  for (const g of geos) {
    const pos = g.getAttribute('position');
    expect(pos).toBeDefined();
    expect(pos.count).toBeGreaterThan(0);
    for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i])).toBe(true);
    verts += pos.count;
  }
  expect(verts).toBeGreaterThan(0);
}

function expectPixelTextures(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!(m as unknown as { isMesh?: boolean }).isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const map = (mat as THREE.MeshLambertMaterial).map;
      if (!map) continue;
      n++;
      expect(map.magFilter).toBe(THREE.NearestFilter);
      expect(map.minFilter).toBe(THREE.NearestFilter);
      expect(map.generateMipmaps).toBe(false);
    }
  });
  return n;
}

function countLitShadowMeshes(root: THREE.Object3D): { lit: number; casters: number; receivers: number } {
  let lit = 0;
  let casters = 0;
  let receivers = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!(m as unknown as { isMesh?: boolean }).isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (mats.some((mat) => (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial || (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial)) {
      lit++;
    }
    if (m.castShadow) casters++;
    if (m.receiveShadow) receivers++;
  });
  return { lit, casters, receivers };
}

function worldPos(root: THREE.Object3D, name: string): THREE.Vector3 {
  const o = root.getObjectByName(name);
  expect(o, `expected landmark "${name}"`).toBeDefined();
  root.updateMatrixWorld(true);
  return o!.getWorldPosition(new THREE.Vector3());
}

describe('hero models', () => {
  for (const id of HERO_CLASS_IDS) {
    it(`${id} builds, animates, flashes, casts shadows, and fits the mobile budget`, () => {
      const hero = createHeroModel(id);
      expect(hero.group).toBeInstanceOf(THREE.Group);
      expectValidGeometry(hero.group);
      expectPixelTextures(hero.group);

      const stats = countLitShadowMeshes(hero.group);
      expect(stats.lit).toBeGreaterThan(0);
      expect(stats.casters).toBeGreaterThan(0);
      expect(stats.casters).toBeGreaterThan(0); // HD-2D billboards disable self-shadow receiving

      const box = new THREE.Box3().setFromObject(hero.group);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.05);
      expect(box.min.y).toBeLessThan(0.1);
      expect(box.max.y).toBeGreaterThan(1.4);

      for (const [moving, attacking] of [[false, false], [true, false], [true, true], [false, true]] as const) {
        for (let t = 0; t < 2; t += 1 / 30) expect(() => hero.animate(t, moving, attacking)).not.toThrow();
      }
      expect(() => hero.flashHit()).not.toThrow();
      expect(() => hero.animate(2.05, false, false)).not.toThrow();
      expect(() => hero.animate(3, true, false)).not.toThrow();

      const tris = countTriangles(hero.group);
      expect(tris).toBeGreaterThan(4); // all heroes are HD-2D sprite rigs now
      expect(tris).toBeLessThan(1500);
      expect(countDrawCalls(hero.group)).toBeLessThanOrEqual(16);
    });
  }

  it('sky_knight uses crisp NearestFilter HD-2D sprite textures + emissive rune overlay + shadow depth material', () => {
    const hero = createHeroModel('sky_knight');
    expect(hero.group.userData.renderStyle).toBe('hd2d_sprite');
    expect(expectPixelTextures(hero.group)).toBeGreaterThanOrEqual(2);
    const sprite = hero.group.getObjectByName('sky_knight_sprite') as THREE.Mesh;
    expect(sprite).toBeDefined();
    expect(sprite.castShadow).toBe(true);
    expect(sprite.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    const emissive = hero.group.getObjectByName('sky_knight_runes_emissive') as THREE.Mesh;
    expect(emissive).toBeDefined();
    // Verify frame switching across idle, walk, and attack
    const mat = sprite.material as THREE.MeshLambertMaterial;
    const idleMap = mat.map;
    hero.animate(0.1, true, false);
    expect(mat.map).not.toBe(idleMap);
    hero.animate(0.25, false, true);
    expect(mat.map).not.toBe(idleMap);
  });

  it('flashHit brightens lit materials via emissive & color and recovers during animate', () => {
    const hero = createHeroModel('sky_knight');
    const litMats: THREE.MeshLambertMaterial[] = [];
    hero.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (o.name !== 'contact_shadow' && (m as unknown as { isMesh?: boolean }).isMesh) {
        const mat = m.material as THREE.MeshLambertMaterial;
        if (mat.isMeshLambertMaterial && !litMats.includes(mat)) litMats.push(mat);
      }
    });
    expect(litMats.length).toBeGreaterThan(0);
    hero.animate(0, false, false);
    hero.flashHit();
    expect(litMats.some((m) => m.emissive.r > 0.5 && m.color.r > 1.01)).toBe(true);
    hero.animate(0.2, false, false);
    for (const m of litMats) {
      expect(m.emissive.r).toBeCloseTo(0, 5);
      expect(m.color.r).toBeCloseTo(1, 5);
    }
  });
});

describe('enemy, relic and deployable models', () => {
  for (const kind of ENEMY_KINDS) {
    it(`enemy ${kind}`, () => {
      const e = createEnemyModel(kind);
      expectValidGeometry(e.group);
      expectPixelTextures(e.group);
      const stats = countLitShadowMeshes(e.group);
      expect(stats.lit).toBeGreaterThan(0);
      expect(stats.casters).toBeGreaterThan(0);
      const box = new THREE.Box3().setFromObject(e.group);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.05);
      for (const state of ['idle', 'walk', 'telegraph', 'attack'] as const) {
        for (let t = 0; t < 1.5; t += 1 / 30) expect(() => e.animate(t, state, t / 1.5)).not.toThrow();
      }
      expect(() => e.animate(2)).not.toThrow();
      expect(() => e.flashHit()).not.toThrow();
      expect(() => e.animate(2.1, 'idle')).not.toThrow();
      const tris = countTriangles(e.group);
      expect(tris).toBeGreaterThan(4); // HD-2D sprite rig
      expect(tris).toBeLessThan(2000);
    });
  }

  it('relic drop', () => {
    const relic = createRelicDropModel();
    expectValidGeometry(relic.group);
    for (let t = 0; t < 3; t += 0.1) expect(() => relic.animate(t)).not.toThrow();
    expect(countTriangles(relic.group)).toBeLessThan(800);
  });

  for (const kind of DEPLOYABLE_KINDS) {
    it(`deployable ${kind}`, () => {
      const d = createDeployableModel(kind);
      expectValidGeometry(d.group);
      expectPixelTextures(d.group);
      for (let t = 0; t < 3; t += 0.1) expect(() => d.animate(t)).not.toThrow();
      expect(countTriangles(d.group)).toBeLessThan(1200);
    });
  }
});

describe('world models (HD-2D Golden-Hour)', () => {
  it('Sky-Haven island has Skiff Dock at (0, -13), half-timbered buildings, market stalls, bunting & windmills', () => {
    const haven = createSkyHavenIsland(16);
    expectValidGeometry(haven.group);
    expect(expectPixelTextures(haven.group)).toBeGreaterThan(10);

    const stats = countLitShadowMeshes(haven.group);
    expect(stats.lit).toBeGreaterThan(20);
    expect(stats.casters).toBeGreaterThan(20);
    expect(stats.receivers).toBeGreaterThan(20);

    const dock = worldPos(haven.group, 'skiff_dock');
    expect(dock.x).toBeCloseTo(SKIFF_DOCK_POSITION.x, 5);
    expect(dock.z).toBeCloseTo(-13, 5);
    expect(haven.group.getObjectByName('sky_skiff')).toBeDefined();
    expect(haven.group.getObjectByName('launch_portal')).toBeDefined();
    expect(haven.group.getObjectByName('forge')).toBeDefined();
    expect(haven.group.getObjectByName('alchemy_spire')).toBeDefined();

    // Verify new HD-2D Sky-Haven props
    let stalls = 0;
    let bunting = 0;
    let windmills = 0;
    let windows = 0;
    haven.group.traverse((o) => {
      if (o.name === 'market_stall') stalls++;
      if (o.name === 'festival_bunting') bunting++;
      if (o.name === 'windmill_blades') windmills++;
      if (o.name === 'mullioned_window') windows++;
    });
    expect(stalls).toBeGreaterThanOrEqual(3);
    expect(bunting).toBeGreaterThanOrEqual(2);
    expect(windmills).toBeGreaterThanOrEqual(2);
    expect(windows).toBeGreaterThanOrEqual(4);

    const box = new THREE.Box3().setFromObject(haven.group);
    expect(box.max.y).toBeGreaterThan(0);
    expect(box.min.y).toBeLessThan(-2);

    // Animate windmills & bunting
    const blade = haven.group.getObjectByName('windmill_blades')!;
    haven.animate(0);
    const rot0 = blade.rotation.z;
    for (let t = 0.1; t < 3; t += 0.1) expect(() => haven.animate(t)).not.toThrow();
    expect(blade.rotation.z).not.toBeCloseTo(rot0, 3);

    // Lean low-poly mobile triangle budget (far leaner than dense voxel terrain!)
    expect(countTriangles(haven.group)).toBeLessThan(12000);
  });

  it('Sky-Haven at its design radius 18 keeps the dock at (0, -13)', () => {
    const haven = createSkyHavenIsland(18);
    expect(worldPos(haven.group, 'skiff_dock').z).toBeCloseTo(-13, 5);
  });

  it('Sunbloom island with Return Beacon Dock at (0, -18), lit ruins & amber crystals', () => {
    const sun = createSunbloomIsland(22);
    expectValidGeometry(sun.group);
    expect(expectPixelTextures(sun.group)).toBeGreaterThan(10);

    const stats = countLitShadowMeshes(sun.group);
    expect(stats.lit).toBeGreaterThan(15);
    expect(stats.casters).toBeGreaterThan(15);
    expect(stats.receivers).toBeGreaterThan(15);

    const beacon = worldPos(sun.group, 'return_beacon_dock');
    expect(beacon.x).toBeCloseTo(RETURN_BEACON_POSITION.x, 5);
    expect(beacon.z).toBeCloseTo(-18, 5);
    expect(sun.group.getObjectByName('beacon_crystal')).toBeDefined();
    expect(sun.group.getObjectByName('ruin_pillar')).toBeDefined();
    expect(sun.group.getObjectByName('sunstone_outcrop')).toBeDefined();

    const box = new THREE.Box3().setFromObject(sun.group);
    expect(box.max.y).toBeGreaterThan(2);
    expect(box.min.y).toBeLessThan(-3);
    for (let t = 0; t < 3; t += 0.1) expect(() => sun.animate(t)).not.toThrow();
    expect(countTriangles(sun.group)).toBeLessThan(12000);
  });

  for (const tide of ['haven', 'sunbloom'] as const) {
    it(`clouds (${tide}) drift below the islands with lit golden-hour shading`, () => {
      const clouds = createSkyClouds(tide);
      expectValidGeometry(clouds.group);
      expect(expectPixelTextures(clouds.group)).toBeGreaterThan(0);
      expect(countLitShadowMeshes(clouds.group).lit).toBeGreaterThan(0);
      let count = 0;
      clouds.group.traverse((o) => {
        if (o.name === 'cloud') {
          count++;
          expect(o.position.y).toBeLessThan(-4);
        }
      });
      expect(count).toBeGreaterThan(0);
      for (let t = 0; t < 20; t += 0.5) expect(() => clouds.animate(t)).not.toThrow();
      expect(countTriangles(clouds.group)).toBeLessThan(6500); // includes layered midground sky-vista
    });
  }
});

describe('lighting presets & pixel textures', () => {
  for (const tide of ['haven', 'sunbloom'] as const) {
    it(`getLightingPreset(${tide}) returns golden-hour directional sun + indigo shadow fill + fog`, () => {
      const p = getLightingPreset(tide);
      expect(p.sunIntensity).toBeGreaterThan(1);
      expect(p.sunPosition.y).toBeGreaterThan(0);
      expect(p.hemiIntensity).toBeGreaterThan(0);
      expect(p.ambientIntensity).toBeGreaterThan(0);
      expect(p.fogFar).toBeGreaterThan(p.fogNear);
      expect(p.shadowBias).toBeLessThan(0);
      expect(p.shadowNormalBias).toBeGreaterThan(0);
      // Verify returned preset is a safe clone
      p.sunPosition.x = 999;
      expect(getLightingPreset(tide).sunPosition.x).not.toBe(999);
    });
  }

  it('named textures are crisp 16x16/32x32 NearestFilter DataTextures without mipmaps', () => {
    expect(PIXEL_TEXTURE_NAMES).toContain('cobblestone_plaza');
    expect(PIXEL_TEXTURE_NAMES).toContain('roof_shingles');
    expect(PIXEL_TEXTURE_NAMES).toContain('half_timber_wall');
    expect(PIXEL_TEXTURE_NAMES).toContain('mullioned_window');
    expect(PIXEL_TEXTURE_NAMES).toContain('awning_red');
    expect(PIXEL_TEXTURE_NAMES).toContain('awning_blue');
    expect(PIXEL_TEXTURE_NAMES).toContain('crate_wood');
    expect(PIXEL_TEXTURE_NAMES).toContain('barrel_wood');

    for (const name of PIXEL_TEXTURE_NAMES) {
      const tex = getPixelTexture(name);
      expect(tex).toBeInstanceOf(THREE.DataTexture);
      expect(tex.magFilter).toBe(THREE.NearestFilter);
      expect(tex.minFilter).toBe(THREE.NearestFilter);
      expect(tex.generateMipmaps).toBe(false);
      expect(tex.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(tex.image.width).toBeGreaterThanOrEqual(16);
      expect(tex.image.height).toBeGreaterThanOrEqual(16);
    }
  });

  it('custom textures are cached and configured', () => {
    const pattern = ['ab', 'ba'];
    const a = createPixelTexture(pattern, { a: 0xff0000, b: 0x00ff00 });
    const b = createPixelTexture(pattern, { a: 0xff0000, b: 0x00ff00 });
    expect(a).toBe(b);
    expect(a.magFilter).toBe(THREE.NearestFilter);
    expect(a.minFilter).toBe(THREE.NearestFilter);
    expect(a.generateMipmaps).toBe(false);
    expect(getPixelTexture('haven_grass')).toBe(getPixelTexture('haven_grass'));
  });

  it('contact shadow is a cheap translucent disc', () => {
    const s = createContactShadow(0.5);
    expect(countTriangles(s)).toBe(2);
    expect((s.material as THREE.MeshBasicMaterial).transparent).toBe(true);
  });
});

describe('HD-2D cast rollout & layered vertical vista', () => {
  for (const id of HERO_CLASS_IDS) {
    it(id + ' is an HD-2D sprite rig with idle/walk/attack frame switching and flash recovery', () => {
      const hero = createHeroModel(id);
      expect(hero.group.userData.renderStyle).toBe('hd2d_sprite');
      let sprite: THREE.Mesh | undefined;
      let emissive: THREE.Mesh | undefined;
      hero.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (o.name.endsWith('_sprite')) sprite = m;
        if (o.name.endsWith('_emissive')) emissive = m;
      });
      expect(sprite).toBeDefined();
      expect(emissive).toBeDefined();
      expect(sprite!.castShadow).toBe(true);
      expect(sprite!.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
      const mat = sprite!.material as THREE.MeshLambertMaterial;
      expect(mat.alphaTest).toBe(0.5);
      expect(mat.map!.magFilter).toBe(THREE.NearestFilter);
      hero.animate(0, false, false);
      const idle = mat.map;
      hero.animate(0.0, true, false);
      const walkA = mat.map;
      hero.animate(0.26, true, false);
      const walkB = mat.map;
      expect(walkA).not.toBe(idle);
      expect(walkB).not.toBe(walkA);
      hero.animate(0.0, false, true);
      hero.animate(0.16, false, true);
      expect(mat.map).not.toBe(idle);
      hero.flashHit();
      expect(mat.emissive.r).toBeGreaterThan(0.5);
      hero.animate(5, false, false);
      expect(mat.emissive.r).toBeCloseTo(0, 5);
      expect(countTriangles(hero.group)).toBeLessThanOrEqual(8);
    });
  }

  for (const kind of ENEMY_KINDS) {
    it(kind + ' is an HD-2D sprite rig with idle/walk/telegraph/attack frames', () => {
      const e = createEnemyModel(kind);
      expect(e.group.userData.renderStyle).toBe('hd2d_sprite');
      let sprite: THREE.Mesh | undefined;
      e.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.name.endsWith('_sprite')) sprite = o as THREE.Mesh;
      });
      expect(sprite).toBeDefined();
      expect(sprite!.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
      const mat = sprite!.material as THREE.MeshLambertMaterial;
      e.animate(0, 'idle');
      const idle = mat.map;
      e.animate(0.0, 'walk');
      const walk = mat.map;
      e.animate(0.1, 'telegraph', 0.1);
      const teleA = mat.map;
      e.animate(0.2, 'telegraph', 0.95);
      const teleB = mat.map;
      e.animate(0.3, 'attack');
      const atk = mat.map;
      expect(walk).not.toBe(idle);
      expect(teleA).not.toBe(teleB);
      expect(atk).not.toBe(idle);
      const box = new THREE.Box3().setFromObject(e.group);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.05);
      expect(box.max.y).toBeGreaterThan(kind === 'moss_sprite' ? 0.9 : 2.0);
    });
  }

  it('Sky-Haven foreground has balustrades, terraced cliffs, cherry & pine trees, waterfalls and rune signs', () => {
    const haven = createSkyHavenIsland(18);
    for (const n of ['stone_balustrade', 'terraced_mossy_cliff_walls', 'cherry_blossom_tree', 'voxel_pine_tree', 'waterfall', 'sky_rune_sign']) {
      expect(haven.group.getObjectByName(n), n).toBeDefined();
    }
    let falls = 0;
    haven.group.traverse((o) => {
      if (o.name === 'waterfall') falls++;
    });
    expect(falls).toBeGreaterThanOrEqual(2);
    expect(falls).toBeLessThanOrEqual(3);

    const sheet = haven.group.getObjectByName('waterfall_sheet') as THREE.Mesh;
    const tex = (sheet.material as THREE.MeshLambertMaterial).map!;
    haven.animate(0);
    const off0 = tex.offset.y;
    haven.animate(0.5);
    expect(tex.offset.y).not.toBeCloseTo(off0, 4);
    expect(countDrawCalls(haven.group)).toBeLessThan(700);
    expect(haven.group.getObjectByName('skiff_dock')).toBeDefined();
  });

  it('Sunbloom foreground has terraced sandstone rim, amber crystal spires and a golden waterfall', () => {
    const sun = createSunbloomIsland(22);
    expect(sun.group.getObjectByName('terraced_sandstone_cliff_rim')).toBeDefined();
    expect(sun.group.getObjectByName('amber_crystal_spire')).toBeDefined();
    expect(sun.group.getObjectByName('golden_waterfall')).toBeDefined();
    const beacon = worldPos(sun.group, 'return_beacon_dock');
    expect(beacon.z).toBeCloseTo(-18, 5);
  });

  for (const tide of ['haven', 'sunbloom'] as const) {
    it('clouds (' + tide + ') carry the midground sky-vista: spires, airships, mist below y=-4', () => {
      const clouds = createSkyClouds(tide);
      expect(clouds.group.getObjectByName('midground_sky_vista')).toBeDefined();
      expect(clouds.group.getObjectByName('vista_cliff_spire')).toBeDefined();
      expect(clouds.group.getObjectByName('vista_pagoda_island')).toBeDefined();
      const ships: THREE.Object3D[] = [];
      clouds.group.traverse((o) => {
        if (o.name === 'vista_airship') ships.push(o);
      });
      expect(ships.length).toBeGreaterThanOrEqual(2);
      expect(ships.length).toBeLessThanOrEqual(3);
      clouds.group.traverse((o) => {
        if (o.name === 'canyon_mist' || o.name === 'canyon_mist_bank') expect(o.position.y).toBeLessThan(-4);
      });
      const spire = clouds.group.getObjectByName('vista_cliff_spire')!;
      expect(Math.hypot(spire.position.x, spire.position.z)).toBeGreaterThanOrEqual(42);

      clouds.animate(0);
      const p0 = ships[0].position.clone();
      if (tide === 'haven') {
        const train = clouds.group.getObjectByName('vista_sky_train')!;
        expect(train).toBeDefined();
        const tx = train.position.x;
        clouds.animate(4);
        expect(train.position.x).not.toBeCloseTo(tx, 3);
      } else {
        expect(clouds.group.getObjectByName('vista_sky_train')).toBeUndefined();
        clouds.animate(4);
      }
      expect(ships[0].position.distanceTo(p0)).toBeGreaterThan(0.1);
    });
  }
});

// ---------------------------------------------------------------------------
// Milestone 2
// ---------------------------------------------------------------------------
import {
  BOSS_ALTAR_POSITION,
  BOSS_KINDS,
  VFX_ASSET_PATHS,
  createBossBeamMesh,
  createBossModel,
  createBossSlamTelegraph,
  createSunbloomBossAltar,
  createVfxBurst,
  loadVfxTexture,
  type SkyHavenWorldHandle,
} from '../index';

function countGeometries(root: THREE.Object3D): number {
  return geometries(root).length;
}

function isVisibleInTree(o: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = o;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

describe('milestone 2: sunbloom boss altar', () => {
  it('exports BOSS_ALTAR_POSITION at (0, -12) and places boss_altar there', () => {
    expect(BOSS_ALTAR_POSITION).toEqual({ x: 0, z: -12 });
    const sun = createSunbloomIsland(24);
    const altar = worldPos(sun.group, 'boss_altar');
    expect(altar.x).toBeCloseTo(0, 5);
    expect(altar.z).toBeCloseTo(-12, 5);
    const beacon = worldPos(sun.group, 'return_beacon_dock');
    expect(beacon.z).toBeCloseTo(-18, 5);
    expect(sun.group.getObjectByName('altar_solar_dial')).toBeDefined();
    expect(sun.group.getObjectByName('altar_sunstone_core')).toBeDefined();
    let braziers = 0;
    sun.group.traverse((o) => {
      if (o.name === 'altar_brazier_flame') braziers++;
    });
    expect(braziers).toBe(4);

    // Nothing else crowds the altar or the beacon.
    sun.group.updateMatrixWorld(true);
    for (const name of ['ruin_pillar', 'sunstone_outcrop', 'amber_crystal_spire', 'grass_tuft']) {
      sun.group.traverse((o) => {
        if (o.name !== name) return;
        const p = o.getWorldPosition(new THREE.Vector3());
        expect(Math.hypot(p.x - 0, p.z + 12)).toBeGreaterThan(3.2);
        expect(Math.hypot(p.x - 0, p.z + 18)).toBeGreaterThan(3.2);
      });
    }
    const box = new THREE.Box3().setFromObject(sun.group.getObjectByName('boss_altar')!);
    // AABB of the 22.5deg-rotated octagon; the dais radius itself is 2.6 (+0.15 lip).
    expect(box.max.x - box.min.x).toBeLessThan(7.4);
    const lower = sun.group.getObjectByName('altar_step_lower') as THREE.Mesh;
    expect((lower.geometry as THREE.CylinderGeometry).parameters.radiusTop).toBeCloseTo(2.6, 5);
    expect(() => sun.animate(2)).not.toThrow();
    expect(countTriangles(sun.group)).toBeLessThan(12000);
  });

  it('createSunbloomBossAltar builds a standalone animatable altar', () => {
    const altar = createSunbloomBossAltar();
    expect(altar.group.name).toBe('boss_altar');
    expectValidGeometry(altar.group);
    expectPixelTextures(altar.group);
    const dial = altar.group.getObjectByName('altar_solar_dial') as THREE.Mesh;
    const map = (dial.material as THREE.MeshLambertMaterial).map!;
    expect(map.magFilter).toBe(THREE.NearestFilter);
    for (let t = 0; t < 3; t += 0.1) altar.animate(t);
    altar.setActive(true);
    expect(altar.isActive()).toBe(true);
    expect(() => altar.animate(3.2)).not.toThrow();
    expect(countTriangles(altar.group)).toBeLessThan(1500);
  });
});

describe('milestone 2: sky-haven station upgrades', () => {
  const tierNames = [
    'forge_upgrade_lv2',
    'forge_upgrade_lv3',
    'skiff_dock_upgrade_lv2',
    'skiff_dock_upgrade_lv3',
    'launch_portal_lv2',
    'launch_portal_lv3',
    'sky_skiff_lv3',
    'alchemy_spire_upgrade_lv2',
    'alchemy_spire_upgrade_lv3',
  ];

  it('defaults to Lv 1 and toggles tiers via visibility without allocating geometry', () => {
    const haven: SkyHavenWorldHandle = createSkyHavenIsland(18);
    expect(typeof haven.setStationLevel).toBe('function');
    expect(typeof haven.applyHubLevels).toBe('function');
    for (const s of ['forge', 'skiff_dock', 'alchemy_spire'] as const) expect(haven.getStationLevel(s)).toBe(1);
    for (const n of tierNames) {
      const o = haven.group.getObjectByName(n);
      expect(o, n).toBeDefined();
      expect(isVisibleInTree(o!), n).toBe(false);
    }
    const geoBefore = countGeometries(haven.group);
    const trisBefore = countTriangles(haven.group);

    haven.setStationLevel('forge', 2);
    expect(haven.getStationLevel('forge')).toBe(2);
    expect(isVisibleInTree(haven.group.getObjectByName('forge_upgrade_lv2')!)).toBe(true);
    expect(isVisibleInTree(haven.group.getObjectByName('forge_upgrade_lv3')!)).toBe(false);
    expect(isVisibleInTree(haven.group.getObjectByName('skiff_dock_upgrade_lv2')!)).toBe(false);

    haven.setStationLevel('skiff_dock', 3);
    for (const n of ['skiff_dock_upgrade_lv2', 'skiff_dock_upgrade_lv3', 'launch_portal_lv2', 'launch_portal_lv3', 'sky_skiff_lv3']) {
      expect(isVisibleInTree(haven.group.getObjectByName(n)!), n).toBe(true);
    }

    haven.applyHubLevels({ forge: 3, alchemy_spire: 3 });
    for (const n of tierNames) expect(isVisibleInTree(haven.group.getObjectByName(n)!), n).toBe(true);
    expect(haven.getStationLevel('forge')).toBe(3);
    expect(haven.getStationLevel('alchemy_spire')).toBe(3);

    haven.applyHubLevels({ alchemy_spire: 1 });
    expect(isVisibleInTree(haven.group.getObjectByName('alchemy_spire_upgrade_lv2')!)).toBe(false);
    expect(haven.getStationLevel('forge')).toBe(3);

    // clamps + ignores junk
    haven.setStationLevel('forge', 9 as 3);
    expect(haven.getStationLevel('forge')).toBe(3);
    haven.setStationLevel('forge', 0 as 1);
    expect(haven.getStationLevel('forge')).toBe(1);
    expect(() => haven.applyHubLevels({})).not.toThrow();

    for (let t = 0; t < 2; t += 0.1) haven.animate(t);
    expect(countGeometries(haven.group)).toBe(geoBefore);
    expect(countTriangles(haven.group)).toBe(trisBefore);
    expect(trisBefore).toBeLessThan(12000);

    // existing callers using only { group, animate }
    const legacy: { group: THREE.Group; animate(t: number): void } = haven;
    expect(() => legacy.animate(3)).not.toThrow();
    const dock = worldPos(haven.group, 'skiff_dock');
    expect(dock.z).toBeCloseTo(-13, 5);
  });
});

describe('milestone 2: sunstone colossus boss', () => {
  it('instantiates the procedural HD-2D rig in Node with shadows and lean budget', () => {
    expect(BOSS_KINDS).toEqual(['sunstone_colossus']);
    const boss = createBossModel('sunstone_colossus');
    expect(boss.group.name).toBe('boss_sunstone_colossus');
    expect(boss.group.userData.spriteSource).toBe('procedural');
    expectValidGeometry(boss.group);
    expectPixelTextures(boss.group);
    const sprite = boss.group.getObjectByName('boss_sunstone_colossus_sprite') as THREE.Mesh;
    expect(sprite).toBeDefined();
    expect(sprite.castShadow).toBe(true);
    expect(sprite.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    const map = (sprite.material as THREE.MeshLambertMaterial).map!;
    expect(map.magFilter).toBe(THREE.NearestFilter);
    expect(map.generateMipmaps).toBe(false);
    expect((map.image as { width: number }).width).toBe(96);

    boss.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(sprite);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.05);
    expect(box.max.y).toBeGreaterThan(3.4);
    expect(box.max.y).toBeLessThan(4.2);

    expect(countTriangles(boss.group)).toBeLessThan(200);
    expect(countDrawCalls(boss.group)).toBeLessThanOrEqual(8);
  });

  it('animates every boss state, phases and weakpoints', () => {
    const boss = createBossModel('sunstone_colossus', { spriteUrl: '/sprites/missing.png' });
    const sprite = boss.group.getObjectByName('boss_sunstone_colossus_sprite') as THREE.Mesh;
    const states = ['idle', 'walk', 'slam_telegraph', 'slam', 'beam_telegraph', 'beam', 'staggered', 'telegraph', 'attack'] as const;
    let t = 0;
    for (const st of states) {
      for (let i = 0; i < 10; i++) {
        t += 1 / 20;
        expect(() => boss.animate(t, st, { telegraphProgress: i / 10, beamAngleRad: i * 0.3 })).not.toThrow();
      }
    }
    const idleMap = (sprite.material as THREE.MeshLambertMaterial).map;
    boss.animate(t + 0.1, 'idle');
    const a = (sprite.material as THREE.MeshLambertMaterial).map;
    boss.setPhase(2);
    boss.animate(t + 0.2, 'idle', { phase: 2 });
    const b = (sprite.material as THREE.MeshLambertMaterial).map;
    expect(b).not.toBe(a);
    expect(boss.group.getObjectByName('phase2_solar_aura')!.visible).toBe(true);
    boss.setWeakpoints(false, true);
    boss.animate(t + 0.3, 'idle');
    const c = (sprite.material as THREE.MeshLambertMaterial).map;
    boss.setWeakpoints(false, false);
    boss.animate(t + 0.4, 'staggered');
    const d = (sprite.material as THREE.MeshLambertMaterial).map;
    expect(c).not.toBe(b);
    expect(d).not.toBe(c);
    expect(idleMap).toBeDefined();
    boss.setPhase(1);
    expect(boss.group.getObjectByName('phase2_solar_aura')!.visible).toBe(false);
    expect(() => boss.flashHit()).not.toThrow();
    expect(() => boss.updateFlash?.(0.05)).not.toThrow();
    expect(() => boss.animate(t + 1)).not.toThrow();
    expect(() => boss.dispose?.()).not.toThrow();
  });

  it('builds slam and beam telegraph helpers', () => {
    const slam = createBossSlamTelegraph(7);
    expect(slam.group.name).toBe('boss_slam_telegraph');
    expect(() => slam.update(0, 0)).not.toThrow();
    expect(() => slam.update(1, 0.5)).not.toThrow();
    slam.dispose();
    const beam = createBossBeamMesh(22, 1.6);
    expect(beam.group.name).toBe('boss_solar_beam');
    beam.setTelegraph(true);
    beam.setAngle(Math.PI / 3);
    beam.update(1);
    beam.setTelegraph(false);
    beam.dispose();
  });
});

describe('milestone 2: vfx hookups', () => {
  it('exposes manifest paths and node-safe NearestFilter fallbacks', () => {
    expect(VFX_ASSET_PATHS).toEqual({
      hit_spark: '/vfx/hit_spark.png',
      solar_burst: '/vfx/solar_burst.png',
      death_dissolve: '/vfx/death_dissolve.png',
      waterfall: '/vfx/waterfall.png',
    });
    for (const k of ['hit_spark', 'solar_burst', 'death_dissolve', 'waterfall'] as const) {
      const tex = loadVfxTexture(k);
      expect(tex).toBeInstanceOf(THREE.Texture);
      expect(tex.magFilter).toBe(THREE.NearestFilter);
      expect(tex.minFilter).toBe(THREE.NearestFilter);
      expect(tex.generateMipmaps).toBe(false);
      expect(loadVfxTexture(k)).toBe(tex);
    }
  });

  it('plays and finishes burst lifecycles', () => {
    for (const k of ['hit_spark', 'solar_burst', 'death_dissolve'] as const) {
      const fx = createVfxBurst(k);
      expect(fx.group.visible).toBe(false);
      fx.play(1, 0.5, -2);
      expect(fx.group.visible).toBe(true);
      expect(fx.group.position.x).toBe(1);
      expectPixelTextures(fx.group);
      let alive = true;
      let steps = 0;
      while (alive && steps < 500) {
        alive = fx.update(1 / 60);
        steps++;
      }
      expect(alive).toBe(false);
      expect(steps).toBeGreaterThan(5);
      expect(fx.group.visible).toBe(false);
      fx.play(0, 0, 0);
      expect(fx.update(0.01)).toBe(true);
      expect(countTriangles(fx.group)).toBe(2);
      fx.dispose();
    }
  });

  it('waterfalls use a clone of the shared waterfall VFX texture', () => {
    const shared = loadVfxTexture('waterfall');
    const haven = createSkyHavenIsland(18);
    const sun = createSunbloomIsland(24);
    let found = 0;
    for (const root of [haven.group, sun.group]) {
      root.traverse((o) => {
        if (o.name !== 'waterfall_sheet') return;
        found++;
        const map = ((o as THREE.Mesh).material as THREE.MeshLambertMaterial).map!;
        expect(map.source).toBe(shared.source);
        expect(map.magFilter).toBe(THREE.NearestFilter);
      });
    }
    expect(found).toBeGreaterThanOrEqual(4);
  });
});

describe("AAA HD-2D visual polish pass (PBR maps, baked AO, SSS rim & water shimmer)", () => {
  it("generates pixel-aligned NearestFilter normalMap and roughnessMap for every named pixel texture", () => {
    for (const name of PIXEL_TEXTURE_NAMES) {
      const albedo = getPixelTexture(name);
      const normal = getPixelNormalMap(name);
      const rough = getPixelRoughnessMap(name);
      expect(albedo.userData.pixelTextureName).toBe(name);

      const aImg = albedo.image as { width: number; height: number };
      const nImg = normal.image as { width: number; height: number };
      const rImg = rough.image as { width: number; height: number };

      expect(nImg.width).toBe(aImg.width);
      expect(nImg.height).toBe(aImg.height);
      expect(rImg.width).toBe(aImg.width);
      expect(rImg.height).toBe(aImg.height);

      for (const tex of [normal, rough]) {
        expect(tex.magFilter).toBe(THREE.NearestFilter);
        expect(tex.minFilter).toBe(THREE.NearestFilter);
        expect(tex.generateMipmaps).toBe(false);
        expect(tex.colorSpace).toBe(THREE.NoColorSpace);
      }
    }
  });

  it("keeps grass and wood matte while forge metal, wet rock, sun-crystals and water catch HDRI highlights", () => {
    const grass = getPixelMaterialProfile("haven_grass");
    const timber = getPixelMaterialProfile("timber");
    const metal = getPixelMaterialProfile("forge_metal");
    const wetRock = getPixelMaterialProfile("haven_cliff");
    const crystal = getPixelMaterialProfile("amber_crystal");
    const water = getPixelMaterialProfile("waterfall");

    expect(grass.roughness).toBeGreaterThanOrEqual(0.88);
    expect(grass.metalness).toBe(0);
    expect(timber.roughness).toBeGreaterThanOrEqual(0.85);
    expect(timber.metalness).toBe(0);

    expect(metal.metalness).toBeGreaterThanOrEqual(0.75);
    expect(metal.roughness).toBeLessThanOrEqual(0.45);
    expect(metal.envMapIntensity).toBeGreaterThan(1.0);
    expect(wetRock.roughness).toBeLessThan(grass.roughness);
    expect(crystal.roughness).toBeLessThanOrEqual(0.3);
    expect(crystal.envMapIntensity).toBeGreaterThan(1.0);
    expect(water.roughness).toBeLessThanOrEqual(0.25);
    expect(water.envMapIntensity).toBeGreaterThan(1.0);
  });

  it("bakes vertex AO into world meshes and attaches PBR normal/roughness maps", () => {
    const haven = createSkyHavenIsland(18);
    const sun = createSunbloomIsland(22);
    let pbrWithMaps = 0;
    let aoMeshes = 0;
    for (const root of [haven.group, sun.group]) {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!(m as unknown as { isMesh?: boolean }).isMesh) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat?.isMeshStandardMaterial && mat.normalMap && mat.roughnessMap) pbrWithMaps++;
        const col = m.geometry?.getAttribute("color");
        if (col && col.count > 0) {
          let minC = 1;
          let maxC = 0;
          for (let i = 0; i < col.count; i++) {
            const v = col.getX(i);
            if (v < minC) minC = v;
            if (v > maxC) maxC = v;
          }
          if (maxC - minC > 0.05) aoMeshes++;
        }
      });
    }
    expect(pbrWithMaps).toBeGreaterThan(15);
    expect(aoMeshes).toBeGreaterThan(15);
  });

  it("adds faked SSS rim glow on tree canopies & boss weakpoints plus animated water shimmer", () => {
    const shimmerTex = getWaterShimmerTexture();
    expect(shimmerTex.magFilter).toBe(THREE.NearestFilter);
    expect(shimmerTex.generateMipmaps).toBe(false);

    const haven = createSkyHavenIsland(18);
    const shimmer = haven.group.getObjectByName("waterfall_shimmer") as THREE.Mesh;
    const pool = haven.group.getObjectByName("waterfall_crest_pool") as THREE.Mesh;
    expect(shimmer).toBeDefined();
    expect(pool).toBeDefined();
    const sTex = (shimmer.material as THREE.MeshBasicMaterial).map!;
    haven.animate(0);
    const y0 = sTex.offset.y;
    haven.animate(0.5);
    expect(sTex.offset.y).not.toBeCloseTo(y0, 4);

    // Boss Phase 2 crystal weakpoint SSS rim glow
    const boss = createBossModel("sunstone_colossus");
    const leftRim = boss.group.getObjectByName("weakpoint_left_sss_rim") as THREE.Mesh;
    const chestRim = boss.group.getObjectByName("weakpoint_chest_sss_rim") as THREE.Mesh;
    expect(leftRim).toBeDefined();
    expect(chestRim).toBeDefined();
    expect(leftRim.visible).toBe(false);
    boss.setPhase(2);
    expect(leftRim.visible).toBe(true);
    expect(chestRim.visible).toBe(true);
    boss.setWeakpoints(false, true);
    expect(leftRim.visible).toBe(false);
    expect(chestRim.visible).toBe(true);
    boss.animate(1.0, "idle");
    boss.dispose?.();
  });
});

describe('Voidless 16-frame animated hero strips', () => {
  const stripTex = () => new THREE.DataTexture(new Uint8Array(16 * 16 * 4).fill(255), 16, 16, THREE.RGBAFormat);
  const spriteOf = (g: THREE.Group, id: string) => g.getObjectByName(id + '_sprite') as THREE.Mesh;

  it('declares the 4 hero strip URLs, 16 frames and feet padding', () => {
    expect(HERO_ANIM_FRAME_COUNT).toBe(16);
    for (const id of HERO_CLASS_IDS) {
      const cfg = HERO_ANIM_SPRITES[id];
      expect(cfg.url).toBe(`/sprites/hero_${id}_anim.png`);
      expect(cfg.frames).toBe(16);
      expect(cfg.frameWidth).toBe(cfg.frameHeight);
      const hero = createHeroModel(id);
      // Node/Vitest: procedural HD-2D fallback stays active
      expect(hero.group.userData.spriteSource).toBe('procedural');
      expect(hero.group.userData.animStripUrl).toBe(cfg.url);
    }
    expect(HERO_ANIM_SPRITES.sky_knight.frameWidth).toBe(133);
    expect(HERO_ANIM_SPRITES.gale_tamer.frameWidth).toBe(131);
    expect(HERO_ANIM_SPRITES.runesmith.frameWidth).toBe(133);
    expect(HERO_ANIM_SPRITES.tide_weaver.frameWidth).toBe(132);
  });

  for (const id of HERO_CLASS_IDS) {
    it(`${id} steps the strip horizontally, grounds feet at y=0, flips, flashes and fits budget`, () => {
      const hero = createHeroModel(id);
      const sprite = spriteOf(hero.group, id);
      const mat = sprite.material as THREE.MeshLambertMaterial;
      expect(mat.isMeshLambertMaterial).toBe(true);
      const tex = stripTex();
      expect(applyHeroAnimStrip(hero, id, tex)).toBe(true);
      expect(hero.group.userData.spriteSource).toBe('external_anim');
      expect(mat.map).toBe(tex);
      expect((sprite.customDepthMaterial as THREE.MeshDepthMaterial).map).toBe(tex);
      expect(tex.magFilter).toBe(THREE.NearestFilter);
      expect(tex.minFilter).toBe(THREE.NearestFilter);
      expect(tex.generateMipmaps).toBe(false);
      expect(tex.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(tex.repeat.x).toBeCloseTo(1 / 16, 6);
      expect(tex.repeat.y).toBeCloseTo(1, 6);

      // 16-frame stepping at HERO_ANIM_FPS; procedural frame swaps must not unbind the strip
      const seen = new Set<number>();
      for (let f = 0; f < 16; f++) {
        const t = (f + 0.5) / HERO_ANIM_FPS;
        hero.animate(t, f % 3 === 0, f % 5 === 0);
        expect(mat.map).toBe(tex);
        expect(heroAnimFrameIndex(t)).toBe(f);
        expect(tex.offset.x).toBeCloseTo(f / 16, 6);
        expect(tex.offset.y).toBeCloseTo(0, 6);
        expect(hero.group.userData.animFrame).toBe(f);
        seen.add(f);
      }
      expect(seen.size).toBe(16);
      hero.animate(16 / HERO_ANIM_FPS + 0.01, false, false);
      expect(tex.offset.x).toBeCloseTo(0, 6);

      // Grounding: lowest foot pixel sits at y = 0 at rest
      hero.animate(3, false, false);
      hero.animate(3.001, false, false);
      hero.group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(sprite);
      const quadH = box.max.y - box.min.y;
      const cfg = HERO_ANIM_SPRITES[id];
      const feetY = box.min.y + (cfg.bottomPadPx / cfg.frameHeight) * quadH;
      expect(feetY).toBeCloseTo(0, 4);
      expect(hero.group.getObjectByName('contact_shadow')).toBeDefined();

      // Movement adds an upward stride bob (never sinks below ground); attack lunges forward
      let maxBob = 0;
      for (let t = 3.1; t < 4; t += 1 / 60) {
        hero.animate(t, true, false);
        hero.group.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(sprite);
        const fy = b.min.y + (cfg.bottomPadPx / cfg.frameHeight) * (b.max.y - b.min.y);
        expect(fy).toBeGreaterThanOrEqual(-0.03);
        maxBob = Math.max(maxBob, fy);
      }
      expect(maxBob).toBeGreaterThan(0.005);
      for (let t = 4; t < 4.5; t += 1 / 60) hero.animate(t, false, true);
      expect(sprite.position.z).toBeGreaterThan(0.005);

      // Horizontal auto-flip from facing vs camera (client rotates the group by p.facing)
      const cam = new THREE.PerspectiveCamera();
      cam.position.set(0, 10, 10);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld(true);
      const pivot = hero.group.getObjectByName('sprite_pivot')!;
      hero.group.rotation.y = Math.PI / 2;
      hero.group.updateMatrixWorld(true);
      sprite.onBeforeRender(null as never, null as never, cam, sprite.geometry, mat, null as never);
      const flipA = pivot.scale.x;
      hero.group.rotation.y = -Math.PI / 2;
      hero.group.updateMatrixWorld(true);
      sprite.onBeforeRender(null as never, null as never, cam, sprite.geometry, mat, null as never);
      const flipB = pivot.scale.x;
      expect(Math.abs(flipA)).toBe(1);
      expect(flipA).toBe(-flipB);

      // flashHit still brightens the MeshLambertMaterial and recovers
      hero.animate(5, false, false);
      hero.flashHit();
      expect(mat.isMeshLambertMaterial).toBe(true);
      expect(mat.emissive.r).toBeGreaterThan(0.5);
      expect(mat.color.r).toBeGreaterThan(1.01);
      hero.animate(5.2, false, false);
      expect(mat.emissive.r).toBeCloseTo(0, 5);
      expect(mat.map).toBe(tex);

      expect(countTriangles(hero.group)).toBeLessThan(1500);
      expect(() => hero.dispose?.()).not.toThrow();
    });
  }
});
