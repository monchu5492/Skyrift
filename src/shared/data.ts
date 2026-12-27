import rawData from '../../SKYRIFT_DATA.json' with { type: 'json' };
import type { ClassId, EnemyKind, SkyriftData, ZoneId } from './types.js';

export const SKYRIFT_DATA: SkyriftData = rawData as SkyriftData;

export const CLASS_IDS: readonly ClassId[] = [
  'sky_knight',
  'gale_tamer',
  'runesmith',
  'tide_weaver',
] as const;

export const ZONE_IDS: readonly ZoneId[] = [
  'sky_haven',
  'sunbloom_ring1',
] as const;

export const ENEMY_KINDS: readonly EnemyKind[] = [
  'moss_sprite',
  'crystal_golem',
] as const;

export function isClassId(value: unknown): value is ClassId {
  return typeof value === 'string' && (CLASS_IDS as readonly string[]).includes(value);
}

export function isZoneId(value: unknown): value is ZoneId {
  return typeof value === 'string' && (ZONE_IDS as readonly string[]).includes(value);
}
