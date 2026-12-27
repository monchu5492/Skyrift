import { WebSocket } from 'ws';
import {
  SKYRIFT_DATA,
  addPlayerToRoom,
  applyCraftItem,
  applyDockChoice,
  applyEquipItem,
  applyPingEmote,
  applyPlayerAction,
  applyPlayerInput,
  applyPlayerInteract,
  applySelectClass,
  applyUpgradeStation,
  createRoomState,
  getHubStateForPlayer,
  getHubWorldState,
  getRoomSummary,
  getWorldSnapshot,
  hydrateRoomWorld,
  normalizeRoomCode,
  removePlayerFromRoom,
  resolvePlayerSaveKey,
  stepRoom,
} from '../src/shared/index.js';
import type {
  ClientMessage,
  HubWorldState,
  PlayerState,
  RoomState,
  RoomSummary,
  ServerMessage,
  SkyriftData,
} from '../src/shared/index.js';
import { createMemoryStore } from './db.js';
import type { PlayerRecord, SkyriftStore, WorldRecord } from './db.js';
import { captureServerError } from './sentry.js';

interface ManagedRoom {
  state: RoomState;
  clients: Map<string, WebSocket>;
  interval: ReturnType<typeof setInterval> | null;
  hydratePromise: Promise<void> | null;
}

interface ClientBinding {
  roomCode: string;
  playerId: string;
}

export class RoomManager {
  private readonly rooms = new Map<string, ManagedRoom>();
  private readonly bindings = new Map<WebSocket, ClientBinding>();
  private readonly data: SkyriftData;
  private readonly store: SkyriftStore;
  private readonly tickIntervalMs: number;
  private playerCounter = 1;

  constructor(data: SkyriftData = SKYRIFT_DATA, store: SkyriftStore = createMemoryStore()) {
    this.data = data;
    this.store = store;
    this.tickIntervalMs = Math.max(10, Math.round(1000 / data.simulation.tickRateHz));
  }

  public getPersistenceBackend(): 'postgres' | 'memory' {
    return this.store.backend;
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

  private sendHubStateToPlayer(room: ManagedRoom, playerId: string): void {
    const ws = room.clients.get(playerId);
    if (!ws) return;
    const hub = getHubStateForPlayer(room.state, playerId, this.store.backend);
    if (hub) {
      this.send(ws, { type: 'hub_state', hub });
    }
  }

  private broadcastHubState(room: ManagedRoom): void {
    for (const playerId of room.clients.keys()) {
      this.sendHubStateToPlayer(room, playerId);
    }
  }

  private toWorldRecord(state: RoomState): WorldRecord {
    return {
      roomCode: state.roomCode,
      stations: { ...state.stations },
      unlockedTrophies: [...state.unlockedTrophies],
      bestDeepDriftRing: state.bestDeepDriftRing,
    };
  }

  private toPlayerRecord(roomCode: string, player: PlayerState): PlayerRecord {
    return {
      roomCode,
      playerKey: player.saveKey ?? resolvePlayerSaveKey(undefined, player.name),
      name: player.name,
      classId: player.classId,
      bankedMaterials: { ...player.bankedMaterials },
      craftedItems: [...player.craftedItems],
      equippedGear: { ...player.equippedGear },
      xp: player.xp,
      level: player.level,
    };
  }

  private persistPlayerAsync(roomCode: string, player: PlayerState): void {
    const record = this.toPlayerRecord(roomCode, player);
    void this.store.savePlayer(record).catch((err) => {
      captureServerError(err, { roomCode, source: 'persistence_save_player' });
    });
  }

  private persistWorldAsync(state: RoomState): void {
    const record = this.toWorldRecord(state);
    void this.store.saveWorld(record).catch((err) => {
      captureServerError(err, { roomCode: state.roomCode, source: 'persistence_save_world' });
    });
  }

  private persistDirty(room: ManagedRoom): void {
    if (room.state.dirtyWorldPersistence) {
      room.state.dirtyWorldPersistence = false;
      this.persistWorldAsync(room.state);
    }
    if (room.state.dirtyPlayerIds.size > 0) {
      const ids = Array.from(room.state.dirtyPlayerIds);
      room.state.dirtyPlayerIds.clear();
      for (const playerId of ids) {
        const player = room.state.players.get(playerId);
        if (player) {
          this.persistPlayerAsync(room.state.roomCode, player);
        }
      }
    }
  }

  private flushPending(room: ManagedRoom, includeSnapshot = false): void {
    const events = room.state.pendingEvents.splice(0, room.state.pendingEvents.length);
    const summary = room.state.pendingExpeditionSummary;
    room.state.pendingExpeditionSummary = null;
    const beacon = room.state.pendingDockBeaconBroadcast;
    room.state.pendingDockBeaconBroadcast = null;

    if (events.length > 0) {
      this.broadcast(room, { type: 'events', events });
    }
    if (beacon) {
      this.broadcast(room, {
        type: 'dock_beacon',
        active: beacon.active,
        ring: beacon.ring,
        nextRing: beacon.nextRing,
        sailDeeperLocked: beacon.sailDeeperLocked,
        lockReason: beacon.lockReason,
        remainingMs: beacon.remainingMs,
      });
    }
    if (summary) {
      this.broadcast(room, { type: 'expedition_summary', summary });
      this.broadcastHubState(room);
    }
    if (includeSnapshot) {
      this.broadcast(room, { type: 'snapshot', snapshot: getWorldSnapshot(room.state) });
    }
    this.persistDirty(room);
  }

  private ensureTickLoop(room: ManagedRoom): void {
    if (room.interval !== null) return;
    room.interval = setInterval(() => {
      try {
        if (room.clients.size === 0) {
          this.stopTickLoop(room);
          return;
        }
        const { events, expeditionSummary, dockBeaconBroadcast } = stepRoom(
          room.state,
          this.tickIntervalMs,
        );
        if (events.length > 0) {
          this.broadcast(room, { type: 'events', events });
        }
        if (dockBeaconBroadcast) {
          this.broadcast(room, {
            type: 'dock_beacon',
            active: dockBeaconBroadcast.active,
            ring: dockBeaconBroadcast.ring,
            nextRing: dockBeaconBroadcast.nextRing,
            sailDeeperLocked: dockBeaconBroadcast.sailDeeperLocked,
            lockReason: dockBeaconBroadcast.lockReason,
            remainingMs: dockBeaconBroadcast.remainingMs,
          });
        }
        if (expeditionSummary) {
          this.broadcast(room, { type: 'expedition_summary', summary: expeditionSummary });
          this.broadcastHubState(room);
        }
        this.broadcast(room, { type: 'snapshot', snapshot: getWorldSnapshot(room.state) });
        this.persistDirty(room);
      } catch (err) {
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
        hydratePromise: null,
      };
      this.rooms.set(roomCode, managed);
    }
    return managed;
  }

  private async ensureRoomHydrated(managed: ManagedRoom): Promise<void> {
    if (!managed.hydratePromise) {
      managed.hydratePromise = (async () => {
        try {
          const worldRecord = await this.store.ensureWorld(managed.state.roomCode);
          hydrateRoomWorld(managed.state, worldRecord);
        } catch (err) {
          captureServerError(err, {
            roomCode: managed.state.roomCode,
            source: 'persistence_load_world',
          });
        }
      })();
    }
    await managed.hydratePromise;
  }

  public getRoomSummary(rawCode: string): RoomSummary | null {
    const code = normalizeRoomCode(rawCode);
    if (!code) return null;
    const managed = this.rooms.get(code);
    if (!managed) return null;
    return getRoomSummary(managed.state);
  }

  public async getHubWorldState(rawCode: string): Promise<HubWorldState | null> {
    const code = normalizeRoomCode(rawCode);
    if (!code) return null;
    const managed = this.rooms.get(code);
    if (managed) {
      await this.ensureRoomHydrated(managed);
      return getHubWorldState(managed.state, this.store.backend);
    }
    const worldRecord = await this.store.loadWorld(code);
    if (!worldRecord) return null;
    const maxUnlockedRing =
      this.data.hubStations.skiff_dock.maxRingByLevel?.[String(worldRecord.stations.skiff_dock)] ??
      2;
    return {
      roomCode: worldRecord.roomCode,
      stations: { ...worldRecord.stations },
      unlockedTrophies: [...worldRecord.unlockedTrophies],
      bestDeepDriftRing: worldRecord.bestDeepDriftRing,
      maxDeepDriftRing: maxUnlockedRing,
      persistence: this.store.backend,
    };
  }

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

  private async handleJoin(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'join' }>,
  ): Promise<void> {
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
    await this.ensureRoomHydrated(managed);

    const saveKey = resolvePlayerSaveKey(msg.playerKey, msg.name);
    let savedPlayer: PlayerRecord | null = null;
    try {
      savedPlayer = await this.store.loadPlayer(code, saveKey);
    } catch (err) {
      captureServerError(err, { roomCode: code, source: 'persistence_load_player' });
    }

    // Client may have disconnected while loading from DB
    if (ws.readyState !== WebSocket.OPEN) return;

    const playerId = `p_${this.playerCounter++}`;
    const player = addPlayerToRoom(managed.state, {
      id: playerId,
      name: msg.name,
      classId: msg.classId ?? savedPlayer?.classId,
      saveKey,
      hydrated: savedPlayer
        ? {
            saveKey,
            bankedMaterials: savedPlayer.bankedMaterials,
            craftedItems: savedPlayer.craftedItems,
            equippedGear: savedPlayer.equippedGear,
            xp: savedPlayer.xp,
            level: savedPlayer.level,
          }
        : undefined,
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
    this.sendHubStateToPlayer(managed, playerId);

    if (managed.state.dockBeacon?.active) {
      const b = managed.state.dockBeacon;
      this.send(ws, {
        type: 'dock_beacon',
        active: b.active,
        ring: b.ring,
        nextRing: b.nextRing,
        sailDeeperLocked: b.sailDeeperLocked,
        lockReason: b.lockReason,
        remainingMs: b.remainingMs,
      });
    }

    this.broadcast(managed, { type: 'snapshot', snapshot });
    this.persistPlayerAsync(code, player);
  }

  public handleMessage(ws: WebSocket, msg: ClientMessage): void {
    if (msg.type === 'join') {
      void this.handleJoin(ws, msg).catch((err) => {
        captureServerError(err, { roomCode: msg.roomCode, source: 'websocket_join' });
        this.send(ws, {
          type: 'error',
          code: 'INTERNAL_ERROR',
          message: 'Unexpected server error while joining room.',
        });
      });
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
      case 'dock_choice': {
        const result = applyDockChoice(managed.state, binding.playerId, msg.choice);
        this.send(ws, { type: 'action_result', ...result });
        if (result.ok) {
          this.flushPending(managed, true);
          if (managed.state.zoneId === 'sky_haven') {
            this.broadcastHubState(managed);
          }
        }
        break;
      }
      case 'craft_item': {
        const result = applyCraftItem(managed.state, binding.playerId, msg.recipeId);
        this.send(ws, { type: 'action_result', ...result });
        if (result.ok) {
          this.sendHubStateToPlayer(managed, binding.playerId);
          this.broadcast(managed, {
            type: 'snapshot',
            snapshot: getWorldSnapshot(managed.state),
          });
          this.persistDirty(managed);
        }
        break;
      }
      case 'equip_item': {
        const result = applyEquipItem(managed.state, binding.playerId, msg.itemId, msg.slot);
        this.send(ws, { type: 'action_result', ...result });
        if (result.ok) {
          this.sendHubStateToPlayer(managed, binding.playerId);
          this.broadcast(managed, {
            type: 'snapshot',
            snapshot: getWorldSnapshot(managed.state),
          });
          this.persistDirty(managed);
        }
        break;
      }
      case 'upgrade_station': {
        const result = applyUpgradeStation(managed.state, binding.playerId, msg.stationId);
        this.send(ws, { type: 'action_result', ...result });
        if (result.ok) {
          this.broadcastHubState(managed);
          this.broadcast(managed, {
            type: 'snapshot',
            snapshot: getWorldSnapshot(managed.state),
          });
          this.persistDirty(managed);
        }
        break;
      }
      case 'request_hub_state':
        this.sendHubStateToPlayer(managed, binding.playerId);
        break;
      case 'ping_emote':
        applyPingEmote(managed.state, binding.playerId, msg.emote, msg.x, msg.z);
        this.flushPending(managed, false);
        break;
      case 'select_class':
        if (applySelectClass(managed.state, binding.playerId, msg.classId)) {
          this.sendHubStateToPlayer(managed, binding.playerId);
          this.broadcast(managed, {
            type: 'snapshot',
            snapshot: getWorldSnapshot(managed.state),
          });
          this.persistDirty(managed);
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

    const player = managed.state.players.get(binding.playerId);
    if (player) {
      this.persistPlayerAsync(managed.state.roomCode, player);
    }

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
