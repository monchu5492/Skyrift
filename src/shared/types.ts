export type ClassId = 'sky_knight' | 'gale_tamer' | 'runesmith' | 'tide_weaver';
export type ZoneId =
  | 'sky_haven'
  | 'sunbloom_ring1'
  | 'sunbloom_ring2'
  | 'sunbloom_ring3'
  | 'sunbloom_ring4';
export type EnemyKind = 'moss_sprite' | 'crystal_golem';
export type RelicKind = 'sunstone_shard';
export type MaterialId =
  | 'sunstone_shard'
  | 'sunwood'
  | 'amber_shard'
  | 'bloom_herb'
  | 'sunstone_core';
export type StationId = 'forge' | 'skiff_dock' | 'alchemy_spire';
export type GearSlot = 'weapon' | 'armor';
export type DockChoice = 'fly_home' | 'sail_deeper';
export type BossId = 'sunstone_colossus';
export type BossAttackId = 'ground_slam' | 'solar_beam';
export type BossWeakpointPosition = 'left_shoulder' | 'chest';
export type BossAiState =
  | 'intro'
  | 'chase'
  | 'telegraph'
  | 'attacking'
  | 'recover'
  | 'phase_transition'
  | 'staggered';
export type DeployableKind = 'arc_pylon' | 'mending_beacon' | 'bulwark_banner';
export type ActionType = 'basic' | 'dash' | 'skill1' | 'skill2';
export type EnemyAiState = 'idle' | 'chase' | 'telegraph' | 'recover';
export type PersistenceBackend = 'postgres' | 'memory';

export type MaterialBag = Record<MaterialId, number>;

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

export interface EquippedGear {
  weapon: string | null;
  armor: string | null;
}

export interface HubStationsState {
  forge: number;
  skiff_dock: number;
  alchemy_spire: number;
}

export interface PlayerState {
  id: string;
  saveKey?: string;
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
  carriedMaterials: MaterialBag;
  bankedMaterials: MaterialBag;
  craftedItems: string[];
  equippedGear: EquippedGear;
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

export interface BossWeakpointState {
  id: string;
  position: BossWeakpointPosition;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  active: boolean;
  shattered: boolean;
  hitRadius: number;
}

export interface BossState {
  id: string;
  bossId: BossId;
  name: string;
  x: number;
  z: number;
  facing: number;
  hp: number;
  maxHp: number;
  radius: number;
  phase: 1 | 2;
  state: BossAiState;
  stateRemainingMs: number;
  staggerRemainingMs: number;
  invulnerableRemainingMs: number;
  weakpoints: BossWeakpointState[];
  activeAttack: BossAttackId | null;
  slamCooldownMs: number;
  beamCooldownMs: number;
  beamDirection: 1 | -1;
  beamStartAngle: number;
  beamCurrentAngle: number;
  beamTotalMs: number;
  beamTickAccumMs: number;
  slamTotalMs: number;
  contactCooldownMs: number;
  targetPlayerId: string | null;
}

export interface BossSnapshot {
  id: string;
  bossId: BossId;
  name: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  state: BossAiState;
  x: number;
  z: number;
  position: Vec2;
  facing: number;
  radius: number;
  weakpoints: BossWeakpointState[];
  staggerRemainingMs: number;
  invulnerableRemainingMs: number;
  activeAttack: BossAttackId | null;
}

export type SnapshotTelegraph =
  | {
      id: string;
      kind: 'slam_ring';
      originX: number;
      originZ: number;
      startRadius: number;
      radius: number;
      currentRadius: number;
      remainingMs: number;
      totalMs: number;
    }
  | {
      id: string;
      kind: 'beam_sweep';
      originX: number;
      originZ: number;
      angle: number;
      sweepDeg: number;
      direction: 1 | -1;
      length: number;
      width: number;
      active: boolean;
      remainingMs: number;
      totalMs: number;
    };

export type DockBeaconLockReason = 'ring_locked' | 'max_ring' | null;

export interface DockBeaconState {
  active: boolean;
  ring: number;
  nextRing: number | null;
  sailDeeperLocked: boolean;
  lockReason: DockBeaconLockReason;
  remainingMs: number;
}

export interface HubPlayerState {
  playerId: string;
  name: string;
  classId: ClassId;
  bankedMaterials: MaterialBag;
  craftedItems: string[];
  equippedGear: EquippedGear;
}

export interface HubWorldState {
  roomCode: string;
  stations: HubStationsState;
  unlockedTrophies: string[];
  bestDeepDriftRing: number;
  maxDeepDriftRing: number;
  persistence: PersistenceBackend;
}

export interface HubState extends HubWorldState {
  player: HubPlayerState;
}

export type ActionResultAction =
  | 'dock_choice'
  | 'craft_item'
  | 'upgrade_station'
  | 'equip_item';

export type ActionResultErrorCode =
  | 'not_in_haven'
  | 'beacon_inactive'
  | 'not_near_beacon'
  | 'ring_locked'
  | 'max_ring'
  | 'unknown_recipe'
  | 'wrong_class'
  | 'forge_level_too_low'
  | 'already_crafted'
  | 'insufficient_materials'
  | 'max_level'
  | 'not_crafted'
  | 'wrong_slot';

export interface ActionResultPayload {
  action: ActionResultAction;
  ok: boolean;
  code: ActionResultErrorCode | null;
  message: string | null;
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
  materialsBankedThisRun?: Partial<MaterialBag>;
  ringReached?: number;
  totalKills: number;
  waveReached: number;
  playerResults: Array<{
    playerId: string;
    name: string;
    classId: ClassId;
    relicsBanked: number;
    totalBankedRelics: number;
    materialsBanked?: Partial<MaterialBag>;
    level: number;
    xp: number;
  }>;
}

export type CombatEvent =
  | {
      type: 'hit';
      sourceId: string;
      targetId: string;
      targetKind: 'player' | 'enemy' | 'boss' | 'weakpoint';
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
      portal: 'dock' | 'return' | 'fly_home' | 'sail_deeper' | 'boss_altar';
      fromZone: ZoneId;
      toZone: ZoneId;
    }
  | {
      type: 'boss_telegraph';
      enemyId: string;
      enemyKind: EnemyKind | BossId;
      x: number;
      z: number;
      radius: number;
      durationMs: number;
    }
  | {
      type: 'boss_spawn';
      bossId: BossId;
      entityId: string;
      name: string;
      x: number;
      z: number;
      maxHp: number;
      ring: number;
    }
  | {
      type: 'boss_phase';
      bossId: BossId;
      entityId: string;
      phase: 2;
      x: number;
      z: number;
    }
  | {
      type: 'boss_attack';
      bossId: BossId;
      entityId: string;
      attackId: BossAttackId;
      phase: 'telegraph' | 'impact';
      x: number;
      z: number;
      radius?: number;
      angle?: number;
    }
  | {
      type: 'weakpoint_shattered';
      bossId: BossId;
      entityId: string;
      weakpointId: string;
      position: BossWeakpointPosition;
      staggerMs: number;
      bothShattered: boolean;
      x: number;
      z: number;
    }
  | {
      type: 'boss_defeated';
      bossId: BossId;
      entityId: string;
      ring: number;
      x: number;
      z: number;
      trophy: string;
      drops: Partial<MaterialBag>;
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
  ring?: number;
  players: PlayerState[];
  enemies: EnemyState[];
  boss?: BossSnapshot | null;
  telegraphs?: SnapshotTelegraph[];
  dockBeacon?: DockBeaconState | null;
  stations?: HubStationsState;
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
  bossAltar?: ZonePortalConfig;
  dockBeacon?: ZonePortalConfig;
  stations?: Record<StationId, ZonePortalConfig>;
  combatEnabled: boolean;
  relicGoal?: number;
  ring?: number;
  anchorWaves?: number;
  bossId?: BossId;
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
  materialDrops?: Partial<Record<MaterialId, number>>;
}

export interface RelicDefinition {
  id: RelicKind;
  name: string;
  tide: string;
  value: number;
}

export interface MaterialDefinition {
  id: MaterialId;
  name: string;
  tide: string;
  kind: 'relic' | 'material' | 'boss_material';
}

export interface BossGroundSlamConfig {
  id: 'ground_slam';
  name: string;
  telegraphMs: number;
  telegraph: string;
  startRadius: number;
  radius: number;
  damage: number;
  knockback: number;
  cooldownMs: number;
  recoveryMs: number;
  centeredOn: string;
}

export interface BossSolarBeamConfig {
  id: 'solar_beam';
  name: string;
  telegraphMs: number;
  telegraph: string;
  sweepDeg: number;
  sweepDurationMs: number;
  beamLength: number;
  beamWidth: number;
  damagePerTick: number;
  damageTickMs: number;
  cooldownMs: number;
  recoveryMs: number;
  direction: string;
}

export interface BossDefinition {
  id: BossId;
  name: string;
  tide: string;
  maxHp: number;
  radius: number;
  moveSpeed: number;
  knockbackImmunity: boolean;
  knockbackMultiplier: number;
  contactDamage: number;
  aggroRange: number;
  spawn: {
    trigger: string;
    alternateTrigger: string;
    oncePerIsland: boolean;
    position: Vec2;
    introMs: number;
  };
  phaseTransition: {
    phase2AtHpFraction: number;
    transitionInvulnerableMs: number;
  };
  phases: Record<
    '1' | '2',
    {
      attacks: BossAttackId[];
      attackCooldownMultiplier: number;
      moveSpeedMultiplier: number;
      crystalWeakpointsActive?: boolean;
    }
  >;
  attacks: {
    ground_slam: BossGroundSlamConfig;
    solar_beam: BossSolarBeamConfig;
  };
  crystalWeakpoints: {
    activeFromPhase: number;
    count: number;
    positions: BossWeakpointPosition[];
    hpEach: number;
    damageMultiplier: number;
    hitRadius: number;
    staggerMsOnShatter: number;
    staggerMsWhenBothShattered: number;
    damageTakenMultiplierWhileStaggered: number;
    respawn: boolean;
  };
  drops: {
    sunstone_core: number;
    amber_shard: number;
    sunstone_shard: number;
    trophy: string;
    scaledByRingRelicMultiplier: boolean;
  };
  sprite: string;
  animationSheet?: string;
}

export interface DeepDriftRingConfig {
  ring: number;
  zoneId: ZoneId;
  enemyHpMultiplier: number;
  enemyDamageMultiplier: number;
  relicRewardMultiplier: number;
  bossHpMultiplier: number;
  skiffDockLevelRequired: number;
}

export interface DeepDriftConfig {
  minRing: number;
  maxRing: number;
  choices: DockChoice[];
  beaconActivatesOn: string;
  choiceRule: string;
  choiceWindowMs: number;
  defaultChoiceOnTimeout: DockChoice;
  flyHomeBankFraction: number;
  sailDeeperKeepsCarried: boolean;
  wipeBankFraction: number;
  wipeRounding: 'floor';
  rings: Record<string, DeepDriftRingConfig>;
}

export interface HubStationConfig {
  id: StationId;
  name: string;
  maxLevel: number;
  unlocksRecipeTierByLevel?: Record<string, number>;
  maxRingByLevel?: Record<string, number>;
  upgradeCosts: Record<string, Partial<Record<MaterialId, number>>>;
  note?: string;
}

export interface ForgeRecipeBonuses {
  attackDamageAdd?: number;
  attackDamageMultiplier?: number;
  maxHpAdd?: number;
  cooldownReduction?: number;
}

export interface ForgeRecipeDefinition {
  id: string;
  name: string;
  classId: ClassId;
  slot: GearSlot;
  tier: number;
  requiredForgeLevel: number;
  cost: Partial<Record<MaterialId, number>>;
  bonuses: ForgeRecipeBonuses;
}

export interface GearRulesConfig {
  slots: GearSlot[];
  classLocked: boolean;
  attackDamageFormula: string;
  maxHpFormula: string;
  cooldownFormula: string;
  maxCooldownReduction: number;
  appliesTo: string;
  higherTierReplacesLowerInSameSlot: boolean;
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
  materials: Record<MaterialId, MaterialDefinition>;
  bosses: Record<BossId, BossDefinition>;
  deepDrift: DeepDriftConfig;
  hubStations: Record<StationId, HubStationConfig>;
  forgeRecipes: Record<string, ForgeRecipeDefinition>;
  gearRules: GearRulesConfig;
}

export interface RoomState {
  roomCode: string;
  zoneId: ZoneId;
  currentRing: number;
  tick: number;
  serverTimeMs: number;
  rngState: number;
  nextEntityId: number;
  waveNumber: number;
  expeditionRelicsCollected: number;
  expeditionKills: number;
  stations: HubStationsState;
  unlockedTrophies: string[];
  bestDeepDriftRing: number;
  boss: BossState | null;
  bossSpawnedThisIsland: boolean;
  bossDefeatedThisIsland: boolean;
  dockBeacon: DockBeaconState | null;
  players: Map<string, PlayerState>;
  enemies: Map<string, EnemyState>;
  projectiles: Map<string, ProjectileState>;
  deployables: Map<string, DeployableState>;
  relicDrops: Map<string, RelicDropState>;
  pendingEvents: CombatEvent[];
  pendingExpeditionSummary: ExpeditionSummary | null;
  pendingDockBeaconBroadcast: DockBeaconState | null;
  dirtyWorldPersistence: boolean;
  dirtyPlayerIds: Set<string>;
  data: SkyriftData;
}
