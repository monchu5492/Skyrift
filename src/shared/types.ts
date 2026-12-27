export type ClassId = 'sky_knight' | 'gale_tamer' | 'runesmith' | 'tide_weaver';
export type ZoneId = 'sky_haven' | 'sunbloom_ring1';
export type EnemyKind = 'moss_sprite' | 'crystal_golem';
export type RelicKind = 'sunstone_shard';
export type DeployableKind = 'arc_pylon' | 'mending_beacon' | 'bulwark_banner';
export type ActionType = 'basic' | 'dash' | 'skill1' | 'skill2';
export type EnemyAiState = 'idle' | 'chase' | 'telegraph' | 'recover';

export interface Vec2 {
  x: number;
  z: number;
}

export interface PlayerCooldowns {
  basic: number;
  dash: number;
  skill1: number;
  skill2: number;
}

export interface PlayerState {
  id: string;
  name: string;
  classId: ClassId;
  x: number;
  z: number;
  facing: number;
  hp: number;
  maxHp: number;
  shield: number;
  speedMult: number;
  dashRemainingMs: number;
  iframeRemainingMs: number;
  cooldowns: PlayerCooldowns;
  carriedRelics: number;
  bankedRelics: number;
  xp: number;
  level: number;
  alive: boolean;
  respawnRemainingMs: number;
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  dashDirX: number;
  dashDirZ: number;
  speedBuffRemainingMs: number;
  shieldRemainingMs: number;
  lastInputSeq: number;
}

export interface EnemyState {
  id: string;
  kind: EnemyKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  hp: number;
  maxHp: number;
  state: EnemyAiState;
  telegraphRemainingMs: number;
  telegraphX: number;
  telegraphZ: number;
  telegraphRadius: number;
  attackCooldownMs: number;
  targetPlayerId: string | null;
  lastAttackerId: string | null;
}

export interface ProjectileState {
  id: string;
  ownerId: string;
  ownerTeam: 'player' | 'enemy';
  kind: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  damage: number;
  knockback: number;
  remainingMs: number;
  pierce?: boolean;
}

export interface DeployableState {
  id: string;
  ownerId: string;
  kind: DeployableKind;
  x: number;
  z: number;
  radius: number;
  remainingMs: number;
  tickCooldownMs: number;
}

export interface RelicDropState {
  id: string;
  kind: RelicKind;
  x: number;
  z: number;
  value: number;
  remainingMs: number;
}

export interface ExpeditionSummary {
  roomCode: string;
  fromZone: ZoneId;
  toZone: ZoneId;
  outcome: 'banked' | 'wiped';
  relicsBankedThisRun: number;
  totalKills: number;
  waveReached: number;
  playerResults: Array<{
    playerId: string;
    name: string;
    classId: ClassId;
    relicsBanked: number;
    totalBankedRelics: number;
    level: number;
    xp: number;
  }>;
}

export type CombatEvent =
  | {
      type: 'hit';
      sourceId: string;
      targetId: string;
      targetKind: 'player' | 'enemy';
      damage: number;
      x: number;
      z: number;
      skillId?: string;
      evaded?: boolean;
    }
  | {
      type: 'knockback';
      sourceId: string;
      targetId: string;
      dx: number;
      dz: number;
      force: number;
      x: number;
      z: number;
    }
  | {
      type: 'heal';
      sourceId: string;
      targetId: string;
      amount: number;
      x: number;
      z: number;
    }
  | {
      type: 'dash';
      playerId: string;
      x: number;
      z: number;
      dirX: number;
      dirZ: number;
    }
  | {
      type: 'skill';
      playerId: string;
      classId: ClassId;
      skillId: string;
      x: number;
      z: number;
      targetX?: number;
      targetZ?: number;
      radius?: number;
      synergy?: string;
      chainPoints?: Vec2[];
    }
  | {
      type: 'relic_pickup';
      playerId: string;
      relicId: string;
      kind: RelicKind;
      value: number;
      x: number;
      z: number;
    }
  | {
      type: 'zone_change';
      fromZone: ZoneId;
      toZone: ZoneId;
      triggeredBy: string;
    }
  | {
      type: 'portal_interact';
      playerId: string;
      portal: 'dock' | 'return' | 'fly_home';
      fromZone: ZoneId;
      toZone: ZoneId;
    }
  | {
      type: 'boss_telegraph';
      enemyId: string;
      enemyKind: EnemyKind;
      x: number;
      z: number;
      radius: number;
      durationMs: number;
    }
  | {
      type: 'enemy_ko';
      enemyId: string;
      enemyKind: EnemyKind;
      killerId: string | null;
      reason: 'damage' | 'cliff_knockback';
      x: number;
      z: number;
      xpAwarded: number;
    }
  | {
      type: 'ping_emote';
      playerId: string;
      emote: string;
      x: number;
      z: number;
    }
  | {
      type: 'expedition_summary';
      summary: ExpeditionSummary;
    };

export interface WorldSnapshot {
  tick: number;
  serverTimeMs: number;
  roomCode: string;
  zoneId: ZoneId;
  zoneRadius: number;
  players: PlayerState[];
  enemies: EnemyState[];
  projectiles: ProjectileState[];
  deployables: DeployableState[];
  relicDrops: RelicDropState[];
  waveNumber: number;
  expeditionRelicsCollected: number;
  expeditionKills: number;
}

export interface RoomSummary {
  roomCode: string;
  zoneId: ZoneId;
  playerCount: number;
  maxPlayers: number;
  players: Array<{
    id: string;
    name: string;
    classId: ClassId;
  }>;
}

export interface ZonePortalConfig {
  x: number;
  z: number;
  radius: number;
}

export interface ZoneDefinition {
  id: ZoneId;
  name: string;
  tide: string;
  radius: number;
  spawn: Vec2;
  dockPortal?: ZonePortalConfig;
  returnPortal?: ZonePortalConfig;
  combatEnabled: boolean;
  relicGoal?: number;
}

export interface ClassBasicAttackConfig {
  damage: number;
  range: number;
  arcDeg?: number;
  projectileSpeed?: number;
  cooldownMs: number;
  knockback: number;
  type: 'melee' | 'ranged';
}

export interface ClassDashConfig {
  speed: number;
  durationMs: number;
  iframeMs: number;
  cooldownMs: number;
}

export interface ClassSkillConfig {
  id: string;
  name: string;
  type: string;
  cooldownMs: number;
  damage?: number;
  range?: number;
  radius?: number;
  knockback?: number;
  durationMs?: number;
  shieldAmount?: number;
  speedMultiplier?: number;
  fireIntervalMs?: number;
  healPerTick?: number;
  maxBounces?: number;
  bounceRadius?: number;
}

export interface ClassDefinition {
  id: ClassId;
  name: string;
  role: string;
  maxHp: number;
  moveSpeed: number;
  basicAttack: ClassBasicAttackConfig;
  dash: ClassDashConfig;
  skill1: ClassSkillConfig;
  skill2: ClassSkillConfig;
}

export interface EnemyDefinition {
  id: EnemyKind;
  name: string;
  maxHp: number;
  moveSpeed: number;
  aggroRange: number;
  attackRange: number;
  slamRadius?: number;
  damage: number;
  telegraphMs: number;
  attackCooldownMs: number;
  relicDropChance: number;
  xp: number;
}

export interface RelicDefinition {
  id: RelicKind;
  name: string;
  tide: string;
  value: number;
}

export interface SkyriftData {
  schemaVersion: string;
  simulation: {
    tickRateHz: number;
    maxPlayersPerRoom: number;
    defaultZone: ZoneId;
  };
  zones: Record<ZoneId, ZoneDefinition>;
  classes: Record<ClassId, ClassDefinition>;
  enemies: Record<EnemyKind, EnemyDefinition>;
  relics: Record<RelicKind, RelicDefinition>;
}

export interface RoomState {
  roomCode: string;
  zoneId: ZoneId;
  tick: number;
  serverTimeMs: number;
  rngState: number;
  nextEntityId: number;
  waveNumber: number;
  expeditionRelicsCollected: number;
  expeditionKills: number;
  players: Map<string, PlayerState>;
  enemies: Map<string, EnemyState>;
  projectiles: Map<string, ProjectileState>;
  deployables: Map<string, DeployableState>;
  relicDrops: Map<string, RelicDropState>;
  pendingEvents: CombatEvent[];
  pendingExpeditionSummary: ExpeditionSummary | null;
  data: SkyriftData;
}
