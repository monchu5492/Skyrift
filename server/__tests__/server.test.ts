import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { SKYRIFT_DATA } from '../../src/shared/index.js';
import type { ServerMessage } from '../../src/shared/index.js';
import { createSkyriftApp } from '../app.js';
import type { SkyriftAppHandle } from '../app.js';

interface TestClient {
  ws: WebSocket;
  messages: ServerMessage[];
  send: (msg: unknown) => void;
  waitFor: <T extends ServerMessage['type']>(
    predicate: (msg: ServerMessage) => boolean,
    timeoutMs?: number,
  ) => Promise<Extract<ServerMessage, { type: T }>>;
  close: () => Promise<void>;
}

function connectClient(wsUrl: string): Promise<TestClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const messages: ServerMessage[] = [];
    const waiters: Array<{
      predicate: (msg: ServerMessage) => boolean;
      resolve: (msg: ServerMessage) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];

    ws.on('message', (raw) => {
      const parsed = JSON.parse(raw.toString('utf8')) as ServerMessage;
      messages.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].predicate(parsed)) {
          const w = waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.resolve(parsed);
        }
      }
    });

    ws.on('open', () => {
      resolve({
        ws,
        messages,
        send: (msg: unknown) => ws.send(JSON.stringify(msg)),
        waitFor: <T extends ServerMessage['type']>(
          predicate: (msg: ServerMessage) => boolean,
          timeoutMs = 3000,
        ) => {
          const existing = messages.find(predicate);
          if (existing) {
            return Promise.resolve(existing as Extract<ServerMessage, { type: T }>);
          }
          return new Promise<Extract<ServerMessage, { type: T }>>((res, rej) => {
            const timer = setTimeout(() => {
              rej(new Error(`Timed out waiting for WebSocket message (received ${messages.length})`));
            }, timeoutMs);
            waiters.push({
              predicate,
              resolve: (m) => res(m as Extract<ServerMessage, { type: T }>),
              reject: rej,
              timer,
            });
          });
        },
        close: () =>
          new Promise<void>((res) => {
            if (ws.readyState === WebSocket.CLOSED) {
              res();
              return;
            }
            ws.once('close', () => res());
            ws.close();
          }),
      });
    });

    ws.on('error', reject);
  });
}

describe('Skyrift HTTP + WebSocket server', () => {
  let handle: SkyriftAppHandle | null = null;
  const openClients: TestClient[] = [];

  afterEach(async () => {
    for (const c of openClients.splice(0)) {
      await c.close();
    }
    if (handle) {
      await handle.close();
      handle = null;
    }
  });

  async function startServer(): Promise<{ baseUrl: string; wsUrl: string }> {
    handle = createSkyriftApp();
    await new Promise<void>((resolve) => {
      handle!.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = handle.server.address() as AddressInfo;
    return {
      baseUrl: `http://127.0.0.1:${addr.port}`,
      wsUrl: `ws://127.0.0.1:${addr.port}/ws`,
    };
  }

  it('serves GET /api/health and GET /api/rooms/:code', async () => {
    const { baseUrl, wsUrl } = await startServer();

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({
      ok: true,
      service: 'skyrift',
      schemaVersion: SKYRIFT_DATA.schemaVersion,
    });

    const missingRes = await fetch(`${baseUrl}/api/rooms/SKY1`);
    expect(missingRes.status).toBe(404);

    const client = await connectClient(wsUrl);
    openClients.push(client);
    client.send({ type: 'join', roomCode: 'sky1', name: 'Tanner', classId: 'runesmith' });
    const welcome = await client.waitFor<'welcome'>((m) => m.type === 'welcome');
    expect(welcome.roomCode).toBe('SKY1');
    expect(welcome.snapshot.zoneId).toBe('sky_haven');

    const roomRes = await fetch(`${baseUrl}/api/rooms/SKY1`);
    expect(roomRes.status).toBe(200);
    const summary = await roomRes.json();
    expect(summary.roomCode).toBe('SKY1');
    expect(summary.playerCount).toBe(1);
    expect(summary.players[0].classId).toBe('runesmith');
  });

  it('syncs 2-player co-op movement, actions, and zone transitions over /ws', async () => {
    const { wsUrl } = await startServer();

    const c1 = await connectClient(wsUrl);
    const c2 = await connectClient(wsUrl);
    openClients.push(c1, c2);

    c1.send({ type: 'join', roomCode: 'COOP', name: 'Alice', classId: 'sky_knight' });
    const w1 = await c1.waitFor<'welcome'>((m) => m.type === 'welcome');

    c2.send({ type: 'join', roomCode: 'COOP', name: 'Bob', classId: 'tide_weaver' });
    const w2 = await c2.waitFor<'welcome'>((m) => m.type === 'welcome');
    expect(w2.snapshot.players).toHaveLength(2);

    // Player 1 moves +X and Player 2 observes updated position in broadcast snapshot
    const initialX = w1.snapshot.players.find((p) => p.id === w1.playerId)!.x;
    c1.send({ type: 'input', moveX: 1, moveZ: 0, seq: 1 });

    const movedSnap = await c2.waitFor<'snapshot'>(
      (m) =>
        m.type === 'snapshot' &&
        (m.snapshot.players.find((p) => p.id === w1.playerId)?.x ?? initialX) > initialX + 0.5,
    );
    expect(movedSnap.snapshot.players).toHaveLength(2);

    // Player 1 dashes -> Player 2 receives dash CombatEvent
    c1.send({ type: 'action', action: 'dash', aimX: 0, aimZ: -1 });
    const dashEv = await c2.waitFor<'events'>(
      (m) => m.type === 'events' && m.events.some((e) => e.type === 'dash' && e.playerId === w1.playerId),
    );
    expect(dashEv.type).toBe('events');

    // Move Player 1 onto Sky-Haven dockPortal and interact -> both transition to sunbloom_ring1
    const roomState = handle!.roomManager.getRoomState('COOP')!;
    const p1State = roomState.players.get(w1.playerId)!;
    p1State.x = SKYRIFT_DATA.zones.sky_haven.dockPortal!.x;
    p1State.z = SKYRIFT_DATA.zones.sky_haven.dockPortal!.z;
    p1State.carriedRelics = 2;

    c1.send({ type: 'interact', target: 'portal' });
    const enterZone = await c2.waitFor<'events'>(
      (m) =>
        m.type === 'events' &&
        m.events.some((e) => e.type === 'zone_change' && e.toZone === 'sunbloom_ring1'),
    );
    expect(enterZone.type).toBe('events');

    const sunbloomSnap = await c2.waitFor<'snapshot'>(
      (m) => m.type === 'snapshot' && m.snapshot.zoneId === 'sunbloom_ring1' && m.snapshot.enemies.length === 7,
    );
    expect(sunbloomSnap.snapshot.enemies).toHaveLength(7);

    // Fly Home from Sunbloom -> banks relics and broadcasts expedition_summary
    c2.send({ type: 'interact', target: 'fly_home' });
    const summaryMsg = await c1.waitFor<'expedition_summary'>((m) => m.type === 'expedition_summary');
    expect(summaryMsg.summary.outcome).toBe('banked');
    expect(summaryMsg.summary.relicsBankedThisRun).toBe(2);
    expect(summaryMsg.summary.toZone).toBe('sky_haven');
  });
});
