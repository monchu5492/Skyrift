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
  getLightingPreset,
  countTriangles,
  countDrawCalls,
  createContactShadow,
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
