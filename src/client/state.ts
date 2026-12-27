import {
  SKYRIFT_DATA,
  type EnemyState,
  type PlayerState,
  type ProjectileState,
  type Vec2,
  type WorldSnapshot,
  type ZoneId,
} from '../shared/index.js';
import { RETURN_BEACON_POSITION, SKIFF_DOCK_POSITION } from '../assets/index.js';

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpVec2(a: Vec2, b: Vec2, t: number): Vec2 {
  return {
    x: lerp(a.x, b.x, t),
    z: lerp(a.z, b.z, t),
  };
}

/** Shortest-arc angle interpolation in radians. */
export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function computeInterpolationAlpha(
  nowMs: number,
  latestRecvMs: number,
  prevRecvMs: number,
  defaultTickMs = 1000 / SKYRIFT_DATA.simulation.tickRateHz,
): number {
  const span = latestRecvMs > prevRecvMs ? Math.min(200, Math.max(20, latestRecvMs - prevRecvMs)) : defaultTickMs;
  const elapsed = Math.max(0, nowMs - latestRecvMs);
  return Math.max(0, Math.min(1, elapsed / span));
}

export function shouldSnapEntity(prev: Vec2, next: Vec2, snapDistance = 6): boolean {
  return Math.hypot(next.x - prev.x, next.z - prev.z) > snapDistance;
}

export interface SoftTargetResult {
  aimX: number;
  aimZ: number;
  targetId: string | null;
}

/**
 * Soft target lock: picks the best living enemy within maxRange, prioritizing enemies
 * in front of the player's current movement or facing direction.
 */
export function findSoftTargetAim(
  player: Pick<PlayerState, 'x' | 'z' | 'facing' | 'moveX' | 'moveZ'>,
  enemies: ReadonlyArray<Pick<EnemyState, 'id' | 'x' | 'z' | 'hp'>>,
  maxRange = 12,
): SoftTargetResult {
  const moveLen = Math.hypot(player.moveX, player.moveZ);
  const forwardX = moveLen > 0.1 ? player.moveX / moveLen : Math.sin(player.facing);
  const forwardZ = moveLen > 0.1 ? player.moveZ / moveLen : Math.cos(player.facing);

  let bestId: string | null = null;
  let bestScore = Infinity;
  let bestDx = forwardX;
  let bestDz = forwardZ;

  for (const enemy of enemies) {
    if (enemy.hp <= 0) continue;
    const dx = enemy.x - player.x;
    const dz = enemy.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist > maxRange || dist < 0.0001) continue;

    const nx = dx / dist;
    const nz = dz / dist;
    const dot = nx * forwardX + nz * forwardZ; // -1..1
    // Favor targets in front cone while still allowing very close enemies to lock
    const conePenalty = dot >= 0.2 ? (1 - dot) * 2.5 : 5.5 + (1 - dot) * 4;
    const score = dist + conePenalty;

    if (score < bestScore) {
      bestScore = score;
      bestId = enemy.id;
      bestDx = nx;
      bestDz = nz;
    }
  }

  return {
    aimX: bestDx,
    aimZ: bestDz,
    targetId: bestId,
  };
}

export interface PortalProximity {
  nearPortal: boolean;
  portalKind: 'dock' | 'return' | null;
  label: string;
  distance: number;
}

export function getPortalProximity(zoneId: ZoneId, playerPos: Vec2): PortalProximity {
  if (zoneId === 'sky_haven') {
    const portalRadius = SKYRIFT_DATA.zones.sky_haven.dockPortal?.radius ?? 3.2;
    const dist = Math.hypot(playerPos.x - SKIFF_DOCK_POSITION.x, playerPos.z - SKIFF_DOCK_POSITION.z);
    return {
      nearPortal: dist <= portalRadius + 0.8,
      portalKind: 'dock',
      label: 'Launch to Sunbloom',
      distance: dist,
    };
  }

  const portalRadius = SKYRIFT_DATA.zones.sunbloom_ring1.returnPortal?.radius ?? 3.2;
  const dist = Math.hypot(playerPos.x - RETURN_BEACON_POSITION.x, playerPos.z - RETURN_BEACON_POSITION.z);
  return {
    nearPortal: dist <= portalRadius + 0.8,
    portalKind: 'return',
    label: 'Return & Bank',
    distance: dist,
  };
}

export class ClientGameState {
  public localPlayerId: string | null = null;
  public roomCode: string | null = null;
  public prevSnapshot: WorldSnapshot | null = null;
  public latestSnapshot: WorldSnapshot | null = null;
  public prevRecvMs = 0;
  public latestRecvMs = 0;

  applyWelcome(playerId: string, roomCode: string, snapshot: WorldSnapshot, nowMs: number): void {
    this.localPlayerId = playerId;
    this.roomCode = roomCode;
    this.prevSnapshot = snapshot;
    this.latestSnapshot = snapshot;
    this.prevRecvMs = nowMs;
    this.latestRecvMs = nowMs;
  }

  applySnapshot(snapshot: WorldSnapshot, nowMs: number): { zoneChanged: boolean } {
    const zoneChanged = this.latestSnapshot !== null && this.latestSnapshot.zoneId !== snapshot.zoneId;
    if (!this.latestSnapshot || zoneChanged) {
      // Snap cleanly on first snapshot or zone teleport
      this.prevSnapshot = snapshot;
      this.prevRecvMs = nowMs;
    } else {
      this.prevSnapshot = this.latestSnapshot;
      this.prevRecvMs = this.latestRecvMs;
    }
    this.latestSnapshot = snapshot;
    this.latestRecvMs = nowMs;
    return { zoneChanged };
  }

  getAlpha(nowMs: number): number {
    return computeInterpolationAlpha(nowMs, this.latestRecvMs, this.prevRecvMs);
  }

  getInterpolatedPlayers(nowMs: number): PlayerState[] {
    const latest = this.latestSnapshot;
    if (!latest) return [];
    const prev = this.prevSnapshot;
    if (!prev || prev === latest) return latest.players;

    const alpha = this.getAlpha(nowMs);
    const prevMap = new Map(prev.players.map((p) => [p.id, p]));
    return latest.players.map((next) => {
      const old = prevMap.get(next.id);
      if (!old || shouldSnapEntity(old, next)) return next;
      const pos = lerpVec2(old, next, alpha);
      return {
        ...next,
        x: pos.x,
        z: pos.z,
        facing: lerpAngle(old.facing, next.facing, alpha),
      };
    });
  }

  getInterpolatedEnemies(nowMs: number): EnemyState[] {
    const latest = this.latestSnapshot;
    if (!latest) return [];
    const prev = this.prevSnapshot;
    if (!prev || prev === latest) return latest.enemies;

    const alpha = this.getAlpha(nowMs);
    const prevMap = new Map(prev.enemies.map((e) => [e.id, e]));
    return latest.enemies.map((next) => {
      const old = prevMap.get(next.id);
      if (!old || shouldSnapEntity(old, next)) return next;
      const pos = lerpVec2(old, next, alpha);
      return {
        ...next,
        x: pos.x,
        z: pos.z,
        facing: lerpAngle(old.facing, next.facing, alpha),
      };
    });
  }

  getInterpolatedProjectiles(nowMs: number): ProjectileState[] {
    const latest = this.latestSnapshot;
    if (!latest) return [];
    const prev = this.prevSnapshot;
    if (!prev || prev === latest) return latest.projectiles;

    const alpha = this.getAlpha(nowMs);
    const prevMap = new Map(prev.projectiles.map((p) => [p.id, p]));
    return latest.projectiles.map((next) => {
      const old = prevMap.get(next.id);
      if (!old || shouldSnapEntity(old, next, 12)) return next;
      const pos = lerpVec2(old, next, alpha);
      return { ...next, x: pos.x, z: pos.z };
    });
  }

  getLocalPlayer(nowMs?: number): PlayerState | null {
    if (!this.localPlayerId || !this.latestSnapshot) return null;
    const list = nowMs !== undefined ? this.getInterpolatedPlayers(nowMs) : this.latestSnapshot.players;
    return list.find((p) => p.id === this.localPlayerId) ?? null;
  }

  getPortalProximity(nowMs?: number): PortalProximity {
    const snap = this.latestSnapshot;
    const local = this.getLocalPlayer(nowMs);
    if (!snap || !local) {
      return { nearPortal: false, portalKind: null, label: '', distance: Infinity };
    }
    return getPortalProximity(snap.zoneId, local);
  }
}
