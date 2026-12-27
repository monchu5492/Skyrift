import {
  MATERIAL_IDS,
  SKYRIFT_DATA,
  createEmptyMaterials,
  getZoneRing,
  isSunbloomZone,
  normalizeMaterials,
} from './data.js';
import { resolvePlayerSaveKey } from './protocol.js';
import type {
  ActionResultErrorCode,
  ActionResultPayload,
  ActionType,
  BossAttackId,
  BossSnapshot,
  BossState,
  BossWeakpointState,
  ClassId,
  CombatEvent,
  DeepDriftRingConfig,
  DeployableState,
  DockBeaconLockReason,
  DockBeaconState,
  DockChoice,
  EnemyKind,
  EnemyState,
  EquippedGear,
  ExpeditionSummary,
  GearSlot,
  HubPlayerState,
  HubState,
  HubStationsState,
  HubWorldState,
  MaterialBag,
  MaterialId,
  PersistenceBackend,
  PlayerState,
  ProjectileState,
  RelicDropState,
  RoomState,
  RoomSummary,
  SkyriftData,
  SnapshotTelegraph,
  StationId,
  Vec2,
  WorldSnapshot,
  ZoneId,
} from './types.js';

const PLAYER_BOUNDARY_MARGIN = 0.6;
const ENEMY_BOUNDARY_MARGIN = 0.5;
const CLIFF_KO_OFFSET = 1.2;
const KNOCKBACK_VELOCITY_MULT = 2.2;
const KNOCKBACK_DAMPING = 5.0;
const RELIC_PICKUP_RADIUS = 1.6;
const RELIC_LIFETIME_MS = 60_000;
const RESPAWN_DURATION_MS = 2500;
const PORTAL_INTERACT_BUFFER = 0.8;
const ENEMY_HIT_RADIUS = 0.9;
const BOSS_CONTACT_COOLDOWN_MS = 800;

export interface HydratedPlayerOptions {
  saveKey?: string;
  bankedMaterials?: Partial<Record<string, number>>;
  craftedItems?: string[];
  equippedGear?: Partial<EquippedGear>;
  xp?: number;
  level?: number;
}

export interface AddPlayerOptions {
  id: string;
  name: string;
  classId?: ClassId;
  saveKey?: string;
  hydrated?: HydratedPlayerOptions;
}

export interface HydratedWorldOptions {
  stations?: Partial<HubStationsState>;
  unlockedTrophies?: string[];
  bestDeepDriftRing?: number;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

function nextRandom(room: RoomState): number {
  let x = room.rngState | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  room.rngState = (x >>> 0) || 1;
  return (room.rngState >>> 0) / 4294967296;
}

function nextId(room: RoomState, prefix: string): string {
  room.nextEntityId += 1;
  return `${prefix}_${room.nextEntityId}`;
}

function clampToCircle(x: number, z: number, maxRadius: number): Vec2 {
  const dist = Math.hypot(x, z);
  if (dist <= maxRadius || dist === 0) return { x, z };
  const scale = maxRadius / dist;
  return { x: x * scale, z: z * scale };
}

function normalizeDir(dx: number, dz: number, fallbackAngle: number): Vec2 {
  const len = Math.hypot(dx, dz);
  if (len > 1e-4) {
    return { x: dx / len, z: dz / len };
  }
  return { x: Math.sin(fallbackAngle), z: Math.cos(fallbackAngle) };
}

function angleDiffRad(a: number, b: number): number {
  let diff = (a - b) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff);
}

function emitEvent(room: RoomState, event: CombatEvent): void {
  room.pendingEvents.push(event);
}

function markPlayerDirty(room: RoomState, playerId: string): void {
  room.dirtyPlayerIds.add(playerId);
}

function markWorldDirty(room: RoomState): void {
  room.dirtyWorldPersistence = true;
}

function getRingConfig(room: RoomState, ringOverride?: number): DeepDriftRingConfig {
  const ring = ringOverride ?? (room.currentRing > 0 ? room.currentRing : 1);
  return (
    room.data.deepDrift.rings[String(ring)] ??
    room.data.deepDrift.rings['1']
  );
}

function syncRelicMirrorFromMaterials(player: PlayerState): void {
  player.carriedRelics = player.carriedMaterials.sunstone_shard;
  player.bankedRelics = player.bankedMaterials.sunstone_shard;
}

function syncMaterialsFromRelicMirror(player: PlayerState): void {
  // If external code or a Milestone 1 test directly incremented carriedRelics / bankedRelics,
  // propagate the higher value without clobbering direct bankedMaterials.sunstone_shard writes.
  if (player.carriedRelics > player.carriedMaterials.sunstone_shard) {
    player.carriedMaterials.sunstone_shard = Math.floor(player.carriedRelics);
  } else {
    player.carriedRelics = player.carriedMaterials.sunstone_shard;
  }
  if (player.bankedRelics > player.bankedMaterials.sunstone_shard) {
    player.bankedMaterials.sunstone_shard = Math.floor(player.bankedRelics);
  } else {
    player.bankedRelics = player.bankedMaterials.sunstone_shard;
  }
}

export function getEquippedRecipes(player: PlayerState, data: SkyriftData) {
  const recipes = [];
  for (const slot of ['weapon', 'armor'] as const) {
    const itemId = player.equippedGear[slot];
    if (!itemId) continue;
    const recipe = data.forgeRecipes[itemId];
    if (recipe && recipe.classId === player.classId && recipe.slot === slot) {
      recipes.push(recipe);
    }
  }
  return recipes;
}

export function computeEffectiveMaxHp(player: PlayerState, data: SkyriftData): number {
  const classDef = data.classes[player.classId];
  let maxHpAdd = 0;
  for (const recipe of getEquippedRecipes(player, data)) {
    maxHpAdd += recipe.bonuses.maxHpAdd ?? 0;
  }
  return classDef.maxHp + (player.level - 1) * 10 + maxHpAdd;
}

export function computeEffectiveAttackDamage(
  player: PlayerState,
  baseDamage: number,
  data: SkyriftData,
): number {
  let add = 0;
  let mult = 1;
  for (const recipe of getEquippedRecipes(player, data)) {
    add += recipe.bonuses.attackDamageAdd ?? 0;
    if (recipe.bonuses.attackDamageMultiplier !== undefined) {
      mult *= recipe.bonuses.attackDamageMultiplier;
    }
  }
  return Math.round((baseDamage + add) * mult);
}

export function computeEffectiveCooldownMs(
  player: PlayerState,
  baseCooldownMs: number,
  data: SkyriftData,
): number {
  let cdr = 0;
  for (const recipe of getEquippedRecipes(player, data)) {
    cdr += recipe.bonuses.cooldownReduction ?? 0;
  }
  const capped = Math.min(data.gearRules.maxCooldownReduction, Math.max(0, cdr));
  return Math.round(baseCooldownMs * (1 - capped));
}

function recomputePlayerStats(player: PlayerState, data: SkyriftData, healToFull = false): void {
  const newMaxHp = computeEffectiveMaxHp(player, data);
  const delta = newMaxHp - player.maxHp;
  player.maxHp = newMaxHp;
  if (healToFull) {
    player.hp = newMaxHp;
  } else if (delta > 0) {
    player.hp = Math.min(newMaxHp, player.hp + delta);
  } else {
    player.hp = Math.min(newMaxHp, player.hp);
  }
}

export function createRoomState(roomCode: string, data: SkyriftData = SKYRIFT_DATA): RoomState {
  const defaultZone = data.simulation.defaultZone;
  return {
    roomCode,
    zoneId: defaultZone,
    currentRing: getZoneRing(defaultZone, data),
    tick: 0,
    serverTimeMs: 0,
    rngState: hashSeed(roomCode),
    nextEntityId: 0,
    waveNumber: 0,
    expeditionRelicsCollected: 0,
    expeditionKills: 0,
    stations: {
      forge: 1,
      skiff_dock: 1,
      alchemy_spire: 1,
    },
    unlockedTrophies: [],
    bestDeepDriftRing: 0,
    boss: null,
    bossSpawnedThisIsland: false,
    bossDefeatedThisIsland: false,
    dockBeacon: null,
    players: new Map(),
    enemies: new Map(),
    projectiles: new Map(),
    deployables: new Map(),
    relicDrops: new Map(),
    pendingEvents: [],
    pendingExpeditionSummary: null,
    pendingDockBeaconBroadcast: null,
    dirtyWorldPersistence: false,
    dirtyPlayerIds: new Set(),
    data,
  };
}

export function hydrateRoomWorld(room: RoomState, record: HydratedWorldOptions): void {
  if (record.stations) {
    for (const id of ['forge', 'skiff_dock', 'alchemy_spire'] as const) {
      const lv = record.stations[id];
      const maxLv = room.data.hubStations[id].maxLevel;
      if (typeof lv === 'number' && Number.isFinite(lv)) {
        room.stations[id] = Math.max(1, Math.min(maxLv, Math.floor(lv)));
      }
    }
  }
  if (Array.isArray(record.unlockedTrophies)) {
    room.unlockedTrophies = Array.from(
      new Set(record.unlockedTrophies.filter((t): t is string => typeof t === 'string' && t.length > 0)),
    );
  }
  if (typeof record.bestDeepDriftRing === 'number' && Number.isFinite(record.bestDeepDriftRing)) {
    room.bestDeepDriftRing = Math.max(
      0,
      Math.min(room.data.deepDrift.maxRing, Math.floor(record.bestDeepDriftRing)),
    );
  }
}

export function addPlayerToRoom(room: RoomState, opts: AddPlayerOptions): PlayerState | null {
  if (room.players.size >= room.data.simulation.maxPlayersPerRoom) {
    return null;
  }
  const classId: ClassId = opts.classId ?? 'sky_knight';
  const zone = room.data.zones[room.zoneId];
  const idx = room.players.size;
  const angle = (idx * Math.PI) / 2;
  const spawnOffset = idx === 0 ? 0 : 1.5;
  const spawnPos = clampToCircle(
    zone.spawn.x + Math.cos(angle) * spawnOffset,
    zone.spawn.z + Math.sin(angle) * spawnOffset,
    zone.radius - PLAYER_BOUNDARY_MARGIN,
  );

  const hydrated = opts.hydrated;
  const bankedMaterials = normalizeMaterials(hydrated?.bankedMaterials);
  const carriedMaterials = createEmptyMaterials();
  const craftedItems = Array.isArray(hydrated?.craftedItems)
    ? Array.from(
        new Set(
          hydrated.craftedItems.filter(
            (id): id is string => typeof id === 'string' && Boolean(room.data.forgeRecipes[id]),
          ),
        ),
      )
    : [];

  const equippedGear: EquippedGear = { weapon: null, armor: null };
  if (hydrated?.equippedGear) {
    for (const slot of ['weapon', 'armor'] as const) {
      const itemId = hydrated.equippedGear[slot];
      if (
        typeof itemId === 'string' &&
        craftedItems.includes(itemId) &&
        room.data.forgeRecipes[itemId]?.classId === classId &&
        room.data.forgeRecipes[itemId]?.slot === slot
      ) {
        equippedGear[slot] = itemId;
      }
    }
  }

  const level =
    typeof hydrated?.level === 'number' && Number.isFinite(hydrated.level) && hydrated.level >= 1
      ? Math.floor(hydrated.level)
      : 1;
  const xp =
    typeof hydrated?.xp === 'number' && Number.isFinite(hydrated.xp) && hydrated.xp >= 0
      ? Math.floor(hydrated.xp)
      : 0;

  const player: PlayerState = {
    id: opts.id,
    saveKey: opts.saveKey ?? hydrated?.saveKey ?? resolvePlayerSaveKey(undefined, opts.name),
    name: opts.name,
    classId,
    x: spawnPos.x,
    z: spawnPos.z,
    facing: 0,
    hp: 0,
    maxHp: 0,
    shield: 0,
    speedMult: 1,
    dashRemainingMs: 0,
    iframeRemainingMs: 0,
    cooldowns: { basic: 0, dash: 0, skill1: 0, skill2: 0 },
    carriedRelics: 0,
    bankedRelics: bankedMaterials.sunstone_shard,
    carriedMaterials,
    bankedMaterials,
    craftedItems,
    equippedGear,
    xp,
    level,
    alive: true,
    respawnRemainingMs: 0,
    moveX: 0,
    moveZ: 0,
    aimX: 0,
    aimZ: -1,
    dashDirX: 0,
    dashDirZ: -1,
    speedBuffRemainingMs: 0,
    shieldRemainingMs: 0,
    lastInputSeq: 0,
  };

  recomputePlayerStats(player, room.data, true);
  room.players.set(player.id, player);
  return player;
}

export function removePlayerFromRoom(room: RoomState, playerId: string): boolean {
  for (const [depId, dep] of room.deployables.entries()) {
    if (dep.ownerId === playerId) {
      room.deployables.delete(depId);
    }
  }
  return room.players.delete(playerId);
}

export function applySelectClass(room: RoomState, playerId: string, classId: ClassId): boolean {
  const player = room.players.get(playerId);
  if (!player) return false;
  player.classId = classId;
  // Unequip any gear that does not belong to the new class (class-locked)
  for (const slot of ['weapon', 'armor'] as const) {
    const itemId = player.equippedGear[slot];
    if (itemId && room.data.forgeRecipes[itemId]?.classId !== classId) {
      player.equippedGear[slot] = null;
    }
  }
  player.shield = 0;
  player.shieldRemainingMs = 0;
  player.cooldowns = { basic: 0, dash: 0, skill1: 0, skill2: 0 };
  recomputePlayerStats(player, room.data, true);
  markPlayerDirty(room, playerId);
  return true;
}

export function applyPlayerInput(
  room: RoomState,
  playerId: string,
  input: { moveX: number; moveZ: number; aimX?: number; aimZ?: number; seq?: number },
): void {
  const player = room.players.get(playerId);
  if (!player) return;

  const mag = Math.hypot(input.moveX, input.moveZ);
  if (mag > 1) {
    player.moveX = input.moveX / mag;
    player.moveZ = input.moveZ / mag;
  } else {
    player.moveX = input.moveX;
    player.moveZ = input.moveZ;
  }

  if (input.aimX !== undefined && input.aimZ !== undefined && Math.hypot(input.aimX, input.aimZ) > 1e-4) {
    const aimLen = Math.hypot(input.aimX, input.aimZ);
    player.aimX = input.aimX / aimLen;
    player.aimZ = input.aimZ / aimLen;
    player.facing = Math.atan2(player.aimX, player.aimZ);
  } else if (mag > 1e-4) {
    player.aimX = player.moveX / Math.max(mag, 1e-4);
    player.aimZ = player.moveZ / Math.max(mag, 1e-4);
    player.facing = Math.atan2(player.moveX, player.moveZ);
  }

  if (input.seq !== undefined) {
    player.lastInputSeq = input.seq;
  }
}

export function applyPingEmote(
  room: RoomState,
  playerId: string,
  emote: string,
  x?: number,
  z?: number,
): boolean {
  const player = room.players.get(playerId);
  if (!player) return false;
  emitEvent(room, {
    type: 'ping_emote',
    playerId,
    emote,
    x: x ?? player.x,
    z: z ?? player.z,
  });
  return true;
}

function awardXp(room: RoomState, player: PlayerState, xp: number): void {
  player.xp += xp;
  let needed = player.level * 100;
  let leveled = false;
  while (player.xp >= needed) {
    player.xp -= needed;
    player.level += 1;
    leveled = true;
    needed = player.level * 100;
  }
  if (leveled) {
    recomputePlayerStats(player, room.data, true);
  }
  markPlayerDirty(room, player.id);
}

function spawnEnemy(
  room: RoomState,
  kind: EnemyKind,
  x: number,
  z: number,
  hpMultiplier = 1,
): EnemyState {
  const def = room.data.enemies[kind];
  const zone = room.data.zones[room.zoneId];
  const clamped = clampToCircle(x, z, zone.radius - 2.0);
  const scaledMaxHp = Math.max(1, Math.round(def.maxHp * hpMultiplier));
  const enemy: EnemyState = {
    id: nextId(room, kind),
    kind,
    x: clamped.x,
    z: clamped.z,
    vx: 0,
    vz: 0,
    facing: 0,
    hp: scaledMaxHp,
    maxHp: scaledMaxHp,
    state: 'idle',
    telegraphRemainingMs: 0,
    telegraphX: clamped.x,
    telegraphZ: clamped.z,
    telegraphRadius: def.slamRadius ?? def.attackRange + 0.4,
    attackCooldownMs: 0,
    targetPlayerId: null,
    lastAttackerId: null,
  };
  room.enemies.set(enemy.id, enemy);
  return enemy;
}

export function spawnSunbloomWave(room: RoomState): void {
  const zone = room.data.zones[room.zoneId];
  if (!zone.combatEnabled) return;

  const ringCfg = getRingConfig(room);
  room.waveNumber += 1;
  const spriteCount = 5;
  const golemCount = 2;

  for (let i = 0; i < spriteCount; i++) {
    const angle = (i / spriteCount) * Math.PI * 2 + 0.35 * room.waveNumber;
    const dist = 7 + (i % 3) * 3.5;
    spawnEnemy(
      room,
      'moss_sprite',
      Math.cos(angle) * dist,
      Math.sin(angle) * dist - 2,
      ringCfg.enemyHpMultiplier,
    );
  }

  for (let i = 0; i < golemCount; i++) {
    const angle = i === 0 ? -Math.PI * 0.65 : -Math.PI * 0.35;
    const dist = 10.5;
    spawnEnemy(
      room,
      'crystal_golem',
      Math.cos(angle) * dist,
      Math.sin(angle) * dist - 1,
      ringCfg.enemyHpMultiplier,
    );
  }
}

function updateBossWeakpointPositions(boss: BossState): void {
  const fwdX = Math.sin(boss.facing);
  const fwdZ = Math.cos(boss.facing);
  const leftX = Math.cos(boss.facing);
  const leftZ = -Math.sin(boss.facing);

  for (const wp of boss.weakpoints) {
    if (wp.position === 'left_shoulder') {
      wp.x = boss.x + leftX * (boss.radius * 0.75) + fwdX * 0.4;
      wp.z = boss.z + leftZ * (boss.radius * 0.75) + fwdZ * 0.4;
    } else {
      // chest
      wp.x = boss.x + fwdX * (boss.radius * 0.85);
      wp.z = boss.z + fwdZ * (boss.radius * 0.85);
    }
  }
}

export function spawnSunstoneColossus(room: RoomState): BossState | null {
  const zone = room.data.zones[room.zoneId];
  if (!zone.combatEnabled || !zone.bossId) return null;
  if (room.bossSpawnedThisIsland || room.boss) return room.boss;

  const bossDef = room.data.bosses[zone.bossId];
  const ringCfg = getRingConfig(room);
  const maxHp = Math.max(1, Math.round(bossDef.maxHp * ringCfg.bossHpMultiplier));
  const pos = zone.bossAltar ?? bossDef.spawn.position;

  const weakpoints: BossWeakpointState[] = bossDef.crystalWeakpoints.positions.map((position) => ({
    id: nextId(room, `wp_${position}`),
    position,
    x: pos.x,
    z: pos.z,
    hp: bossDef.crystalWeakpoints.hpEach,
    maxHp: bossDef.crystalWeakpoints.hpEach,
    active: false,
    shattered: false,
    hitRadius: bossDef.crystalWeakpoints.hitRadius,
  }));

  const boss: BossState = {
    id: nextId(room, bossDef.id),
    bossId: bossDef.id,
    name: bossDef.name,
    x: pos.x,
    z: pos.z,
    facing: 0,
    hp: maxHp,
    maxHp,
    radius: bossDef.radius,
    phase: 1,
    state: 'intro',
    stateRemainingMs: bossDef.spawn.introMs,
    staggerRemainingMs: 0,
    invulnerableRemainingMs: 0,
    weakpoints,
    activeAttack: null,
    slamCooldownMs: 1200,
    beamCooldownMs: 3600,
    beamDirection: 1,
    beamStartAngle: 0,
    beamCurrentAngle: 0,
    beamTotalMs: bossDef.attacks.solar_beam.telegraphMs,
    beamTickAccumMs: 0,
    slamTotalMs: bossDef.attacks.ground_slam.telegraphMs,
    contactCooldownMs: 0,
    targetPlayerId: null,
  };

  updateBossWeakpointPositions(boss);
  room.boss = boss;
  room.bossSpawnedThisIsland = true;

  emitEvent(room, {
    type: 'boss_spawn',
    bossId: boss.bossId,
    entityId: boss.id,
    name: boss.name,
    x: boss.x,
    z: boss.z,
    maxHp: boss.maxHp,
    ring: room.currentRing,
  });

  return boss;
}

function computeDockBeaconState(room: RoomState): DockBeaconState {
  const ring = room.currentRing > 0 ? room.currentRing : 1;
  const maxRing = room.data.deepDrift.maxRing;
  const nextRing = ring < maxRing ? ring + 1 : null;
  const maxUnlockedRing =
    room.data.hubStations.skiff_dock.maxRingByLevel?.[String(room.stations.skiff_dock)] ?? 2;

  let sailDeeperLocked = false;
  let lockReason: DockBeaconLockReason = null;

  if (nextRing === null) {
    sailDeeperLocked = true;
    lockReason = 'max_ring';
  } else if (nextRing > maxUnlockedRing) {
    sailDeeperLocked = true;
    lockReason = 'ring_locked';
  }

  return {
    active: true,
    ring,
    nextRing,
    sailDeeperLocked,
    lockReason,
    remainingMs: room.data.deepDrift.choiceWindowMs,
  };
}

function activateDockBeacon(room: RoomState): void {
  const beacon = computeDockBeaconState(room);
  room.dockBeacon = beacon;
  room.pendingDockBeaconBroadcast = { ...beacon };
}

function transitionToSunbloomRing(
  room: RoomState,
  targetZoneId: ZoneId,
  triggeredBy: string,
  portalKind: 'dock' | 'sail_deeper',
  keepExpeditionTotals: boolean,
): void {
  const fromZone = room.zoneId;
  const targetZone = room.data.zones[targetZoneId];
  const targetRing = getZoneRing(targetZoneId, room.data);

  room.zoneId = targetZoneId;
  room.currentRing = targetRing;
  room.enemies.clear();
  room.projectiles.clear();
  room.deployables.clear();
  room.relicDrops.clear();
  room.boss = null;
  room.bossSpawnedThisIsland = false;
  room.bossDefeatedThisIsland = false;
  room.dockBeacon = null;
  room.waveNumber = 0;

  if (!keepExpeditionTotals) {
    room.expeditionRelicsCollected = 0;
    room.expeditionKills = 0;
  }

  if (targetRing > room.bestDeepDriftRing) {
    room.bestDeepDriftRing = targetRing;
    markWorldDirty(room);
  }

  let i = 0;
  for (const p of room.players.values()) {
    const angle = (i * Math.PI) / 2;
    const offset = i === 0 ? 0 : 1.5;
    const pos = clampToCircle(
      targetZone.spawn.x + Math.cos(angle) * offset,
      targetZone.spawn.z + Math.sin(angle) * offset,
      targetZone.radius - PLAYER_BOUNDARY_MARGIN,
    );
    p.x = pos.x;
    p.z = pos.z;
    p.dashRemainingMs = 0;
    p.alive = true;
    p.respawnRemainingMs = 0;
    if (!keepExpeditionTotals || p.hp <= 0) {
      p.hp = p.maxHp;
    }
    i += 1;
  }

  spawnSunbloomWave(room);

  emitEvent(room, {
    type: 'portal_interact',
    playerId: triggeredBy,
    portal: portalKind,
    fromZone,
    toZone: targetZoneId,
  });
  emitEvent(room, {
    type: 'zone_change',
    fromZone,
    toZone: targetZoneId,
    triggeredBy,
  });
}

function transitionToSkyHaven(
  room: RoomState,
  triggeredBy: string,
  portalKind: 'return' | 'fly_home',
  outcome: 'banked' | 'wiped',
): void {
  const fromZone = room.zoneId;
  const ringReached = room.currentRing;
  const targetZone = room.data.zones.sky_haven;

  const bankFraction =
    outcome === 'banked'
      ? room.data.deepDrift.flyHomeBankFraction
      : room.data.deepDrift.wipeBankFraction;

  let relicsBankedThisRun = 0;
  const totalMaterialsBanked: MaterialBag = createEmptyMaterials();
  const playerResults: ExpeditionSummary['playerResults'] = [];

  for (const p of room.players.values()) {
    syncMaterialsFromRelicMirror(p);
    const playerMaterialsBanked: Partial<MaterialBag> = {};
    for (const matId of MATERIAL_IDS) {
      const carried = p.carriedMaterials[matId];
      const banked =
        outcome === 'banked'
          ? Math.floor(carried * bankFraction)
          : Math.floor(carried * bankFraction);
      if (banked > 0) {
        p.bankedMaterials[matId] += banked;
        totalMaterialsBanked[matId] += banked;
        playerMaterialsBanked[matId] = banked;
      }
      p.carriedMaterials[matId] = 0;
    }
    syncRelicMirrorFromMaterials(p);

    const shardsBanked = playerMaterialsBanked.sunstone_shard ?? 0;
    relicsBankedThisRun += shardsBanked;

    playerResults.push({
      playerId: p.id,
      name: p.name,
      classId: p.classId,
      relicsBanked: shardsBanked,
      totalBankedRelics: p.bankedRelics,
      materialsBanked: playerMaterialsBanked,
      level: p.level,
      xp: p.xp,
    });

    markPlayerDirty(room, p.id);
  }

  const summary: ExpeditionSummary = {
    roomCode: room.roomCode,
    fromZone,
    toZone: 'sky_haven',
    outcome,
    relicsBankedThisRun,
    materialsBankedThisRun: totalMaterialsBanked,
    ringReached,
    totalKills: room.expeditionKills,
    waveReached: room.waveNumber,
    playerResults,
  };

  room.zoneId = 'sky_haven';
  room.currentRing = 0;
  room.enemies.clear();
  room.projectiles.clear();
  room.deployables.clear();
  room.relicDrops.clear();
  room.boss = null;
  room.bossSpawnedThisIsland = false;
  room.bossDefeatedThisIsland = false;
  room.dockBeacon = null;
  room.waveNumber = 0;
  room.expeditionRelicsCollected = 0;
  room.expeditionKills = 0;

  let i = 0;
  for (const p of room.players.values()) {
    const angle = (i * Math.PI) / 2;
    const offset = i === 0 ? 0 : 1.5;
    const pos = clampToCircle(
      targetZone.spawn.x + Math.cos(angle) * offset,
      targetZone.spawn.z + Math.sin(angle) * offset,
      targetZone.radius - PLAYER_BOUNDARY_MARGIN,
    );
    p.x = pos.x;
    p.z = pos.z;
    p.hp = p.maxHp;
    p.alive = true;
    p.respawnRemainingMs = 0;
    p.dashRemainingMs = 0;
    p.iframeRemainingMs = 0;
    i += 1;
  }

  room.pendingExpeditionSummary = summary;

  emitEvent(room, {
    type: 'portal_interact',
    playerId: triggeredBy,
    portal: portalKind,
    fromZone,
    toZone: 'sky_haven',
  });
  emitEvent(room, {
    type: 'zone_change',
    fromZone,
    toZone: 'sky_haven',
    triggeredBy,
  });
  emitEvent(room, {
    type: 'expedition_summary',
    summary,
  });
}

export function applyDockChoice(
  room: RoomState,
  playerId: string,
  choice: DockChoice,
): ActionResultPayload {
  const fail = (code: ActionResultErrorCode, message: string): ActionResultPayload => ({
    action: 'dock_choice',
    ok: false,
    code,
    message,
  });

  const player = room.players.get(playerId);
  if (!player || !player.alive) {
    return fail('beacon_inactive', 'You must be alive to use the Dock Beacon.');
  }
  if (!isSunbloomZone(room.zoneId) || !room.dockBeacon || !room.dockBeacon.active) {
    return fail('beacon_inactive', 'The Dock Beacon is not active yet.');
  }

  const zone = room.data.zones[room.zoneId];
  const beaconPos = zone.dockBeacon ?? zone.returnPortal;
  if (beaconPos) {
    const dist = Math.hypot(player.x - beaconPos.x, player.z - beaconPos.z);
    if (dist > beaconPos.radius + PORTAL_INTERACT_BUFFER) {
      return fail('not_near_beacon', 'Move closer to the Dock Beacon to choose.');
    }
  }

  if (choice === 'fly_home') {
    transitionToSkyHaven(room, playerId, 'fly_home', 'banked');
    return { action: 'dock_choice', ok: true, code: null, message: null };
  }

  // sail_deeper
  const currentRing = room.currentRing > 0 ? room.currentRing : 1;
  if (currentRing >= room.data.deepDrift.maxRing) {
    return fail('max_ring', 'Already at the deepest Deep Drift ring.');
  }

  const nextRing = currentRing + 1;
  const maxUnlockedRing =
    room.data.hubStations.skiff_dock.maxRingByLevel?.[String(room.stations.skiff_dock)] ?? 2;
  if (nextRing > maxUnlockedRing) {
    return fail(
      'ring_locked',
      `Upgrade the Skiff Dock in Sky-Haven to unlock Ring ${nextRing}.`,
    );
  }

  const nextRingCfg = room.data.deepDrift.rings[String(nextRing)];
  if (!nextRingCfg) {
    return fail('max_ring', 'No deeper ring is available.');
  }

  transitionToSunbloomRing(room, nextRingCfg.zoneId, playerId, 'sail_deeper', true);
  return { action: 'dock_choice', ok: true, code: null, message: null };
}

export function applyPlayerInteract(
  room: RoomState,
  playerId: string,
  target?: 'portal' | 'fly_home' | 'boss_altar',
): boolean {
  const player = room.players.get(playerId);
  if (!player || !player.alive) return false;

  const zone = room.data.zones[room.zoneId];

  if (room.zoneId === 'sky_haven') {
    const dock = zone.dockPortal;
    if (!dock) return false;
    const dist = Math.hypot(player.x - dock.x, player.z - dock.z);
    if (dist <= dock.radius + PORTAL_INTERACT_BUFFER) {
      transitionToSunbloomRing(room, 'sunbloom_ring1', playerId, 'dock', false);
      return true;
    }
    return false;
  }

  if (isSunbloomZone(room.zoneId)) {
    // Milestone 1 alias: fly_home works from anywhere in Sunbloom
    if (target === 'fly_home') {
      transitionToSkyHaven(room, playerId, 'fly_home', 'banked');
      return true;
    }

    // Explicit or proximity Boss Altar interaction to awaken Sunstone Colossus early
    if (
      zone.bossAltar &&
      !room.bossSpawnedThisIsland &&
      !room.boss &&
      (target === 'boss_altar' || target === undefined || target === 'portal')
    ) {
      const altarDist = Math.hypot(player.x - zone.bossAltar.x, player.z - zone.bossAltar.z);
      if (altarDist <= zone.bossAltar.radius + PORTAL_INTERACT_BUFFER) {
        spawnSunstoneColossus(room);
        emitEvent(room, {
          type: 'portal_interact',
          playerId,
          portal: 'boss_altar',
          fromZone: room.zoneId,
          toZone: room.zoneId,
        });
        return true;
      }
      if (target === 'boss_altar') return false;
    }

    const ret = zone.returnPortal ?? zone.dockBeacon;
    if (!ret) return false;
    const dist = Math.hypot(player.x - ret.x, player.z - ret.z);
    if (dist <= ret.radius + PORTAL_INTERACT_BUFFER) {
      transitionToSkyHaven(room, playerId, 'return', 'banked');
      return true;
    }
  }

  return false;
}

function hasEnoughMaterials(
  bank: MaterialBag,
  cost: Partial<Record<MaterialId, number>>,
): boolean {
  for (const matId of MATERIAL_IDS) {
    const req = cost[matId] ?? 0;
    if (req > 0 && bank[matId] < req) return false;
  }
  return true;
}

function deductMaterials(
  bank: MaterialBag,
  cost: Partial<Record<MaterialId, number>>,
): void {
  for (const matId of MATERIAL_IDS) {
    const req = cost[matId] ?? 0;
    if (req > 0) {
      bank[matId] = Math.max(0, bank[matId] - req);
    }
  }
}

export function applyCraftItem(
  room: RoomState,
  playerId: string,
  recipeId: string,
): ActionResultPayload {
  const fail = (code: ActionResultErrorCode, message: string): ActionResultPayload => ({
    action: 'craft_item',
    ok: false,
    code,
    message,
  });

  const player = room.players.get(playerId);
  if (!player || !player.alive || room.zoneId !== 'sky_haven') {
    return fail('not_in_haven', 'Crafting is only available in Sky-Haven.');
  }

  const recipe = room.data.forgeRecipes[recipeId];
  if (!recipe) {
    return fail('unknown_recipe', 'Unknown Forge recipe.');
  }
  if (recipe.classId !== player.classId) {
    return fail('wrong_class', 'This recipe belongs to a different class.');
  }
  if (room.stations.forge < recipe.requiredForgeLevel) {
    return fail(
      'forge_level_too_low',
      `Requires Forge Lv ${recipe.requiredForgeLevel}.`,
    );
  }
  if (player.craftedItems.includes(recipe.id)) {
    return fail('already_crafted', 'You have already crafted this item.');
  }

  syncMaterialsFromRelicMirror(player);
  if (!hasEnoughMaterials(player.bankedMaterials, recipe.cost)) {
    return fail('insufficient_materials', 'Not enough banked materials to craft this item.');
  }

  deductMaterials(player.bankedMaterials, recipe.cost);
  syncRelicMirrorFromMaterials(player);
  player.craftedItems.push(recipe.id);
  markPlayerDirty(room, playerId);

  return { action: 'craft_item', ok: true, code: null, message: null };
}

export function applyEquipItem(
  room: RoomState,
  playerId: string,
  itemId: string,
  slot: GearSlot,
): ActionResultPayload {
  const fail = (code: ActionResultErrorCode, message: string): ActionResultPayload => ({
    action: 'equip_item',
    ok: false,
    code,
    message,
  });

  const player = room.players.get(playerId);
  if (!player || !player.alive || room.zoneId !== 'sky_haven') {
    return fail('not_in_haven', 'Equipping gear is only available in Sky-Haven.');
  }

  const recipe = room.data.forgeRecipes[itemId];
  if (!recipe) {
    return fail('unknown_recipe', 'Unknown gear item.');
  }
  if (!player.craftedItems.includes(itemId)) {
    return fail('not_crafted', 'Craft this item at the Forge before equipping it.');
  }
  if (recipe.classId !== player.classId) {
    return fail('wrong_class', 'This item belongs to a different class.');
  }
  if (recipe.slot !== slot) {
    return fail('wrong_slot', `This item equips in the ${recipe.slot} slot.`);
  }

  player.equippedGear[slot] = itemId;
  recomputePlayerStats(player, room.data, false);
  markPlayerDirty(room, playerId);

  return { action: 'equip_item', ok: true, code: null, message: null };
}

export function applyUpgradeStation(
  room: RoomState,
  playerId: string,
  stationId: StationId,
): ActionResultPayload {
  const fail = (code: ActionResultErrorCode, message: string): ActionResultPayload => ({
    action: 'upgrade_station',
    ok: false,
    code,
    message,
  });

  const player = room.players.get(playerId);
  if (!player || !player.alive || room.zoneId !== 'sky_haven') {
    return fail('not_in_haven', 'Station upgrades are only available in Sky-Haven.');
  }

  const stationCfg = room.data.hubStations[stationId];
  const currentLevel = room.stations[stationId];
  if (currentLevel >= stationCfg.maxLevel) {
    return fail('max_level', `${stationCfg.name} is already at max level.`);
  }

  const nextLevel = currentLevel + 1;
  const cost = stationCfg.upgradeCosts[String(nextLevel)];
  if (!cost) {
    return fail('max_level', `${stationCfg.name} has no further upgrade.`);
  }

  syncMaterialsFromRelicMirror(player);
  if (!hasEnoughMaterials(player.bankedMaterials, cost)) {
    return fail('insufficient_materials', 'Not enough banked materials for this upgrade.');
  }

  deductMaterials(player.bankedMaterials, cost);
  syncRelicMirrorFromMaterials(player);
  room.stations[stationId] = nextLevel;
  markPlayerDirty(room, playerId);
  markWorldDirty(room);

  return { action: 'upgrade_station', ok: true, code: null, message: null };
}

function handleEnemyDeath(
  room: RoomState,
  enemy: EnemyState,
  killerId: string | null,
  reason: 'damage' | 'cliff_knockback',
): void {
  if (!room.enemies.has(enemy.id)) return;
  room.enemies.delete(enemy.id);
  room.expeditionKills += 1;

  const def = room.data.enemies[enemy.kind];
  const zone = room.data.zones[room.zoneId];
  const ringCfg = getRingConfig(room);

  for (const player of room.players.values()) {
    awardXp(room, player, def.xp);
  }

  emitEvent(room, {
    type: 'enemy_ko',
    enemyId: enemy.id,
    enemyKind: enemy.kind,
    killerId,
    reason,
    x: enemy.x,
    z: enemy.z,
    xpAwarded: def.xp,
  });

  // Drop collectible Sunstone Shard relic (clamped inside island rim for cliff KOs)
  if (nextRandom(room) <= def.relicDropChance) {
    const dropPos = clampToCircle(enemy.x, enemy.z, zone.radius - 1.5);
    const baseValue = room.data.relics.sunstone_shard.value;
    const scaledValue = Math.max(1, Math.floor(baseValue * ringCfg.relicRewardMultiplier));
    const drop: RelicDropState = {
      id: nextId(room, 'relic'),
      kind: 'sunstone_shard',
      x: dropPos.x,
      z: dropPos.z,
      value: scaledValue,
      remainingMs: RELIC_LIFETIME_MS,
    };
    room.relicDrops.set(drop.id, drop);
  }

  // Roll shared crafting material drops (excluding sunstone_shard which drops as physical relic)
  if (def.materialDrops) {
    for (const matId of MATERIAL_IDS) {
      if (matId === 'sunstone_shard') continue;
      const baseAmount = def.materialDrops[matId] ?? 0;
      if (baseAmount <= 0) continue;
      const expected = baseAmount * ringCfg.relicRewardMultiplier;
      const guaranteed = Math.floor(expected);
      const bonus = nextRandom(room) < expected - guaranteed ? 1 : 0;
      const total = guaranteed + bonus;
      if (total > 0) {
        for (const p of room.players.values()) {
          p.carriedMaterials[matId] += total;
        }
      }
    }
  }

  // When anchor wave is cleared on a Sunbloom island, awaken the Sunstone Colossus once per visit
  if (
    isSunbloomZone(room.zoneId) &&
    room.enemies.size === 0 &&
    !room.bossSpawnedThisIsland &&
    !room.boss &&
    room.waveNumber >= (zone.anchorWaves ?? 1)
  ) {
    spawnSunstoneColossus(room);
  }
}

function handleBossDefeated(room: RoomState, boss: BossState): void {
  const bossDef = room.data.bosses[boss.bossId];
  const ringCfg = getRingConfig(room);
  const mult = bossDef.drops.scaledByRingRelicMultiplier ? ringCfg.relicRewardMultiplier : 1;

  const drops: Partial<MaterialBag> = {
    sunstone_core: Math.floor(bossDef.drops.sunstone_core * mult),
    amber_shard: Math.floor(bossDef.drops.amber_shard * mult),
    sunstone_shard: Math.floor(bossDef.drops.sunstone_shard * mult),
  };

  for (const player of room.players.values()) {
    syncMaterialsFromRelicMirror(player);
    for (const matId of MATERIAL_IDS) {
      const amt = drops[matId] ?? 0;
      if (amt > 0) {
        player.carriedMaterials[matId] += amt;
      }
    }
    syncRelicMirrorFromMaterials(player);
    awardXp(room, player, 120);
  }
  room.expeditionRelicsCollected += drops.sunstone_shard ?? 0;
  room.expeditionKills += 1;

  if (!room.unlockedTrophies.includes(bossDef.drops.trophy)) {
    room.unlockedTrophies.push(bossDef.drops.trophy);
    markWorldDirty(room);
  }

  const deathX = boss.x;
  const deathZ = boss.z;
  const entityId = boss.id;
  room.boss = null;
  room.bossDefeatedThisIsland = true;

  emitEvent(room, {
    type: 'boss_defeated',
    bossId: bossDef.id,
    entityId,
    ring: room.currentRing,
    x: deathX,
    z: deathZ,
    trophy: bossDef.drops.trophy,
    drops,
  });

  activateDockBeacon(room);
}

function triggerBossPhase2(room: RoomState, boss: BossState): void {
  const bossDef = room.data.bosses[boss.bossId];
  boss.phase = 2;
  boss.state = 'phase_transition';
  boss.activeAttack = null;
  boss.invulnerableRemainingMs = bossDef.phaseTransition.transitionInvulnerableMs;
  boss.stateRemainingMs = bossDef.phaseTransition.transitionInvulnerableMs;
  for (const wp of boss.weakpoints) {
    if (!wp.shattered) {
      wp.active = true;
    }
  }
  updateBossWeakpointPositions(boss);

  emitEvent(room, {
    type: 'boss_phase',
    bossId: boss.bossId,
    entityId: boss.id,
    phase: 2,
    x: boss.x,
    z: boss.z,
  });
}

function findHitWeakpoint(
  boss: BossState,
  hitX: number,
  hitZ: number,
  extraRadius: number,
): BossWeakpointState | null {
  if (boss.phase < 2) return null;
  let best: BossWeakpointState | null = null;
  let bestDist = Infinity;
  for (const wp of boss.weakpoints) {
    if (!wp.active || wp.shattered) continue;
    const d = Math.hypot(wp.x - hitX, wp.z - hitZ);
    if (d <= wp.hitRadius + extraRadius && d < bestDist) {
      bestDist = d;
      best = wp;
    }
  }
  return best;
}

export function damageBoss(
  room: RoomState,
  attackerId: string,
  baseDamage: number,
  skillId?: string,
  hitPoint?: Vec2,
  hitRadiusBonus = 0,
): boolean {
  const boss = room.boss;
  if (!boss) return false;

  const bossDef = room.data.bosses[boss.bossId];

  // Invulnerable during Phase 2 transition
  if (boss.invulnerableRemainingMs > 0) {
    emitEvent(room, {
      type: 'hit',
      sourceId: attackerId,
      targetId: boss.id,
      targetKind: 'boss',
      damage: 0,
      x: boss.x,
      z: boss.z,
      skillId,
      evaded: true,
    });
    return false;
  }

  let weakpointHit: BossWeakpointState | null = null;
  if (hitPoint) {
    weakpointHit = findHitWeakpoint(boss, hitPoint.x, hitPoint.z, hitRadiusBonus);
  }

  let finalDamage = baseDamage;
  if (weakpointHit) {
    finalDamage = Math.round(finalDamage * bossDef.crystalWeakpoints.damageMultiplier);
  }
  if (boss.staggerRemainingMs > 0) {
    finalDamage = Math.round(
      finalDamage * bossDef.crystalWeakpoints.damageTakenMultiplierWhileStaggered,
    );
  }

  boss.hp = Math.max(0, boss.hp - finalDamage);

  if (weakpointHit) {
    weakpointHit.hp = Math.max(0, weakpointHit.hp - finalDamage);
    emitEvent(room, {
      type: 'hit',
      sourceId: attackerId,
      targetId: weakpointHit.id,
      targetKind: 'weakpoint',
      damage: finalDamage,
      x: weakpointHit.x,
      z: weakpointHit.z,
      skillId,
    });

    if (weakpointHit.hp <= 0 && !weakpointHit.shattered) {
      weakpointHit.shattered = true;
      weakpointHit.active = false;
      const bothShattered = boss.weakpoints.every((w) => w.shattered);
      const staggerMs = bothShattered
        ? bossDef.crystalWeakpoints.staggerMsWhenBothShattered
        : bossDef.crystalWeakpoints.staggerMsOnShatter;
      boss.staggerRemainingMs = Math.max(boss.staggerRemainingMs, staggerMs);
      boss.state = 'staggered';
      boss.activeAttack = null;
      boss.stateRemainingMs = boss.staggerRemainingMs;

      emitEvent(room, {
        type: 'weakpoint_shattered',
        bossId: boss.bossId,
        entityId: boss.id,
        weakpointId: weakpointHit.id,
        position: weakpointHit.position,
        staggerMs,
        bothShattered,
        x: weakpointHit.x,
        z: weakpointHit.z,
      });
    }
  } else {
    emitEvent(room, {
      type: 'hit',
      sourceId: attackerId,
      targetId: boss.id,
      targetKind: 'boss',
      damage: finalDamage,
      x: boss.x,
      z: boss.z,
      skillId,
    });
  }

  if (boss.hp <= 0) {
    handleBossDefeated(room, boss);
    return true;
  }

  // Trigger Phase 2 at <= 50% HP
  if (
    boss.phase === 1 &&
    boss.hp <= boss.maxHp * bossDef.phaseTransition.phase2AtHpFraction
  ) {
    triggerBossPhase2(room, boss);
  }

  return true;
}

function damageEnemy(
  room: RoomState,
  enemy: EnemyState,
  attackerId: string,
  damage: number,
  knockbackForce: number,
  dirX: number,
  dirZ: number,
  skillId?: string,
): void {
  if (!room.enemies.has(enemy.id)) return;
  enemy.hp = Math.max(0, enemy.hp - damage);
  enemy.lastAttackerId = attackerId;

  emitEvent(room, {
    type: 'hit',
    sourceId: attackerId,
    targetId: enemy.id,
    targetKind: 'enemy',
    damage,
    x: enemy.x,
    z: enemy.z,
    skillId,
  });

  if (knockbackForce > 0) {
    const impulse = knockbackForce * KNOCKBACK_VELOCITY_MULT;
    enemy.vx += dirX * impulse;
    enemy.vz += dirZ * impulse;
    emitEvent(room, {
      type: 'knockback',
      sourceId: attackerId,
      targetId: enemy.id,
      dx: dirX,
      dz: dirZ,
      force: knockbackForce,
      x: enemy.x,
      z: enemy.z,
    });
  }

  if (enemy.hp <= 0) {
    handleEnemyDeath(room, enemy, attackerId, 'damage');
  }
}

function damagePlayer(
  room: RoomState,
  player: PlayerState,
  sourceId: string,
  rawDamage: number,
  knockback?: { dirX: number; dirZ: number; force: number },
): void {
  if (!player.alive) return;

  if (player.iframeRemainingMs > 0) {
    emitEvent(room, {
      type: 'hit',
      sourceId,
      targetId: player.id,
      targetKind: 'player',
      damage: 0,
      x: player.x,
      z: player.z,
      evaded: true,
    });
    return;
  }

  let remainingDmg = rawDamage;
  if (player.shield > 0) {
    const absorbed = Math.min(player.shield, remainingDmg);
    player.shield -= absorbed;
    remainingDmg -= absorbed;
  }
  player.hp = Math.max(0, player.hp - remainingDmg);

  emitEvent(room, {
    type: 'hit',
    sourceId,
    targetId: player.id,
    targetKind: 'player',
    damage: rawDamage,
    x: player.x,
    z: player.z,
  });

  if (knockback && knockback.force > 0) {
    const zone = room.data.zones[room.zoneId];
    const pushDist = knockback.force * 0.35;
    const clamped = clampToCircle(
      player.x + knockback.dirX * pushDist,
      player.z + knockback.dirZ * pushDist,
      zone.radius - PLAYER_BOUNDARY_MARGIN,
    );
    player.x = clamped.x;
    player.z = clamped.z;
    emitEvent(room, {
      type: 'knockback',
      sourceId,
      targetId: player.id,
      dx: knockback.dirX,
      dz: knockback.dirZ,
      force: knockback.force,
      x: player.x,
      z: player.z,
    });
  }

  if (player.hp <= 0) {
    player.alive = false;
    player.respawnRemainingMs = RESPAWN_DURATION_MS;
  }
}

function findSoftLockTarget(
  room: RoomState,
  x: number,
  z: number,
  facing: number,
  range: number,
  maxConeRad: number,
): Vec2 | null {
  let best: Vec2 | null = null;
  let bestScore = Infinity;

  for (const enemy of room.enemies.values()) {
    const dx = enemy.x - x;
    const dz = enemy.z - z;
    const dist = Math.hypot(dx, dz);
    if (dist > range || dist < 1e-4) continue;
    const angle = Math.atan2(dx, dz);
    const diff = angleDiffRad(angle, facing);
    if (diff <= maxConeRad) {
      const score = dist + diff * 4;
      if (score < bestScore) {
        bestScore = score;
        best = { x: enemy.x, z: enemy.z };
      }
    }
  }

  if (room.boss) {
    const boss = room.boss;
    // Prefer active weakpoint if inside cone
    if (boss.phase >= 2) {
      for (const wp of boss.weakpoints) {
        if (!wp.active || wp.shattered) continue;
        const dx = wp.x - x;
        const dz = wp.z - z;
        const dist = Math.hypot(dx, dz);
        if (dist > range + wp.hitRadius || dist < 1e-4) continue;
        const diff = angleDiffRad(Math.atan2(dx, dz), facing);
        if (diff <= maxConeRad) {
          const score = dist + diff * 3 - 0.5;
          if (score < bestScore) {
            bestScore = score;
            best = { x: wp.x, z: wp.z };
          }
        }
      }
    }
    const dx = boss.x - x;
    const dz = boss.z - z;
    const dist = Math.hypot(dx, dz);
    if (dist <= range + boss.radius && dist >= 1e-4) {
      const diff = angleDiffRad(Math.atan2(dx, dz), facing);
      if (diff <= maxConeRad) {
        const score = dist + diff * 4;
        if (score < bestScore) {
          bestScore = score;
          best = { x: boss.x, z: boss.z };
        }
      }
    }
  }

  return best;
}

function executeSkill(
  room: RoomState,
  player: PlayerState,
  slot: 'skill1' | 'skill2',
  aimDir: Vec2,
): void {
  const classDef = room.data.classes[player.classId];
  const skill = classDef[slot];
  const zone = room.data.zones[room.zoneId];

  player.cooldowns[slot] = computeEffectiveCooldownMs(player, skill.cooldownMs, room.data);

  if (skill.type === 'melee_aoe') {
    const range = skill.range ?? 4.2;
    const dmg = computeEffectiveAttackDamage(player, skill.damage ?? 30, room.data);
    const kb = skill.knockback ?? 10.5;
    const halfCone = Math.PI * 0.45;
    for (const enemy of Array.from(room.enemies.values())) {
      const dx = enemy.x - player.x;
      const dz = enemy.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + ENEMY_HIT_RADIUS) continue;
      const angle = Math.atan2(dx, dz);
      if (dist > 1.2 && angleDiffRad(angle, player.facing) > halfCone) continue;
      const dir = dist > 1e-4 ? { x: dx / dist, z: dz / dist } : aimDir;
      damageEnemy(room, enemy, player.id, dmg, kb, dir.x, dir.z, skill.id);
    }
    if (room.boss) {
      const boss = room.boss;
      const dx = boss.x - player.x;
      const dz = boss.z - player.z;
      const dist = Math.hypot(dx, dz);
      const angle = Math.atan2(dx, dz);
      if (dist <= range + boss.radius && (dist <= 2.5 || angleDiffRad(angle, player.facing) <= halfCone)) {
        const hitPt = {
          x: player.x + aimDir.x * Math.min(dist, range),
          z: player.z + aimDir.z * Math.min(dist, range),
        };
        damageBoss(room, player.id, dmg, skill.id, hitPt, 0.8);
      }
    }
    emitEvent(room, {
      type: 'skill',
      playerId: player.id,
      classId: player.classId,
      skillId: skill.id,
      x: player.x,
      z: player.z,
      targetX: player.x + aimDir.x * range,
      targetZ: player.z + aimDir.z * range,
      radius: range,
    });
    return;
  }

  if (skill.type === 'aura') {
    const radius = skill.radius ?? 5.5;
    const shieldAmount = skill.shieldAmount ?? 35;
    const durationMs = skill.durationMs ?? 5000;
    for (const ally of room.players.values()) {
      if (!ally.alive) continue;
      if (Math.hypot(ally.x - player.x, ally.z - player.z) <= radius) {
        ally.shield = Math.max(ally.shield, shieldAmount);
        ally.shieldRemainingMs = Math.max(ally.shieldRemainingMs, durationMs);
      }
    }
    const dep: DeployableState = {
      id: nextId(room, 'banner'),
      ownerId: player.id,
      kind: 'bulwark_banner',
      x: player.x,
      z: player.z,
      radius,
      remainingMs: durationMs,
      tickCooldownMs: 1500,
    };
    room.deployables.set(dep.id, dep);
    emitEvent(room, {
      type: 'skill',
      playerId: player.id,
      classId: player.classId,
      skillId: skill.id,
      x: player.x,
      z: player.z,
      radius,
    });
    return;
  }

  if (skill.type === 'targeted_aoe') {
    const range = skill.range ?? 8.5;
    const radius = skill.radius ?? 3.0;
    const dmg = computeEffectiveAttackDamage(player, skill.damage ?? 28, room.data);
    const kb = skill.knockback ?? 4.5;
    const lock = findSoftLockTarget(room, player.x, player.z, player.facing, range, Math.PI / 4);
    const rawTarget = lock
      ? { x: lock.x, z: lock.z }
      : { x: player.x + aimDir.x * (range * 0.7), z: player.z + aimDir.z * (range * 0.7) };
    const target = clampToCircle(rawTarget.x, rawTarget.z, zone.radius - 0.5);

    for (const enemy of Array.from(room.enemies.values())) {
      const dx = enemy.x - target.x;
      const dz = enemy.z - target.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= radius + ENEMY_HIT_RADIUS) {
        const dir = dist > 1e-4 ? { x: dx / dist, z: dz / dist } : aimDir;
        damageEnemy(room, enemy, player.id, dmg, kb, dir.x, dir.z, skill.id);
      }
    }
    if (room.boss) {
      const boss = room.boss;
      const dist = Math.hypot(boss.x - target.x, boss.z - target.z);
      if (dist <= radius + boss.radius) {
        damageBoss(room, player.id, dmg, skill.id, target, radius * 0.5);
      }
    }

    emitEvent(room, {
      type: 'skill',
      playerId: player.id,
      classId: player.classId,
      skillId: skill.id,
      x: player.x,
      z: player.z,
      targetX: target.x,
      targetZ: target.z,
      radius,
    });
    return;
  }

  if (skill.type === 'buff') {
    const radius = skill.radius ?? 6.5;
    const mult = skill.speedMultiplier ?? 1.35;
    const durationMs = skill.durationMs ?? 4500;
    for (const ally of room.players.values()) {
      if (!ally.alive) continue;
      if (Math.hypot(ally.x - player.x, ally.z - player.z) <= radius) {
        ally.speedMult = Math.max(ally.speedMult, mult);
        ally.speedBuffRemainingMs = Math.max(ally.speedBuffRemainingMs, durationMs);
      }
    }
    emitEvent(room, {
      type: 'skill',
      playerId: player.id,
      classId: player.classId,
      skillId: skill.id,
      x: player.x,
      z: player.z,
      radius,
    });
    return;
  }

  if (skill.type === 'deployable') {
    const existing = Array.from(room.deployables.values()).filter(
      (d) => d.ownerId === player.id && d.kind === 'arc_pylon',
    );
    if (existing.length >= 2) {
      room.deployables.delete(existing[0].id);
    }
    const pos = clampToCircle(
      player.x + aimDir.x * 1.6,
      player.z + aimDir.z * 1.6,
      zone.radius - 0.8,
    );
    const dep: DeployableState = {
      id: nextId(room, 'pylon'),
      ownerId: player.id,
      kind: 'arc_pylon',
      x: pos.x,
      z: pos.z,
      radius: skill.range ?? 7.5,
      remainingMs: skill.durationMs ?? 10000,
      tickCooldownMs: 200,
    };
    room.deployables.set(dep.id, dep);
    emitEvent(room, {
      type: 'skill',
      playerId: player.id,
      classId: player.classId,
      skillId: skill.id,
      x: dep.x,
      z: dep.z,
      radius: dep.radius,
    });
    return;
  }

  if (skill.type === 'heal_zone') {
    const radius = skill.radius ?? 4.8;
    const durationMs = skill.durationMs ?? 5000;
    const healPerTick = skill.healPerTick ?? 12;
    const dep: DeployableState = {
      id: nextId(room, 'beacon'),
      ownerId: player.id,
      kind: 'mending_beacon',
      x: player.x,
      z: player.z,
      radius,
      remainingMs: durationMs,
      tickCooldownMs: 1000,
    };
    room.deployables.set(dep.id, dep);
    emitEvent(room, {
      type: 'skill',
      playerId: player.id,
      classId: player.classId,
      skillId: skill.id,
      x: dep.x,
      z: dep.z,
      radius,
    });
    for (const ally of room.players.values()) {
      if (!ally.alive) continue;
      if (Math.hypot(ally.x - dep.x, ally.z - dep.z) <= radius && ally.hp < ally.maxHp) {
        const healed = Math.min(healPerTick, ally.maxHp - ally.hp);
        ally.hp += healed;
        emitEvent(room, {
          type: 'heal',
          sourceId: dep.id,
          targetId: ally.id,
          amount: healed,
          x: ally.x,
          z: ally.z,
        });
      }
    }
    return;
  }

  if (skill.type === 'chain') {
    const range = skill.range ?? 9.5;
    const bounceRadius = skill.bounceRadius ?? 6.0;
    const baseDamage = computeEffectiveAttackDamage(player, skill.damage ?? 32, room.data);
    let bouncesRemaining = skill.maxBounces ?? 3;
    let damageMult = 1.0;
    let pylonSynergy = false;

    type ChainNode =
      | { kind: 'enemy'; entity: EnemyState }
      | { kind: 'boss'; entity: BossState }
      | { kind: 'pylon'; entity: DeployableState };

    const visited = new Set<string>();
    const chainPoints: Vec2[] = [{ x: player.x, z: player.z }];

    const pickNode = (
      originX: number,
      originZ: number,
      maxDist: number,
      preferFacing?: number,
    ): ChainNode | null => {
      let best: ChainNode | null = null;
      let bestScore = Infinity;

      for (const e of room.enemies.values()) {
        if (visited.has(e.id)) continue;
        const dist = Math.hypot(e.x - originX, e.z - originZ);
        if (dist > maxDist) continue;
        const anglePenalty =
          preferFacing !== undefined
            ? angleDiffRad(Math.atan2(e.x - originX, e.z - originZ), preferFacing) * 1.5
            : 0;
        const score = dist + anglePenalty;
        if (score < bestScore) {
          bestScore = score;
          best = { kind: 'enemy', entity: e };
        }
      }

      if (room.boss && !visited.has(room.boss.id)) {
        const b = room.boss;
        const dist = Math.hypot(b.x - originX, b.z - originZ);
        if (dist <= maxDist + b.radius) {
          const anglePenalty =
            preferFacing !== undefined
              ? angleDiffRad(Math.atan2(b.x - originX, b.z - originZ), preferFacing) * 1.5
              : 0;
          const score = dist + anglePenalty;
          if (score < bestScore) {
            bestScore = score;
            best = { kind: 'boss', entity: b };
          }
        }
      }

      for (const d of room.deployables.values()) {
        if (d.kind !== 'arc_pylon' || visited.has(d.id)) continue;
        const dist = Math.hypot(d.x - originX, d.z - originZ);
        if (dist > maxDist) continue;
        const anglePenalty =
          preferFacing !== undefined
            ? angleDiffRad(Math.atan2(d.x - originX, d.z - originZ), preferFacing) * 1.5
            : 0;
        const score = dist + anglePenalty - 0.5;
        if (score < bestScore) {
          bestScore = score;
          best = { kind: 'pylon', entity: d };
        }
      }

      return best;
    };

    let current = pickNode(player.x, player.z, range, player.facing);
    while (current && bouncesRemaining > 0) {
      visited.add(current.entity.id);
      const cx = current.entity.x;
      const cz = current.entity.z;
      chainPoints.push({ x: cx, z: cz });

      if (current.kind === 'pylon') {
        pylonSynergy = true;
        damageMult += 0.25;
        bouncesRemaining += 2;
      } else if (current.kind === 'boss') {
        const dmg = Math.round(baseDamage * damageMult);
        damageBoss(room, player.id, dmg, skill.id, { x: cx, z: cz }, 0.5);
        bouncesRemaining -= 1;
      } else {
        const dmg = Math.round(baseDamage * damageMult);
        const dir = normalizeDir(cx - player.x, cz - player.z, player.facing);
        damageEnemy(room, current.entity, player.id, dmg, 1.5, dir.x, dir.z, skill.id);
        bouncesRemaining -= 1;
      }

      if (bouncesRemaining <= 0) break;
      current = pickNode(cx, cz, bounceRadius);
    }

    emitEvent(room, {
      type: 'skill',
      playerId: player.id,
      classId: player.classId,
      skillId: skill.id,
      x: player.x,
      z: player.z,
      ...(pylonSynergy ? { synergy: 'pylon_rift_chain' } : {}),
      chainPoints,
    });
  }
}

export function applyPlayerAction(
  room: RoomState,
  playerId: string,
  action: ActionType,
  aim?: { aimX?: number; aimZ?: number },
): boolean {
  const player = room.players.get(playerId);
  if (!player || !player.alive) return false;

  if (aim?.aimX !== undefined && aim?.aimZ !== undefined && Math.hypot(aim.aimX, aim.aimZ) > 1e-4) {
    const dir = normalizeDir(aim.aimX, aim.aimZ, player.facing);
    player.aimX = dir.x;
    player.aimZ = dir.z;
    player.facing = Math.atan2(dir.x, dir.z);
  }

  const classDef = room.data.classes[player.classId];
  const aimDir = normalizeDir(player.aimX, player.aimZ, player.facing);

  if (action === 'dash') {
    if (player.cooldowns.dash > 0) return false;
    const dashDir =
      Math.hypot(player.moveX, player.moveZ) > 1e-4
        ? normalizeDir(player.moveX, player.moveZ, player.facing)
        : aimDir;
    player.dashDirX = dashDir.x;
    player.dashDirZ = dashDir.z;
    player.facing = Math.atan2(dashDir.x, dashDir.z);
    player.dashRemainingMs = classDef.dash.durationMs;
    player.iframeRemainingMs = Math.max(player.iframeRemainingMs, classDef.dash.iframeMs);
    // Dash cooldown is NOT affected by cooldownReduction (per gearRules.appliesTo)
    player.cooldowns.dash = classDef.dash.cooldownMs;

    emitEvent(room, {
      type: 'dash',
      playerId: player.id,
      x: player.x,
      z: player.z,
      dirX: dashDir.x,
      dirZ: dashDir.z,
    });
    return true;
  }

  if (action === 'basic') {
    if (player.cooldowns.basic > 0) return false;
    const basic = classDef.basicAttack;
    player.cooldowns.basic = computeEffectiveCooldownMs(player, basic.cooldownMs, room.data);
    const dmg = computeEffectiveAttackDamage(player, basic.damage, room.data);

    if (basic.type === 'melee') {
      const halfArcRad = ((basic.arcDeg ?? 120) * Math.PI) / 360;
      for (const enemy of Array.from(room.enemies.values())) {
        const dx = enemy.x - player.x;
        const dz = enemy.z - player.z;
        const dist = Math.hypot(dx, dz);
        if (dist > basic.range + ENEMY_HIT_RADIUS) continue;
        const angle = Math.atan2(dx, dz);
        if (dist > 1.2 && angleDiffRad(angle, player.facing) > halfArcRad) continue;
        const dir = dist > 1e-4 ? { x: dx / dist, z: dz / dist } : aimDir;
        damageEnemy(room, enemy, player.id, dmg, basic.knockback, dir.x, dir.z, 'basic');
      }
      if (room.boss) {
        const boss = room.boss;
        // Check active weakpoints first for melee precision
        const hitProbe = {
          x: player.x + aimDir.x * Math.min(basic.range, Math.hypot(boss.x - player.x, boss.z - player.z)),
          z: player.z + aimDir.z * Math.min(basic.range, Math.hypot(boss.x - player.x, boss.z - player.z)),
        };
        const dx = boss.x - player.x;
        const dz = boss.z - player.z;
        const dist = Math.hypot(dx, dz);
        const angle = Math.atan2(dx, dz);
        if (
          dist <= basic.range + boss.radius &&
          (dist <= boss.radius + 1.0 || angleDiffRad(angle, player.facing) <= halfArcRad)
        ) {
          damageBoss(room, player.id, dmg, 'basic', hitProbe, 0.75);
        }
      }
    } else {
      const speed = basic.projectileSpeed ?? 20;
      const lock = findSoftLockTarget(room, player.x, player.z, player.facing, basic.range, Math.PI / 6);
      const fireDir = lock
        ? normalizeDir(lock.x - player.x, lock.z - player.z, player.facing)
        : aimDir;
      const proj: ProjectileState = {
        id: nextId(room, 'proj'),
        ownerId: player.id,
        ownerTeam: 'player',
        kind: `${player.classId}_bolt`,
        x: player.x + fireDir.x * 0.6,
        z: player.z + fireDir.z * 0.6,
        vx: fireDir.x * speed,
        vz: fireDir.z * speed,
        radius: 0.55,
        damage: dmg,
        knockback: basic.knockback,
        remainingMs: Math.round((basic.range / speed) * 1000),
      };
      room.projectiles.set(proj.id, proj);
    }
    return true;
  }

  if (action === 'skill1' || action === 'skill2') {
    if (player.cooldowns[action] > 0) return false;
    executeSkill(room, player, action, aimDir);
    return true;
  }

  return false;
}

function stepPlayers(room: RoomState, dtMs: number, dtSec: number): void {
  const zone = room.data.zones[room.zoneId];
  const maxPlayerRadius = zone.radius - PLAYER_BOUNDARY_MARGIN;

  for (const player of room.players.values()) {
    player.cooldowns.basic = Math.max(0, player.cooldowns.basic - dtMs);
    player.cooldowns.dash = Math.max(0, player.cooldowns.dash - dtMs);
    player.cooldowns.skill1 = Math.max(0, player.cooldowns.skill1 - dtMs);
    player.cooldowns.skill2 = Math.max(0, player.cooldowns.skill2 - dtMs);
    player.iframeRemainingMs = Math.max(0, player.iframeRemainingMs - dtMs);

    if (player.speedBuffRemainingMs > 0) {
      player.speedBuffRemainingMs = Math.max(0, player.speedBuffRemainingMs - dtMs);
      if (player.speedBuffRemainingMs === 0) {
        player.speedMult = 1;
      }
    }

    if (player.shieldRemainingMs > 0) {
      player.shieldRemainingMs = Math.max(0, player.shieldRemainingMs - dtMs);
      if (player.shieldRemainingMs === 0) {
        player.shield = 0;
      }
    }

    if (!player.alive) {
      player.respawnRemainingMs = Math.max(0, player.respawnRemainingMs - dtMs);
      continue;
    }

    const classDef = room.data.classes[player.classId];
    if (player.dashRemainingMs > 0) {
      const dashStepSec = Math.min(dtMs, player.dashRemainingMs) / 1000;
      player.x += player.dashDirX * classDef.dash.speed * dashStepSec;
      player.z += player.dashDirZ * classDef.dash.speed * dashStepSec;
      player.dashRemainingMs = Math.max(0, player.dashRemainingMs - dtMs);
    } else if (Math.hypot(player.moveX, player.moveZ) > 1e-4) {
      const speed = classDef.moveSpeed * player.speedMult;
      player.x += player.moveX * speed * dtSec;
      player.z += player.moveZ * speed * dtSec;
    }

    const clamped = clampToCircle(player.x, player.z, maxPlayerRadius);
    player.x = clamped.x;
    player.z = clamped.z;
  }

  // Handle downed/respawn safety in all Sunbloom combat zones
  if (isSunbloomZone(room.zoneId) && room.players.size > 0) {
    const players = Array.from(room.players.values());
    const anyAlive = players.some((p) => p.alive);

    if (!anyAlive) {
      const allReady = players.every((p) => p.respawnRemainingMs <= 0);
      if (allReady) {
        transitionToSkyHaven(room, players[0].id, 'return', 'wiped');
      }
    } else {
      for (const p of players) {
        if (!p.alive && p.respawnRemainingMs <= 0) {
          p.alive = true;
          p.hp = p.maxHp;
          p.x = zone.spawn.x;
          p.z = zone.spawn.z;
          p.iframeRemainingMs = 1000;
        }
      }
    }
  }
}

function stepProjectiles(room: RoomState, dtMs: number, dtSec: number): void {
  const zone = room.data.zones[room.zoneId];

  for (const proj of Array.from(room.projectiles.values())) {
    proj.x += proj.vx * dtSec;
    proj.z += proj.vz * dtSec;
    proj.remainingMs -= dtMs;

    if (proj.remainingMs <= 0 || Math.hypot(proj.x, proj.z) > zone.radius + 4) {
      room.projectiles.delete(proj.id);
      continue;
    }

    if (proj.ownerTeam === 'player') {
      let consumed = false;
      for (const enemy of Array.from(room.enemies.values())) {
        const dist = Math.hypot(enemy.x - proj.x, enemy.z - proj.z);
        if (dist <= proj.radius + ENEMY_HIT_RADIUS) {
          const dir = normalizeDir(proj.vx, proj.vz, 0);
          damageEnemy(room, enemy, proj.ownerId, proj.damage, proj.knockback, dir.x, dir.z, proj.kind);
          if (!proj.pierce) {
            consumed = true;
            break;
          }
        }
      }
      if (!consumed && room.boss) {
        const boss = room.boss;
        const wpHit = findHitWeakpoint(boss, proj.x, proj.z, proj.radius);
        const bodyDist = Math.hypot(boss.x - proj.x, boss.z - proj.z);
        if (wpHit || bodyDist <= proj.radius + boss.radius) {
          damageBoss(room, proj.ownerId, proj.damage, proj.kind, { x: proj.x, z: proj.z }, proj.radius);
          if (!proj.pierce) {
            consumed = true;
          }
        }
      }
      if (consumed) {
        room.projectiles.delete(proj.id);
      }
    }
  }
}

function stepDeployables(room: RoomState, dtMs: number): void {
  const runesmithDef = room.data.classes.runesmith;
  const knightDef = room.data.classes.sky_knight;

  for (const dep of Array.from(room.deployables.values())) {
    dep.remainingMs -= dtMs;
    if (dep.remainingMs <= 0) {
      room.deployables.delete(dep.id);
      continue;
    }

    dep.tickCooldownMs -= dtMs;
    if (dep.tickCooldownMs > 0) continue;

    if (dep.kind === 'arc_pylon') {
      let nearestEnemy: EnemyState | null = null;
      let nearestDist = Infinity;
      for (const e of room.enemies.values()) {
        const dist = Math.hypot(e.x - dep.x, e.z - dep.z);
        if (dist <= dep.radius && dist < nearestDist) {
          nearestDist = dist;
          nearestEnemy = e;
        }
      }
      const owner = room.players.get(dep.ownerId);
      const baseDmg = runesmithDef.skill1.damage ?? 14;
      const dmg = owner ? computeEffectiveAttackDamage(owner, baseDmg, room.data) : baseDmg;

      if (nearestEnemy) {
        const dir = normalizeDir(nearestEnemy.x - dep.x, nearestEnemy.z - dep.z, 0);
        damageEnemy(room, nearestEnemy, dep.ownerId, dmg, 0.8, dir.x, dir.z, 'arc_pylon');
        dep.tickCooldownMs = runesmithDef.skill1.fireIntervalMs ?? 950;
      } else if (
        room.boss &&
        Math.hypot(room.boss.x - dep.x, room.boss.z - dep.z) <= dep.radius + room.boss.radius
      ) {
        damageBoss(room, dep.ownerId, dmg, 'arc_pylon', { x: room.boss.x, z: room.boss.z }, 0);
        dep.tickCooldownMs = runesmithDef.skill1.fireIntervalMs ?? 950;
      } else {
        dep.tickCooldownMs = 150;
      }
    } else if (dep.kind === 'mending_beacon') {
      const healPerTick = runesmithDef.skill2.healPerTick ?? 12;
      for (const ally of room.players.values()) {
        if (!ally.alive) continue;
        if (Math.hypot(ally.x - dep.x, ally.z - dep.z) <= dep.radius && ally.hp < ally.maxHp) {
          const amount = Math.min(healPerTick, ally.maxHp - ally.hp);
          ally.hp += amount;
          emitEvent(room, {
            type: 'heal',
            sourceId: dep.id,
            targetId: ally.id,
            amount,
            x: ally.x,
            z: ally.z,
          });
        }
      }
      dep.tickCooldownMs = 1000;
    } else if (dep.kind === 'bulwark_banner') {
      const shieldAmount = knightDef.skill2.shieldAmount ?? 35;
      for (const ally of room.players.values()) {
        if (!ally.alive) continue;
        if (Math.hypot(ally.x - dep.x, ally.z - dep.z) <= dep.radius) {
          ally.shield = Math.max(ally.shield, shieldAmount);
          ally.shieldRemainingMs = Math.max(ally.shieldRemainingMs, 2500);
        }
      }
      dep.tickCooldownMs = 1500;
    }
  }
}

function stepEnemies(room: RoomState, dtMs: number, dtSec: number): void {
  const zone = room.data.zones[room.zoneId];
  const ringCfg = getRingConfig(room);
  const cliffLimit = zone.radius + CLIFF_KO_OFFSET;
  const damp = Math.exp(-KNOCKBACK_DAMPING * dtSec);

  for (const enemy of Array.from(room.enemies.values())) {
    const def = room.data.enemies[enemy.kind];
    const scaledDamage = Math.round(def.damage * ringCfg.enemyDamageMultiplier);

    const kbSpeed = Math.hypot(enemy.vx, enemy.vz);
    if (kbSpeed > 0.05) {
      enemy.x += enemy.vx * dtSec;
      enemy.z += enemy.vz * dtSec;
      enemy.vx *= damp;
      enemy.vz *= damp;
      if (Math.hypot(enemy.vx, enemy.vz) < 0.05) {
        enemy.vx = 0;
        enemy.vz = 0;
      }
    }

    if (Math.hypot(enemy.x, enemy.z) > cliffLimit) {
      handleEnemyDeath(room, enemy, enemy.lastAttackerId, 'cliff_knockback');
      continue;
    }

    if (!zone.combatEnabled) continue;

    if (enemy.state === 'telegraph') {
      enemy.telegraphRemainingMs -= dtMs;
      if (enemy.telegraphRemainingMs <= 0) {
        enemy.telegraphRemainingMs = 0;
        for (const player of room.players.values()) {
          if (!player.alive) continue;
          const dist = Math.hypot(player.x - enemy.telegraphX, player.z - enemy.telegraphZ);
          if (dist <= enemy.telegraphRadius) {
            damagePlayer(room, player, enemy.id, scaledDamage);
          }
        }
        enemy.state = 'recover';
        enemy.attackCooldownMs = def.attackCooldownMs;
      }
      continue;
    }

    if (enemy.state === 'recover') {
      enemy.attackCooldownMs = Math.max(0, enemy.attackCooldownMs - dtMs);
      if (enemy.attackCooldownMs <= 0) {
        enemy.state = 'idle';
      }
      continue;
    }

    let target: PlayerState | null = null;
    let targetDist = Infinity;
    for (const p of room.players.values()) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - enemy.x, p.z - enemy.z);
      if (d < targetDist) {
        targetDist = d;
        target = p;
      }
    }

    if (!target || targetDist > def.aggroRange) {
      enemy.state = 'idle';
      enemy.targetPlayerId = null;
      continue;
    }

    enemy.targetPlayerId = target.id;
    const dx = target.x - enemy.x;
    const dz = target.z - enemy.z;
    enemy.facing = Math.atan2(dx, dz);

    if (targetDist <= def.attackRange) {
      enemy.state = 'telegraph';
      enemy.telegraphRemainingMs = def.telegraphMs;
      enemy.telegraphX = target.x;
      enemy.telegraphZ = target.z;
      enemy.telegraphRadius = def.slamRadius ?? def.attackRange + 0.4;
      emitEvent(room, {
        type: 'boss_telegraph',
        enemyId: enemy.id,
        enemyKind: enemy.kind,
        x: enemy.telegraphX,
        z: enemy.telegraphZ,
        radius: enemy.telegraphRadius,
        durationMs: def.telegraphMs,
      });
    } else if (kbSpeed < 1.5) {
      enemy.state = 'chase';
      const dir = normalizeDir(dx, dz, enemy.facing);
      enemy.x += dir.x * def.moveSpeed * dtSec;
      enemy.z += dir.z * def.moveSpeed * dtSec;
      const clamped = clampToCircle(enemy.x, enemy.z, zone.radius - ENEMY_BOUNDARY_MARGIN);
      enemy.x = clamped.x;
      enemy.z = clamped.z;
    }
  }
}

function pointToSegmentDistance(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq <= 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

function stepBoss(room: RoomState, dtMs: number, dtSec: number): void {
  const boss = room.boss;
  if (!boss) return;

  const zone = room.data.zones[room.zoneId];
  const bossDef = room.data.bosses[boss.bossId];
  const ringCfg = getRingConfig(room);
  const phaseCfg = bossDef.phases[String(boss.phase) as '1' | '2'];

  boss.slamCooldownMs = Math.max(0, boss.slamCooldownMs - dtMs);
  boss.beamCooldownMs = Math.max(0, boss.beamCooldownMs - dtMs);
  boss.invulnerableRemainingMs = Math.max(0, boss.invulnerableRemainingMs - dtMs);
  boss.contactCooldownMs = Math.max(0, boss.contactCooldownMs - dtMs);

  // Intro state
  if (boss.state === 'intro') {
    boss.stateRemainingMs = Math.max(0, boss.stateRemainingMs - dtMs);
    if (boss.stateRemainingMs <= 0) {
      boss.state = 'chase';
    }
    updateBossWeakpointPositions(boss);
    return;
  }

  // Phase 2 transition invulnerable state
  if (boss.state === 'phase_transition') {
    boss.stateRemainingMs = Math.max(0, boss.stateRemainingMs - dtMs);
    if (boss.stateRemainingMs <= 0) {
      boss.state = 'chase';
    }
    updateBossWeakpointPositions(boss);
    return;
  }

  // Staggered state — no attacks or movement
  if (boss.staggerRemainingMs > 0) {
    boss.staggerRemainingMs = Math.max(0, boss.staggerRemainingMs - dtMs);
    boss.stateRemainingMs = boss.staggerRemainingMs;
    if (boss.staggerRemainingMs <= 0) {
      boss.state = 'chase';
    }
    updateBossWeakpointPositions(boss);
    return;
  }

  // Contact damage check
  if (boss.contactCooldownMs <= 0) {
    const contactDmg = Math.round(bossDef.contactDamage * ringCfg.enemyDamageMultiplier);
    let hitAny = false;
    for (const player of room.players.values()) {
      if (!player.alive) continue;
      if (Math.hypot(player.x - boss.x, player.z - boss.z) <= boss.radius + 0.5) {
        damagePlayer(room, player, boss.id, contactDmg);
        hitAny = true;
      }
    }
    if (hitAny) {
      boss.contactCooldownMs = BOSS_CONTACT_COOLDOWN_MS;
    }
  }

  // Resolve active telegraphs & attacks
  if (boss.state === 'telegraph' && boss.activeAttack === 'ground_slam') {
    boss.stateRemainingMs -= dtMs;
    if (boss.stateRemainingMs <= 0) {
      const slam = bossDef.attacks.ground_slam;
      const slamDmg = Math.round(slam.damage * ringCfg.enemyDamageMultiplier);
      for (const player of room.players.values()) {
        if (!player.alive) continue;
        const dx = player.x - boss.x;
        const dz = player.z - boss.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= slam.radius) {
          const dir = normalizeDir(dx, dz, boss.facing);
          damagePlayer(room, player, boss.id, slamDmg, {
            dirX: dir.x,
            dirZ: dir.z,
            force: slam.knockback,
          });
        }
      }
      emitEvent(room, {
        type: 'boss_attack',
        bossId: boss.bossId,
        entityId: boss.id,
        attackId: 'ground_slam',
        phase: 'impact',
        x: boss.x,
        z: boss.z,
        radius: slam.radius,
      });
      boss.activeAttack = null;
      boss.state = 'recover';
      boss.stateRemainingMs = slam.recoveryMs;
      boss.slamCooldownMs = Math.round(slam.cooldownMs * phaseCfg.attackCooldownMultiplier);
    }
    updateBossWeakpointPositions(boss);
    return;
  }

  if (boss.state === 'telegraph' && boss.activeAttack === 'solar_beam') {
    boss.stateRemainingMs -= dtMs;
    if (boss.stateRemainingMs <= 0) {
      const beam = bossDef.attacks.solar_beam;
      boss.state = 'attacking';
      boss.stateRemainingMs = beam.sweepDurationMs;
      boss.beamTotalMs = beam.sweepDurationMs;
      boss.beamCurrentAngle = boss.beamStartAngle;
      boss.beamTickAccumMs = beam.damageTickMs; // immediate first tick check
      emitEvent(room, {
        type: 'boss_attack',
        bossId: boss.bossId,
        entityId: boss.id,
        attackId: 'solar_beam',
        phase: 'impact',
        x: boss.x,
        z: boss.z,
        angle: boss.beamCurrentAngle,
      });
    }
    updateBossWeakpointPositions(boss);
    return;
  }

  if (boss.state === 'attacking' && boss.activeAttack === 'solar_beam') {
    const beam = bossDef.attacks.solar_beam;
    boss.stateRemainingMs = Math.max(0, boss.stateRemainingMs - dtMs);
    const elapsed = beam.sweepDurationMs - boss.stateRemainingMs;
    const progress = beam.sweepDurationMs > 0 ? elapsed / beam.sweepDurationMs : 1;
    const sweepRad = (beam.sweepDeg * Math.PI) / 180;
    boss.beamCurrentAngle = boss.beamStartAngle + boss.beamDirection * sweepRad * progress;
    boss.facing = boss.beamCurrentAngle;

    boss.beamTickAccumMs += dtMs;
    if (boss.beamTickAccumMs >= beam.damageTickMs) {
      boss.beamTickAccumMs -= beam.damageTickMs;
      const tickDmg = Math.round(beam.damagePerTick * ringCfg.enemyDamageMultiplier);
      const endX = boss.x + Math.sin(boss.beamCurrentAngle) * beam.beamLength;
      const endZ = boss.z + Math.cos(boss.beamCurrentAngle) * beam.beamLength;
      const halfWidth = beam.beamWidth * 0.5 + 0.5;
      for (const player of room.players.values()) {
        if (!player.alive) continue;
        const d = pointToSegmentDistance(player.x, player.z, boss.x, boss.z, endX, endZ);
        if (d <= halfWidth) {
          damagePlayer(room, player, boss.id, tickDmg);
        }
      }
    }

    if (boss.stateRemainingMs <= 0) {
      boss.activeAttack = null;
      boss.state = 'recover';
      boss.stateRemainingMs = beam.recoveryMs;
      boss.beamCooldownMs = Math.round(beam.cooldownMs * phaseCfg.attackCooldownMultiplier);
      boss.beamDirection = boss.beamDirection === 1 ? -1 : 1;
    }
    updateBossWeakpointPositions(boss);
    return;
  }

  if (boss.state === 'recover') {
    boss.stateRemainingMs = Math.max(0, boss.stateRemainingMs - dtMs);
    if (boss.stateRemainingMs <= 0) {
      boss.state = 'chase';
    }
    updateBossWeakpointPositions(boss);
    return;
  }

  // Acquire nearest alive player
  let target: PlayerState | null = null;
  let targetDist = Infinity;
  for (const p of room.players.values()) {
    if (!p.alive) continue;
    const d = Math.hypot(p.x - boss.x, p.z - boss.z);
    if (d < targetDist) {
      targetDist = d;
      target = p;
    }
  }

  if (!target || targetDist > bossDef.aggroRange) {
    boss.targetPlayerId = null;
    updateBossWeakpointPositions(boss);
    return;
  }

  boss.targetPlayerId = target.id;
  const dx = target.x - boss.x;
  const dz = target.z - boss.z;
  boss.facing = Math.atan2(dx, dz);

  // Pick attack if off cooldown
  const slam = bossDef.attacks.ground_slam;
  const beam = bossDef.attacks.solar_beam;

  if (boss.slamCooldownMs <= 0 && targetDist <= slam.radius + 1.5) {
    boss.state = 'telegraph';
    boss.activeAttack = 'ground_slam';
    boss.stateRemainingMs = slam.telegraphMs;
    boss.slamTotalMs = slam.telegraphMs;
    emitEvent(room, {
      type: 'boss_attack',
      bossId: boss.bossId,
      entityId: boss.id,
      attackId: 'ground_slam',
      phase: 'telegraph',
      x: boss.x,
      z: boss.z,
      radius: slam.radius,
    });
    emitEvent(room, {
      type: 'boss_telegraph',
      enemyId: boss.id,
      enemyKind: boss.bossId,
      x: boss.x,
      z: boss.z,
      radius: slam.radius,
      durationMs: slam.telegraphMs,
    });
    updateBossWeakpointPositions(boss);
    return;
  }

  if (boss.beamCooldownMs <= 0 && targetDist <= beam.beamLength) {
    boss.state = 'telegraph';
    boss.activeAttack = 'solar_beam';
    boss.stateRemainingMs = beam.telegraphMs;
    boss.beamTotalMs = beam.telegraphMs;
    boss.beamStartAngle = boss.facing - (boss.beamDirection * ((beam.sweepDeg * Math.PI) / 180)) * 0.25;
    boss.beamCurrentAngle = boss.beamStartAngle;
    emitEvent(room, {
      type: 'boss_attack',
      bossId: boss.bossId,
      entityId: boss.id,
      attackId: 'solar_beam',
      phase: 'telegraph',
      x: boss.x,
      z: boss.z,
      angle: boss.beamStartAngle,
    });
    updateBossWeakpointPositions(boss);
    return;
  }

  // Chase target
  if (targetDist > boss.radius + 0.8) {
    const dir = normalizeDir(dx, dz, boss.facing);
    const speed = bossDef.moveSpeed * phaseCfg.moveSpeedMultiplier;
    boss.x += dir.x * speed * dtSec;
    boss.z += dir.z * speed * dtSec;
    const clamped = clampToCircle(boss.x, boss.z, zone.radius - boss.radius - 0.6);
    boss.x = clamped.x;
    boss.z = clamped.z;
  }
  updateBossWeakpointPositions(boss);
}

function stepDockBeacon(room: RoomState, dtMs: number): void {
  if (!room.dockBeacon || !room.dockBeacon.active) return;
  room.dockBeacon.remainingMs = Math.max(0, room.dockBeacon.remainingMs - dtMs);
  if (room.dockBeacon.remainingMs <= 0) {
    const firstPlayer = Array.from(room.players.values())[0];
    const triggeredBy = firstPlayer ? firstPlayer.id : 'timeout';
    if (room.data.deepDrift.defaultChoiceOnTimeout === 'fly_home') {
      transitionToSkyHaven(room, triggeredBy, 'fly_home', 'banked');
    }
  }
}

function stepRelicDrops(room: RoomState, dtMs: number): void {
  for (const drop of Array.from(room.relicDrops.values())) {
    drop.remainingMs -= dtMs;
    if (drop.remainingMs <= 0) {
      room.relicDrops.delete(drop.id);
      continue;
    }
    for (const player of room.players.values()) {
      if (!player.alive) continue;
      if (Math.hypot(player.x - drop.x, player.z - drop.z) <= RELIC_PICKUP_RADIUS) {
        syncMaterialsFromRelicMirror(player);
        player.carriedMaterials.sunstone_shard += drop.value;
        syncRelicMirrorFromMaterials(player);
        room.expeditionRelicsCollected += drop.value;
        room.relicDrops.delete(drop.id);
        emitEvent(room, {
          type: 'relic_pickup',
          playerId: player.id,
          relicId: drop.id,
          kind: drop.kind,
          value: drop.value,
          x: drop.x,
          z: drop.z,
        });
        break;
      }
    }
  }
}

export interface StepResult {
  events: CombatEvent[];
  expeditionSummary: ExpeditionSummary | null;
  dockBeaconBroadcast: DockBeaconState | null;
}

export function stepRoom(room: RoomState, dtMs: number): StepResult {
  const safeDtMs = Math.max(0, dtMs);
  const dtSec = safeDtMs / 1000;
  room.tick += 1;
  room.serverTimeMs += safeDtMs;

  stepPlayers(room, safeDtMs, dtSec);
  stepProjectiles(room, safeDtMs, dtSec);
  stepDeployables(room, safeDtMs);
  stepEnemies(room, safeDtMs, dtSec);
  stepBoss(room, safeDtMs, dtSec);
  stepRelicDrops(room, safeDtMs);
  stepDockBeacon(room, safeDtMs);

  const events = room.pendingEvents.splice(0, room.pendingEvents.length);
  const expeditionSummary = room.pendingExpeditionSummary;
  room.pendingExpeditionSummary = null;
  const dockBeaconBroadcast = room.pendingDockBeaconBroadcast;
  room.pendingDockBeaconBroadcast = null;

  return { events, expeditionSummary, dockBeaconBroadcast };
}

function buildSnapshotTelegraphs(room: RoomState): SnapshotTelegraph[] {
  const out: SnapshotTelegraph[] = [];
  const boss = room.boss;
  if (!boss) return out;
  const bossDef = room.data.bosses[boss.bossId];

  if (boss.state === 'telegraph' && boss.activeAttack === 'ground_slam') {
    const slam = bossDef.attacks.ground_slam;
    const progress =
      boss.slamTotalMs > 0
        ? Math.max(0, Math.min(1, 1 - boss.stateRemainingMs / boss.slamTotalMs))
        : 1;
    out.push({
      id: `${boss.id}_slam`,
      kind: 'slam_ring',
      originX: boss.x,
      originZ: boss.z,
      startRadius: slam.startRadius,
      radius: slam.radius,
      currentRadius: slam.startRadius + (slam.radius - slam.startRadius) * progress,
      remainingMs: boss.stateRemainingMs,
      totalMs: boss.slamTotalMs,
    });
  } else if (
    (boss.state === 'telegraph' || boss.state === 'attacking') &&
    boss.activeAttack === 'solar_beam'
  ) {
    const beam = bossDef.attacks.solar_beam;
    out.push({
      id: `${boss.id}_beam`,
      kind: 'beam_sweep',
      originX: boss.x,
      originZ: boss.z,
      angle: boss.beamCurrentAngle,
      sweepDeg: beam.sweepDeg,
      direction: boss.beamDirection,
      length: beam.beamLength,
      width: beam.beamWidth,
      active: boss.state === 'attacking',
      remainingMs: boss.stateRemainingMs,
      totalMs: boss.beamTotalMs,
    });
  }

  return out;
}

function buildBossSnapshot(boss: BossState | null): BossSnapshot | null {
  if (!boss) return null;
  return {
    id: boss.id,
    bossId: boss.bossId,
    name: boss.name,
    hp: boss.hp,
    maxHp: boss.maxHp,
    phase: boss.phase,
    state: boss.state,
    x: boss.x,
    z: boss.z,
    position: { x: boss.x, z: boss.z },
    facing: boss.facing,
    radius: boss.radius,
    weakpoints: boss.weakpoints.map((wp) => ({ ...wp })),
    staggerRemainingMs: boss.staggerRemainingMs,
    invulnerableRemainingMs: boss.invulnerableRemainingMs,
    activeAttack: boss.activeAttack,
  };
}

export function getWorldSnapshot(room: RoomState): WorldSnapshot {
  const zone = room.data.zones[room.zoneId];
  return {
    tick: room.tick,
    serverTimeMs: room.serverTimeMs,
    roomCode: room.roomCode,
    zoneId: room.zoneId,
    zoneRadius: zone.radius,
    ring: room.currentRing,
    players: Array.from(room.players.values()).map((p) => ({
      ...p,
      cooldowns: { ...p.cooldowns },
      carriedMaterials: { ...p.carriedMaterials },
      bankedMaterials: { ...p.bankedMaterials },
      craftedItems: [...p.craftedItems],
      equippedGear: { ...p.equippedGear },
    })),
    enemies: Array.from(room.enemies.values()).map((e) => ({ ...e })),
    boss: buildBossSnapshot(room.boss),
    telegraphs: buildSnapshotTelegraphs(room),
    dockBeacon: room.dockBeacon ? { ...room.dockBeacon } : null,
    stations: { ...room.stations },
    projectiles: Array.from(room.projectiles.values()).map((pr) => ({ ...pr })),
    deployables: Array.from(room.deployables.values()).map((d) => ({ ...d })),
    relicDrops: Array.from(room.relicDrops.values()).map((r) => ({ ...r })),
    waveNumber: room.waveNumber,
    expeditionRelicsCollected: room.expeditionRelicsCollected,
    expeditionKills: room.expeditionKills,
  };
}

export function getHubWorldState(
  room: RoomState,
  persistence: PersistenceBackend = 'memory',
): HubWorldState {
  const maxUnlockedRing =
    room.data.hubStations.skiff_dock.maxRingByLevel?.[String(room.stations.skiff_dock)] ?? 2;
  return {
    roomCode: room.roomCode,
    stations: { ...room.stations },
    unlockedTrophies: [...room.unlockedTrophies],
    bestDeepDriftRing: room.bestDeepDriftRing,
    maxDeepDriftRing: maxUnlockedRing,
    persistence,
  };
}

export function getHubStateForPlayer(
  room: RoomState,
  playerId: string,
  persistence: PersistenceBackend = 'memory',
): HubState | null {
  const player = room.players.get(playerId);
  if (!player) return null;
  syncMaterialsFromRelicMirror(player);
  const playerBlock: HubPlayerState = {
    playerId: player.id,
    name: player.name,
    classId: player.classId,
    bankedMaterials: { ...player.bankedMaterials },
    craftedItems: [...player.craftedItems],
    equippedGear: { ...player.equippedGear },
  };
  return {
    ...getHubWorldState(room, persistence),
    player: playerBlock,
  };
}

export function getRoomSummary(room: RoomState): RoomSummary {
  return {
    roomCode: room.roomCode,
    zoneId: room.zoneId,
    playerCount: room.players.size,
    maxPlayers: room.data.simulation.maxPlayersPerRoom,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      classId: p.classId,
    })),
  };
}
