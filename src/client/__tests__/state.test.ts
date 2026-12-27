import { describe, expect, it } from 'vitest';
import type { EnemyState, PlayerState, WorldSnapshot } from '../../shared/index.js';
import { RETURN_BEACON_POSITION, SKIFF_DOCK_POSITION } from '../../assets/index.js';
import {
  ClientGameState,
  computeInterpolationAlpha,
  findSoftTargetAim,
  getPortalProximity,
  lerpAngle,
  lerpVec2,
  shouldSnapEntity,
} from '../state.js';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: 'p1',
    name: 'Aria',
    classId: 'sky_knight',
    x: 0,
    z: 0,
    facing: 0,
    hp: 130,
    maxHp: 130,
    shield: 0,
    speedMult: 1,
    dashRemainingMs: 0,
    iframeRemainingMs: 0,
    cooldowns: { basic: 0, dash: 0, skill1: 0, skill2: 0 },
    carriedRelics: 0,
    bankedRelics: 0,
    carriedMaterials: { sunstone_shard: 0, sunwood: 0, amber_shard: 0, bloom_herb: 0, sunstone_core: 0 },
    bankedMaterials: { sunstone_shard: 0, sunwood: 0, amber_shard: 0, bloom_herb: 0, sunstone_core: 0 },
    craftedItems: [],
    equippedGear: { weapon: null, armor: null },
    xp: 0,
    level: 1,
    alive: true,
    respawnRemainingMs: 0,
    moveX: 0,
    moveZ: 0,
    aimX: 0,
    aimZ: 1,
    dashDirX: 0,
    dashDirZ: 0,
    speedBuffRemainingMs: 0,
    shieldRemainingMs: 0,
    lastInputSeq: 0,
    ...overrides,
  };
}

function makeEnemy(overrides: Partial<EnemyState> = {}): EnemyState {
  return {
    id: 'e1',
    kind: 'moss_sprite',
    x: 0,
    z: 4,
    vx: 0,
    vz: 0,
    facing: 0,
    hp: 55,
    maxHp: 55,
    state: 'idle',
    telegraphRemainingMs: 0,
    telegraphX: 0,
    telegraphZ: 0,
    telegraphRadius: 0,
    attackCooldownMs: 0,
    targetPlayerId: null,
    lastAttackerId: null,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<WorldSnapshot> = {}): WorldSnapshot {
  return {
    tick: 1,
    serverTimeMs: 1000,
    roomCode: 'SKY42',
    zoneId: 'sky_haven',
    zoneRadius: 18,
    players: [makePlayer()],
    enemies: [],
    projectiles: [],
    deployables: [],
    relicDrops: [],
    waveNumber: 1,
    expeditionRelicsCollected: 0,
    expeditionKills: 0,
    ...overrides,
  };
}

describe('interpolation helpers', () => {
  it('lerps Vec2 linearly', () => {
    expect(lerpVec2({ x: 0, z: 10 }, { x: 10, z: 20 }, 0.5)).toEqual({ x: 5, z: 15 });
  });

  it('lerps angles across the -PI/PI wrap-around via shortest arc', () => {
    const a = Math.PI - 0.1;
    const b = -Math.PI + 0.1;
    const mid = lerpAngle(a, b, 0.5);
    expect(Math.abs(Math.sin(mid))).toBeLessThan(0.01);
    expect(Math.cos(mid)).toBeCloseTo(-1, 3);
  });

  it('clamps interpolation alpha to [0, 1]', () => {
    expect(computeInterpolationAlpha(1025, 1000, 950)).toBeCloseTo(0.5, 5);
    expect(computeInterpolationAlpha(1500, 1000, 950)).toBe(1);
    expect(computeInterpolationAlpha(990, 1000, 950)).toBe(0);
  });

  it('detects teleport snap distances', () => {
    expect(shouldSnapEntity({ x: 0, z: 0 }, { x: 1, z: 1 }, 6)).toBe(false);
    expect(shouldSnapEntity({ x: 0, z: 0 }, { x: 10, z: 0 }, 6)).toBe(true);
  });
});

describe('ClientGameState snapshot interpolation & zone snap', () => {
  it('interpolates player positions smoothly between 20 Hz ticks', () => {
    const state = new ClientGameState();
    state.applyWelcome('p1', 'SKY42', makeSnapshot({ players: [makePlayer({ x: 0, z: 0 })] }), 1000);
    state.applySnapshot(makeSnapshot({ tick: 2, players: [makePlayer({ x: 4, z: 0 })] }), 1050);

    const mid = state.getInterpolatedPlayers(1075);
    expect(mid[0].x).toBeCloseTo(2, 4);
  });

  it('snaps immediately on zone change instead of lerping across zones', () => {
    const state = new ClientGameState();
    state.applyWelcome(
      'p1',
      'SKY42',
      makeSnapshot({ zoneId: 'sky_haven', players: [makePlayer({ x: 0, z: -13 })] }),
      1000,
    );
    const { zoneChanged } = state.applySnapshot(
      makeSnapshot({
        tick: 2,
        zoneId: 'sunbloom_ring1',
        players: [makePlayer({ x: 0, z: 16 })],
      }),
      1050,
    );

    expect(zoneChanged).toBe(true);
    const players = state.getInterpolatedPlayers(1060);
    expect(players[0].z).toBe(16);
  });
});

describe('findSoftTargetAim', () => {
  it('locks onto the enemy in front of the player over one behind', () => {
    const player = { x: 0, z: 0, facing: 0, moveX: 0, moveZ: 1 };
    const enemies = [
      makeEnemy({ id: 'behind', x: 0, z: -4, hp: 50 }),
      makeEnemy({ id: 'front', x: 1, z: 5, hp: 50 }),
    ];
    const aim = findSoftTargetAim(player, enemies, 12);
    expect(aim.targetId).toBe('front');
    expect(Math.hypot(aim.aimX, aim.aimZ)).toBeCloseTo(1, 5);
  });

  it('ignores dead or out-of-range enemies', () => {
    const player = { x: 0, z: 0, facing: 0, moveX: 1, moveZ: 0 };
    const enemies = [
      makeEnemy({ id: 'dead', x: 2, z: 0, hp: 0 }),
      makeEnemy({ id: 'far', x: 25, z: 0, hp: 50 }),
    ];
    const aim = findSoftTargetAim(player, enemies, 10);
    expect(aim.targetId).toBeNull();
    expect(aim.aimX).toBeCloseTo(1, 5);
  });
});

describe('getPortalProximity', () => {
  it('detects Sky-Haven skiff dock proximity', () => {
    const near = getPortalProximity('sky_haven', { x: SKIFF_DOCK_POSITION.x, z: SKIFF_DOCK_POSITION.z + 1 });
    expect(near.nearPortal).toBe(true);
    expect(near.portalKind).toBe('dock');

    const far = getPortalProximity('sky_haven', { x: 0, z: 8 });
    expect(far.nearPortal).toBe(false);
  });

  it('detects Sunbloom return beacon proximity', () => {
    const near = getPortalProximity('sunbloom_ring1', {
      x: RETURN_BEACON_POSITION.x + 1,
      z: RETURN_BEACON_POSITION.z,
    });
    expect(near.nearPortal).toBe(true);
    expect(near.portalKind).toBe('return');

    const far = getPortalProximity('sunbloom_ring1', { x: 0, z: 10 });
    expect(far.nearPortal).toBe(false);
  });
});
