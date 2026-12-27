import { describe, expect, it } from 'vitest';
import {
  SKYRIFT_DATA,
  addPlayerToRoom,
  applyPlayerAction,
  applyPlayerInput,
  applyPlayerInteract,
  applySelectClass,
  createRoomState,
  getWorldSnapshot,
  parseClientMessage,
  stepRoom,
} from '../index.js';
import type { CombatEvent, EnemyState, RoomState } from '../index.js';

function stepTicks(room: RoomState, ticks: number, dtMs = 50): CombatEvent[] {
  const allEvents: CombatEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const { events } = stepRoom(room, dtMs);
    allEvents.push(...events);
  }
  return allEvents;
}

function enterSunbloom(room: RoomState, playerId: string): void {
  const player = room.players.get(playerId)!;
  const dock = SKYRIFT_DATA.zones.sky_haven.dockPortal!;
  player.x = dock.x;
  player.z = dock.z;
  expect(applyPlayerInteract(room, playerId)).toBe(true);
  expect(room.zoneId).toBe('sunbloom_ring1');
}

function placeEnemy(
  room: RoomState,
  id: string,
  kind: 'moss_sprite' | 'crystal_golem',
  x: number,
  z: number,
  hpOverride?: number,
): EnemyState {
  const def = SKYRIFT_DATA.enemies[kind];
  const enemy: EnemyState = {
    id,
    kind,
    x,
    z,
    vx: 0,
    vz: 0,
    facing: 0,
    hp: hpOverride ?? def.maxHp,
    maxHp: def.maxHp,
    state: 'idle',
    telegraphRemainingMs: 0,
    telegraphX: x,
    telegraphZ: z,
    telegraphRadius: def.slamRadius ?? def.attackRange + 0.4,
    attackCooldownMs: 0,
    targetPlayerId: null,
    lastAttackerId: null,
  };
  room.enemies.set(id, enemy);
  return enemy;
}

describe('Skyrift shared simulation', () => {
  it('validates client messages and room codes safely', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'join', roomCode: 'ab12', name: 'Tanner', classId: 'runesmith' }))).toEqual({
      type: 'join',
      roomCode: 'AB12',
      name: 'Tanner',
      classId: 'runesmith',
    });
    expect(parseClientMessage(JSON.stringify({ type: 'join', roomCode: 'bad', name: 'X' }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: 'action', action: 'invalid' }))).toBeNull();
    expect(parseClientMessage('{not json')).toBeNull();
  });

  it('clamps player movement inside island radius and supports class switching', () => {
    const room = createRoomState('TEST');
    const p = addPlayerToRoom(room, { id: 'p1', name: 'Hero', classId: 'sky_knight' })!;
    expect(p.maxHp).toBe(SKYRIFT_DATA.classes.sky_knight.maxHp);

    applyPlayerInput(room, 'p1', { moveX: 1, moveZ: 0 });
    stepTicks(room, 100, 50); // 5 seconds walking +X
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(SKYRIFT_DATA.zones.sky_haven.radius - 0.59);

    expect(applySelectClass(room, 'p1', 'tide_weaver')).toBe(true);
    expect(p.classId).toBe('tide_weaver');
    expect(p.maxHp).toBe(SKYRIFT_DATA.classes.tide_weaver.maxHp);
  });

  it('executes Sky-Knight basic cleave, Gale Bash knockback, and Bulwark Banner shield', () => {
    const room = createRoomState('KNIG');
    const knight = addPlayerToRoom(room, { id: 'p1', name: 'Knight', classId: 'sky_knight' })!;
    enterSunbloom(room, 'p1');
    room.enemies.clear();

    knight.x = 0;
    knight.z = 0;
    const golem = placeEnemy(room, 'e1', 'crystal_golem', 0, -2.0);

    expect(applyPlayerAction(room, 'p1', 'basic', { aimX: 0, aimZ: -1 })).toBe(true);
    expect(golem.hp).toBe(SKYRIFT_DATA.enemies.crystal_golem.maxHp - SKYRIFT_DATA.classes.sky_knight.basicAttack.damage);

    expect(applyPlayerAction(room, 'p1', 'skill1', { aimX: 0, aimZ: -1 })).toBe(true);
    expect(golem.hp).toBe(
      SKYRIFT_DATA.enemies.crystal_golem.maxHp -
        SKYRIFT_DATA.classes.sky_knight.basicAttack.damage -
        (SKYRIFT_DATA.classes.sky_knight.skill1.damage ?? 0),
    );
    expect(Math.hypot(golem.vx, golem.vz)).toBeGreaterThan(10);

    expect(applyPlayerAction(room, 'p1', 'skill2')).toBe(true);
    expect(knight.shield).toBe(SKYRIFT_DATA.classes.sky_knight.skill2.shieldAmount);
    expect(Array.from(room.deployables.values()).some((d) => d.kind === 'bulwark_banner')).toBe(true);
  });

  it('executes Gale-Tamer ranged shots, Winged Swoop AoE, and Updraft speed buff', () => {
    const room = createRoomState('GALE');
    const scout = addPlayerToRoom(room, { id: 'p1', name: 'Scout', classId: 'gale_tamer' })!;
    enterSunbloom(room, 'p1');
    room.enemies.clear();

    scout.x = 0;
    scout.z = 0;
    const sprite = placeEnemy(room, 'e1', 'moss_sprite', 0, -5.0);

    // Ranged basic spawns projectile and hits on subsequent ticks
    expect(applyPlayerAction(room, 'p1', 'basic', { aimX: 0, aimZ: -1 })).toBe(true);
    expect(room.projectiles.size).toBe(1);
    stepTicks(room, 8, 50);
    expect(sprite.hp).toBeLessThan(sprite.maxHp);

    // Winged Swoop targeted AoE
    const hpBefore = sprite.hp;
    expect(applyPlayerAction(room, 'p1', 'skill1', { aimX: 0, aimZ: -1 })).toBe(true);
    expect(sprite.hp).toBeLessThan(hpBefore);

    // Updraft speed buff
    expect(applyPlayerAction(room, 'p1', 'skill2')).toBe(true);
    expect(scout.speedMult).toBeCloseTo(1.35, 2);
  });

  it('executes Runesmith Arc Pylon auto-firing, Mending Beacon healing, and Tide-Weaver Rift Chain synergy', () => {
    const room = createRoomState('SYNR');
    const smith = addPlayerToRoom(room, { id: 'p1', name: 'Smith', classId: 'runesmith' })!;
    const weaver = addPlayerToRoom(room, { id: 'p2', name: 'Weaver', classId: 'tide_weaver' })!;
    enterSunbloom(room, 'p1');
    room.enemies.clear();

    smith.x = 0;
    smith.z = 0;
    smith.hp = 60;
    weaver.x = -2;
    weaver.z = 0;

    // Place Arc Pylon ahead (+Z = -1.6)
    expect(applyPlayerAction(room, 'p1', 'skill1', { aimX: 0, aimZ: -1 })).toBe(true);
    const pylon = Array.from(room.deployables.values()).find((d) => d.kind === 'arc_pylon');
    expect(pylon).toBeDefined();

    // Place Mending Beacon -> immediate heal
    expect(applyPlayerAction(room, 'p1', 'skill2')).toBe(true);
    expect(smith.hp).toBe(72);

    // Spawn 2 enemies near the pylon
    const e1 = placeEnemy(room, 'e1', 'crystal_golem', 0, -5.0);
    const e2 = placeEnemy(room, 'e2', 'crystal_golem', 3.0, -5.0);

    // Step enough for Arc Pylon to auto-fire at e1
    stepTicks(room, 6, 50);
    expect(e1.hp).toBeLessThan(e1.maxHp);

    // Tide-Weaver fires Rift Chain toward the pylon + enemies -> triggers pylon_rift_chain synergy with +25% bonus dmg!
    const e1HpBefore = e1.hp;
    const e2HpBefore = e2.hp;
    expect(applyPlayerAction(room, 'p2', 'skill2', { aimX: 0.4, aimZ: -0.9 })).toBe(true);
    const events = stepTicks(room, 1, 50);
    const chainSkill = events.find((ev) => ev.type === 'skill' && ev.skillId === 'rift_chain');
    expect(chainSkill).toBeDefined();
    if (chainSkill && chainSkill.type === 'skill') {
      expect(chainSkill.synergy).toBe('pylon_rift_chain');
      expect((chainSkill.chainPoints?.length ?? 0)).toBeGreaterThanOrEqual(4); // player -> pylon -> e1 -> e2
    }
    // Base damage is 32, boosted by +25% via pylon = 40
    expect(e1HpBefore - e1.hp).toBe(40);
    expect(e2HpBefore - e2.hp).toBe(40);

    // Tide-Weaver Sunfire Flask (skill1)
    const e1AfterChain = e1.hp;
    expect(applyPlayerAction(room, 'p2', 'skill1', { aimX: 0.4, aimZ: -0.9 })).toBe(true);
    expect(e1.hp).toBeLessThan(e1AfterChain);
  });

  it('telegraphs enemy attacks before dealing damage and lets dash i-frames evade the hit', () => {
    const room = createRoomState('TELE');
    const hero = addPlayerToRoom(room, { id: 'p1', name: 'Hero', classId: 'gale_tamer' })!;
    enterSunbloom(room, 'p1');
    room.enemies.clear();

    hero.x = 0;
    hero.z = 0;
    hero.iframeRemainingMs = 0;
    const golem = placeEnemy(room, 'g1', 'crystal_golem', 0, -2.0);

    // Step 1 tick -> golem enters telegraph state (850ms) and does NOT deal damage yet
    const startEvents = stepTicks(room, 1, 50);
    expect(golem.state).toBe('telegraph');
    expect(startEvents.some((e) => e.type === 'boss_telegraph')).toBe(true);
    expect(hero.hp).toBe(hero.maxHp);

    // Step 16 ticks (800ms) -> still telegraphing, no damage yet
    stepTicks(room, 16, 50);
    expect(hero.hp).toBe(hero.maxHp);

    // Trigger dash right before impact to gain i-frames (260ms)
    expect(applyPlayerAction(room, 'p1', 'dash', { aimX: 0, aimZ: 0 })).toBe(true);
    // Keep hero inside slam radius to prove i-frames (not distance) negated the hit
    hero.x = golem.telegraphX;
    hero.z = golem.telegraphZ;
    hero.dashRemainingMs = 0;

    const impactEvents = stepTicks(room, 2, 50);
    expect(hero.hp).toBe(hero.maxHp);
    expect(impactEvents.some((e) => e.type === 'hit' && e.targetKind === 'player' && e.evaded === true)).toBe(true);

    // Second telegraph WITHOUT dash deals full damage (24)
    golem.state = 'telegraph';
    golem.telegraphRemainingMs = 100;
    golem.telegraphX = hero.x;
    golem.telegraphZ = hero.z;
    golem.telegraphRadius = 3.2;
    hero.iframeRemainingMs = 0;

    stepTicks(room, 3, 50);
    expect(hero.hp).toBe(hero.maxHp - SKYRIFT_DATA.enemies.crystal_golem.damage);
  });

  it('instantly KOs enemies knocked off the island cliff edge and drops a collectible relic on the rim', () => {
    const room = createRoomState('CLIF');
    const knight = addPlayerToRoom(room, { id: 'p1', name: 'Knight', classId: 'sky_knight' })!;
    enterSunbloom(room, 'p1');
    room.enemies.clear();

    const radius = SKYRIFT_DATA.zones.sunbloom_ring1.radius; // 24
    knight.x = radius - 3.2;
    knight.z = 0;
    const golem = placeEnemy(room, 'g1', 'crystal_golem', radius - 1.2, 0);

    // Gale Bash (+X) knocks golem off the cliff (> 24 + 1.2 = 25.2)
    expect(applyPlayerAction(room, 'p1', 'skill1', { aimX: 1, aimZ: 0 })).toBe(true);
    const events = stepTicks(room, 10, 50);

    expect(room.enemies.has('g1')).toBe(false);
    const ko = events.find((e) => e.type === 'enemy_ko');
    expect(ko).toBeDefined();
    if (ko && ko.type === 'enemy_ko') {
      expect(ko.reason).toBe('cliff_knockback');
    }
    // Crystal golem has 1.0 relicDropChance; drop is clamped inside island rim so knight can collect it
    const pickup = events.find((e) => e.type === 'relic_pickup');
    if (pickup && pickup.type === 'relic_pickup') {
      expect(Math.hypot(pickup.x, pickup.z)).toBeLessThanOrEqual(radius - 1.4);
      expect(knight.carriedRelics).toBe(1);
    } else {
      expect(room.relicDrops.size).toBe(1);
      const drop = Array.from(room.relicDrops.values())[0];
      expect(Math.hypot(drop.x, drop.z)).toBeLessThanOrEqual(radius - 1.4);
    }
  });

  it('runs the full Sky-Haven -> Sunbloom -> Relic Pickup -> Fly Home banking & summary loop', () => {
    const room = createRoomState('LOOP');
    const p1 = addPlayerToRoom(room, { id: 'p1', name: 'Tanner', classId: 'sky_knight' })!;

    // Launching from Sky-Haven dock spawns 5 Moss Sprites + 2 Crystal Golems
    enterSunbloom(room, 'p1');
    expect(room.enemies.size).toBe(7);
    const snap = getWorldSnapshot(room);
    expect(snap.enemies.filter((e) => e.kind === 'moss_sprite')).toHaveLength(5);
    expect(snap.enemies.filter((e) => e.kind === 'crystal_golem')).toHaveLength(2);

    // Defeat a Crystal Golem (100% relic drop) and pick up the Sunstone Shard
    room.enemies.clear();
    p1.x = 0;
    p1.z = 0;
    p1.hp = 50; // damaged
    placeEnemy(room, 'g1', 'crystal_golem', 0, -1.8, 15);
    applyPlayerAction(room, 'p1', 'basic', { aimX: 0, aimZ: -1 });
    expect(room.enemies.size).toBe(0);
    expect(room.relicDrops.size).toBe(1);

    const drop = Array.from(room.relicDrops.values())[0];
    p1.x = drop.x;
    p1.z = drop.z;
    const pickupEvents = stepTicks(room, 1, 50);
    expect(pickupEvents.some((e) => e.type === 'relic_pickup')).toBe(true);
    expect(p1.carriedRelics).toBe(1);
    expect(p1.bankedRelics).toBe(0);

    // Return via Fly Home -> banks relics, heals to full, emits expedition_summary
    expect(applyPlayerInteract(room, 'p1', 'fly_home')).toBe(true);
    const { events, expeditionSummary } = stepRoom(room, 50);
    expect(room.zoneId).toBe('sky_haven');
    expect(p1.carriedRelics).toBe(0);
    expect(p1.bankedRelics).toBe(1);
    expect(p1.hp).toBe(p1.maxHp);
    expect(expeditionSummary).not.toBeNull();
    expect(expeditionSummary?.outcome).toBe('banked');
    expect(expeditionSummary?.relicsBankedThisRun).toBe(1);
    expect(events.some((e) => e.type === 'zone_change' && e.toZone === 'sky_haven')).toBe(true);
  });

  it('safely respawns downed solo player at Sky-Haven after 2.5s without deadlocking', () => {
    const room = createRoomState('SAFE');
    const p1 = addPlayerToRoom(room, { id: 'p1', name: 'Solo', classId: 'tide_weaver' })!;
    enterSunbloom(room, 'p1');
    room.enemies.clear();

    p1.carriedRelics = 3;
    p1.bankedRelics = 4;
    p1.hp = 10;
    p1.iframeRemainingMs = 0;

    const golem = placeEnemy(room, 'g1', 'crystal_golem', p1.x, p1.z - 1.5);
    golem.state = 'telegraph';
    golem.telegraphRemainingMs = 50;
    golem.telegraphX = p1.x;
    golem.telegraphZ = p1.z;
    golem.telegraphRadius = 3.2;

    // Impact downs player
    stepTicks(room, 1, 50);
    expect(p1.alive).toBe(false);
    expect(p1.respawnRemainingMs).toBe(2500);

    // Advance 2.6 seconds -> auto-returns to Sky-Haven, revived at full HP, 50% wipe bank rule (floor(3 * 0.5) = 1 -> 5)
    stepTicks(room, 52, 50);
    expect(room.zoneId).toBe('sky_haven');
    expect(p1.alive).toBe(true);
    expect(p1.hp).toBe(p1.maxHp);
    expect(p1.carriedRelics).toBe(0);
    expect(p1.bankedRelics).toBe(5);
  });
});
