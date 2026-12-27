import { SKYRIFT_DATA, type ClassId } from '../shared/index.js';

export type StationId = 'forge' | 'skiff_dock' | 'alchemy_spire';
export type GearSlot = 'weapon' | 'armor';
export type MaterialId = 'sunstone_shard' | 'sunwood' | 'amber_shard' | 'bloom_herb' | 'sunstone_core';

export interface CostMap {
  [material: string]: number;
}

export interface ForgeRecipe {
  id: string;
  name: string;
  classId: ClassId;
  slot: GearSlot;
  tier: number;
  requiredForgeLevel: number;
  cost: CostMap;
  bonuses: {
    attackDamageAdd?: number;
    maxHpAdd?: number;
    cooldownReduction?: number;
    attackDamageMultiplier?: number;
  };
}

export interface HubStationDef {
  id: StationId;
  name: string;
  maxLevel: number;
  upgradeCosts: Record<string, CostMap>;
  maxRingByLevel?: Record<string, number>;
  unlocksRecipeTierByLevel?: Record<string, number>;
}

export interface WeakpointView {
  id: string;
  label: string;
  shattered: boolean;
  hp: number;
  maxHp: number;
}

export interface BossView {
  active: boolean;
  name: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  staggered: boolean;
  x: number;
  z: number;
  facing: number;
  weakpoints: WeakpointView[];
  beamAngle: number | null;
}

export interface DockBeaconView {
  active: boolean;
  ring: number;
  nextRing: number | null;
  sailDeeperLocked: boolean;
  lockReason: string | null;
  remainingMs: number;
  votesFlyHome: number;
  votesSailDeeper: number;
  relicMultiplier: number;
  carriedRelics: number;
}

interface Milestone2Data {
  forgeRecipes?: Record<string, ForgeRecipe> | ForgeRecipe[];
  hubStations?: Record<StationId, HubStationDef>;
  deepDrift?: {
    choiceWindowMs?: number;
    rings?: Record<string, { ring: number; relicRewardMultiplier: number; skiffDockLevelRequired: number }>;
  };
  bosses?: { sunstone_colossus?: { name?: string; phaseTransition?: { phase2AtHpFraction?: number } } };
  materials?: Record<string, { name: string }>;
}

const data = SKYRIFT_DATA as unknown as Milestone2Data;

export const MATERIAL_LABELS: Record<string, string> = {
  sunstone_shard: 'Sunstone Shard',
  sunwood: 'Sunwood',
  amber_shard: 'Amber Shard',
  bloom_herb: 'Bloom Herb',
  sunstone_core: 'Sunstone Core',
};

export function listForgeRecipes(): ForgeRecipe[] {
  const raw = data.forgeRecipes;
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : Object.values(raw);
  return list.filter((r) => r && typeof r.id === 'string');
}

export function filterForgeRecipes(classId: ClassId | 'all', preferClass?: ClassId): ForgeRecipe[] {
  const all = listForgeRecipes();
  const filtered = classId === 'all' ? all.slice() : all.filter((r) => r.classId === classId);
  const priority = preferClass ?? (classId === 'all' ? undefined : classId);
  if (!priority) return filtered;
  return filtered.sort((a, b) => {
    const ap = a.classId === priority ? 0 : 1;
    const bp = b.classId === priority ? 0 : 1;
    if (ap !== bp) return ap - bp;
    if (a.classId !== b.classId) return a.classId.localeCompare(b.classId);
    if (a.slot !== b.slot) return a.slot.localeCompare(b.slot);
    return a.tier - b.tier;
  });
}

export function canAfford(cost: CostMap | undefined, banked: Record<string, number> | undefined): boolean {
  if (!cost) return true;
  for (const [id, amount] of Object.entries(cost)) {
    if ((banked?.[id] ?? 0) < amount) return false;
  }
  return true;
}

export function formatCost(cost: CostMap | undefined): string {
  if (!cost) return '—';
  const parts = Object.entries(cost).map(([id, amount]) => `${amount} ${MATERIAL_LABELS[id] ?? id}`);
  return parts.length ? parts.join(' · ') : '—';
}

export function formatBonuses(bonuses: ForgeRecipe['bonuses'] | undefined): string {
  if (!bonuses) return '';
  const parts: string[] = [];
  if (bonuses.attackDamageAdd) parts.push(`+${bonuses.attackDamageAdd} Attack`);
  if (bonuses.maxHpAdd) parts.push(`+${bonuses.maxHpAdd} Max HP`);
  if (bonuses.cooldownReduction) parts.push(`${Math.round(bonuses.cooldownReduction * 100)}% Cooldown`);
  return parts.join(' · ');
}

export function getStationDef(stationId: StationId): HubStationDef | null {
  return data.hubStations?.[stationId] ?? null;
}

export function nextStationUpgrade(stationId: StationId, currentLevel: number): {
  nextLevel: number | null;
  cost: CostMap | null;
  benefit: string;
  maxed: boolean;
} {
  const def = getStationDef(stationId);
  const maxLevel = def?.maxLevel ?? 3;
  if (currentLevel >= maxLevel) {
    return { nextLevel: null, cost: null, benefit: 'Max level', maxed: true };
  }
  const nextLevel = currentLevel + 1;
  const cost = def?.upgradeCosts?.[String(nextLevel)] ?? null;
  let benefit = `Upgrade to Lv ${nextLevel}`;
  if (stationId === 'forge') {
    const tier = def?.unlocksRecipeTierByLevel?.[String(nextLevel)] ?? nextLevel;
    benefit = `Unlocks Forge tier ${tier} recipes`;
  } else if (stationId === 'skiff_dock') {
    const ring = def?.maxRingByLevel?.[String(nextLevel)] ?? nextLevel + 1;
    benefit = `Unlocks Deep Drift Ring ${ring}`;
  } else {
    benefit = 'Alchemy level stored for later elixir recipes';
  }
  return { nextLevel, cost, benefit, maxed: false };
}

export function ringFromZone(zoneId: string): number {
  const match = /^sunbloom_ring(\d)$/.exec(zoneId);
  if (match) return Number(match[1]);
  return zoneId === 'sky_haven' ? 0 : 1;
}

export function relicMultiplierForRing(ring: number): number {
  return data.deepDrift?.rings?.[String(ring)]?.relicRewardMultiplier ?? 1;
}

export function sailDeeperEligibility(ring: number, skiffDockLevel: number): {
  allowed: boolean;
  nextRing: number | null;
  reason: 'max_ring' | 'ring_locked' | null;
} {
  if (ring >= 4) return { allowed: false, nextRing: null, reason: 'max_ring' };
  const nextRing = ring + 1;
  const required = data.deepDrift?.rings?.[String(nextRing)]?.skiffDockLevelRequired ?? 1;
  const dockCap = data.hubStations?.skiff_dock?.maxRingByLevel?.[String(skiffDockLevel)] ?? 2;
  if (nextRing > Math.min(4, dockCap) || skiffDockLevel < required) {
    return { allowed: false, nextRing, reason: 'ring_locked' };
  }
  return { allowed: true, nextRing, reason: null };
}

export function dockCountdownRemaining(startedAtMs: number, nowMs: number, windowMs = data.deepDrift?.choiceWindowMs ?? 30000): number {
  return Math.max(0, windowMs - Math.max(0, nowMs - startedAtMs));
}

export function bossPhaseFromHp(hp: number, maxHp: number, explicitPhase?: number): 1 | 2 {
  if (explicitPhase === 2) return 2;
  if (explicitPhase === 1 && hp / Math.max(1, maxHp) > 0.5) return 1;
  const threshold = data.bosses?.sunstone_colossus?.phaseTransition?.phase2AtHpFraction ?? 0.5;
  return hp / Math.max(1, maxHp) <= threshold ? 2 : 1;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function readBossView(snapshot: unknown): BossView | null {
  const snap = asRecord(snapshot);
  if (!snap) return null;
  let boss = asRecord(snap.boss);
  if (!boss && Array.isArray(snap.enemies)) {
    boss = (snap.enemies as unknown[]).map(asRecord).find((e) => e && (e.kind === 'sunstone_colossus' || e.id === 'sunstone_colossus')) ?? null;
  }
  if (!boss) return null;
  const hp = num(boss.hp);
  const maxHp = Math.max(1, num(boss.maxHp, 1400));
  if (hp <= 0 && boss.alive === false) return null;
  const phase = bossPhaseFromHp(hp, maxHp, typeof boss.phase === 'number' ? boss.phase : undefined);
  const stagger = num(boss.staggerRemainingMs);
  const rawWeak = Array.isArray(boss.weakpoints) ? boss.weakpoints : [];
  const labels = ['Left Shoulder', 'Chest'];
  const weakpoints: WeakpointView[] = [0, 1].map((i) => {
    const wp = asRecord(rawWeak[i]);
    const shattered = wp ? Boolean(wp.shattered || wp.destroyed || num(wp.hp, 1) <= 0) : false;
    return {
      id: typeof wp?.id === 'string' ? wp.id : `wp_${i}`,
      label: typeof wp?.position === 'string' ? wp.position.replace('_', ' ') : labels[i],
      shattered,
      hp: wp ? num(wp.hp, shattered ? 0 : 160) : shattered ? 0 : 160,
      maxHp: wp ? Math.max(1, num(wp.maxHp, 160)) : 160,
    };
  });
  const pos = asRecord(boss.position);
  return {
    active: hp > 0,
    name: 'Sunstone Colossus',
    hp,
    maxHp,
    phase,
    staggered: stagger > 0 || boss.state === 'staggered' || boss.staggered === true,
    x: num(boss.x, num(pos?.x)),
    z: num(boss.z, num(pos?.z, -12)),
    facing: num(boss.facing),
    weakpoints,
    beamAngle: typeof boss.beamAngle === 'number' ? boss.beamAngle : null,
  };
}

export interface TelegraphView {
  kind: 'slam_ring' | 'beam_sweep';
  x: number;
  z: number;
  radius: number;
  angle: number;
  length: number;
  width: number;
  progress: number;
}

export function readTelegraphs(snapshot: unknown, boss: BossView | null): TelegraphView[] {
  const snap = asRecord(snapshot);
  const out: TelegraphView[] = [];
  const list = snap && Array.isArray(snap.telegraphs) ? snap.telegraphs : [];
  for (const item of list) {
    const t = asRecord(item);
    if (!t) continue;
    const kind = t.kind === 'beam_sweep' || t.kind === 'solar_beam' ? 'beam_sweep' : t.kind === 'slam_ring' || t.kind === 'ground_slam' ? 'slam_ring' : null;
    if (!kind) continue;
    const origin = asRecord(t.origin);
    const duration = num(t.totalMs, num(t.durationMs, kind === 'slam_ring' ? 1300 : 1100));
    const remaining = num(t.remainingMs, duration);
    out.push({
      kind,
      x: num(t.originX, num(t.x, num(origin?.x, boss?.x ?? 0))),
      z: num(t.originZ, num(t.z, num(origin?.z, boss?.z ?? 0))),
      radius: num(t.currentRadius, num(t.radius, 7)),
      angle: num(t.angle, num(t.beamAngle, boss?.beamAngle ?? boss?.facing ?? 0)),
      length: num(t.length, 22),
      width: num(t.width, 1.6),
      progress: duration > 0 ? Math.max(0, Math.min(1, 1 - remaining / duration)) : 1,
    });
  }
  if (out.length === 0 && boss) {
    const state = asRecord(snap?.boss)?.state;
    if (state === 'slam_telegraph' || state === 'ground_slam') {
      out.push({ kind: 'slam_ring', x: boss.x, z: boss.z, radius: 7, angle: boss.facing, length: 22, width: 1.6, progress: 0.5 });
    }
    if (state === 'beam_telegraph' || state === 'solar_beam' || state === 'beam_sweep') {
      out.push({ kind: 'beam_sweep', x: boss.x, z: boss.z, radius: 7, angle: boss.beamAngle ?? boss.facing, length: 22, width: 1.6, progress: 0.5 });
    }
  }
  return out;
}

export function readDockBeacon(messageOrSnapshot: unknown, nowMs: number, startedAtMs: number | null): DockBeaconView | null {
  const obj = asRecord(messageOrSnapshot);
  if (!obj) return null;
  const nested = asRecord(obj.dockBeacon) ?? asRecord(obj.dock_beacon) ?? (obj.type === 'dock_beacon' ? obj : null);
  const src = nested ?? (typeof obj.dockBeaconActive === 'boolean' ? obj : null);
  if (!src) return null;
  const active = src.active !== false && src.dockBeaconActive !== false;
  if (!active) return null;
  const ring = Math.max(1, num(src.ring, 1));
  const nextRing = src.nextRing === null ? null : typeof src.nextRing === 'number' ? src.nextRing : ring >= 4 ? null : ring + 1;
  const remaining = typeof src.remainingMs === 'number'
    ? Math.max(0, src.remainingMs)
    : startedAtMs == null
      ? 30000
      : dockCountdownRemaining(startedAtMs, nowMs);
  return {
    active: true,
    ring,
    nextRing,
    sailDeeperLocked: Boolean(src.sailDeeperLocked) || nextRing == null,
    lockReason: typeof src.lockReason === 'string' ? src.lockReason : nextRing == null ? 'max_ring' : null,
    remainingMs: remaining,
    votesFlyHome: num(src.votesFlyHome, num(asRecord(src.votes)?.fly_home)),
    votesSailDeeper: num(src.votesSailDeeper, num(asRecord(src.votes)?.sail_deeper)),
    relicMultiplier: relicMultiplierForRing(ring),
    carriedRelics: num(src.carriedRelics),
  };
}
