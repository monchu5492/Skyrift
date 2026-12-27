# Skyrift — Game Design Bible (v0.1)

**Genre:** Mobile-First 3D Pixel-Art Real-Time Action Multiplayer RPG  
**Platform & Controls:** Mobile-first web app (PWA-ready), **Landscape Dual-Thumb** (left floating virtual joystick, right Attack + Dodge-Dash + 3 Class Skills + Quick Ping/Emote wheel), with full desktop WASD + mouse support.  
**Art Direction:** 3D Pixel Art (voxel & crisp low-poly faceted meshes with pixelated NearestFilter textures, bright silhouettes, chunky hit effects, bold ground telegraph rings). Sunlit & cozy at the **Sky-Haven** hub; moodier, higher-contrast palettes the farther out you sail into the **Sky-Tides**.  
**Multiplayer:** Persistent drop-in/drop-out co-op servers (1–8 players per room code, backed by Postgres), playable solo or with friends anytime.

---

## 1. Core Gameplay Loop ("5-Minute Entry, 60-Minute Rabbit Hole")

1. **Sky-Haven (Persistent Home Hub)**
   - Your server's permanent floating island. Walk around with friends, visit the Forge, Alchemy Spire, Skiff Dock, Mount Roost, and Trophy Hall, check the active **Sky-Tide**, gear up, and hop onto a Sky-Skiff.
2. **Sky-Tide Expeditions (5–10 min per island)**
   - Sail/drop onto a drifting wild island in the active Sky-Tide. Fight pixel-3D mobs in real-time combat, harvest Tide Relics & reagents, solve light environmental hazards, and clear the island's anchor objective (or Tide Boss).
3. **The Deep Drift (Push-Your-Luck Longer Play)**
   - Clearing an island unlocks its dock beacon with two choices:
     - **Fly Home** — Return to Sky-Haven and bank all collected relics safely.
     - **Sail Deeper** — Chain immediately to the next ring's island with higher difficulty, multiplied relic rewards, rarer drops, and multi-phase Tide Boss arenas. Enables seamless 20–60+ minute runs.
4. **Build, Craft, Tame & Unlock**
   - Spend hauled relics back at Sky-Haven to craft Tide-specific weapons/armor, upgrade hub stations (unlocking deeper Deep Drift rings & recipes), and tame/upgrade sky-mounts.

---

## 2. Launch Classes (4 Playable Roles, Built for Solo & Co-op Combos)

| Class | Role | Weapon / Feel | Basic Attack | Dash / Mobility | Skill 1 | Skill 2 | Ultimate / Co-op Synergy |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Sky-Knight** | Vanguard / Bruiser | Heavy voxel sword & kite shield | 3-hit wide cleave | Shield Charge (short stun) | **Gale Bash** (heavy knockback — can knock foes off island edges!) | **Bulwark Banner** (area defense aura for allies) | **Skybreaker Slam** (leap + shockwave) |
| **Gale-Tamer** | Scout / Mount-Master | Wind-bow / boomerang | Fast ranged volleys | Gust Roll (long i-frame dash) | **Winged Swoop** (sky-mount dive-bomb & mark target) | **Updraft Tether** (lifts self/allies over gaps & buffs speed) | **Tempest Flock** (mount barrage + reveals fogged chests/shrines) |
| **Runesmith** | Artificer / Support | Runic hammer & wrench | Sweeping slam + sparks | Grapple Zip | **Arc Pylon** (places shock turret; Tide-Weaver spells chain off it!) | **Mending Beacon** (area heal + shield pulse) | **Aether Bridge / Overcharge** (supercharges all pylons & party attack speed) |
| **Tide-Weaver** | Arcanist / Alchemist | Elemental staff & flasks | Arcane bolts | Phase Blink | **Alchemical Flask** (tosses burning/frost/haste zone) | **Rift Chain** (lightning/astral arc that bounces off enemies & Runesmith pylons) | **Starfall Nova** (delayed massive AoE burst) |

*Design Rule:* Every class can solo Ring 1–2 comfortably, while co-op parties unlock explosive cross-class combos (e.g., Runesmith Pylon + Tide-Weaver Rift Chain, Sky-Knight Knockback into Alchemical Flask, Gale-Tamer Updraft over Boss hazards).

---

## 3. The 4 Rotating Sky-Tides

Each persistent server cycles through 4 world tides (e.g., rotating every few real-time hours or triggered via server Sky-Dial once unlocked), drifting new outer islands, enemies, crafting materials, and a signature **Tide Boss** into range:

1. **Sunbloom** *(Warm golden clouds, emerald mesas)*
   - Enemies: Moss Sprites, Crystal Golems, Sun-Stalkers.
   - Materials: Sunwood, Amber Shards, Bloom Herbs.
   - **Tide Boss:** *The Sunstone Colossus* (telegraphed ground slams, rotating solar beam, crystal weakpoints).
2. **Stormfront** *(Crackling indigo sky, shattered spires)*
   - Enemies: Gale Wisps, Thunder Drakes, Volt Sentinels.
   - Materials: Storm-Forged Ore, Cloudsilk, Fulminite Cores.
   - **Tide Boss:** *Tempest Leviathan* (diving sky-serpent, lightning rings, wind pushback).
3. **Ash Drift** *(Amber embers, floating obsidian calderas)*
   - Enemies: Cinder Knights, Magma Slimes, Ash Archers.
   - Materials: Obsidian Slabs, Forge-Cores, Brimstone Dust.
   - **Tide Boss:** *Cinderheart Wyrm* (lava fissures, meteor telegraphs, armor-break phase).
4. **Starfall** *(Deep twilight, glowing nebulae, gravity-warped ruins)*
   - Enemies: Rift Phantoms, Astral Constructs, Void Stalkers.
   - Materials: Astral Shards, Nebula Essence, Rift Pearls.
   - **Tide Boss:** *The Rift Sovereign* (multi-phase teleporting boss, gravity wells, co-op beacon mechanic).

---

## 4. Sky-Haven Hub Upgrades & Progression

- **Forge** (Lv 1–5): Craft & upgrade class weapons/armor from Tide materials.
- **Alchemy Spire** (Lv 1–5): Brew expedition elixirs, flask mods, and temporary Tide resistance buffs.
- **Skiff Dock** (Lv 1–5): Increases party skiff capacity/speed and unlocks deeper **Deep Drift** rings (Ring 1 → Ring 4).
- **Mount Roost** (Lv 1–5): House, feed, and bond with tamed sky-mounts (each grants a passive expedition perk like +speed, +carry capacity, or auto-loot pickup).
- **Trophy Hall**: Displays defeated Tide Boss trophies and tracks server milestones & permanent unlocks.

---

## 5. Mobile-First UX Principles

- **Landscape Lock & Safe-Area Layout**: Respect iOS/Android notches & home indicators; zero scrolling during combat.
- **Thumb Ergonomics**: Left floating virtual joystick (activates wherever left thumb touches); right cluster with large primary Attack button, Dodge-Dash, 3 circular Skill buttons with radial cooldown sweeps, and 1-tap Context Interact button.
- **Soft Target Lock**: Attacks and directional skills smoothly assist toward the nearest enemy in the player's aim cone so touch combat feels effortless.
- **Zero-Typing Co-op**: 4-way quick ping wheel (*Follow Me*, *Attack Here*, *Heal / Beacon*, *Sail Deeper / Fly Home*).
