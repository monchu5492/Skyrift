import { Pool } from 'pg';
import {
  isClassId,
  normalizeMaterials,
} from '../src/shared/index.js';
import type {
  ClassId,
  EquippedGear,
  HubStationsState,
  MaterialBag,
  PersistenceBackend,
} from '../src/shared/index.js';

export interface WorldRecord {
  roomCode: string;
  stations: HubStationsState;
  unlockedTrophies: string[];
  bestDeepDriftRing: number;
}

export interface PlayerRecord {
  roomCode: string;
  playerKey: string;
  name: string;
  classId: ClassId;
  bankedMaterials: MaterialBag;
  craftedItems: string[];
  equippedGear: EquippedGear;
  xp: number;
  level: number;
}

export interface SkyriftStore {
  readonly backend: PersistenceBackend;
  ensureWorld(roomCode: string): Promise<WorldRecord>;
  loadWorld(roomCode: string): Promise<WorldRecord | null>;
  saveWorld(world: WorldRecord): Promise<void>;
  loadPlayer(roomCode: string, playerKey: string): Promise<PlayerRecord | null>;
  loadPlayers(roomCode: string): Promise<PlayerRecord[]>;
  savePlayer(player: PlayerRecord): Promise<void>;
  close(): Promise<void>;
}

function defaultWorldRecord(roomCode: string): WorldRecord {
  return {
    roomCode,
    stations: { forge: 1, skiff_dock: 1, alchemy_spire: 1 },
    unlockedTrophies: [],
    bestDeepDriftRing: 0,
  };
}

function cloneWorld(w: WorldRecord): WorldRecord {
  return {
    roomCode: w.roomCode,
    stations: { ...w.stations },
    unlockedTrophies: [...w.unlockedTrophies],
    bestDeepDriftRing: w.bestDeepDriftRing,
  };
}

function clonePlayer(p: PlayerRecord): PlayerRecord {
  return {
    roomCode: p.roomCode,
    playerKey: p.playerKey,
    name: p.name,
    classId: p.classId,
    bankedMaterials: { ...p.bankedMaterials },
    craftedItems: [...p.craftedItems],
    equippedGear: { ...p.equippedGear },
    xp: p.xp,
    level: p.level,
  };
}

function clampStationLevel(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(3, Math.floor(n)));
}

function clampDeepDriftRing(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(4, Math.floor(n)));
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((item): item is string => typeof item === 'string' && item.length > 0)),
  );
}

function parseEquippedGear(raw: unknown): EquippedGear {
  const out: EquippedGear = { weapon: null, armor: null };
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.weapon === 'string' && obj.weapon.length > 0) out.weapon = obj.weapon;
  if (typeof obj.armor === 'string' && obj.armor.length > 0) out.armor = obj.armor;
  return out;
}

export function createMemoryStore(): SkyriftStore {
  const worlds = new Map<string, WorldRecord>();
  const players = new Map<string, Map<string, PlayerRecord>>();

  return {
    backend: 'memory',

    async ensureWorld(roomCode: string): Promise<WorldRecord> {
      let existing = worlds.get(roomCode);
      if (!existing) {
        existing = defaultWorldRecord(roomCode);
        worlds.set(roomCode, existing);
      }
      return cloneWorld(existing);
    },

    async loadWorld(roomCode: string): Promise<WorldRecord | null> {
      const existing = worlds.get(roomCode);
      return existing ? cloneWorld(existing) : null;
    },

    async saveWorld(world: WorldRecord): Promise<void> {
      worlds.set(world.roomCode, cloneWorld(world));
    },

    async loadPlayer(roomCode: string, playerKey: string): Promise<PlayerRecord | null> {
      const map = players.get(roomCode);
      const record = map?.get(playerKey);
      return record ? clonePlayer(record) : null;
    },

    async loadPlayers(roomCode: string): Promise<PlayerRecord[]> {
      const map = players.get(roomCode);
      if (!map) return [];
      return Array.from(map.values()).map(clonePlayer);
    },

    async savePlayer(player: PlayerRecord): Promise<void> {
      if (!worlds.has(player.roomCode)) {
        worlds.set(player.roomCode, defaultWorldRecord(player.roomCode));
      }
      let map = players.get(player.roomCode);
      if (!map) {
        map = new Map();
        players.set(player.roomCode, map);
      }
      map.set(player.playerKey, clonePlayer(player));
    },

    async close(): Promise<void> {
      // No external connections to release
    },
  };
}

function createPostgresStore(pool: Pool): SkyriftStore {
  const rowToWorld = (row: Record<string, unknown>): WorldRecord => ({
    roomCode: String(row.room_code),
    stations: {
      forge: clampStationLevel(row.forge_level),
      skiff_dock: clampStationLevel(row.skiff_dock_level),
      alchemy_spire: clampStationLevel(row.alchemy_spire_level),
    },
    unlockedTrophies: parseStringArray(row.unlocked_trophies),
    bestDeepDriftRing: clampDeepDriftRing(row.best_deep_drift_ring),
  });

  const rowToPlayer = (row: Record<string, unknown>): PlayerRecord => ({
    roomCode: String(row.room_code),
    playerKey: String(row.player_id),
    name: typeof row.name === 'string' && row.name.length > 0 ? row.name : 'Skyfarer',
    classId: isClassId(row.selected_class) ? row.selected_class : 'sky_knight',
    bankedMaterials: normalizeMaterials(
      row.banked_materials && typeof row.banked_materials === 'object'
        ? (row.banked_materials as Record<string, number>)
        : undefined,
    ),
    craftedItems: parseStringArray(row.crafted_items),
    equippedGear: parseEquippedGear(row.equipped_gear),
    xp: typeof row.xp === 'number' && Number.isFinite(row.xp) ? Math.max(0, Math.floor(row.xp)) : 0,
    level:
      typeof row.level === 'number' && Number.isFinite(row.level)
        ? Math.max(1, Math.floor(row.level))
        : 1,
  });

  return {
    backend: 'postgres',

    async ensureWorld(roomCode: string): Promise<WorldRecord> {
      await pool.query(
        `INSERT INTO skyrift_worlds (
           room_code, forge_level, skiff_dock_level, alchemy_spire_level, unlocked_trophies, best_deep_drift_ring
         )
         VALUES ($1, 1, 1, 1, $2::jsonb, 1)
         ON CONFLICT (room_code) DO NOTHING`,
        [roomCode, JSON.stringify([])],
      );
      const loaded = await this.loadWorld(roomCode);
      return loaded ?? defaultWorldRecord(roomCode);
    },

    async loadWorld(roomCode: string): Promise<WorldRecord | null> {
      const res = await pool.query(
        `SELECT room_code, forge_level, skiff_dock_level, alchemy_spire_level, unlocked_trophies, best_deep_drift_ring
         FROM skyrift_worlds
         WHERE room_code = $1`,
        [roomCode],
      );
      if (res.rows.length === 0) return null;
      return rowToWorld(res.rows[0] as Record<string, unknown>);
    },

    async saveWorld(world: WorldRecord): Promise<void> {
      await pool.query(
        `INSERT INTO skyrift_worlds (
           room_code, forge_level, skiff_dock_level, alchemy_spire_level, unlocked_trophies, best_deep_drift_ring, updated_at
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, NOW())
         ON CONFLICT (room_code) DO UPDATE SET
           forge_level = EXCLUDED.forge_level,
           skiff_dock_level = EXCLUDED.skiff_dock_level,
           alchemy_spire_level = EXCLUDED.alchemy_spire_level,
           unlocked_trophies = EXCLUDED.unlocked_trophies,
           best_deep_drift_ring = EXCLUDED.best_deep_drift_ring,
           updated_at = NOW()`,
        [
          world.roomCode,
          clampStationLevel(world.stations.forge),
          clampStationLevel(world.stations.skiff_dock),
          clampStationLevel(world.stations.alchemy_spire),
          JSON.stringify(world.unlockedTrophies),
          clampDeepDriftRing(world.bestDeepDriftRing),
        ],
      );
    },

    async loadPlayer(roomCode: string, playerKey: string): Promise<PlayerRecord | null> {
      const res = await pool.query(
        `SELECT room_code, player_id, name, selected_class, banked_materials, crafted_items, equipped_gear
         FROM skyrift_players
         WHERE room_code = $1 AND player_id = $2`,
        [roomCode, playerKey],
      );
      if (res.rows.length === 0) return null;
      return rowToPlayer(res.rows[0] as Record<string, unknown>);
    },

    async loadPlayers(roomCode: string): Promise<PlayerRecord[]> {
      const res = await pool.query(
        `SELECT room_code, player_id, name, selected_class, banked_materials, crafted_items, equipped_gear
         FROM skyrift_players
         WHERE room_code = $1`,
        [roomCode],
      );
      return res.rows.map((r) => rowToPlayer(r as Record<string, unknown>));
    },

    async savePlayer(player: PlayerRecord): Promise<void> {
      await this.ensureWorld(player.roomCode);
      const safePlayerId = (player.playerKey.trim() || 'player').slice(0, 64);
      const safeName = (player.name.trim() || 'Skyfarer').slice(0, 24);
      const safeClass = isClassId(player.classId) ? player.classId : 'sky_knight';
      await pool.query(
        `INSERT INTO skyrift_players (
           room_code, player_id, name, selected_class, banked_materials, crafted_items, equipped_gear, updated_at
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, NOW())
         ON CONFLICT (room_code, player_id) DO UPDATE SET
           name = EXCLUDED.name,
           selected_class = EXCLUDED.selected_class,
           banked_materials = EXCLUDED.banked_materials,
           crafted_items = EXCLUDED.crafted_items,
           equipped_gear = EXCLUDED.equipped_gear,
           updated_at = NOW()`,
        [
          player.roomCode,
          safePlayerId,
          safeName,
          safeClass,
          JSON.stringify(player.bankedMaterials),
          JSON.stringify(player.craftedItems),
          JSON.stringify(player.equippedGear),
        ],
      );
    },

    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export async function createStore(
  env: NodeJS.ProcessEnv = process.env,
): Promise<SkyriftStore> {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    return createMemoryStore();
  }

  const isLocal =
    databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1');

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30_000,
  });

  try {
    await pool.query('SELECT 1');
    return createPostgresStore(pool);
  } catch {
    try {
      await pool.end();
    } catch {
      // Ignore cleanup error
    }
    return createMemoryStore();
  }
}
