import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { SKYRIFT_DATA, parseClientMessage } from '../src/shared/index.js';
import type { SkyriftData } from '../src/shared/index.js';
import { createMemoryStore } from './db.js';
import type { SkyriftStore } from './db.js';
import { RoomManager } from './roomManager.js';
import { captureServerError, setupExpressSentry } from './sentry.js';
import type { WebSocket } from 'ws';

export interface SkyriftAppHandle {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
  roomManager: RoomManager;
  store: SkyriftStore;
  close: () => Promise<void>;
}

function resolveDistDir(): string | null {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(currentDir, '../dist'),
    path.resolve(currentDir, '../../dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

export function createSkyriftApp(
  data: SkyriftData = SKYRIFT_DATA,
  store: SkyriftStore = createMemoryStore(),
): SkyriftAppHandle {
  const app = express();
  app.use(express.json());

  const roomManager = new RoomManager(data, store);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'skyrift',
      schemaVersion: data.schemaVersion,
    });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const summary = roomManager.getRoomSummary(req.params.code);
    if (!summary) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json(summary);
  });

  app.get('/api/worlds/:roomCode/hub', async (req, res, next) => {
    try {
      const hub = await roomManager.getHubWorldState(req.params.roomCode);
      if (!hub) {
        res.status(404).json({ error: 'World not found' });
        return;
      }
      res.json(hub);
    } catch (err) {
      next(err);
    }
  });

  const distDir = resolveDistDir();
  if (distDir) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Sentry's Express error handler must come after all routes/middleware.
  // No-op unless Sentry was initialized (SENTRY_DSN set).
  setupExpressSentry(app);

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const reportWsError = (ws: WebSocket, err: unknown, phase: string): void => {
    let context: { roomCode?: string; zoneId?: string } = {};
    try {
      context = roomManager.getClientContext(ws);
    } catch {
      // Context lookup is best-effort.
    }
    captureServerError(err, { ...context, source: 'websocket', phase });
    console.error(`[skyrift] unexpected websocket ${phase} error`, err);
  };

  wss.on('connection', (ws) => {
    try {
      ws.on('message', (raw) => {
        try {
          const text = typeof raw === 'string' ? raw : raw.toString('utf8');
          const parsed = parseClientMessage(text);
          if (!parsed) {
            if (ws.readyState === ws.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'error',
                  code: 'INVALID_MESSAGE',
                  message: 'Malformed client message.',
                }),
              );
            }
            return;
          }
          roomManager.handleMessage(ws, parsed);
        } catch (err) {
          reportWsError(ws, err, 'message');
          if (ws.readyState === ws.OPEN) {
            try {
              ws.send(
                JSON.stringify({
                  type: 'error',
                  code: 'INTERNAL_ERROR',
                  message: 'Unexpected server error while handling message.',
                }),
              );
            } catch {
              // Ignore send failures on a broken socket.
            }
          }
        }
      });

      ws.on('close', () => {
        try {
          roomManager.handleDisconnect(ws);
        } catch (err) {
          reportWsError(ws, err, 'close');
        }
      });

      ws.on('error', () => {
        try {
          roomManager.handleDisconnect(ws);
        } catch (cleanupErr) {
          reportWsError(ws, cleanupErr, 'error');
        }
      });
    } catch (err) {
      reportWsError(ws, err, 'connection');
    }
  });

  wss.on('error', (err) => {
    captureServerError(err, { source: 'websocket', phase: 'server' });
    console.error('[skyrift] websocket server error', err);
  });

  const close = async (): Promise<void> => {
    roomManager.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => {
      if (server.listening) {
        server.close(() => resolve());
      } else {
        resolve();
      }
    });
    await store.close();
  };

  return { app, server, wss, roomManager, store, close };
}
