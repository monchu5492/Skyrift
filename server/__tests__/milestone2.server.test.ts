import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { SKYRIFT_DATA } from '../../src/shared/index.js';
import type { ServerMessage } from '../../src/shared/index.js';
import { createSkyriftApp } from '../app.js';
import type { SkyriftAppHandle } from '../app.js';
import { createMemoryStore, createStore } from '../db.js';

interface TestClient {
  ws: WebSocket;
  messages: ServerMessage[];
  waitFor: <T extends ServerMessage['type']>(
    type: T,
    predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
    timeoutMs?: number,
  ) => Promise<Extract<ServerMessage, { type: T }>>;
  send: (msg: unknown) => void;
  close: () => Promise<void>;
}

async function connectClient(url: string): Promise<TestClient> {
  const ws = new WebSocket(url);
  const messages: ServerMessage[] = [];
  const waiters: Array<(msg: ServerMessage) => void> = [];

  ws.on('message', (raw) => {
    const parsed = JSON.parse(raw.toString('utf8')) as ServerMessage;
    messages.push(parsed);
    for (let i = waiters.length - 1; i >= 0; i--) {
      waiters[i](parsed);
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  return {
    ws,
    messages,
    send(msg: unknown) {
      ws.send(JSON.stringify(msg));
    },
    waitFor(type, predicate, timeoutMs = 3000) {
      const existing = messages.find(
        (m): m is Extract<ServerMessage, { type: typeof type }> =>
          m.type === type && (!predicate || predicate(m as Extract<ServerMessage, { type: typeof type }>)),
      );
      if (existing) return Promise.resolve(existing);

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for message type "${type}"`));
        }, timeoutMs);

        const listener = (msg: ServerMessage) => {
          if (
            msg.type === type &&
            (!predicate || predicate(msg as Extract<ServerMessage, { type: typeof type }>))
          ) {
            clearTimeout(timer);
            const idx = waiters.indexOf(listener);
            if (idx >= 0) waiters.splice(idx, 1);
            resolve(msg as Extract<ServerMessage, { type: typeof type }>);
          }
        };
        waiters.push(listener);
      });
    },
    close() {
      return new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }
        ws.once('close', () => resolve());
        ws.close();
      });
    },
  };
}

describe('Milestone 2 — Persistence Store & Server Hub/Forge/PlayerKey Integration', () => {
  let handle: SkyriftAppHandle | null = null;

  afterEach(async () => {
    if (handle) {
      await handle.close();
      handle = null;
    }
  });

  it('falls back cleanly to memory store when DATABASE_URL is unset and supports full CRUD', async () => {
    const store = await createStore({});
    expect(store.backend).toBe('memory');

    const world = await store.ensureWorld('M2DB');
    expect(world.stations).toEqual({ forge: 1, skiff_dock: 1, alchemy_spire: 1 });
    expect(world.unlockedTrophies).toEqual([]);

    world.stations.forge = 2;
    world.unlockedTrophies = ['sunstone_colossus'];
    world.bestDeepDriftRing = 3;
    await store.saveWorld(world);

    const reloadedWorld = await store.loadWorld('M2DB');
    expect(reloadedWorld).toEqual(world);

    await store.savePlayer({
      roomCode: 'M2DB',
      playerKey: 'k_1234567890ABCDEF',
      name: 'Tanner',
      classId: 'runesmith',
      bankedMaterials: {
        sunstone_shard: 20,
        sunwood: 10,
        amber_shard: 5,
        bloom_herb: 2,
        sunstone_core: 1,
      },
      craftedItems: ['runesmith_weapon_t1'],
      equippedGear: { weapon: 'runesmith_weapon_t1', armor: null },
      xp: 45,
      level: 2,
    });

    const loadedPlayer = await store.loadPlayer('M2DB', 'k_1234567890ABCDEF');
    expect(loadedPlayer?.classId).toBe('runesmith');
    expect(loadedPlayer?.bankedMaterials.sunstone_core).toBe(1);
    expect(loadedPlayer?.equippedGear.weapon).toBe('runesmith_weapon_t1');
    await store.close();
  });

  it('persists playerKey progression across reconnects, handles Forge/Upgrade WS messages, and serves GET /api/worlds/:roomCode/hub', async () => {
    const store = createMemoryStore();
    handle = createSkyriftApp(SKYRIFT_DATA, store);

    await new Promise<void>((resolve) => handle!.server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = handle.server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    const wsUrl = `ws://127.0.0.1:${port}/ws`;

    // Unknown world returns 404
    const missingRes = await fetch(`${baseUrl}/api/worlds/ZZZZ/hub`);
    expect(missingRes.status).toBe(404);

    // Pre-seed player banked materials in store
    const playerKey = 'k_SkyriftPlayerKey99';
    await store.ensureWorld('HUB1');
    await store.savePlayer({
      roomCode: 'HUB1',
      playerKey,
      name: 'Tanner',
      classId: 'sky_knight',
      bankedMaterials: {
        sunstone_shard: 30,
        sunwood: 30,
        amber_shard: 20,
        bloom_herb: 20,
        sunstone_core: 5,
      },
      craftedItems: [],
      equippedGear: { weapon: null, armor: null },
      xp: 0,
      level: 1,
    });

    const client1 = await connectClient(wsUrl);
    client1.send({ type: 'join', roomCode: 'HUB1', name: 'Tanner', playerKey });

    await client1.waitFor('welcome');
    const initialHub = await client1.waitFor('hub_state');
    expect(initialHub.hub.roomCode).toBe('HUB1');
    expect(initialHub.hub.persistence).toBe('memory');
    expect(initialHub.hub.player.bankedMaterials.sunstone_shard).toBe(30);

    // Craft T1 weapon + equip + upgrade Skiff Dock via WebSocket
    client1.send({ type: 'craft_item', recipeId: 'sky_knight_weapon_t1' });
    const craftRes = await client1.waitFor('action_result', (m) => m.action === 'craft_item');
    expect(craftRes.ok).toBe(true);

    client1.send({ type: 'equip_item', itemId: 'sky_knight_weapon_t1', slot: 'weapon' });
    const equipRes = await client1.waitFor('action_result', (m) => m.action === 'equip_item');
    expect(equipRes.ok).toBe(true);

    client1.send({ type: 'upgrade_station', stationId: 'skiff_dock' });
    const upgRes = await client1.waitFor('action_result', (m) => m.action === 'upgrade_station');
    expect(upgRes.ok).toBe(true);

    // Verify HTTP GET /api/worlds/:roomCode/hub returns world-only state (no player block)
    const hubRes = await fetch(`${baseUrl}/api/worlds/HUB1/hub`);
    expect(hubRes.status).toBe(200);
    const hubJson = (await hubRes.json()) as Record<string, unknown>;
    expect(hubJson.roomCode).toBe('HUB1');
    expect((hubJson.stations as Record<string, number>).skiff_dock).toBe(2);
    expect(hubJson.maxDeepDriftRing).toBe(3);
    expect(hubJson.player).toBeUndefined();

    // Disconnect and reconnect with the same playerKey -> crafted & equipped gear + upgraded dock persist!
    await client1.close();

    const client2 = await connectClient(wsUrl);
    client2.send({ type: 'join', roomCode: 'HUB1', name: 'Tanner', playerKey });
    await client2.waitFor('welcome');
    const rejoinedHub = await client2.waitFor('hub_state');
    expect(rejoinedHub.hub.stations.skiff_dock).toBe(2);
    expect(rejoinedHub.hub.player.craftedItems).toContain('sky_knight_weapon_t1');
    expect(rejoinedHub.hub.player.equippedGear.weapon).toBe('sky_knight_weapon_t1');

    await client2.close();
  });
});
