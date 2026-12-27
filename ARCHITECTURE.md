# Skyrift — Technical Architecture & Team Ownership (v0.2)

## 1. Tech Stack (Mobile-First 60fps Web + Persistent Multiplayer)
- **Client:** TypeScript + Vite + **Three.js** (orthographic/angled 3D camera, crisp `NearestFilter` pixel textures, instanced voxel/low-poly meshes, pooled particle effects, responsive landscape mobile HUD).
- **Shared Core (`src/shared/`):** Deterministic types, class/skill/tide/item schemas, collision math, and network message protocol shared between client and server.
- **Server (`server/`):** Node.js + Express + WebSocket (`ws`) authoritative real-time tick server (20 Hz simulation tick with client-side prediction & smooth entity interpolation), room/server persistence in **Neon Postgres**, deployed on **Render**.
- **3D Pixel Art Pipeline (`src/assets/`):** Procedural 3D voxel/pixel-art mesh & texture generators (Three.js geometry builders + `.glb` / sprite-atlas exporters) with zero external paid dependencies, styled with cohesive per-Tide color palettes.
- **Testing:** Vitest unit & simulation tests (`src/shared/__tests__/`, `server/__tests__/`, `src/client/__tests__/`) — every milestone ships with targeted tests covering combat, netcode/tick safety, Deep Drift state transitions, and UI controls.

## 2. Team Ownership
- **Fig (Lead Architect & Game Designer):** Owns `GAME_DESIGN.md`, `ARCHITECTURE.md`, `SKYRIFT_DATA.json` schemas, milestone planning, balance sign-off, PR integration, and Render deploys.
- **Zeb (Real-Time Engine & Multiplayer Server):** Owns `src/shared/`, `server/` (authoritative 20 Hz combat loop, AI & Tide Boss state machines, Deep Drift island generator, WebSocket sync, Postgres persistence, and server/engine unit tests).
- **Kel (Mobile-First Client, Controls & UI):** Owns `src/client/` (Three.js scene/camera/lighting, landscape dual-thumb touch controls + desktop controls, client prediction/interpolation, mobile HUD, Sky-Haven UI, and client tests).
- **Vox (3D Pixel Artist & World Builder):** Owns `src/assets/` (procedural 3D pixel-art / voxel models for the 4 hero classes, weapons, sky-mounts, floating islands, Sky-Haven buildings, mobs, the 4 Tide Bosses, pixel textures, and VFX palettes).

## 3. Milestone Roadmap
- **Milestone 1 — Playable Vertical Slice (Single Sky-Haven + Ring 1 Sunbloom Island):** Landscape dual-thumb controls, 3D pixel-art hero + island + slimes/golems, real-time melee/ranged/dash combat, WebSocket co-op sync for 2–4 players, and Return-to-Haven loop.
- **Milestone 2 — Tide Boss, Deep Drift Chains, Forge & Persistence (spec v0.2.0, see §4–§9):** Sunbloom Tide Boss *The Sunstone Colossus*, push-your-luck Deep Drift (Ring 1 → Ring 4, Fly Home vs. Sail Deeper), Sky-Haven Forge crafting + hub station upgrades, Neon Postgres saves, and the Audio & VFX pass. (All 4 classes and their skills already shipped in Milestone 1.)
- **Milestone 3 — Alchemy, Mounts & Co-op Combos:** Alchemy Spire elixir recipes, Mount Roost and tamed sky-mounts, Trophy Hall display, and deeper cross-class combos (Runesmith Pylon / Tide-Weaver Rift Chain).
- **Milestone 4 — All 4 Sky-Tides & Tide Boss Raids:** Rotating Sunbloom, Stormfront, Ash Drift, and Starfall tides with all 4 multi-phase Tide Bosses, quick-ping co-op wheel, and mobile performance polish.

## 4. Milestone 2 Data Contract (schemaVersion `0.2.0`)

`SKYRIFT_DATA.json` is the single source of truth for balance and content. **Only Fig edits `SKYRIFT_DATA.json`, `ARCHITECTURE.md`, and `GAME_DESIGN.md`.** Zeb, Kel, and Vox read it (via `src/shared/data.ts`) and never hand-edit it, which keeps parallel work conflict-free.

All Milestone 1 keys (`simulation`, `zones.sky_haven`, `zones.sunbloom_ring1`, `classes`, `enemies`, `relics`) are unchanged except for the additive fields listed below. New top-level keys:

| Key | Purpose | Primary consumer |
| :--- | :--- | :--- |
| `zones.sunbloom_ring2..4` | Ring variants of Sunbloom Mesa (same layout/portals as Ring 1) | Zeb |
| `zones.sunbloom_ringN.ring / anchorWaves / bossAltar / dockBeacon / bossId` | Ring index, anchor wave count (1), boss altar `{x:0,z:-12,radius:2.6}`, dock beacon (same spot as `returnPortal`), boss id | Zeb, Kel |
| `zones.sky_haven.stations` | Hub station positions: `forge {x:-9,z:-2}`, `skiff_dock {x:0,z:-13}` (the existing dock portal), `alchemy_spire {x:9,z:-2}` | Kel, Zeb |
| `materials` | `sunstone_shard` (relic), `sunwood`, `amber_shard`, `bloom_herb`, `sunstone_core` | All |
| `enemies.*.materialDrops` | Expected material drops per kill (fractional = chance) | Zeb |
| `bosses.sunstone_colossus` | Boss stats, phases, attacks, weakpoints, drops, sprite paths | Zeb, Kel, Vox |
| `deepDrift` | Ring scaling table, choices, wipe rule | Zeb, Kel |
| `hubStations` | Station max levels, upgrade costs, Forge tier unlocks, Skiff Dock max ring per level | Zeb, Kel |
| `forgeRecipes` | 24 recipes (4 classes × weapon/armor × tiers 1–3) | Zeb, Kel |
| `gearRules` | Slots, stat formulas, cooldown reduction cap | Zeb, Kel |
| `protocol` | Milestone 2 message shapes (documentation mirror of §7) | Zeb, Kel |
| `assets` | Static asset URL manifest (mirror of §9) | Kel, Vox |

**Material ids** are the keys used inside every cost object and inside the `banked_materials` JSONB: `sunstone_shard`, `sunwood`, `amber_shard`, `bloom_herb`, `sunstone_core`.

### 4.1 Ownership boundaries for parallel work
- **Zeb (`src/shared/`, `server/`):** extends `ZoneId` with `sunbloom_ring2|3|4`, `EnemyKind`/boss types, `SkyriftData` with the new keys, protocol parsing for the §7 messages, boss AI, Deep Drift transitions, hub/crafting validation, and `server/db.ts`. Adds `pg` + `@types/pg` to `package.json` (only Zeb touches `package.json`).
- **Kel (`src/client/`):** boss rendering/telegraphs, boss HP bar, Dock Beacon choice UI, Forge/station panels, hub state handling, audio playback and VFX sprites from §9. Client treats unknown server messages as ignorable so it can ship before Zeb's server lands.
- **Vox (`src/assets/`, `public/`):** writes files under `public/` at exactly the §9 paths (creates `public/`, which does not exist yet) and any boss model/sprite code in `src/assets/`.
- Shared rule: new Milestone 2 snapshot fields are additive and optional-safe; Milestone 1 message types keep working unchanged.

## 5. Sunbloom Tide Boss — The Sunstone Colossus

Data: `bosses.sunstone_colossus`.

- **Spawn:** once per island visit, at the boss altar `{x: 0, z: -12}`, when the island's **anchor wave is cleared** (all enemies of the wave dead or knocked off; Milestone 1 spawns one wave of 5 Moss Sprites + 2 Crystal Golems on arrival), **or** earlier if a living player interacts with the boss altar. `introMs: 2000` intro before it attacks. The return portal / dock beacon stays inactive for banking-by-boss until the boss dies (Milestone 1 early-return via the return portal still works and banks carried loot).
- **Stats:** `maxHp 1400` (× `deepDrift.rings[ring].bossHpMultiplier`), `radius 2.4`, `moveSpeed 1.8`, `knockbackImmunity: true` (`knockbackMultiplier 0`), `contactDamage 12`, `aggroRange 30`.
- **Phases:** Phase 1 above 50% HP. **Phase 2 at ≤ 50% HP** (`phase2AtHpFraction 0.5`): 1500 ms invulnerable transition, attack cooldowns ×0.75, move speed ×1.2, crystal weakpoints become active.
- **Attack 1 — Telegraphed Ground Slam** (`attacks.ground_slam`): expanding amber ring telegraph for 1300 ms (radius grows 1.5 → 7.0), then heavy AoE: 34 damage and 11 knockback to players inside radius 7.0 centered on the boss. Cooldown 6000 ms, recovery 900 ms.
- **Attack 2 — Rotating Solar Beam** (`attacks.solar_beam`): sweep-line telegraph for 1100 ms, then a beam (length 22, width 1.6) rotates **180°** over 3000 ms, dealing 9 damage per 250 ms tick to players touching the beam. Direction alternates each cast. Cooldown 9000 ms.
- **Attack 3 — Crystal Weakpoints** (`crystalWeakpoints`): in Phase 2, 2 destructible sun-crystals appear on the **left shoulder** and **chest**, 160 HP each, hit radius 0.9. Damage dealt to a crystal is multiplied by **2.0**. Shattering one staggers the boss for 2500 ms; shattering both staggers it for 4000 ms. While staggered the boss takes ×1.5 damage and does not attack. Crystals do not respawn.
- **Damage/HP scaling:** enemy and boss damage × `enemyDamageMultiplier` of the current ring.
- **Drops (on defeat):** `sunstone_core ×1`, bonus `amber_shard ×6`, `sunstone_shard ×10`, each multiplied by the ring's `relicRewardMultiplier` (floor). Unlocks world trophy `sunstone_colossus` (added to `skyrift_worlds.unlocked_trophies`). Drops are shared: every player in the party receives them into carried loot.
- **Then:** the Dock Beacon activates (§6).
- **Sprites:** `/sprites/sunstone_colossus.png`; optional animation sheet `/sprites/sunstone_colossus_anim.png`. Clients must fall back to the static sprite (or the procedural model) if the animation sheet is missing.

Suggested additive snapshot/event additions (Zeb): `snapshot.boss` (id, hp, maxHp, phase, state, position, facing, weakpoints[], staggerRemainingMs), `snapshot.telegraphs[]` (kind `slam_ring | beam_sweep`, origin, radius/angle, remainingMs), events `boss_spawn`, `boss_phase`, `boss_attack` (attack id, phase telegraph/impact), `weakpoint_shattered`, `boss_defeated`.

## 6. The Deep Drift (Ring 1 → Ring 4)

Data: `deepDrift`.

- Run starts from the Sky-Haven Skiff Dock at **Ring 1** (zone `sunbloom_ring1`).
- Defeating the island boss activates the **Dock Beacon** at `{x: 0, z: -18}`. The server broadcasts `dock_beacon`; a player near the beacon sends `dock_choice`.
- **`fly_home`**: whole party returns to Sky-Haven and banks **100%** of hauled (carried, unbanked) relics and materials.
- **`sail_deeper`**: party advances to Ring N+1 (`sunbloom_ring{N+1}`), keeping all carried loot unbanked. Allowed only if N+1 ≤ `min(4, hubStations.skiff_dock.maxRingByLevel[skiffDockLevel])` — i.e. the next ring's `skiffDockLevelRequired`. Otherwise the server rejects with `action_result { ok: false, code: "ring_locked" }` (or `"max_ring"` at Ring 4) and the beacon stays active.
- **Party rule:** the choice is shared; the first valid choice from any living player at the beacon applies to the whole party. If nobody chooses within `choiceWindowMs 30000`, the default is `fly_home`.
- **Wipe rule:** if the whole party is downed during an expedition, everyone returns to Sky-Haven and each player banks **50% of their unbanked relics and materials, rounded down** (`wipeBankFraction 0.5`, `wipeRounding "floor"`). This replaces the Milestone 1 behavior of banking 0 on a wipe. Summaries are still only sent on return to Sky-Haven, and `expedition_summary.outcome` stays `'banked' | 'wiped'` (a wipe reports the 50% amount actually banked in `relicsBankedThisRun`).

| Ring | Zone | Enemy HP × | Enemy Damage × | Relic Reward × | Boss HP × | Skiff Dock level required |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `sunbloom_ring1` | 1.00 | 1.00 | 1.00 | 1.0 | 1 |
| 2 | `sunbloom_ring2` | 1.35 | 1.20 | 1.50 | 1.3 | 1 |
| 3 | `sunbloom_ring3` | 1.80 | 1.45 | 2.25 | 1.7 | 2 |
| 4 | `sunbloom_ring4` | 2.35 | 1.75 | 3.25 | 2.2 | 3 |

Relic reward multiplier applies to relic drops, material drops, and boss drops. `skyrift_worlds.best_deep_drift_ring` stores the highest ring the world has reached (1–4).

## 7. Sky-Haven Forge, Hub Upgrades & Protocol

### 7.1 Stations
`hubStations.forge`, `hubStations.skiff_dock`, `hubStations.alchemy_spire`, each **Level 1–3**, starting at Level 1. `upgradeCosts["2"]` / `["3"]` is the cost to reach that level, paid from the **requesting player's banked materials**. Station levels belong to the **world** (room code) and benefit everyone.
- Forge level N unlocks recipe tier N.
- Skiff Dock level sets the deepest reachable ring: Lv1 → Ring 2, Lv2 → Ring 3, Lv3 → Ring 4.
- Alchemy Spire: level is stored/upgradeable in Milestone 2; elixir recipes come later.

### 7.2 Forge recipes
`forgeRecipes` has 24 entries, ids `{classId}_{weapon|armor}_t{1|2|3}`, e.g. `sky_knight_weapon_t2`. Each has `classId`, `slot`, `tier`, `requiredForgeLevel`, `cost`, `bonuses`.
- Weapon bonuses: T1 +4 attack damage, T2 +9, T3 +15 and 5% cooldown reduction.
- Armor bonuses: T1 +12 max HP, T2 +26, T3 +42 and 4% cooldown reduction.
- Crafting requires: player in Sky-Haven, recipe class = player's selected class, Forge level ≥ `requiredForgeLevel`, enough banked materials, and not already crafted. Crafting does not auto-equip.
- Equipping requires the item to be crafted and match the player's class and slot. Equipping a higher tier replaces the lower tier in that slot.
- Stat formulas (`gearRules`): attack = `(class damage + Σ attackDamageAdd) × Π attackDamageMultiplier`; max HP = `class.maxHp + Σ maxHpAdd`; cooldown = `base × (1 − min(0.4, Σ cooldownReduction))`. Bonuses are recomputed server-side whenever gear or class changes.

### 7.3 Messages
WebSocket JSON, added to `ClientMessage` / `ServerMessage` in `src/shared/protocol.ts` (Zeb). Existing messages are unchanged. Milestone 1 `interact { target: 'fly_home' }` keeps working as an alias of `dock_choice { choice: 'fly_home' }`.

Client → Server:
```json
{ "type": "dock_choice", "choice": "fly_home" }
{ "type": "dock_choice", "choice": "sail_deeper" }
{ "type": "craft_item", "recipeId": "gale_tamer_armor_t1" }
{ "type": "upgrade_station", "stationId": "forge" }
{ "type": "equip_item", "itemId": "runesmith_weapon_t2", "slot": "weapon" }
{ "type": "request_hub_state" }
```
Validation: `choice` ∈ {`fly_home`, `sail_deeper`}; `stationId` ∈ {`forge`, `skiff_dock`, `alchemy_spire`}; `slot` ∈ {`weapon`, `armor`}; `recipeId`/`itemId` must be a key of `forgeRecipes`. Invalid messages are dropped by `parseClientMessage` like today. `craft_item`, `upgrade_station`, and `equip_item` are only accepted while the room is in `sky_haven` and the player is alive.

Server → Client:
```json
{ "type": "hub_state", "hub": { "roomCode": "AB12", "stations": { "forge": 1, "skiff_dock": 1, "alchemy_spire": 1 }, "unlockedTrophies": [], "bestDeepDriftRing": 1, "maxDeepDriftRing": 2, "persistence": "postgres",
  "player": { "playerId": "k_...", "name": "Skyfarer", "classId": "sky_knight", "bankedMaterials": { "sunstone_shard": 0, "sunwood": 0, "amber_shard": 0, "bloom_herb": 0, "sunstone_core": 0 }, "craftedItems": [], "equippedGear": { "weapon": null, "armor": null } } } }
{ "type": "dock_beacon", "active": true, "ring": 1, "nextRing": 2, "sailDeeperLocked": false, "lockReason": null }
{ "type": "action_result", "action": "craft_item", "ok": false, "code": "insufficient_materials", "message": "Need 4 more Sunwood" }
```
- `hub_state` is sent to a player on join/welcome, after every successful craft/upgrade/equip/bank, after a station upgrade (broadcast to the room, each recipient gets their own `player` block), and in reply to `request_hub_state`.
- `persistence` is `"postgres"` or `"memory"`.
- `action_result` error codes: `not_in_haven`, `beacon_inactive`, `not_near_beacon`, `ring_locked`, `max_ring`, `unknown_recipe`, `wrong_class`, `forge_level_too_low`, `already_crafted`, `insufficient_materials`, `max_level`, `not_crafted`, `wrong_slot`.
- `dock_beacon.lockReason` is `null`, `"ring_locked"`, or `"max_ring"`; `nextRing` is `null` at Ring 4.

HTTP (read-only): `GET /api/worlds/:roomCode/hub` → the `hub` object above without the `player` block (world fields only). 404 if the room code is unknown and has no saved world. All mutations go over WebSocket.

## 8. Neon Postgres Persistence

- **Project:** `skyrift`, project id `green-dream-30585401`, region `aws-us-west-2`, Postgres 18, database `neondb`.
- **Secret handling:** the server reads the connection string only from the `DATABASE_URL` environment variable (Render env var / local `.env`, which is gitignored). Never commit, log, print, or send the connection string or password.

### 8.1 Schema (as created)
```sql
CREATE TABLE IF NOT EXISTS skyrift_worlds (
  room_code TEXT PRIMARY KEY CHECK (room_code ~ '^[A-Z0-9]{4,6}$'),
  forge_level SMALLINT NOT NULL DEFAULT 1 CHECK (forge_level BETWEEN 1 AND 3),
  skiff_dock_level SMALLINT NOT NULL DEFAULT 1 CHECK (skiff_dock_level BETWEEN 1 AND 3),
  alchemy_spire_level SMALLINT NOT NULL DEFAULT 1 CHECK (alchemy_spire_level BETWEEN 1 AND 3),
  unlocked_trophies JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(unlocked_trophies) = 'array'),
  best_deep_drift_ring SMALLINT NOT NULL DEFAULT 1 CHECK (best_deep_drift_ring BETWEEN 1 AND 4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS skyrift_players (
  room_code TEXT NOT NULL REFERENCES skyrift_worlds(room_code) ON DELETE CASCADE,
  player_id TEXT NOT NULL CHECK (char_length(player_id) BETWEEN 1 AND 64),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 24),
  selected_class TEXT NOT NULL DEFAULT 'sky_knight' CHECK (selected_class IN ('sky_knight', 'gale_tamer', 'runesmith', 'tide_weaver')),
  banked_materials JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(banked_materials) = 'object'),
  crafted_items JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(crafted_items) = 'array'),
  equipped_gear JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(equipped_gear) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_code, player_id)
);

CREATE INDEX IF NOT EXISTS skyrift_players_room_code_idx ON skyrift_players (room_code);
```

JSONB shapes:
- `unlocked_trophies`: `["sunstone_colossus"]`
- `banked_materials`: `{ "sunstone_shard": 12, "sunwood": 3, "amber_shard": 8, "bloom_herb": 2, "sunstone_core": 1 }` (missing keys = 0)
- `crafted_items`: `["sky_knight_weapon_t1", "sky_knight_armor_t1"]`
- `equipped_gear`: `{ "weapon": "sky_knight_weapon_t1", "armor": null }`

**Stable player identity:** Milestone 1 assigns connection-scoped ids (`p_1`, `p_2`, …), which cannot key saves. Milestone 2 save key `player_id` is a client-generated persistent key (`k_` + 16–32 chars `[A-Za-z0-9]`) stored in `localStorage` and sent as optional `join.playerKey`. If absent, the server falls back to `"name:" + lowercase trimmed name` within that room. The runtime player id stays connection-scoped.

### 8.2 `server/db.ts` contract (Zeb)
```ts
export interface WorldRecord {
  roomCode: string;
  stations: { forge: number; skiff_dock: number; alchemy_spire: number };
  unlockedTrophies: string[];
  bestDeepDriftRing: number;
  updatedAt: string;
}
export interface PlayerRecord {
  roomCode: string;
  playerId: string;          // stable save key (§8.1)
  name: string;
  selectedClass: ClassId;
  bankedMaterials: Record<string, number>;
  craftedItems: string[];
  equippedGear: { weapon: string | null; armor: string | null };
  updatedAt: string;
}
export interface SkyriftStore {
  readonly backend: 'postgres' | 'memory';
  ensureWorld(roomCode: string): Promise<WorldRecord>;          // INSERT ... ON CONFLICT DO NOTHING, then load
  loadWorld(roomCode: string): Promise<WorldRecord | null>;
  saveWorld(world: WorldRecord): Promise<void>;                  // upsert, sets updated_at = now()
  loadPlayer(roomCode: string, playerId: string): Promise<PlayerRecord | null>;
  loadPlayers(roomCode: string): Promise<PlayerRecord[]>;
  savePlayer(player: PlayerRecord): Promise<void>;               // upsert on (room_code, player_id); ensureWorld first
  close(): Promise<void>;
}
export function createStore(env?: NodeJS.ProcessEnv): Promise<SkyriftStore>;
```
- Uses `pg` (`Pool`) with `connectionString: process.env.DATABASE_URL` and SSL as required by Neon.
- If `DATABASE_URL` is unset/empty, **or** the initial connection check fails, `createStore` returns the in-memory implementation (`backend: 'memory'`) and logs a warning that names only the backend, never the URL or error details containing it. The game must run fully in memory mode (tests and local dev use this).
- Column mapping: `stations.forge ↔ forge_level`, `stations.skiff_dock ↔ skiff_dock_level`, `stations.alchemy_spire ↔ alchemy_spire_level`, `unlockedTrophies ↔ unlocked_trophies`, `bestDeepDriftRing ↔ best_deep_drift_ring`, `selectedClass ↔ selected_class`, `bankedMaterials ↔ banked_materials`, `craftedItems ↔ crafted_items`, `equippedGear ↔ equipped_gear`.
- Always parameterized queries. Save triggers: player join (load), class select, banking on return to Sky-Haven, craft, equip, station upgrade, boss trophy unlock, Deep Drift ring record, and disconnect. Writes are debounced/async and must never block the 20 Hz tick; a failed write is logged (via Sentry) and retried on the next save.
- Carried (unbanked) loot is run state and is not persisted mid-run.

## 9. Audio & VFX Asset Manifest

Files live on disk under `public/` (Vite serves `public/` at `/`), so URL path `/x` = file `public/x`. Vox creates them; Kel loads them by these URLs and must tolerate a missing file (silent audio / no sprite) so client work is not blocked.

| Kind | URL | Disk path |
| :--- | :--- | :--- |
| Music | `/audio/music/sky-haven.mp3` | `public/audio/music/sky-haven.mp3` |
| Music | `/audio/music/sunbloom.mp3` | `public/audio/music/sunbloom.mp3` |
| SFX | `/audio/sfx/sword.wav` | `public/audio/sfx/sword.wav` |
| SFX | `/audio/sfx/bow.wav` | `public/audio/sfx/bow.wav` |
| SFX | `/audio/sfx/magic.wav` | `public/audio/sfx/magic.wav` |
| SFX | `/audio/sfx/hit.wav` | `public/audio/sfx/hit.wav` |
| SFX | `/audio/sfx/dash.wav` | `public/audio/sfx/dash.wav` |
| SFX | `/audio/sfx/pickup.wav` | `public/audio/sfx/pickup.wav` |
| SFX | `/audio/sfx/boss_slam.wav` | `public/audio/sfx/boss_slam.wav` |
| SFX | `/audio/sfx/boss_beam.wav` | `public/audio/sfx/boss_beam.wav` |
| SFX | `/audio/sfx/fanfare.wav` | `public/audio/sfx/fanfare.wav` |
| SFX | `/audio/sfx/ui_click.wav` | `public/audio/sfx/ui_click.wav` |
| VFX | `/vfx/hit_spark.png` | `public/vfx/hit_spark.png` |
| VFX | `/vfx/solar_burst.png` | `public/vfx/solar_burst.png` |
| VFX | `/vfx/death_dissolve.png` | `public/vfx/death_dissolve.png` |
| VFX | `/vfx/waterfall.png` | `public/vfx/waterfall.png` |
| Boss sprite | `/sprites/sunstone_colossus.png` | `public/sprites/sunstone_colossus.png` |
| Boss animation (optional) | `/sprites/sunstone_colossus_anim.png` | `public/sprites/sunstone_colossus_anim.png` |

Class → attack SFX: Sky-Knight & Runesmith `sword`, Gale-Tamer `bow`, Tide-Weaver `magic`. Music: `sky-haven` in the hub, `sunbloom` on expedition/boss. `fanfare` on boss defeat / banking. Mobile browsers require audio to start after the first user gesture.
