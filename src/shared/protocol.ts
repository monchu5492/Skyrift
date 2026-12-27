import {
  isClassId,
  isDockChoice,
  isGearSlot,
  isStationId,
} from './data.js';
import type {
  ActionResultAction,
  ActionResultErrorCode,
  ActionType,
  ClassId,
  CombatEvent,
  DockBeaconLockReason,
  DockChoice,
  ExpeditionSummary,
  GearSlot,
  HubState,
  RoomSummary,
  StationId,
  WorldSnapshot,
} from './types.js';

export const PLAYER_KEY_REGEX = /^k_[A-Za-z0-9]{16,32}$/;
const VALID_ACTIONS = new Set<string>(['basic', 'dash', 'skill1', 'skill2']);
const ROOM_CODE_REGEX = /^[A-Z0-9]{4,6}$/;

export function isValidPlayerKey(value: unknown): value is string {
  return typeof value === 'string' && PLAYER_KEY_REGEX.test(value);
}

export function resolvePlayerSaveKey(playerKey: string | undefined, name: string): string {
  if (isValidPlayerKey(playerKey)) {
    return playerKey;
  }
  const normalized = name.trim().toLowerCase() || 'skyfarer';
  return `name:${normalized}`;
}

export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return ROOM_CODE_REGEX.test(cleaned) ? cleaned : null;
}

export type ClientMessage =
  | { type: 'join'; roomCode: string; name: string; classId?: ClassId; playerKey?: string }
  | { type: 'input'; moveX: number; moveZ: number; aimX?: number; aimZ?: number; seq?: number }
  | { type: 'action'; action: ActionType; aimX?: number; aimZ?: number }
  | { type: 'interact'; target?: 'portal' | 'fly_home' | 'boss_altar' }
  | { type: 'ping_emote'; emote: string; x?: number; z?: number }
  | { type: 'select_class'; classId: ClassId }
  | { type: 'dock_choice'; choice: DockChoice }
  | { type: 'craft_item'; recipeId: string }
  | { type: 'upgrade_station'; stationId: StationId }
  | { type: 'equip_item'; itemId: string; slot: GearSlot }
  | { type: 'request_hub_state' };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; roomCode: string; snapshot: WorldSnapshot }
  | { type: 'snapshot'; snapshot: WorldSnapshot }
  | { type: 'events'; events: CombatEvent[] }
  | { type: 'room_info'; room: RoomSummary }
  | { type: 'error'; code: string; message: string }
  | { type: 'expedition_summary'; summary: ExpeditionSummary }
  | { type: 'hub_state'; hub: HubState }
  | {
      type: 'dock_beacon';
      active: boolean;
      ring: number;
      nextRing: number | null;
      sailDeeperLocked: boolean;
      lockReason: DockBeaconLockReason;
      remainingMs?: number;
    }
  | {
      type: 'action_result';
      action: ActionResultAction;
      ok: boolean;
      code: ActionResultErrorCode | null;
      message: string | null;
    };

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const msg = obj as Record<string, unknown>;

  switch (msg.type) {
    case 'join': {
      const roomCode = normalizeRoomCode(msg.roomCode);
      if (!roomCode) return null;
      const rawName = typeof msg.name === 'string' ? msg.name.trim() : '';
      const name = rawName.length > 0 ? rawName.slice(0, 24) : 'Skyfarer';
      const classId =
        msg.classId !== undefined ? (isClassId(msg.classId) ? msg.classId : null) : undefined;
      if (classId === null) return null;
      const out: Extract<ClientMessage, { type: 'join' }> = {
        type: 'join',
        roomCode,
        name,
      };
      if (classId !== undefined) out.classId = classId;
      if (isValidPlayerKey(msg.playerKey)) out.playerKey = msg.playerKey;
      return out;
    }
    case 'input': {
      if (!isFiniteNumber(msg.moveX) || !isFiniteNumber(msg.moveZ)) return null;
      const out: Extract<ClientMessage, { type: 'input' }> = {
        type: 'input',
        moveX: Math.max(-1, Math.min(1, msg.moveX)),
        moveZ: Math.max(-1, Math.min(1, msg.moveZ)),
      };
      if (isFiniteNumber(msg.aimX)) out.aimX = msg.aimX;
      if (isFiniteNumber(msg.aimZ)) out.aimZ = msg.aimZ;
      if (isFiniteNumber(msg.seq)) out.seq = msg.seq;
      return out;
    }
    case 'action': {
      if (typeof msg.action !== 'string' || !VALID_ACTIONS.has(msg.action)) return null;
      const out: Extract<ClientMessage, { type: 'action' }> = {
        type: 'action',
        action: msg.action as ActionType,
      };
      if (isFiniteNumber(msg.aimX)) out.aimX = msg.aimX;
      if (isFiniteNumber(msg.aimZ)) out.aimZ = msg.aimZ;
      return out;
    }
    case 'interact': {
      if (
        msg.target !== undefined &&
        msg.target !== 'portal' &&
        msg.target !== 'fly_home' &&
        msg.target !== 'boss_altar'
      ) {
        return null;
      }
      return msg.target !== undefined
        ? { type: 'interact', target: msg.target }
        : { type: 'interact' };
    }
    case 'ping_emote': {
      if (typeof msg.emote !== 'string' || msg.emote.trim().length === 0) return null;
      const out: Extract<ClientMessage, { type: 'ping_emote' }> = {
        type: 'ping_emote',
        emote: msg.emote.trim().slice(0, 32),
      };
      if (isFiniteNumber(msg.x)) out.x = msg.x;
      if (isFiniteNumber(msg.z)) out.z = msg.z;
      return out;
    }
    case 'select_class': {
      if (!isClassId(msg.classId)) return null;
      return { type: 'select_class', classId: msg.classId };
    }
    case 'dock_choice': {
      if (!isDockChoice(msg.choice)) return null;
      return { type: 'dock_choice', choice: msg.choice };
    }
    case 'craft_item': {
      if (typeof msg.recipeId !== 'string') return null;
      const recipeId = msg.recipeId.trim();
      if (!recipeId || recipeId.length > 64) return null;
      return { type: 'craft_item', recipeId };
    }
    case 'upgrade_station': {
      if (!isStationId(msg.stationId)) return null;
      return { type: 'upgrade_station', stationId: msg.stationId };
    }
    case 'equip_item': {
      if (typeof msg.itemId !== 'string' || !isGearSlot(msg.slot)) return null;
      const itemId = msg.itemId.trim();
      if (!itemId || itemId.length > 64) return null;
      return { type: 'equip_item', itemId, slot: msg.slot };
    }
    case 'request_hub_state': {
      return { type: 'request_hub_state' };
    }
    default:
      return null;
  }
}
