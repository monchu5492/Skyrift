# Skyrift — Technical Architecture & Team Ownership (v0.1)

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
- **Milestone 2 — All 4 Classes, Co-op Combos & Deep Drift Chains:** Sky-Knight, Gale-Tamer, Runesmith, Tide-Weaver skills + Runesmith Pylon / Tide-Weaver Rift Chain combos, push-your-luck "Sail Deeper" island chaining, and loot banking.
- **Milestone 3 — Sky-Haven Upgrades, Crafting & Mounts:** Persistent Postgres saves per server code, Forge/Alchemy/Dock/Roost upgrades, gear crafting, and tamed sky-mounts.
- **Milestone 4 — All 4 Sky-Tides & Tide Boss Raids:** Rotating Sunbloom, Stormfront, Ash Drift, and Starfall tides with all 4 multi-phase Tide Bosses, quick-ping co-op wheel, and mobile performance polish.
