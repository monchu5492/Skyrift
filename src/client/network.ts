import type {
  ActionType,
  ClassId,
  ClientMessage,
  CombatEvent,
  ExpeditionSummary,
  RoomSummary,
  ServerMessage,
  WorldSnapshot,
} from '../shared/index.js';
import { captureClientError } from './sentry.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 5): string {
  const clamped = Math.max(4, Math.min(6, length));
  let code = '';
  for (let i = 0; i < clamped; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function buildWebSocketUrl(
  envWsUrl?: string,
  loc: Pick<Location, 'protocol' | 'host'> = window.location,
): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const override = (envWsUrl ?? env?.VITE_WS_URL ?? '').trim();
  if (override) return override;
  const wsProto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${loc.host}/ws`;
}

export async function fetchRoomSummary(roomCode: string): Promise<RoomSummary | null> {
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode.trim().toUpperCase())}`);
    if (!res.ok) return null;
    return (await res.json()) as RoomSummary;
  } catch (err) {
    captureClientError(err, { phase: 'fetchRoomSummary', roomCode });
    return null;
  }
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export interface NetworkHandlers {
  onWelcome: (playerId: string, roomCode: string, snapshot: WorldSnapshot) => void;
  onSnapshot: (snapshot: WorldSnapshot) => void;
  onEvents: (events: CombatEvent[]) => void;
  onExpeditionSummary: (summary: ExpeditionSummary) => void;
  onError: (code: string, message: string) => void;
  onStatusChange: (status: ConnectionStatus) => void;
}

export class SkyriftNetwork {
  private ws: WebSocket | null = null;
  private inputSeq = 0;
  private readonly handlers: NetworkHandlers;

  constructor(handlers: NetworkHandlers) {
    this.handlers = handlers;
  }

  connectAndJoin(roomCode: string, name: string, classId: ClassId): void {
    this.disconnect();
    this.handlers.onStatusChange('connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(buildWebSocketUrl());
    } catch (err) {
      captureClientError(err, { phase: 'ws_construct', roomCode });
      this.handlers.onStatusChange('disconnected');
      this.handlers.onError('WS_INIT', 'Could not open WebSocket connection.');
      return;
    }

    this.ws = ws;

    ws.addEventListener('open', () => {
      this.handlers.onStatusChange('connected');
      this.send({ type: 'join', roomCode, name, classId });
    });

    ws.addEventListener('message', (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch (err) {
        captureClientError(err, { phase: 'ws_parse' });
        return;
      }

      switch (msg.type) {
        case 'welcome':
          this.handlers.onWelcome(msg.playerId, msg.roomCode, msg.snapshot);
          break;
        case 'snapshot':
          this.handlers.onSnapshot(msg.snapshot);
          break;
        case 'events':
          this.handlers.onEvents(msg.events);
          break;
        case 'expedition_summary':
          this.handlers.onExpeditionSummary(msg.summary);
          break;
        case 'error':
          this.handlers.onError(msg.code, msg.message);
          break;
      }
    });

    ws.addEventListener('error', (ev) => {
      captureClientError(new Error('WebSocket transport error'), { phase: 'ws_error', eventType: ev.type });
    });

    ws.addEventListener('close', () => {
      if (this.ws === ws) {
        this.ws = null;
        this.handlers.onStatusChange('disconnected');
      }
    });
  }

  disconnect(): void {
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  sendInput(moveX: number, moveZ: number, aimX?: number, aimZ?: number): void {
    this.inputSeq += 1;
    const msg: Extract<ClientMessage, { type: 'input' }> = {
      type: 'input',
      moveX,
      moveZ,
      seq: this.inputSeq,
    };
    if (aimX !== undefined && aimZ !== undefined) {
      msg.aimX = aimX;
      msg.aimZ = aimZ;
    }
    this.send(msg);
  }

  sendAction(action: ActionType, aimX?: number, aimZ?: number): void {
    const msg: Extract<ClientMessage, { type: 'action' }> = {
      type: 'action',
      action,
    };
    if (aimX !== undefined && aimZ !== undefined) {
      msg.aimX = aimX;
      msg.aimZ = aimZ;
    }
    this.send(msg);
  }

  sendInteract(target?: 'portal' | 'fly_home'): void {
    this.send(target ? { type: 'interact', target } : { type: 'interact' });
  }

  sendPingEmote(emote: string, x?: number, z?: number): void {
    const msg: Extract<ClientMessage, { type: 'ping_emote' }> = {
      type: 'ping_emote',
      emote,
    };
    if (x !== undefined && z !== undefined) {
      msg.x = x;
      msg.z = z;
    }
    this.send(msg);
  }

  sendSelectClass(classId: ClassId): void {
    this.send({ type: 'select_class', classId });
  }

  private send(msg: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(msg));
    } catch (err) {
      captureClientError(err, { phase: 'ws_send', msgType: msg.type });
    }
  }
}
