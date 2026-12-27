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

function parseStations(raw: unknown): HubStationsState {
  const base: HubStationsState = { forge: 1, skiff_dock: 1, alchemy_spire: 1 };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  for (const key of ['forge', 'skiff_dock', 'alchemy_spire'] as const) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 1) {
      base[key] = Math.floor(val);
    }
  }
  return base;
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
    stations: parseStations(row.stations),
    unlockedTrophies: parseStringArray(row.unlocked_trophies),
    bestDeepDriftRing:
      typeof row.best_deep_drift_ring === 'number' && Number.isFinite(row.best_deep_drift_ring)
        ? Math.max(0, Math.floor(row.best_deep_drift_ring))
        : 0,
  });

  const rowToPlayer = (row: Record<string, unknown>): PlayerRecord => ({
    roomCode: String(row.room_code),
    playerKey: String(row.player_key),
    name: typeof row.name === 'string' && row.name.length > 0 ? row.name : 'Skyfarer',
    classId: isClassId(row.class_id) ? row.class_id : 'sky_knight',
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
        `INSERT INTO skyrift_worlds (room_code, stations, unlocked_trophies, best_deep_drift_ring)
         VALUES ($1, $2::jsonb, $3::jsonb, 0)
         ON CONFLICT (room_code) DO NOTHING`,
        [
          roomCode,
          JSON.stringify({ forge: 1, skiff_dock: 1, alchemy_spire: 1 }),
          JSON.stringify([]),
        ],
      );
      const loaded = await this.loadWorld(roomCode);
      return loaded ?? defaultWorldRecord(roomCode);
    },

    async loadWorld(roomCode: string): Promise<WorldRecord | null> {
      const res = await pool.query(
        `SELECT room_code, stations, unlocked_trophies, best_deep_drift_ring
         FROM skyrift_worlds
         WHERE room_code = $1`,
        [roomCode],
      );
      if (res.rows.length === 0) return null;
      return rowToWorld(res.rows[0] as Record<string, unknown>);
    },

    async saveWorld(world: WorldRecord): Promise<void> {
      await pool.query(
        `INSERT INTO skyrift_worlds (room_code, stations, unlocked_trophies, best_deep_drift_ring, updated_at)
         VALUES ($1, $2::jsonb, $3::jsonb, $4, NOW())
         ON CONFLICT (room_code) DO UPDATE SET
           stations = EXCLUDED.stations,
           unlocked_trophies = EXCLUDED.unlocked_trophies,
           best_deep_drift_ring = EXCLUDED.best_deep_drift_ring,
           updated_at = NOW()`,
        [
          world.roomCode,
          JSON.stringify(world.stations),
          JSON.stringify(world.unlockedTrophies),
          world.bestDeepDriftRing,
        ],
      );
    },

    async loadPlayer(roomCode: string, playerKey: string): Promise<PlayerRecord | null> {
      const res = await pool.query(
        `SELECT room_code, player_key, name, class_id, banked_materials, crafted_items, equipped_gear, xp, level
         FROM skyrift_players
         WHERE room_code = $1 AND player_key = $2`,
        [roomCode, playerKey],
      );
      if (res.rows.length === 0) return null;
      return rowToPlayer(res.rows[0] as Record<string, unknown>);
    },

    async loadPlayers(roomCode: string): Promise<PlayerRecord[]> {
      const res = await pool.query(
        `SELECT room_code, player_key, name, class_id, banked_materials, crafted_items, equipped_gear, xp, level
         FROM skyrift_players
         WHERE room_code = $1`,
        [roomCode],
      );
      return res.rows.map((r) => rowToPlayer(r as Record<string, unknown>));
    },

    async savePlayer(player: PlayerRecord): Promise<void> {
      await this.ensureWorld(player.roomCode);
      await pool.query(
        `INSERT INTO skyrift_players (
           room_code, player_key, name, class_id, banked_materials, crafted_items, equipped_gear, xp, level, updated_at
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, NOW())
         ON CONFLICT (room_code, player_key) DO UPDATE SET
           name = EXCLUDED.name,
           class_id = EXCLUDED.class_id,
           banked_materials = EXCLUDED.banked_materials,
           crafted_items = EXCLUDED.crafted_items,
           equipped_gear = EXCLUDED.equipped_gear,
           xp = EXCLUDED.xp,
           level = EXCLUDED.level,
           updated_at = NOW()`,
        [
          player.roomCode,
          player.playerKey,
          player.name,
          player.classId,
          JSON.stringify(player.bankedMaterials),
          JSON.stringify(player.craftedItems),
          JSON.stringify(player.equippedGear),
          player.xp,
          player.level,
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
