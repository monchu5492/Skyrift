import { describe, expect, it } from 'vitest';
import {
  SKYRIFT_DATA,
  addPlayerToRoom,
  applyCraftItem,
  applyDockChoice,
  applyEquipItem,
  applyPlayerAction,
  applyPlayerInteract,
  applyUpgradeStation,
  computeEffectiveAttackDamage,
  computeEffectiveCooldownMs,
  computeEffectiveMaxHp,
  createRoomState,
  damageBoss,
  getWorldSnapshot,
  parseClientMessage,
  resolvePlayerSaveKey,
  spawnSunstoneColossus,
  stepRoom,
} from '../index.js';
import type { CombatEvent, RoomState } from '../index.js';

function stepTicks(room: RoomState, ticks: number, dtMs = 50): CombatEvent[] {
  const events: CombatEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const res = stepRoom(room, dtMs);
    events.push(...res.events);
  }
  return events;
}

function launchToSunbloom(room: RoomState, playerId: string): void {
  const p = room.players.get(playerId)!;
  const dock = SKYRIFT_DATA.zones.sky_haven.dockPortal!;
  p.x = dock.x;
  p.z = dock.z;
  expect(applyPlayerInteract(room, playerId)).toBe(true);
  expect(room.zoneId).toBe('sunbloom_ring1');
}

describe('Milestone 2 — Sunstone Colossus Tide Boss', () => {
  it('spawns automatically when the anchor wave is cleared and has 1400 HP on Ring 1', () => {
    const room = createRoomState('BOSS');
    const p1 = addPlayerToRoom(room, { id: 'p1', name: 'Knight', classId: 'sky_knight' })!;
    launchToSunbloom(room, 'p1');
    expect(room.boss).toBeNull();
    expect(room.enemies.size).toBe(7);

    // Leave 1 low-HP enemy and finish it to clear the anchor wave
    const [lastEnemy] = Array.from(room.enemies.values());
    room.enemies.clear();
    room.enemies.set(lastEnemy.id, lastEnemy);
    lastEnemy.hp = 5;
    p1.x = lastEnemy.x;
    p1.z = lastEnemy.z + 1.2;

    expect(applyPlayerAction(room, 'p1', 'basic', { aimX: 0, aimZ: -1 })).toBe(true);
    const { events } = stepRoom(room, 50);

    expect(room.boss).not.toBeNull();
    expect(room.boss?.bossId).toBe('sunstone_colossus');
    expect(room.boss?.maxHp).toBe(1400);
    expect(room.boss?.phase).toBe(1);
    expect(room.boss?.x).toBeCloseTo(0, 2);
    expect(room.boss?.z).toBeCloseTo(-12, 2);
    expect(events.some((e) => e.type === 'boss_spawn' && e.maxHp === 1400)).toBe(true);
  });

  it('can be awakened early at the Boss Altar (0, -12) and is immune to knockback', () => {
    const room = createRoomState('ALTR');
    const p1 = addPlayerToRoom(room, { id: 'p1', name: 'Knight', classId: 'sky_knight' })!;
    launchToSunbloom(room, 'p1');

    p1.x = 0;
    p1.z = -12;
    expect(applyPlayerInteract(room, 'p1', 'boss_altar')).toBe(true);
    expect(room.boss).not.toBeNull();

    const startX = room.boss!.x;
    const startZ = room.boss!.z;
    // Gale Bash (11 knockback) should damage boss without knocking it back
    p1.x = 0;
    p1.z = -9.5;
    expect(applyPlayerAction(room, 'p1', 'skill1', { aimX: 0, aimZ: -1 })).toBe(true);
    expect(room.boss!.hp).toBeLessThan(1400);
    expect(room.boss!.x).toBe(startX);
    expect(room.boss!.z).toBe(startZ);
  });

  it('transitions to Phase 2 at <=50% HP with 1500ms invulnerability and activates 2 crystal weakpoints', () => {
    const room = createRoomState('PHS2');
    addPlayerToRoom(room, { id: 'p1', name: 'Hero', classId: 'sky_knight' });
    launchToSunbloom(room, 'p1');
    room.enemies.clear();

    const boss = spawnSunstoneColossus(room)!;
    // Finish intro (2000ms)
    stepTicks(room, 41, 50);
    expect(boss.state).toBe('chase');

    // Deal 700 damage -> drops to 700/1400 (50%) -> triggers Phase 2!
    expect(damageBoss(room, 'p1', 700)).toBe(true);
    const transitionEvents = stepRoom(room, 50).events;
    expect(boss.phase).toBe(2);
    expect(boss.state).toBe('phase_transition');
    expect(boss.invulnerableRemainingMs).toBeGreaterThan(0);
    expect(boss.weakpoints).toHaveLength(2);
    expect(boss.weakpoints.every((wp) => wp.active && !wp.shattered && wp.hp === 160)).toBe(true);
    expect(transitionEvents.some((e) => e.type === 'boss_phase' && e.phase === 2)).toBe(true);

    // Hits during invulnerability deal 0 damage
    const hpDuringInvuln = boss.hp;
    expect(damageBoss(room, 'p1', 100)).toBe(false);
    expect(boss.hp).toBe(hpDuringInvuln);

    // After 1500ms invulnerability ends, hitting left_shoulder weakpoint deals 2x damage
    stepTicks(room, 30, 50);
    expect(boss.invulnerableRemainingMs).toBe(0);
    const leftWp = boss.weakpoints.find((w) => w.position === 'left_shoulder')!;
    const hpBeforeWp = boss.hp;
    expect(damageBoss(room, 'p1', 80, 'basic', { x: leftWp.x, z: leftWp.z }, 0)).toBe(true);
    // 80 * 2 = 160 -> shatters left_shoulder immediately -> 2500ms stagger!
    expect(boss.hp).toBe(hpBeforeWp - 160);
    expect(leftWp.shattered).toBe(true);
    expect(boss.state).toBe('staggered');
    expect(boss.staggerRemainingMs).toBe(2500);

    // While staggered, boss takes 1.5x damage (100 * 1.5 = 150)
    const hpBeforeStaggerHit = boss.hp;
    expect(damageBoss(room, 'p1', 100)).toBe(true);
    expect(boss.hp).toBe(hpBeforeStaggerHit - 150);

    // Shattering second crystal triggers 4000ms stagger!
    const chestWp = boss.weakpoints.find((w) => w.position === 'chest')!;
    expect(damageBoss(room, 'p1', 80, 'basic', { x: chestWp.x, z: chestWp.z }, 0)).toBe(true);
    expect(chestWp.shattered).toBe(true);
    expect(boss.staggerRemainingMs).toBe(4000);
    const shatterEvents = stepRoom(room, 50).events;
    expect(
      shatterEvents.some(
        (e) => e.type === 'weakpoint_shattered' && e.bothShattered === true && e.staggerMs === 4000,
      ),
    ).toBe(true);
  });

  it('executes Ground Slam expanding-ring telegraph + knockback and Rotating Solar Beam with alternating direction', () => {
    const room = createRoomState('ATKS');
    const p1 = addPlayerToRoom(room, { id: 'p1', name: 'Tank', classId: 'sky_knight' })!;
    launchToSunbloom(room, 'p1');
    room.enemies.clear();

    const boss = spawnSunstoneColossus(room)!;
    stepTicks(room, 41, 50); // past intro

    // Position player within Ground Slam range and force slam ready
    p1.x = boss.x;
    p1.z = boss.z + 4.0;
    p1.iframeRemainingMs = 0;
    boss.slamCooldownMs = 0;
    boss.beamCooldownMs = 9999;

    const slamStartEvents = stepTicks(room, 1, 50);
    expect(boss.state).toBe('telegraph');
    expect(boss.activeAttack).toBe('ground_slam');
    expect(
      slamStartEvents.some(
        (e) => e.type === 'boss_attack' && e.attackId === 'ground_slam' && e.phase === 'telegraph',
      ),
    ).toBe(true);

    // Snapshot includes slam_ring telegraph
    const snapSlam = getWorldSnapshot(room);
    expect(snapSlam.telegraphs?.some((t) => t.kind === 'slam_ring')).toBe(true);

    // Advance 1300ms to impact -> deals 34 damage and pushes player outward
    const zBeforeSlam = p1.z;
    const slamImpactEvents = stepTicks(room, 26, 50);
    expect(p1.hp).toBe(p1.maxHp - 34);
    expect(p1.z).toBeGreaterThan(zBeforeSlam);
    expect(
      slamImpactEvents.some(
        (e) => e.type === 'boss_attack' && e.attackId === 'ground_slam' && e.phase === 'impact',
      ),
    ).toBe(true);

    // Now test Rotating Solar Beam + alternating direction
    boss.state = 'chase';
    boss.slamCooldownMs = 9999;
    boss.beamCooldownMs = 0;
    const dirBefore = boss.beamDirection;
    p1.x = boss.x;
    p1.z = boss.z + 10;
    p1.hp = p1.maxHp;

    stepTicks(room, 1, 50);
    expect(boss.state).toBe('telegraph');
    expect(boss.activeAttack).toBe('solar_beam');
    expect(getWorldSnapshot(room).telegraphs?.some((t) => t.kind === 'beam_sweep' && !t.active)).toBe(true);

    // Past 1100ms telegraph -> active beam sweeps 180 deg over 3000ms
    stepTicks(room, 23, 50);
    expect(boss.state).toBe('attacking');
    expect(getWorldSnapshot(room).telegraphs?.some((t) => t.kind === 'beam_sweep' && t.active)).toBe(true);

    // Complete 3000ms sweep -> direction flips for next cast
    stepTicks(room, 60, 50);
    expect(boss.beamDirection).toBe(dirBefore * -1);
  });

  it('drops ring-scaled shared loot, unlocks sunstone_colossus trophy, and activates Dock Beacon on defeat', () => {
    const room = createRoomState('DROP');
    const p1 = addPlayerToRoom(room, { id: 'p1', name: 'A', classId: 'sky_knight' })!;
    const p2 = addPlayerToRoom(room, { id: 'p2', name: 'B', classId: 'gale_tamer' })!;
    launchToSunbloom(room, 'p1');
    room.enemies.clear();

    const boss = spawnSunstoneColossus(room)!;
    stepTicks(room, 41, 50);
    boss.hp = 50;

    expect(damageBoss(room, 'p1', 100)).toBe(true);
    const { events, dockBeaconBroadcast } = stepRoom(room, 50);

    expect(room.boss).toBeNull();
    expect(room.unlockedTrophies).toContain('sunstone_colossus');
    expect(events.some((e) => e.type === 'boss_defeated' && e.trophy === 'sunstone_colossus')).toBe(true);

    // Shared drops on Ring 1 (1.0x): 1 core, 6 amber, 10 shards for BOTH party members
    for (const p of [p1, p2]) {
      expect(p.carriedMaterials.sunstone_core).toBe(1);
      expect(p.carriedMaterials.amber_shard).toBe(6);
      expect(p.carriedMaterials.sunstone_shard).toBe(10);
      expect(p.carriedRelics).toBe(10);
    }

    expect(room.dockBeacon?.active).toBe(true);
    expect(room.dockBeacon?.ring).toBe(1);
    expect(room.dockBeacon?.nextRing).toBe(2);
    expect(room.dockBeacon?.sailDeeperLocked).toBe(false);
    expect(dockBeaconBroadcast?.active).toBe(true);
  });
});

describe('Milestone 2 — Deep Drift Rings 1–4, Dock Beacon & 50% Wipe Banking', () => {
  it('scales Ring 2–4 enemies & boss HP, gates deeper rings by Skiff Dock level, and keeps carried loot unbanked on sail_deeper', () => {
    const room = createRoomState('DRFT');
    const p1 = addPlayerToRoom(room, { id: 'p1', name: 'Scout', classId: 'gale_tamer' })!;
    launchToSunbloom(room, 'p1');
    room.enemies.clear();

    // Defeat Ring 1 boss
    const boss1 = spawnSunstoneColossus(room)!;
    boss1.hp = 10;
    damageBoss(room, 'p1', 50);

    // Move to Dock Beacon at (0, -18) and sail_deeper -> Ring 2
    p1.x = 0;
    p1.z = -18;
    const res1 = applyDockChoice(room, 'p1', 'sail_deeper');
    expect(res1.ok).toBe(true);
    expect(room.zoneId).toBe('sunbloom_ring2');
    expect(room.currentRing).toBe(2);
    expect(room.bestDeepDriftRing).toBe(2);
    // Carried loot stays unbanked!
    expect(p1.carriedMaterials.sunstone_core).toBe(1);
    expect(p1.bankedMaterials.sunstone_core).toBe(0);

    // Ring 2 enemy HP scaled by 1.35x
    const sprite = Array.from(room.enemies.values()).find((e) => e.kind === 'moss_sprite')!;
    expect(sprite.maxHp).toBe(Math.round(SKYRIFT_DATA.enemies.moss_sprite.maxHp * 1.35));

    // Defeat Ring 2 boss (1.3x HP = 1820)
    room.enemies.clear();
    const boss2 = spawnSunstoneColossus(room)!;
    expect(boss2.maxHp).toBe(Math.round(1400 * 1.3));
    boss2.hp = 10;
    damageBoss(room, 'p1', 50);

    // Skiff Dock Lv 1 locks Ring 3 with ring_locked
    expect(room.dockBeacon?.sailDeeperLocked).toBe(true);
    expect(room.dockBeacon?.lockReason).toBe('ring_locked');
    p1.x = 0;
    p1.z = -18;
    const lockedRes = applyDockChoice(room, 'p1', 'sail_deeper');
    expect(lockedRes.ok).toBe(false);
    expect(lockedRes.code).toBe('ring_locked');

    // Upgrade Skiff Dock to Lv 3 (simulating hub upgrade) -> allows Ring 3 -> Ring 4, then rejects max_ring
    room.stations.skiff_dock = 3;
    expect(applyDockChoice(room, 'p1', 'sail_deeper').ok).toBe(true);
    expect(room.zoneId).toBe('sunbloom_ring3');
    room.enemies.clear();
    const boss3 = spawnSunstoneColossus(room)!;
    expect(boss3.maxHp).toBe(Math.round(1400 * 1.7));
    boss3.hp = 10;
    damageBoss(room, 'p1', 50);

    p1.x = 0;
    p1.z = -18;
    expect(applyDockChoice(room, 'p1', 'sail_deeper').ok).toBe(true);
    expect(room.zoneId).toBe('sunbloom_ring4');
    room.enemies.clear();
    const boss4 = spawnSunstoneColossus(room)!;
    expect(boss4.maxHp).toBe(Math.round(1400 * 2.2));
    boss4.hp = 10;
    damageBoss(room, 'p1', 50);

    expect(room.dockBeacon?.lockReason).toBe('max_ring');
    p1.x = 0;
    p1.z = -18;
    const maxRes = applyDockChoice(room, 'p1', 'sail_deeper');
    expect(maxRes.ok).toBe(false);
    expect(maxRes.code).toBe('max_ring');
  });

  it('auto-flies home and banks 100% after the 30s Dock Beacon timeout', () => {
    const room = createRoomState('TIME');
    const p1 = addPlayerToRoom(room, { id: 'p1', name: 'Hero', classId: 'sky_knight' })!;
    launchToSunbloom(room, 'p1');
    room.enemies.clear();

    const boss = spawnSunstoneColossus(room)!;
    boss.hp = 10;
    damageBoss(room, 'p1', 50);
    expect(room.dockBeacon?.remainingMs).toBe(30000);

    // Advance 30.1 seconds -> auto fly_home
    stepTicks(room, 602, 50);
    expect(room.zoneId).toBe('sky_haven');
    expect(p1.carriedMaterials.sunstone_core).toBe(0);
    expect(p1.bankedMaterials.sunstone_core).toBe(1);
    expect(p1.bankedMaterials.amber_shard).toBe(6);
    expect(p1.bankedMaterials.sunstone_shard).toBe(10);
  });

  it('banks exactly 50% rounded down (floor) of unbanked materials on a party wipe', () => {
    const room = createRoomState('WIPE');
    const p1 = addPlayerToRoom(room, { id: 'p1', name: 'Solo', classId: 'tide_weaver' })!;
    launchToSunbloom(room, 'p1');
    room.enemies.clear();

    p1.carriedMaterials.sunstone_shard = 9;
    p1.carriedRelics = 9;
    p1.carriedMaterials.amber_shard = 5;
    p1.carriedMaterials.sunstone_core = 1; // floor(0.5) = 0

    p1.alive = false;
    p1.hp = 0;
    p1.respawnRemainingMs = 50;

    const { expeditionSummary } = stepRoom(room, 100);
    expect(room.zoneId).toBe('sky_haven');
    expect(expeditionSummary?.outcome).toBe('wiped');
    expect(expeditionSummary?.relicsBankedThisRun).toBe(4);
    expect(p1.bankedMaterials.sunstone_shard).toBe(4);
    expect(p1.bankedMaterials.amber_shard).toBe(2);
    expect(p1.bankedMaterials.sunstone_core).toBe(0);
    expect(p1.carriedMaterials.sunstone_shard).toBe(0);
  });
});

describe('Milestone 2 — Forge Crafting (24 Recipes), Gear Formulas & Hub Upgrades', () => {
  it('validates all 24 recipes, crafting constraints, equip rules, stat formulas, and station upgrades', () => {
    expect(Object.keys(SKYRIFT_DATA.forgeRecipes)).toHaveLength(24);

    const room = createRoomState('FORG');
    const knight = addPlayerToRoom(room, { id: 'p1', name: 'Smith', classId: 'sky_knight' })!;

    // Unknown recipe
    expect(applyCraftItem(room, 'p1', 'does_not_exist').code).toBe('unknown_recipe');
    // Wrong class
    expect(applyCraftItem(room, 'p1', 'gale_tamer_weapon_t1').code).toBe('wrong_class');
    // Forge level too low for T2
    expect(applyCraftItem(room, 'p1', 'sky_knight_weapon_t2').code).toBe('forge_level_too_low');
    // Insufficient materials for T1
    expect(applyCraftItem(room, 'p1', 'sky_knight_weapon_t1').code).toBe('insufficient_materials');

    // Give materials to craft T1 weapon + T1 armor + upgrade Forge to Lv 2
    knight.bankedMaterials.sunstone_shard = 200;
    knight.bankedMaterials.sunwood = 200;
    knight.bankedMaterials.amber_shard = 200;
    knight.bankedMaterials.bloom_herb = 200;
    knight.bankedMaterials.sunstone_core = 20;

    // Craft T1 weapon — does NOT auto-equip
    expect(applyCraftItem(room, 'p1', 'sky_knight_weapon_t1').ok).toBe(true);
    expect(knight.craftedItems).toContain('sky_knight_weapon_t1');
    expect(knight.equippedGear.weapon).toBeNull();
    // Already crafted check
    expect(applyCraftItem(room, 'p1', 'sky_knight_weapon_t1').code).toBe('already_crafted');

    // Wrong slot on equip
    expect(applyEquipItem(room, 'p1', 'sky_knight_weapon_t1', 'armor').code).toBe('wrong_slot');
    // Not crafted check
    expect(applyEquipItem(room, 'p1', 'sky_knight_armor_t1', 'armor').code).toBe('not_crafted');

    // Equip T1 weapon + craft & equip T1 armor
    expect(applyEquipItem(room, 'p1', 'sky_knight_weapon_t1', 'weapon').ok).toBe(true);
    expect(applyCraftItem(room, 'p1', 'sky_knight_armor_t1').ok).toBe(true);
    expect(applyEquipItem(room, 'p1', 'sky_knight_armor_t1', 'armor').ok).toBe(true);

    const baseAtk = SKYRIFT_DATA.classes.sky_knight.basicAttack.damage;
    const t1Wep = SKYRIFT_DATA.forgeRecipes.sky_knight_weapon_t1;
    const t1Arm = SKYRIFT_DATA.forgeRecipes.sky_knight_armor_t1;
    expect(computeEffectiveAttackDamage(knight, baseAtk, SKYRIFT_DATA)).toBe(
      baseAtk + (t1Wep.bonuses.attackDamageAdd ?? 0),
    );
    expect(computeEffectiveMaxHp(knight, SKYRIFT_DATA)).toBe(
      SKYRIFT_DATA.classes.sky_knight.maxHp + (t1Arm.bonuses.maxHpAdd ?? 0),
    );
    expect(knight.maxHp).toBe(computeEffectiveMaxHp(knight, SKYRIFT_DATA));

    // Upgrade Forge Lv 1 -> Lv 2 -> Lv 3, then reject max_level
    expect(applyUpgradeStation(room, 'p1', 'forge').ok).toBe(true);
    expect(room.stations.forge).toBe(2);
    expect(applyUpgradeStation(room, 'p1', 'forge').ok).toBe(true);
    expect(room.stations.forge).toBe(3);
    expect(applyUpgradeStation(room, 'p1', 'forge').code).toBe('max_level');

    // Craft & equip T3 weapon + T3 armor to verify multiplier & cooldown reduction formula
    expect(applyCraftItem(room, 'p1', 'sky_knight_weapon_t3').ok).toBe(true);
    expect(applyEquipItem(room, 'p1', 'sky_knight_weapon_t3', 'weapon').ok).toBe(true);
    expect(applyCraftItem(room, 'p1', 'sky_knight_armor_t3').ok).toBe(true);
    expect(applyEquipItem(room, 'p1', 'sky_knight_armor_t3', 'armor').ok).toBe(true);

    const t3Wep = SKYRIFT_DATA.forgeRecipes.sky_knight_weapon_t3;
    const t3Arm = SKYRIFT_DATA.forgeRecipes.sky_knight_armor_t3;
    const expectedDmg = Math.round(
      (baseAtk + (t3Wep.bonuses.attackDamageAdd ?? 0)) * (t3Wep.bonuses.attackDamageMultiplier ?? 1),
    );
    expect(computeEffectiveAttackDamage(knight, baseAtk, SKYRIFT_DATA)).toBe(expectedDmg);
    const totalCdr = (t3Wep.bonuses.cooldownReduction ?? 0) + (t3Arm.bonuses.cooldownReduction ?? 0);
    const expectedCd = Math.round(1000 * (1 - totalCdr));
    expect(computeEffectiveCooldownMs(knight, 1000, SKYRIFT_DATA)).toBe(expectedCd);

    // Dash cooldown is unaffected by gear cooldownReduction
    applyPlayerAction(room, 'p1', 'dash');
    expect(knight.cooldowns.dash).toBe(SKYRIFT_DATA.classes.sky_knight.dash.cooldownMs);

    // Cannot craft outside Sky-Haven
    launchToSunbloom(room, 'p1');
    expect(applyCraftItem(room, 'p1', 'sky_knight_weapon_t2').code).toBe('not_in_haven');
    expect(applyUpgradeStation(room, 'p1', 'skiff_dock').code).toBe('not_in_haven');
  });

  it('parses Milestone 2 protocol messages and resolves playerKey safely', () => {
    const validKey = 'k_AbCdEfGh1234567890';
    expect(
      parseClientMessage(
        JSON.stringify({
          type: 'join',
          roomCode: 'm2aa',
          name: 'Tanner',
          playerKey: validKey,
        }),
      ),
    ).toEqual({
      type: 'join',
      roomCode: 'M2AA',
      name: 'Tanner',
      playerKey: validKey,
    });
    expect(resolvePlayerSaveKey(validKey, 'Tanner')).toBe(validKey);
    expect(resolvePlayerSaveKey('bad-key', '  Tanner  ')).toBe('name:tanner');

    expect(parseClientMessage({ type: 'dock_choice', choice: 'sail_deeper' })).toEqual({
      type: 'dock_choice',
      choice: 'sail_deeper',
    });
    expect(parseClientMessage({ type: 'craft_item', recipeId: 'sky_knight_weapon_t1' })).toEqual({
      type: 'craft_item',
      recipeId: 'sky_knight_weapon_t1',
    });
    expect(parseClientMessage({ type: 'upgrade_station', stationId: 'skiff_dock' })).toEqual({
      type: 'upgrade_station',
      stationId: 'skiff_dock',
    });
    expect(
      parseClientMessage({ type: 'equip_item', itemId: 'sky_knight_weapon_t1', slot: 'weapon' }),
    ).toEqual({
      type: 'equip_item',
      itemId: 'sky_knight_weapon_t1',
      slot: 'weapon',
    });
    expect(parseClientMessage({ type: 'request_hub_state' })).toEqual({
      type: 'request_hub_state',
    });
  });
});
