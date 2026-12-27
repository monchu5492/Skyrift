import { WebSocket } from 'ws';
import {
  SKYRIFT_DATA,
  addPlayerToRoom,
  applyPingEmote,
  applyPlayerAction,
  applyPlayerInput,
  applyPlayerInteract,
  applySelectClass,
  createRoomState,
  getRoomSummary,
  getWorldSnapshot,
  normalizeRoomCode,
  removePlayerFromRoom,
  stepRoom,
} from '../src/shared/index.js';
import type {
  ClientMessage,
  RoomState,
  RoomSummary,
  ServerMessage,
  SkyriftData,
} from '../src/shared/index.js';
import { captureServerError } from './sentry.js';

interface ManagedRoom {
  state: RoomState;
  clients: Map<string, WebSocket>;
  interval: ReturnType<typeof setInterval> | null;
}

interface ClientBinding {
  roomCode: string;
  playerId: string;
}

export class RoomManager {
  private readonly rooms = new Map<string, ManagedRoom>();
  private readonly bindings = new Map<WebSocket, ClientBinding>();
  private readonly data: SkyriftData;
  private readonly tickIntervalMs: number;
  private playerCounter = 1;

  constructor(data: SkyriftData = SKYRIFT_DATA) {
    this.data = data;
    this.tickIntervalMs = Math.max(10, Math.round(1000 / data.simulation.tickRateHz));
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcast(room: ManagedRoom, msg: ServerMessage): void {
    if (room.clients.size === 0) return;
    const payload = JSON.stringify(msg);
    for (const ws of room.clients.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  private flushPending(room: ManagedRoom, includeSnapshot = false): void {
    const events = room.state.pendingEvents.splice(0, room.state.pendingEvents.length);
    const summary = room.state.pendingExpeditionSummary;
    room.state.pendingExpeditionSummary = null;

    if (events.length > 0) {
      this.broadcast(room, { type: 'events', events });
    }
    if (summary) {
      this.broadcast(room, { type: 'expedition_summary', summary });
    }
    if (includeSnapshot) {
      this.broadcast(room, { type: 'snapshot', snapshot: getWorldSnapshot(room.state) });
    }
  }

  private ensureTickLoop(room: ManagedRoom): void {
    if (room.interval !== null) return;
    room.interval = setInterval(() => {
      try {
        if (room.clients.size === 0) {
          this.stopTickLoop(room);
          return;
        }
        const { events, expeditionSummary } = stepRoom(room.state, this.tickIntervalMs);
        if (events.length > 0) {
          this.broadcast(room, { type: 'events', events });
        }
        if (expeditionSummary) {
          this.broadcast(room, { type: 'expedition_summary', summary: expeditionSummary });
        }
        this.broadcast(room, { type: 'snapshot', snapshot: getWorldSnapshot(room.state) });
      } catch (err) {
        // An unexpected tick error must never crash the whole server; skip this tick.
        captureServerError(err, {
          roomCode: room.state.roomCode,
          zoneId: room.state.zoneId,
          source: 'room_tick',
        });
        console.error(`[skyrift] room tick error in ${room.state.roomCode}`, err);
      }
    }, this.tickIntervalMs);
  }

  private stopTickLoop(room: ManagedRoom): void {
    if (room.interval !== null) {
      clearInterval(room.interval);
      room.interval = null;
    }
  }

  private getOrCreateRoom(roomCode: string): ManagedRoom {
    let managed = this.rooms.get(roomCode);
    if (!managed) {
      managed = {
        state: createRoomState(roomCode, this.data),
        clients: new Map(),
        interval: null,
      };
      this.rooms.set(roomCode, managed);
    }
    return managed;
  }

  public getRoomSummary(rawCode: string): RoomSummary | null {
    const code = normalizeRoomCode(rawCode);
    if (!code) return null;
    const managed = this.rooms.get(code);
    if (!managed) return null;
    return getRoomSummary(managed.state);
  }

  /** Room/zone a connected client is bound to, for error-reporting context. */
  public getClientContext(ws: WebSocket): { roomCode?: string; zoneId?: string } {
    const binding = this.bindings.get(ws);
    if (!binding) return {};
    const managed = this.rooms.get(binding.roomCode);
    return { roomCode: binding.roomCode, zoneId: managed?.state.zoneId };
  }

  public getRoomState(rawCode: string): RoomState | null {
    const code = normalizeRoomCode(rawCode);
    if (!code) return null;
    return this.rooms.get(code)?.state ?? null;
  }

  public handleMessage(ws: WebSocket, msg: ClientMessage): void {
    if (msg.type === 'join') {
      // If already in a room, leave it cleanly first
      if (this.bindings.has(ws)) {
        this.handleDisconnect(ws);
      }

      const code = normalizeRoomCode(msg.roomCode);
      if (!code) {
        this.send(ws, {
          type: 'error',
          code: 'INVALID_ROOM_CODE',
          message: 'Room code must be 4-6 alphanumeric characters.',
        });
        return;
      }

      const managed = this.getOrCreateRoom(code);
      const playerId = `p_${this.playerCounter++}`;
      const player = addPlayerToRoom(managed.state, {
        id: playerId,
        name: msg.name,
        classId: msg.classId,
      });

      if (!player) {
        this.send(ws, {
          type: 'error',
          code: 'ROOM_FULL',
          message: `Room ${code} is full (max ${this.data.simulation.maxPlayersPerRoom} players).`,
        });
        return;
      }

      managed.clients.set(playerId, ws);
      this.bindings.set(ws, { roomCode: code, playerId });
      this.ensureTickLoop(managed);

      const snapshot = getWorldSnapshot(managed.state);
      this.send(ws, {
        type: 'welcome',
        playerId,
        roomCode: code,
        snapshot,
      });
      this.broadcast(managed, { type: 'snapshot', snapshot });
      return;
    }

    const binding = this.bindings.get(ws);
    if (!binding) {
      this.send(ws, {
        type: 'error',
        code: 'NOT_JOINED',
        message: 'Join a room before sending gameplay messages.',
      });
      return;
    }

    const managed = this.rooms.get(binding.roomCode);
    if (!managed) return;

    switch (msg.type) {
      case 'input':
        applyPlayerInput(managed.state, binding.playerId, msg);
        break;
      case 'action':
        applyPlayerAction(managed.state, binding.playerId, msg.action, {
          aimX: msg.aimX,
          aimZ: msg.aimZ,
        });
        this.flushPending(managed, false);
        break;
      case 'interact': {
        const changed = applyPlayerInteract(managed.state, binding.playerId, msg.target);
        if (changed) {
          this.flushPending(managed, true);
        }
        break;
      }
      case 'ping_emote':
        applyPingEmote(managed.state, binding.playerId, msg.emote, msg.x, msg.z);
        this.flushPending(managed, false);
        break;
      case 'select_class':
        if (applySelectClass(managed.state, binding.playerId, msg.classId)) {
          this.broadcast(managed, {
            type: 'snapshot',
            snapshot: getWorldSnapshot(managed.state),
          });
        }
        break;
    }
  }

  public handleDisconnect(ws: WebSocket): void {
    const binding = this.bindings.get(ws);
    if (!binding) return;
    this.bindings.delete(ws);

    const managed = this.rooms.get(binding.roomCode);
    if (!managed) return;

    managed.clients.delete(binding.playerId);
    removePlayerFromRoom(managed.state, binding.playerId);

    if (managed.clients.size === 0) {
      this.stopTickLoop(managed);
    } else {
      this.broadcast(managed, {
        type: 'snapshot',
        snapshot: getWorldSnapshot(managed.state),
      });
    }
  }

  public dispose(): void {
    for (const room of this.rooms.values()) {
      this.stopTickLoop(room);
      for (const ws of room.clients.values()) {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.terminate();
        }
      }
      room.clients.clear();
    }
    this.bindings.clear();
    this.rooms.clear();
  }
}
