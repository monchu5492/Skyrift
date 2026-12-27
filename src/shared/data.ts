import rawData from '../../SKYRIFT_DATA.json' with { type: 'json' };
import type {
  ClassId,
  DockChoice,
  EnemyKind,
  GearSlot,
  MaterialBag,
  MaterialId,
  SkyriftData,
  StationId,
  ZoneId,
} from './types.js';

export const SKYRIFT_DATA: SkyriftData = rawData as unknown as SkyriftData;

export const CLASS_IDS: readonly ClassId[] = [
  'sky_knight',
  'gale_tamer',
  'runesmith',
  'tide_weaver',
] as const;

export const ZONE_IDS: readonly ZoneId[] = [
  'sky_haven',
  'sunbloom_ring1',
  'sunbloom_ring2',
  'sunbloom_ring3',
  'sunbloom_ring4',
] as const;

export const ENEMY_KINDS: readonly EnemyKind[] = [
  'moss_sprite',
  'crystal_golem',
] as const;

export const MATERIAL_IDS: readonly MaterialId[] = [
  'sunstone_shard',
  'sunwood',
  'amber_shard',
  'bloom_herb',
  'sunstone_core',
] as const;

export const STATION_IDS: readonly StationId[] = [
  'forge',
  'skiff_dock',
  'alchemy_spire',
] as const;

export const GEAR_SLOTS: readonly GearSlot[] = ['weapon', 'armor'] as const;

export const DOCK_CHOICES: readonly DockChoice[] = ['fly_home', 'sail_deeper'] as const;

export function isClassId(value: unknown): value is ClassId {
  return typeof value === 'string' && (CLASS_IDS as readonly string[]).includes(value);
}

export function isZoneId(value: unknown): value is ZoneId {
  return typeof value === 'string' && (ZONE_IDS as readonly string[]).includes(value);
}

export function isMaterialId(value: unknown): value is MaterialId {
  return typeof value === 'string' && (MATERIAL_IDS as readonly string[]).includes(value);
}

export function isStationId(value: unknown): value is StationId {
  return typeof value === 'string' && (STATION_IDS as readonly string[]).includes(value);
}

export function isGearSlot(value: unknown): value is GearSlot {
  return typeof value === 'string' && (GEAR_SLOTS as readonly string[]).includes(value);
}

export function isDockChoice(value: unknown): value is DockChoice {
  return typeof value === 'string' && (DOCK_CHOICES as readonly string[]).includes(value);
}

export function isSunbloomZone(zoneId: ZoneId): boolean {
  return zoneId !== 'sky_haven';
}

export function getZoneRing(zoneId: ZoneId, data: SkyriftData = SKYRIFT_DATA): number {
  return data.zones[zoneId]?.ring ?? 0;
}

export function createEmptyMaterials(): MaterialBag {
  return {
    sunstone_shard: 0,
    sunwood: 0,
    amber_shard: 0,
    bloom_herb: 0,
    sunstone_core: 0,
  };
}

export function normalizeMaterials(raw?: Partial<Record<string, number>> | null): MaterialBag {
  const bag = createEmptyMaterials();
  if (!raw || typeof raw !== 'object') return bag;
  for (const id of MATERIAL_IDS) {
    const val = raw[id];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      bag[id] = Math.floor(val);
    }
  }
  return bag;
}
