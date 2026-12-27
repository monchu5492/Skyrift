import { SKYRIFT_DATA } from './data.js';
import type {
  ActionType,
  ClassId,
  CombatEvent,
  DeployableState,
  EnemyKind,
  EnemyState,
  ExpeditionSummary,
  PlayerState,
  ProjectileState,
  RelicDropState,
  RoomState,
  RoomSummary,
  SkyriftData,
  Vec2,
  WorldSnapshot,
  ZoneId,
} from './types.js';

const PLAYER_BOUNDARY_MARGIN = 0.6;
const ENEMY_BOUNDARY_MARGIN = 0.8;
const CLIFF_KO_OFFSET = 1.2;
const ENEMY_HIT_RADIUS = 0.65;
const RELIC_PICKUP_RADIUS = 1.8;
const PORTAL_INTERACT_BUFFER = 1.0;
const RESPAWN_DURATION_MS = 2500;
const KNOCKBACK_VELOCITY_MULT = 2.2;
const KNOCKBACK_DAMPING = 5.0;

function hashRoomCode(code: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < code.length; i++) {
    h ^= code.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

export function nextRandom(room: RoomState): number {
  let t = (room.rngState + 0x6d2b79f5) >>> 0;
  room.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function nextId(room: RoomState, prefix: string): string {
  const id = room.nextEntityId++;
  return `${prefix}_${id}`;
}

function clampToCircle(x: number, z: number, maxRadius: number): Vec2 {
  const dist = Math.hypot(x, z);
  if (dist <= maxRadius || dist === 0) return { x, z };
  const scale = maxRadius / dist;
  return { x: x * scale, z: z * scale };
}

function normalizeDir(dx: number, dz: number, fallbackFacing = 0): Vec2 {
  const len = Math.hypot(dx, dz);
  if (len > 1e-4) {
    return { x: dx / len, z: dz / len };
  }
  return { x: Math.sin(fallbackFacing), z: Math.cos(fallbackFacing) };
}

function angleDiffRad(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

function emitEvent(room: RoomState, event: CombatEvent): void {
  room.pendingEvents.push(event);
}

function awardXp(player: PlayerState, xp: number): void {
  player.xp += xp;
  while (player.xp >= player.level * 100) {
    player.xp -= player.level * 100;
    player.level += 1;
    player.maxHp += 10;
    if (player.alive) {
      player.hp = Math.min(player.maxHp, player.hp + 10);
    }
  }
}

export function createRoomState(
  roomCode: string,
  data: SkyriftData = SKYRIFT_DATA,
): RoomState {
  const normalized = roomCode.trim().toUpperCase();
  return {
    roomCode: normalized,
    zoneId: data.simulation.defaultZone,
    tick: 0,
    serverTimeMs: 0,
    rngState: hashRoomCode(normalized),
    nextEntityId: 1,
    waveNumber: 0,
    expeditionRelicsCollected: 0,
    expeditionKills: 0,
    players: new Map(),
    enemies: new Map(),
    projectiles: new Map(),
    deployables: new Map(),
    relicDrops: new Map(),
    pendingEvents: [],
    pendingExpeditionSummary: null,
    data,
  };
}

export function addPlayerToRoom(
  room: RoomState,
  opts: { id: string; name: string; classId?: ClassId },
): PlayerState | null {
  if (room.players.size >= room.data.simulation.maxPlayersPerRoom && !room.players.has(opts.id)) {
    return null;
  }
  const classId: ClassId = opts.classId ?? 'sky_knight';
  const classDef = room.data.classes[classId];
  const zone = room.data.zones[room.zoneId];
  const index = room.players.size;
  const offsetAngle = (index * Math.PI * 2) / Math.max(1, room.data.simulation.maxPlayersPerRoom);
  const offsetRadius = index === 0 ? 0 : 1.6;
  const pos = clampToCircle(
    zone.spawn.x + Math.cos(offsetAngle) * offsetRadius,
    zone.spawn.z + Math.sin(offsetAngle) * offsetRadius,
    zone.radius - PLAYER_BOUNDARY_MARGIN,
  );

  const player: PlayerState = {
    id: opts.id,
    name: opts.name,
    classId,
    x: pos.x,
    z: pos.z,
    facing: 0,
    hp: classDef.maxHp,
    maxHp: classDef.maxHp,
    shield: 0,
    speedMult: 1,
    dashRemainingMs: 0,
    iframeRemainingMs: 0,
    cooldowns: { basic: 0, dash: 0, skill1: 0, skill2: 0 },
    carriedRelics: 0,
    bankedRelics: 0,
    xp: 0,
    level: 1,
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
  room.players.set(player.id, player);
  return player;
}

export function removePlayerFromRoom(room: RoomState, playerId: string): boolean {
  return room.players.delete(playerId);
}

export function applySelectClass(
  room: RoomState,
  playerId: string,
  classId: ClassId,
): boolean {
  const player = room.players.get(playerId);
  if (!player) return false;
  const classDef = room.data.classes[classId];
  if (!classDef) return false;

  const hpRatio = player.maxHp > 0 ? player.hp / player.maxHp : 1;
  const levelBonusHp = (player.level - 1) * 10;
  player.classId = classId;
  player.maxHp = classDef.maxHp + levelBonusHp;
  player.hp = room.zoneId === 'sky_haven'
    ? player.maxHp
    : Math.max(1, Math.min(player.maxHp, Math.round(player.maxHp * hpRatio)));
  player.cooldowns = { basic: 0, dash: 0, skill1: 0, skill2: 0 };
  return true;
}

export function applyPlayerInput(
  room: RoomState,
  playerId: string,
  input: { moveX: number; moveZ: number; aimX?: number; aimZ?: number; seq?: number },
): boolean {
  const player = room.players.get(playerId);
  if (!player) return false;

  const mag = Math.hypot(input.moveX, input.moveZ);
  if (mag > 1) {
    player.moveX = input.moveX / mag;
    player.moveZ = input.moveZ / mag;
  } else {
    player.moveX = input.moveX;
    player.moveZ = input.moveZ;
  }

  if (input.aimX !== undefined && input.aimZ !== undefined && Math.hypot(input.aimX, input.aimZ) > 1e-4) {
    const dir = normalizeDir(input.aimX, input.aimZ, player.facing);
    player.aimX = dir.x;
    player.aimZ = dir.z;
    player.facing = Math.atan2(dir.x, dir.z);
  } else if (mag > 1e-4) {
    const dir = normalizeDir(player.moveX, player.moveZ, player.facing);
    player.aimX = dir.x;
    player.aimZ = dir.z;
    player.facing = Math.atan2(dir.x, dir.z);
  }

  if (input.seq !== undefined) {
    player.lastInputSeq = input.seq;
  }
  return true;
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

function spawnEnemy(room: RoomState, kind: EnemyKind, x: number, z: number): EnemyState {
  const def = room.data.enemies[kind];
  const zone = room.data.zones[room.zoneId];
  const pos = clampToCircle(x, z, zone.radius - ENEMY_BOUNDARY_MARGIN);
  const enemy: EnemyState = {
    id: nextId(room, kind === 'crystal_golem' ? 'golem' : 'sprite'),
    kind,
    x: pos.x,
    z: pos.z,
    vx: 0,
    vz: 0,
    facing: 0,
    hp: def.maxHp,
    maxHp: def.maxHp,
    state: 'idle',
    telegraphRemainingMs: 0,
    telegraphX: pos.x,
    telegraphZ: pos.z,
    telegraphRadius: def.slamRadius ?? def.attackRange + 0.4,
    attackCooldownMs: 0,
    targetPlayerId: null,
    lastAttackerId: null,
  };
  room.enemies.set(enemy.id, enemy);
  return enemy;
}

export function spawnSunbloomWave(room: RoomState): void {
  room.waveNumber += 1;
  // 5 Moss Sprites + 2 Crystal Golems distributed across Sunbloom Mesa
  const spriteSpots: Vec2[] = [
    { x: -8, z: 6 },
    { x: 8, z: 6 },
    { x: -11, z: -3 },
    { x: 11, z: -3 },
    { x: 0, z: 0 },
  ];
  const golemSpots: Vec2[] = [
    { x: -6, z: -10 },
    { x: 6, z: -10 },
  ];
  for (const p of spriteSpots) {
    spawnEnemy(room, 'moss_sprite', p.x, p.z);
  }
  for (const p of golemSpots) {
    spawnEnemy(room, 'crystal_golem', p.x, p.z);
  }
}

function positionPlayersAtZoneSpawn(room: RoomState, zoneId: ZoneId): void {
  const zone = room.data.zones[zoneId];
  const players = Array.from(room.players.values());
  players.forEach((p, idx) => {
    const angle = (idx * Math.PI * 2) / Math.max(1, players.length);
    const radius = players.length === 1 ? 0 : 1.6;
    const pos = clampToCircle(
      zone.spawn.x + Math.cos(angle) * radius,
      zone.spawn.z + Math.sin(angle) * radius,
      zone.radius - PLAYER_BOUNDARY_MARGIN,
    );
    p.x = pos.x;
    p.z = pos.z;
    p.dashRemainingMs = 0;
    p.moveX = 0;
    p.moveZ = 0;
  });
}

function transitionToSunbloom(room: RoomState, triggeredBy: string): void {
  const fromZone = room.zoneId;
  room.zoneId = 'sunbloom_ring1';
  room.enemies.clear();
  room.projectiles.clear();
  room.deployables.clear();
  room.relicDrops.clear();
  room.waveNumber = 0;
  room.expeditionRelicsCollected = 0;
  room.expeditionKills = 0;

  positionPlayersAtZoneSpawn(room, 'sunbloom_ring1');
  for (const p of room.players.values()) {
    p.alive = true;
    p.respawnRemainingMs = 0;
    p.hp = p.maxHp;
    p.iframeRemainingMs = 500;
  }

  spawnSunbloomWave(room);

  emitEvent(room, {
    type: 'portal_interact',
    playerId: triggeredBy,
    portal: 'dock',
    fromZone,
    toZone: 'sunbloom_ring1',
  });
  emitEvent(room, {
    type: 'zone_change',
    fromZone,
    toZone: 'sunbloom_ring1',
    triggeredBy,
  });
}

function transitionToSkyHaven(
  room: RoomState,
  triggeredBy: string,
  portal: 'return' | 'fly_home',
  outcome: 'banked' | 'wiped',
): ExpeditionSummary {
  const fromZone = room.zoneId;
  let relicsBankedThisRun = 0;
  const playerResults: ExpeditionSummary['playerResults'] = [];

  for (const p of room.players.values()) {
    const bankedNow = outcome === 'banked' ? p.carriedRelics : 0;
    p.bankedRelics += bankedNow;
    p.carriedRelics = 0;
    relicsBankedThisRun += bankedNow;

    p.alive = true;
    p.respawnRemainingMs = 0;
    p.hp = p.maxHp;
    p.shield = 0;
    p.shieldRemainingMs = 0;
    p.dashRemainingMs = 0;
    p.iframeRemainingMs = 0;

    playerResults.push({
      playerId: p.id,
      name: p.name,
      classId: p.classId,
      relicsBanked: bankedNow,
      totalBankedRelics: p.bankedRelics,
      level: p.level,
      xp: p.xp,
    });
  }

  const summary: ExpeditionSummary = {
    roomCode: room.roomCode,
    fromZone,
    toZone: 'sky_haven',
    outcome,
    relicsBankedThisRun,
    totalKills: room.expeditionKills,
    waveReached: room.waveNumber,
    playerResults,
  };

  room.zoneId = 'sky_haven';
  room.enemies.clear();
  room.projectiles.clear();
  room.deployables.clear();
  room.relicDrops.clear();
  room.waveNumber = 0;
  room.expeditionRelicsCollected = 0;
  room.expeditionKills = 0;
  positionPlayersAtZoneSpawn(room, 'sky_haven');

  if (outcome === 'banked') {
    emitEvent(room, {
      type: 'portal_interact',
      playerId: triggeredBy,
      portal,
      fromZone,
      toZone: 'sky_haven',
    });
  }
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
  room.pendingExpeditionSummary = summary;
  return summary;
}

export function applyPlayerInteract(
  room: RoomState,
  playerId: string,
  target?: 'portal' | 'fly_home',
): boolean {
  const player = room.players.get(playerId);
  if (!player) return false;

  const zone = room.data.zones[room.zoneId];

  if (room.zoneId === 'sky_haven' && zone.dockPortal) {
    if (!player.alive) return false;
    const dist = Math.hypot(player.x - zone.dockPortal.x, player.z - zone.dockPortal.z);
    if (dist <= zone.dockPortal.radius + PORTAL_INTERACT_BUFFER) {
      transitionToSunbloom(room, playerId);
      return true;
    }
    return false;
  }

  if (room.zoneId === 'sunbloom_ring1') {
    if (target === 'fly_home') {
      transitionToSkyHaven(room, playerId, 'fly_home', 'banked');
      return true;
    }
    if (zone.returnPortal && player.alive) {
      const dist = Math.hypot(player.x - zone.returnPortal.x, player.z - zone.returnPortal.z);
      if (dist <= zone.returnPortal.radius + PORTAL_INTERACT_BUFFER) {
        transitionToSkyHaven(room, playerId, 'return', 'banked');
        return true;
      }
    }
    return false;
  }

  return false;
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
  for (const p of room.players.values()) {
    awardXp(p, def.xp);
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

  const roll = nextRandom(room);
  if (roll <= def.relicDropChance) {
    const zone = room.data.zones[room.zoneId];
    const dropPos = clampToCircle(enemy.x, enemy.z, zone.radius - 1.5);
    const relicDef = room.data.relics.sunstone_shard;
    const drop: RelicDropState = {
      id: nextId(room, 'relic'),
      kind: 'sunstone_shard',
      x: dropPos.x,
      z: dropPos.z,
      value: relicDef.value,
      remainingMs: 60000,
    };
    room.relicDrops.set(drop.id, drop);
  }
}

function damageEnemy(
  room: RoomState,
  enemy: EnemyState,
  sourceId: string,
  damage: number,
  knockbackForce: number,
  knockbackDirX: number,
  knockbackDirZ: number,
  skillId?: string,
): void {
  if (!room.enemies.has(enemy.id)) return;
  enemy.hp = Math.max(0, enemy.hp - damage);
  enemy.lastAttackerId = sourceId;

  emitEvent(room, {
    type: 'hit',
    sourceId,
    targetId: enemy.id,
    targetKind: 'enemy',
    damage,
    x: enemy.x,
    z: enemy.z,
    ...(skillId ? { skillId } : {}),
  });

  if (knockbackForce > 0) {
    const dir = normalizeDir(knockbackDirX, knockbackDirZ, 0);
    enemy.vx += dir.x * knockbackForce * KNOCKBACK_VELOCITY_MULT;
    enemy.vz += dir.z * knockbackForce * KNOCKBACK_VELOCITY_MULT;
    emitEvent(room, {
      type: 'knockback',
      sourceId,
      targetId: enemy.id,
      dx: dir.x,
      dz: dir.z,
      force: knockbackForce,
      x: enemy.x,
      z: enemy.z,
    });
  }

  if (enemy.hp <= 0) {
    handleEnemyDeath(room, enemy, sourceId, 'damage');
  }
}

function findSoftLockEnemy(
  room: RoomState,
  originX: number,
  originZ: number,
  facing: number,
  maxRange: number,
  maxConeRad: number,
): EnemyState | null {
  let best: EnemyState | null = null;
  let bestScore = Infinity;
  for (const e of room.enemies.values()) {
    const dx = e.x - originX;
    const dz = e.z - originZ;
    const dist = Math.hypot(dx, dz);
    if (dist > maxRange) continue;
    const angle = Math.atan2(dx, dz);
    const diff = angleDiffRad(angle, facing);
    if (diff > maxConeRad && dist > 1.4) continue;
    const score = dist + diff * 2.0;
    if (score < bestScore) {
      bestScore = score;
      best = e;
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

  player.cooldowns[slot] = skill.cooldownMs;

  if (skill.type === 'melee_aoe') {
    const range = skill.range ?? 3.2;
    const dmg = skill.damage ?? 30;
    const kb = skill.knockback ?? 6.0;
    emitEvent(room, {
      type: 'skill',
      playerId: player.id,
      classId: player.classId,
      skillId: skill.id,
      x: player.x,
      z: player.z,
      radius: range,
    });
    for (const enemy of Array.from(room.enemies.values())) {
      const dx = enemy.x - player.x;
      const dz = enemy.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + ENEMY_HIT_RADIUS) continue;
      const angle = Math.atan2(dx, dz);
      if (dist > 1.6 && angleDiffRad(angle, player.facing) > Math.PI * 0.6) continue;
      const dir = dist > 1e-4 ? { x: dx / dist, z: dz / dist } : aimDir;
      damageEnemy(room, enemy, player.id, dmg, kb, dir.x, dir.z, skill.id);
    }
    return;
  }

  if (skill.type === 'aura') {
    const radius = skill.radius ?? 5.0;
    const durationMs = skill.durationMs ?? 6000;
    const shieldAmount = skill.shieldAmount ?? 35;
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
    for (const ally of room.players.values()) {
      if (!ally.alive) continue;
      if (Math.hypot(ally.x - dep.x, ally.z - dep.z) <= radius) {
        ally.shield = Math.max(ally.shield, shieldAmount);
        ally.shieldRemainingMs = Math.max(ally.shieldRemainingMs, durationMs);
      }
    }
    emitEvent(room, {
      type: 'skill',
      playerId: player.id,
      classId: player.classId,
      skillId: skill.id,
      x: dep.x,
      z: dep.z,
      radius,
    });
    return;
  }

  if (skill.type === 'targeted_aoe') {
    const range = skill.range ?? 8.0;
    const radius = skill.radius ?? 3.0;
    const dmg = skill.damage ?? 30;
    const kb = skill.knockback ?? 2.0;
    const lock = findSoftLockEnemy(room, player.x, player.z, player.facing, range, Math.PI * 0.45);
    const rawTarget = lock
      ? { x: lock.x, z: lock.z }
      : { x: player.x + aimDir.x * (range * 0.65), z: player.z + aimDir.z * (range * 0.65) };
    const target = clampToCircle(rawTarget.x, rawTarget.z, zone.radius - 0.5);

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

    for (const enemy of Array.from(room.enemies.values())) {
      const dx = enemy.x - target.x;
      const dz = enemy.z - target.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= radius + ENEMY_HIT_RADIUS) {
        const dir = dist > 1e-4 ? { x: dx / dist, z: dz / dist } : aimDir;
        damageEnemy(room, enemy, player.id, dmg, kb, dir.x, dir.z, skill.id);
      }
    }
    return;
  }

  if (skill.type === 'buff') {
    const radius = skill.radius ?? 5.5;
    const durationMs = skill.durationMs ?? 4500;
    const speedMult = skill.speedMultiplier ?? 1.35;
    for (const ally of room.players.values()) {
      if (!ally.alive) continue;
      if (Math.hypot(ally.x - player.x, ally.z - player.z) <= radius) {
        ally.speedMult = Math.max(ally.speedMult, speedMult);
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
    // Limit to 2 active arc_pylons per player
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
    // Immediate pulse on deploy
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
    const baseDamage = skill.damage ?? 32;
    let bouncesRemaining = skill.maxBounces ?? 3;
    let damageMult = 1.0;
    let pylonSynergy = false;

    type ChainNode =
      | { kind: 'enemy'; entity: EnemyState }
      | { kind: 'pylon'; entity: DeployableState };

    const visited = new Set<string>();
    const chainPoints: Vec2[] = [{ x: player.x, z: player.z }];

    const pickNode = (originX: number, originZ: number, maxDist: number, preferFacing?: number): ChainNode | null => {
      let best: ChainNode | null = null;
      let bestScore = Infinity;

      for (const e of room.enemies.values()) {
        if (visited.has(e.id)) continue;
        const dist = Math.hypot(e.x - originX, e.z - originZ);
        if (dist > maxDist) continue;
        const anglePenalty = preferFacing !== undefined
          ? angleDiffRad(Math.atan2(e.x - originX, e.z - originZ), preferFacing) * 1.5
          : 0;
        const score = dist + anglePenalty;
        if (score < bestScore) {
          bestScore = score;
          best = { kind: 'enemy', entity: e };
        }
      }

      for (const d of room.deployables.values()) {
        if (d.kind !== 'arc_pylon' || visited.has(d.id)) continue;
        const dist = Math.hypot(d.x - originX, d.z - originZ);
        if (dist > maxDist) continue;
        const anglePenalty = preferFacing !== undefined
          ? angleDiffRad(Math.atan2(d.x - originX, d.z - originZ), preferFacing) * 1.5
          : 0;
        const score = dist + anglePenalty - 0.5; // slight preference to conduct through pylons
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
    const dashDir = Math.hypot(player.moveX, player.moveZ) > 1e-4
      ? normalizeDir(player.moveX, player.moveZ, player.facing)
      : aimDir;
    player.dashDirX = dashDir.x;
    player.dashDirZ = dashDir.z;
    player.facing = Math.atan2(dashDir.x, dashDir.z);
    player.dashRemainingMs = classDef.dash.durationMs;
    player.iframeRemainingMs = Math.max(player.iframeRemainingMs, classDef.dash.iframeMs);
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
    player.cooldowns.basic = basic.cooldownMs;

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
        damageEnemy(room, enemy, player.id, basic.damage, basic.knockback, dir.x, dir.z, 'basic');
      }
    } else {
      const speed = basic.projectileSpeed ?? 20;
      const lock = findSoftLockEnemy(room, player.x, player.z, player.facing, basic.range, Math.PI / 6);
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
        damage: basic.damage,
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
    // Decrement cooldowns & timers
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

  // Handle downed/respawn safety in combat zones
  if (room.zoneId === 'sunbloom_ring1' && room.players.size > 0) {
    const players = Array.from(room.players.values());
    const anyAlive = players.some((p) => p.alive);

    if (!anyAlive) {
      // Whole party downed — once all respawn timers expire, safely return to Sky-Haven
      const allReady = players.every((p) => p.respawnRemainingMs <= 0);
      if (allReady) {
        transitionToSkyHaven(room, players[0].id, 'return', 'wiped');
      }
    } else {
      // Individual downed player respawns at island spawn after timer expires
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
      let nearest: EnemyState | null = null;
      let nearestDist = Infinity;
      for (const e of room.enemies.values()) {
        const dist = Math.hypot(e.x - dep.x, e.z - dep.z);
        if (dist <= dep.radius && dist < nearestDist) {
          nearestDist = dist;
          nearest = e;
        }
      }
      if (nearest) {
        const dmg = runesmithDef.skill1.damage ?? 14;
        const dir = normalizeDir(nearest.x - dep.x, nearest.z - dep.z, 0);
        damageEnemy(room, nearest, dep.ownerId, dmg, 0.8, dir.x, dir.z, 'arc_pylon');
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
  const cliffLimit = zone.radius + CLIFF_KO_OFFSET;
  const damp = Math.exp(-KNOCKBACK_DAMPING * dtSec);

  for (const enemy of Array.from(room.enemies.values())) {
    const def = room.data.enemies[enemy.kind];

    // Integrate knockback velocity first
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

    // Check knockback-off-cliff instant KO
    if (Math.hypot(enemy.x, enemy.z) > cliffLimit) {
      handleEnemyDeath(room, enemy, enemy.lastAttackerId, 'cliff_knockback');
      continue;
    }

    if (!zone.combatEnabled) continue;

    // Telegraph resolution
    if (enemy.state === 'telegraph') {
      enemy.telegraphRemainingMs -= dtMs;
      if (enemy.telegraphRemainingMs <= 0) {
        enemy.telegraphRemainingMs = 0;
        for (const player of room.players.values()) {
          if (!player.alive) continue;
          const dist = Math.hypot(player.x - enemy.telegraphX, player.z - enemy.telegraphZ);
          if (dist <= enemy.telegraphRadius) {
            if (player.iframeRemainingMs > 0) {
              emitEvent(room, {
                type: 'hit',
                sourceId: enemy.id,
                targetId: player.id,
                targetKind: 'player',
                damage: 0,
                x: player.x,
                z: player.z,
                evaded: true,
              });
              continue;
            }
            let remainingDmg = def.damage;
            if (player.shield > 0) {
              const absorbed = Math.min(player.shield, remainingDmg);
              player.shield -= absorbed;
              remainingDmg -= absorbed;
            }
            player.hp = Math.max(0, player.hp - remainingDmg);
            emitEvent(room, {
              type: 'hit',
              sourceId: enemy.id,
              targetId: player.id,
              targetKind: 'player',
              damage: def.damage,
              x: player.x,
              z: player.z,
            });
            if (player.hp <= 0) {
              player.alive = false;
              player.respawnRemainingMs = RESPAWN_DURATION_MS;
            }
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

    // Find nearest alive player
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
        player.carriedRelics += drop.value;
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
  stepRelicDrops(room, safeDtMs);

  const events = room.pendingEvents.splice(0, room.pendingEvents.length);
  const expeditionSummary = room.pendingExpeditionSummary;
  room.pendingExpeditionSummary = null;

  return { events, expeditionSummary };
}

export function getWorldSnapshot(room: RoomState): WorldSnapshot {
  const zone = room.data.zones[room.zoneId];
  return {
    tick: room.tick,
    serverTimeMs: room.serverTimeMs,
    roomCode: room.roomCode,
    zoneId: room.zoneId,
    zoneRadius: zone.radius,
    players: Array.from(room.players.values()).map((p) => ({
      ...p,
      cooldowns: { ...p.cooldowns },
    })),
    enemies: Array.from(room.enemies.values()).map((e) => ({ ...e })),
    projectiles: Array.from(room.projectiles.values()).map((pr) => ({ ...pr })),
    deployables: Array.from(room.deployables.values()).map((d) => ({ ...d })),
    relicDrops: Array.from(room.relicDrops.values()).map((r) => ({ ...r })),
    waveNumber: room.waveNumber,
    expeditionRelicsCollected: room.expeditionRelicsCollected,
    expeditionKills: room.expeditionKills,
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
