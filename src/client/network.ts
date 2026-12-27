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
import { getOrCreatePlayerKey } from './playerKey.js';

export type DockChoice = 'fly_home' | 'sail_deeper';
export type StationId = 'forge' | 'skiff_dock' | 'alchemy_spire';
export type GearSlot = 'weapon' | 'armor';

export interface HubStatePayload {
  roomCode: string;
  stations: { forge: number; skiff_dock: number; alchemy_spire: number };
  unlockedTrophies: string[];
  bestDeepDriftRing: number;
  maxDeepDriftRing: number;
  persistence?: string;
  player?: {
    playerId: string;
    name: string;
    classId: ClassId;
    bankedMaterials: Record<string, number>;
    craftedItems: string[];
    equippedGear: { weapon: string | null; armor: string | null };
  };
}

export interface DockBeaconPayload {
  type: 'dock_beacon';
  active: boolean;
  ring: number;
  nextRing: number | null;
  sailDeeperLocked: boolean;
  lockReason: string | null;
  remainingMs?: number;
  votesFlyHome?: number;
  votesSailDeeper?: number;
}

export interface ActionResultPayload {
  type: 'action_result';
  action: string;
  ok: boolean;
  code: string | null;
  message: string | null;
}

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
  onHubState?: (hub: HubStatePayload) => void;
  onDockBeacon?: (beacon: DockBeaconPayload) => void;
  onActionResult?: (result: ActionResultPayload) => void;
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
      this.send({ type: 'join', roomCode, name, classId, playerKey: getOrCreatePlayerKey() });
    });

    ws.addEventListener('message', (ev) => {
      let msg: ServerMessage & { type: string; hub?: HubStatePayload };
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage & { type: string; hub?: HubStatePayload };
      } catch (err) {
        captureClientError(err, { phase: 'ws_parse' });
        return;
      }

      if (msg.type === 'hub_state' && msg.hub) {
        this.handlers.onHubState?.(msg.hub);
        return;
      }
      if (msg.type === 'dock_beacon') {
        this.handlers.onDockBeacon?.(msg as unknown as DockBeaconPayload);
        return;
      }
      if (msg.type === 'action_result') {
        this.handlers.onActionResult?.(msg as unknown as ActionResultPayload);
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

  sendDockChoice(choice: DockChoice): void {
    this.sendRaw({ type: 'dock_choice', choice });
  }

  sendCraftItem(recipeId: string): void {
    this.sendRaw({ type: 'craft_item', recipeId });
  }

  sendUpgradeStation(stationId: StationId): void {
    this.sendRaw({ type: 'upgrade_station', stationId });
  }

  sendEquipItem(itemId: string, slot: GearSlot): void {
    this.sendRaw({ type: 'equip_item', itemId, slot });
  }

  sendRequestHubState(): void {
    this.sendRaw({ type: 'request_hub_state' });
  }

  private sendRaw(msg: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(msg));
    } catch (err) {
      captureClientError(err, { phase: 'ws_send', msgType: String(msg.type ?? '') });
    }
  }

  private send(msg: ClientMessage | Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(msg));
    } catch (err) {
      captureClientError(err, { phase: 'ws_send', msgType: msg.type });
    }
  }
}
