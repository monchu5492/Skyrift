import { SKYRIFT_DATA, type ActionType, type ClassId, type CombatEvent } from '../shared/index.js';
import { InputController } from './controls.js';
import { SkyriftHud } from './hud.js';
import { SkyriftNetwork, generateRoomCode } from './network.js';
import { SkyriftScene } from './scene.js';
import { captureClientError, initClientSentry } from './sentry.js';
import { ClientGameState, findSoftTargetAim } from './state.js';

// Initialize Sentry ONLY when VITE_SENTRY_DSN is set (clean offline-safe no-op otherwise)
initClientSentry();

const gameState = new ClientGameState();
let scene: SkyriftScene | null = null;
let lastInputSentMs = 0;
let lastSentMoveX = 0;
let lastSentMoveZ = 0;

const hud = new SkyriftHud({
  onCreateRoom: (name, classId) => {
    const code = generateRoomCode(5);
    network.connectAndJoin(code, name, classId);
  },
  onJoinRoom: (roomCode, name, classId) => {
    network.connectAndJoin(roomCode, name, classId);
  },
  onSelectClass: (classId: ClassId) => {
    network.sendSelectClass(classId);
  },
});

const canvasContainer = document.getElementById('canvas-container')!;
try {
  scene = new SkyriftScene(canvasContainer);
} catch (err) {
  captureClientError(err, { phase: 'main_scene_create' });
  hud.showWebGLError(
    'Unable to initialize WebGL 3D renderer. Please check hardware acceleration or try another browser.',
  );
}

const network = new SkyriftNetwork({
  onWelcome: (playerId, roomCode, snapshot) => {
    gameState.applyWelcome(playerId, roomCode, snapshot, performance.now());
    hud.showInGame(roomCode);
    controls.setEnabled(true);
    hud.showToast(`Joined room ${roomCode}`);
  },
  onSnapshot: (snapshot) => {
    gameState.applySnapshot(snapshot, performance.now());
  },
  onEvents: (events: CombatEvent[]) => {
    const nowMs = performance.now();
    const players = gameState.latestSnapshot?.players ?? [];
    for (const ev of events) {
      scene?.handleCombatEvent(ev, nowMs);
      hud.handleCombatEvent(ev, nowMs, players);
    }
  },
  onExpeditionSummary: (summary) => {
    hud.showExpeditionSummary(summary);
  },
  onError: (_code, message) => {
    hud.setLobbyStatus(message, true);
    hud.showToast(message, 'error');
  },
  onStatusChange: (status) => {
    hud.setConnectionStatus(status);
  },
});

function resolveSoftAim(): { aimX?: number; aimZ?: number; targetId: string | null } {
  const snap = gameState.latestSnapshot;
  const local = gameState.getLocalPlayer();
  if (!snap || !local) return { targetId: null };
  const move = controls.getMoveVector();
  const result = findSoftTargetAim(
    {
      x: local.x,
      z: local.z,
      facing: local.facing,
      moveX: move.moveX,
      moveZ: move.moveZ,
    },
    snap.enemies,
  );
  return result;
}

const controls = new InputController(
  {
    joystickZone: document.getElementById('joystick-zone')!,
    joystickBase: document.getElementById('joystick-base')!,
    joystickKnob: document.getElementById('joystick-knob')!,
    canvasContainer,
    btnBasic: document.getElementById('btn-basic')!,
    btnDash: document.getElementById('btn-dash')!,
    btnSkill1: document.getElementById('btn-skill1')!,
    btnSkill2: document.getElementById('btn-skill2')!,
    btnPortal: document.getElementById('btn-portal')!,
    btnFlyHome: document.getElementById('btn-fly-home')!,
    btnEmote: document.getElementById('btn-emote')!,
    emoteWheel: document.getElementById('emote-wheel')!,
  },
  {
    onAction: (action: ActionType) => {
      const aim = resolveSoftAim();
      network.sendAction(action, aim.aimX, aim.aimZ);
    },
    onInteract: (target) => {
      network.sendInteract(target);
    },
    onPingEmote: (emote) => {
      const local = gameState.getLocalPlayer();
      network.sendPingEmote(emote, local?.x, local?.z);
    },
  },
);

const INPUT_SEND_INTERVAL_MS = 1000 / SKYRIFT_DATA.simulation.tickRateHz;

function frame(nowMs: number): void {
  requestAnimationFrame(frame);

  const snap = gameState.latestSnapshot;
  if (snap) {
    const players = gameState.getInterpolatedPlayers(nowMs);
    const enemies = gameState.getInterpolatedEnemies(nowMs);
    const projectiles = gameState.getInterpolatedProjectiles(nowMs);
    const localPlayer = players.find((p) => p.id === gameState.localPlayerId) ?? null;

    // Send dual-thumb / keyboard movement at server tick cadence (20 Hz) or immediately on stop/change
    const move = controls.getMoveVector();
    const movedChanged =
      Math.abs(move.moveX - lastSentMoveX) > 0.02 || Math.abs(move.moveZ - lastSentMoveZ) > 0.02;
    const isMoving = Math.hypot(move.moveX, move.moveZ) > 0.01;
    if (nowMs - lastInputSentMs >= INPUT_SEND_INTERVAL_MS && (isMoving || movedChanged)) {
      const aim = localPlayer
        ? findSoftTargetAim(
            {
              x: localPlayer.x,
              z: localPlayer.z,
              facing: localPlayer.facing,
              moveX: move.moveX,
              moveZ: move.moveZ,
            },
            enemies,
          )
        : null;
      network.sendInput(move.moveX, move.moveZ, aim?.aimX, aim?.aimZ);
      lastInputSentMs = nowMs;
      lastSentMoveX = move.moveX;
      lastSentMoveZ = move.moveZ;
    }

    const softLock = localPlayer
      ? findSoftTargetAim(
          {
            x: localPlayer.x,
            z: localPlayer.z,
            facing: localPlayer.facing,
            moveX: move.moveX,
            moveZ: move.moveZ,
          },
          enemies,
        )
      : { targetId: null };

    const portal = gameState.getPortalProximity(nowMs);
    hud.updateFromSnapshot(snap, localPlayer, portal);

    if (scene) {
      scene.syncEntities({
        nowMs,
        zoneId: snap.zoneId,
        zoneRadius: snap.zoneRadius,
        players,
        enemies,
        projectiles,
        deployables: snap.deployables,
        relicDrops: snap.relicDrops,
        localPlayerId: gameState.localPlayerId,
        lockedEnemyId: softLock.targetId,
      });
      scene.render(nowMs);
      hud.updateWorldOverlays(nowMs, players, enemies, gameState.localPlayerId, (x, y, z) =>
        scene!.projectToScreen(x, y, z),
      );
    }
  } else {
    // Lobby preview render
    scene?.render(nowMs);
  }
}

requestAnimationFrame(frame);
