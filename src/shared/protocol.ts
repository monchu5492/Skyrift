import { isClassId } from './data.js';
import type {
  ActionType,
  ClassId,
  CombatEvent,
  ExpeditionSummary,
  WorldSnapshot,
} from './types.js';

export type ClientMessage =
  | { type: 'join'; roomCode: string; name: string; classId?: ClassId }
  | { type: 'input'; moveX: number; moveZ: number; aimX?: number; aimZ?: number; seq?: number }
  | { type: 'action'; action: ActionType; aimX?: number; aimZ?: number }
  | { type: 'interact'; target?: 'portal' | 'fly_home' }
  | { type: 'ping_emote'; emote: string; x?: number; z?: number }
  | { type: 'select_class'; classId: ClassId };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; roomCode: string; snapshot: WorldSnapshot }
  | { type: 'snapshot'; snapshot: WorldSnapshot }
  | { type: 'events'; events: CombatEvent[] }
  | { type: 'error'; code: string; message: string }
  | { type: 'expedition_summary'; summary: ExpeditionSummary };

const VALID_ACTIONS = new Set<string>(['basic', 'dash', 'skill1', 'skill2']);
const ROOM_CODE_REGEX = /^[A-Z0-9]{4,6}$/;

export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return ROOM_CODE_REGEX.test(cleaned) ? cleaned : null;
}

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
      const classId = msg.classId !== undefined ? (isClassId(msg.classId) ? msg.classId : null) : undefined;
      if (classId === null) return null;
      return classId !== undefined
        ? { type: 'join', roomCode, name, classId }
        : { type: 'join', roomCode, name };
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
      if (msg.target !== undefined && msg.target !== 'portal' && msg.target !== 'fly_home') {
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
    default:
      return null;
  }
}
