import * as THREE from 'three';
import {
  SKYRIFT_DATA,
  type ClassId,
  type CombatEvent,
  type DeployableState,
  type EnemyAiState,
  type EnemyState,
  type PlayerState,
  type ProjectileState,
  type RelicDropState,
  type Vec2,
  type ZoneId,
} from '../shared/index.js';
import {
  VFX_PALETTE,
  createDeployableModel,
  createEnemyModel,
  createHeroModel,
  createRelicDropModel,
  createSkyClouds,
  createBossBeamMesh,
  createBossModel,
  createBossSlamTelegraph,
  createSkyHavenIsland,
  createSunbloomIsland,
  createVfxBurst,
  disposeObject,
  getLightingPreset,
  type BossAnimState,
  type BossBeamMeshHandle,
  type BossModelHandle,
  type BossSlamTelegraphHandle,
  type SkyHavenWorldHandle,
  type VfxBurstHandle,
  type VfxBurstKind,
  type AnimatedModelHandle,
  type EnemyAnimState,
  type EnemyModelHandle,
  type HeroModelHandle,
  type WorldModelHandle,
} from '../assets/index.js';
import {
  createBloomComposer,
  createCanyonMist,
  createProceduralEnvironment,
  createSkyDome,
  createSunbeams,
  getAtmospherePreset,
  type ProceduralEnvironmentHandle,
  type AnimatedAtmosphereHandle,
  type BloomComposerHandle,
  type SkyDomeHandle,
} from './atmosphere.js';
import { captureClientError } from './sentry.js';
import { readBossView, readTelegraphs, type BossView } from './progression.js';
import {
  HitStopController,
  createAmbientParticles,
  createSlashArcPool,
  type AmbientParticleHandle,
  type SlashArcPool,
} from './particles.js';

interface HeroEntry {
  classId: ClassId;
  handle: HeroModelHandle;
  attackUntilMs: number;
}

interface EnemyEntry {
  handle: EnemyModelHandle;
  telegraphRing: THREE.Group | null;
}

interface TimedVfx {
  object: THREE.Object3D;
  createdMs: number;
  durationMs: number;
  update?: (progress: number) => void;
}

export interface ScreenProjection {
  x: number;
  y: number;
  visible: boolean;
}

export function mapEnemyAiStateToAnim(state: EnemyAiState): EnemyAnimState {
  switch (state) {
    case 'chase':
      return 'walk';
    case 'telegraph':
      return 'telegraph';
    case 'recover':
      return 'attack';
    default:
      return 'idle';
  }
}

export class SkyriftScene {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private activeZoneId: ZoneId | null = null;
  private activeIslandRadius = 0;
  private readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly ambient: THREE.AmbientLight;
  private islandHandle: WorldModelHandle | null = null;
  private havenHandle: SkyHavenWorldHandle | null = null;
  private hubLevels: Partial<Record<'forge' | 'skiff_dock' | 'alchemy_spire', number>> = {
    forge: 1,
    skiff_dock: 1,
    alchemy_spire: 1,
  };
  private cloudsHandle: WorldModelHandle | null = null;

  private readonly heroes = new Map<string, HeroEntry>();
  private readonly enemies = new Map<string, EnemyEntry>();
  private readonly relics = new Map<string, AnimatedModelHandle>();
  private readonly deployables = new Map<string, { handle: AnimatedModelHandle; aura?: THREE.Mesh }>();
  private readonly projectiles = new Map<string, THREE.Mesh>();
  private readonly timedVfx: TimedVfx[] = [];

  private readonly targetLockRing: THREE.Mesh;
  private readonly cameraTarget = new THREE.Vector3(0, 0.5, 4);
  private readonly cameraDesired = new THREE.Vector3(0, 17, 20);
  private readonly tmpVec3 = new THREE.Vector3();
  private screenShakeMs = 0;
  private screenShakeIntensity = 0;
  private readonly onResizeBound: () => void;
  private readonly skyDome: SkyDomeHandle;
  private readonly sunbeams: AnimatedAtmosphereHandle;
  private readonly canyonMist: AnimatedAtmosphereHandle;
  private bloom: BloomComposerHandle | null = null;
  private envHandle: ProceduralEnvironmentHandle | null = null;
  private ambientParticles: AmbientParticleHandle | null = null;
  private particleTide: 'haven' | 'sunbloom' | null = null;
  private slashPool: SlashArcPool | null = null;
  private readonly hitStop = new HitStopController(35, 120);
  private visualTimeMs = 0;

  constructor(container: HTMLElement) {
    this.container = container;

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch (err) {
      captureClientError(err, { phase: 'webgl_init' });
      throw err;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // LightingPreset has no exposure field; 1.08 keeps golden-hour highlights crisp.
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.imageRendering = 'pixelated';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Persistent golden-hour sun + cool indigo hemisphere fill. Colors, intensities,
    // sun position, fog, and shadow bias are applied from getLightingPreset per zone.
    this.sun = new THREE.DirectionalLight(0xffcc7a, 2.35);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0x93b0e8, 0x3f3366, 1.05);
    this.scene.add(this.hemi);

    this.ambient = new THREE.AmbientLight(0x5e568f, 0.36);
    this.scene.add(this.ambient);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.5, 260);
    this.camera.position.set(0, 17, 20);
    this.camera.lookAt(0, 0.5, 4);

    // Subtle soft-target lock indicator under locked enemy
    const lockGeo = new THREE.RingGeometry(0.75, 0.98, 24);
    lockGeo.rotateX(-Math.PI / 2);
    const lockMat = new THREE.MeshBasicMaterial({
      color: VFX_PALETTE.telegraphWarn,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.targetLockRing = new THREE.Mesh(lockGeo, lockMat);
    this.targetLockRing.position.y = 0.06;
    this.targetLockRing.visible = false;
    this.scene.add(this.targetLockRing);

    this.handleResize();
    this.onResizeBound = () => this.handleResize();
    window.addEventListener('resize', this.onResizeBound);

    this.skyDome = createSkyDome('haven');
    this.scene.add(this.skyDome.mesh);
    this.sunbeams = createSunbeams('haven');
    this.scene.add(this.sunbeams.group);
    this.canyonMist = createCanyonMist('haven');
    this.scene.add(this.canyonMist.group);

    // Preview Sky-Haven island behind title lobby
    this.setZone('sky_haven', SKYRIFT_DATA.zones.sky_haven.radius);

    this.bloom = createBloomComposer(this.renderer, this.scene, this.camera, width, height);
  }

  handleResize(): void {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pixelRatio);
    this.bloom?.setSize(width, height, pixelRatio);
  }


  applyHubLevels(levels: Partial<Record<'forge' | 'skiff_dock' | 'alchemy_spire', number>> | null | undefined): void {
    if (!levels) return;
    this.hubLevels = { ...this.hubLevels, ...levels };
    if (this.activeZoneId === 'sky_haven' && this.havenHandle) {
      this.havenHandle.applyHubLevels(this.hubLevels);
    }
  }


  private applyEnvironment(tide: 'haven' | 'sunbloom', intensity: number): void {
    if (this.envHandle) {
      if (this.scene.environment === this.envHandle.target.texture) this.scene.environment = null;
      this.envHandle.dispose();
      this.envHandle = null;
    }
    const env = createProceduralEnvironment(this.renderer, tide);
    if (!env) return;
    this.envHandle = env;
    this.scene.environment = env.target.texture;
    this.scene.environmentIntensity = intensity;
  }

  private ensureAmbientParticles(tide: 'haven' | 'sunbloom'): void {
    if (this.particleTide === tide && this.ambientParticles) return;
    if (this.ambientParticles) {
      this.scene.remove(this.ambientParticles.group);
      this.ambientParticles.dispose();
      this.ambientParticles = null;
    }
    this.ambientParticles = createAmbientParticles(tide);
    this.particleTide = tide;
    this.scene.add(this.ambientParticles.group);
    if (!this.slashPool) {
      this.slashPool = createSlashArcPool(8);
      this.scene.add(this.slashPool.group);
    }
  }

  private triggerHitStop(): void {
    this.hitStop.trigger();
  }

  private playSlashForHero(heroId: string): void {
    const hero = this.heroes.get(heroId);
    if (!hero || !this.slashPool) return;
    const g = hero.handle.group;
    this.slashPool.play(g.position.x, g.position.z, g.rotation.y, hero.classId, this.visualTimeMs * 0.001);
  }

  setZone(zoneId: ZoneId, radius: number): void {
    if (this.activeZoneId === zoneId && this.islandHandle && this.activeIslandRadius === radius) return;
    this.activeZoneId = zoneId;
    this.activeIslandRadius = radius;
    this.applyZoneLighting(zoneId, radius);

    if (this.islandHandle) {
      this.scene.remove(this.islandHandle.group);
      disposeObject(this.islandHandle.group);
      this.islandHandle = null;
    }
    if (this.cloudsHandle) {
      this.scene.remove(this.cloudsHandle.group);
      disposeObject(this.cloudsHandle.group);
      this.cloudsHandle = null;
    }

    if (zoneId === 'sky_haven') {
      const haven = createSkyHavenIsland(radius);
      this.havenHandle = haven;
      this.islandHandle = haven;
      haven.applyHubLevels(this.hubLevels);
      this.cloudsHandle = createSkyClouds('haven');
    } else {
      this.havenHandle = null;
      this.islandHandle = createSunbloomIsland(radius);
      this.cloudsHandle = createSkyClouds('sunbloom');
      this.disposeBoss();
    }

    this.scene.add(this.islandHandle.group);
    this.scene.add(this.cloudsHandle.group);
  }


  /** Map gameplay zones onto Vox's golden-hour lighting tides. */
  private applyZoneLighting(zoneId: ZoneId, islandRadius: number): void {
    const tide = zoneId === 'sky_haven' ? 'haven' : 'sunbloom';
    const preset = getLightingPreset(tide);

    this.sun.color.setHex(preset.sunColor);
    this.sun.intensity = preset.sunIntensity;
    this.sun.position.set(preset.sunPosition.x, preset.sunPosition.y, preset.sunPosition.z);
    this.sun.target.position.set(0, 0, 0);
    this.sun.target.updateMatrixWorld();

    const extent = islandRadius + 6;
    const shadowCam = this.sun.shadow.camera;
    shadowCam.left = -extent;
    shadowCam.right = extent;
    shadowCam.top = extent;
    shadowCam.bottom = -extent;
    const sunDistance = this.sun.position.length();
    shadowCam.near = Math.max(0.5, sunDistance - extent - 24);
    shadowCam.far = sunDistance + extent + 36;
    shadowCam.updateProjectionMatrix();
    this.sun.shadow.bias = preset.shadowBias;
    this.sun.shadow.normalBias = preset.shadowNormalBias;

    this.hemi.color.setHex(preset.hemiSkyColor);
    this.hemi.groundColor.setHex(preset.hemiGroundColor);
    this.hemi.intensity = preset.hemiIntensity;

    this.ambient.color.setHex(preset.ambientColor);
    this.ambient.intensity = preset.ambientIntensity;

    const atmosphere = getAtmospherePreset(tide);
    this.renderer.toneMappingExposure = atmosphere.exposure;
    this.bloom?.setGrade(atmosphere.grade);
    this.applyEnvironment(tide, atmosphere.envIntensity);
    this.ensureAmbientParticles(tide);
    // Safe fallback behind the sky dome, matching the mid-sky.
    this.scene.background = new THREE.Color(atmosphere.midSky);
    // fogNear from the lighting preset; fogFar extended so 42–85u vistas stay visible.
    this.scene.fog = new THREE.Fog(atmosphere.fogColor, atmosphere.fogNear, atmosphere.fogFar);
    this.skyDome?.setTide(tide);
    this.sunbeams?.setTide(tide);
    this.canyonMist?.setTide(tide);
  }

  syncEntities(params: {
    nowMs: number;
    zoneId: ZoneId;
    zoneRadius: number;
    players: PlayerState[];
    enemies: EnemyState[];
    projectiles: ProjectileState[];
    deployables: DeployableState[];
    relicDrops: RelicDropState[];
    localPlayerId: string | null;
    lockedEnemyId: string | null;
  }): void {
    const animMs = this.hitStop.isFrozen() && this.visualTimeMs > 0 ? this.visualTimeMs : params.nowMs;
    const timeSec = animMs * 0.001;
    this.setZone(params.zoneId, params.zoneRadius);

    // Sync heroes
    const seenPlayers = new Set<string>();
    for (const p of params.players) {
      seenPlayers.add(p.id);
      let entry = this.heroes.get(p.id);
      if (!entry || entry.classId !== p.classId) {
        if (entry) {
          this.scene.remove(entry.handle.group);
          disposeObject(entry.handle.group);
        }
        const handle = createHeroModel(p.classId);
        this.scene.add(handle.group);
        entry = { classId: p.classId, handle, attackUntilMs: 0 };
        this.heroes.set(p.id, entry);
      }

      entry.handle.group.visible = p.alive;
      entry.handle.group.position.set(p.x, 0, p.z);
      entry.handle.group.rotation.y = p.facing;
      const isMoving = Math.hypot(p.moveX, p.moveZ) > 0.08 || p.dashRemainingMs > 0;
      const isAttacking = params.nowMs < entry.attackUntilMs;
      entry.handle.animate(timeSec, isMoving, isAttacking);
    }
    for (const [id, entry] of this.heroes) {
      if (!seenPlayers.has(id)) {
        this.scene.remove(entry.handle.group);
        disposeObject(entry.handle.group);
        this.heroes.delete(id);
      }
    }

    // Sync enemies
    const seenEnemies = new Set<string>();
    let lockedEnemy: EnemyState | null = null;
    for (const e of params.enemies) {
      seenEnemies.add(e.id);
      if (e.id === params.lockedEnemyId && e.hp > 0) lockedEnemy = e;

      let entry = this.enemies.get(e.id);
      if (!entry) {
        const handle = createEnemyModel(e.kind);
        this.scene.add(handle.group);
        entry = { handle, telegraphRing: null };
        this.enemies.set(e.id, entry);
      }

      entry.handle.group.position.set(e.x, 0, e.z);
      entry.handle.group.rotation.y = e.facing;

      const enemyDef = SKYRIFT_DATA.enemies[e.kind];
      const teleDur = enemyDef?.telegraphMs || 850;
      const progress = e.state === 'telegraph' ? Math.max(0, Math.min(1, 1 - e.telegraphRemainingMs / teleDur)) : 0;
      entry.handle.animate(timeSec, mapEnemyAiStateToAnim(e.state), progress);

      // Persistent ground telegraph ring while enemy is telegraphing (especially Crystal Golem slams)
      if (e.state === 'telegraph' && e.telegraphRadius > 0) {
        if (!entry.telegraphRing) {
          entry.telegraphRing = this.createTelegraphRingGroup(e.telegraphRadius);
          this.scene.add(entry.telegraphRing);
        }
        entry.telegraphRing.visible = true;
        entry.telegraphRing.position.set(e.telegraphX, 0.06, e.telegraphZ);
        const fill = entry.telegraphRing.getObjectByName('fill');
        if (fill) {
          const s = Math.max(0.12, progress);
          fill.scale.set(s, s, 1);
        }
      } else if (entry.telegraphRing) {
        entry.telegraphRing.visible = false;
      }
    }
    for (const [id, entry] of this.enemies) {
      if (!seenEnemies.has(id)) {
        this.scene.remove(entry.handle.group);
        disposeObject(entry.handle.group);
        if (entry.telegraphRing) {
          this.scene.remove(entry.telegraphRing);
          disposeObject(entry.telegraphRing);
        }
        this.enemies.delete(id);
      }
    }

    // Soft-target lock ring
    if (lockedEnemy) {
      this.targetLockRing.visible = true;
      this.targetLockRing.position.set(lockedEnemy.x, 0.06, lockedEnemy.z);
      this.targetLockRing.rotation.z = timeSec * 2.2;
    } else {
      this.targetLockRing.visible = false;
    }

    // Sync relic drops
    const seenRelics = new Set<string>();
    for (const r of params.relicDrops) {
      seenRelics.add(r.id);
      let handle = this.relics.get(r.id);
      if (!handle) {
        handle = createRelicDropModel();
        this.scene.add(handle.group);
        this.relics.set(r.id, handle);
      }
      handle.group.position.set(r.x, 0, r.z);
      handle.animate(timeSec);
    }
    for (const [id, handle] of this.relics) {
      if (!seenRelics.has(id)) {
        this.scene.remove(handle.group);
        disposeObject(handle.group);
        this.relics.delete(id);
      }
    }

    // Sync deployables
    const seenDeployables = new Set<string>();
    for (const d of params.deployables) {
      seenDeployables.add(d.id);
      let item = this.deployables.get(d.id);
      if (!item) {
        const handle = createDeployableModel(d.kind);
        this.scene.add(handle.group);
        let aura: THREE.Mesh | undefined;
        if (d.radius > 0 && (d.kind === 'mending_beacon' || d.kind === 'bulwark_banner')) {
          const ringGeo = new THREE.RingGeometry(Math.max(0.2, d.radius - 0.16), d.radius, 32);
          ringGeo.rotateX(-Math.PI / 2);
          const ringMat = new THREE.MeshBasicMaterial({
            color: d.kind === 'mending_beacon' ? VFX_PALETTE.heal : VFX_PALETTE.shield,
            transparent: true,
            opacity: 0.42,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          aura = new THREE.Mesh(ringGeo, ringMat);
          aura.position.y = 0.05;
          this.scene.add(aura);
        }
        item = { handle, aura };
        this.deployables.set(d.id, item);
      }
      item.handle.group.position.set(d.x, 0, d.z);
      item.handle.animate(timeSec);
      if (item.aura) {
        item.aura.position.set(d.x, 0.05, d.z);
      }
    }
    for (const [id, item] of this.deployables) {
      if (!seenDeployables.has(id)) {
        this.scene.remove(item.handle.group);
        disposeObject(item.handle.group);
        if (item.aura) {
          this.scene.remove(item.aura);
          disposeObject(item.aura);
        }
        this.deployables.delete(id);
      }
    }

    // Sync projectiles
    const seenProj = new Set<string>();
    for (const pr of params.projectiles) {
      seenProj.add(pr.id);
      let mesh = this.projectiles.get(pr.id);
      if (!mesh) {
        const geo = new THREE.BoxGeometry(0.32, 0.32, 0.48);
        const color = pr.ownerTeam === 'player' ? VFX_PALETTE.arc : VFX_PALETTE.telegraph;
        const mat = new THREE.MeshBasicMaterial({ color });
        mesh = new THREE.Mesh(geo, mat);
        this.scene.add(mesh);
        this.projectiles.set(pr.id, mesh);
      }
      mesh.position.set(pr.x, 0.9, pr.z);
      mesh.rotation.y = Math.atan2(pr.vx, pr.vz);
    }
    for (const [id, mesh] of this.projectiles) {
      if (!seenProj.has(id)) {
        this.scene.remove(mesh);
        disposeObject(mesh);
        this.projectiles.delete(id);
      }
    }

    // Smooth follow camera on local hero
    const local = params.players.find((p) => p.id === params.localPlayerId);
    if (local) {
      this.cameraTarget.lerp(this.tmpVec3.set(local.x, 0.6, local.z), 0.14);
      this.cameraDesired.set(this.cameraTarget.x, 16.5, this.cameraTarget.z + 15.5);
      this.camera.position.lerp(this.cameraDesired, 0.14);
    } else {
      // Gentle lobby orbit
      this.cameraTarget.set(0, 0.5, -2);
      this.camera.position.set(Math.sin(timeSec * 0.18) * 18, 15, Math.cos(timeSec * 0.18) * 18);
    }
  }

  handleCombatEvent(ev: CombatEvent, nowMs: number): void {
    switch (ev.type) {
      case 'hit': {
        if (ev.targetKind === 'enemy') {
          this.enemies.get(ev.targetId)?.handle.flashHit();
        } else if (ev.targetKind === 'boss' || ev.targetKind === 'weakpoint') {
          this.bossModel?.flashHit();
        } else {
          this.heroes.get(ev.targetId)?.handle.flashHit();
        }
        const attacker = this.heroes.get(ev.sourceId);
        if (attacker) attacker.attackUntilMs = nowMs + 220;
        this.spawnBurst(ev.x, 0.9, ev.z, VFX_PALETTE.hitFlash, 0.55, 180, nowMs);
        this.playVfxBurst('hit_spark', ev.x, 1.1, ev.z);
        if (this.heroes.has(ev.sourceId)) {
          this.triggerHitStop();
          this.playSlashForHero(ev.sourceId);
        } else if (ev.targetKind === 'boss' || ev.targetKind === 'weakpoint') {
          this.triggerHitStop();
        }
        break;
      }
      case 'dash': {
        this.spawnBurst(ev.x, 0.6, ev.z, VFX_PALETTE.arcCore, 0.9, 260, nowMs);
        break;
      }
      case 'heal': {
        this.spawnRingVfx(ev.x, ev.z, 1.4, VFX_PALETTE.heal, 420, nowMs);
        break;
      }
      case 'relic_pickup': {
        this.spawnBurst(ev.x, 0.8, ev.z, VFX_PALETTE.sunstone, 1.1, 380, nowMs);
        break;
      }
      case 'boss_telegraph': {
        this.spawnRingVfx(ev.x, ev.z, ev.radius, VFX_PALETTE.telegraph, ev.durationMs, nowMs);
        break;
      }
      case 'skill': {
        const hero = this.heroes.get(ev.playerId);
        if (hero) hero.attackUntilMs = nowMs + 280;
        if (hero && (hero.classId === 'sky_knight' || hero.classId === 'runesmith')) {
          this.playSlashForHero(ev.playerId);
          this.triggerHitStop();
        }

        if (ev.chainPoints && ev.chainPoints.length >= 2) {
          const isSynergy = ev.synergy === 'pylon_rift_chain';
          this.spawnChainLightning(ev.chainPoints, isSynergy, nowMs);
          if (isSynergy) {
            this.triggerShake(260, 0.35);
          }
        } else if (ev.radius && ev.radius > 0) {
          const cx = ev.targetX ?? ev.x;
          const cz = ev.targetZ ?? ev.z;
          const color =
            ev.skillId === 'alchemical_flask'
              ? VFX_PALETTE.telegraphWarn
              : ev.skillId === 'mending_beacon'
                ? VFX_PALETTE.heal
                : VFX_PALETTE.arc;
          this.spawnRingVfx(cx, cz, ev.radius, color, 420, nowMs);
        }
        break;
      }
      case 'enemy_ko': {
        this.triggerHitStop();
        this.playVfxBurst('death_dissolve', ev.x, 0.8, ev.z);
        if (ev.reason === 'cliff_knockback') {
          this.spawnBurst(ev.x, 0.5, ev.z, VFX_PALETTE.sunstoneCore, 1.6, 520, nowMs);
          this.triggerShake(220, 0.3);
        }
        break;
      }
      default: {
        const extra = ev as CombatEvent & { type: string; attackId?: string; phase?: string; x?: number; z?: number };
        if (extra.type === 'boss_attack' && extra.phase === 'impact') {
          this.playVfxBurst('solar_burst', extra.x ?? 0, 1.0, extra.z ?? 0);
        } else if (extra.type === 'boss_defeated' || extra.type === 'weakpoint_shattered') {
          this.playVfxBurst(extra.type === 'boss_defeated' ? 'death_dissolve' : 'solar_burst', extra.x ?? 0, 1.2, extra.z ?? 0);
          if (extra.type === 'weakpoint_shattered') this.bossModel?.flashHit();
          this.triggerHitStop();
        }
        break;
      }
    }
  }

  render(nowMs: number): void {
    const realDt = this.lastRenderMs === null ? 0 : Math.min(0.1, Math.max(0, (nowMs - this.lastRenderMs) / 1000));
    this.lastRenderMs = nowMs;
    const dt = this.hitStop.update(realDt);
    if (!this.hitStop.isFrozen()) this.visualTimeMs = nowMs;
    const timeSec = (this.visualTimeMs || nowMs) * 0.001;
    this.bossModel?.updateFlash?.(dt);
    this.bossModel?.animate(timeSec, this.bossAnimState, this.bossAnimOpts);
    for (const slam of this.slamTelegraphs) slam.update(slam.group.userData.progress ?? 0, timeSec);
    for (const beam of this.beamMeshes) beam.update(timeSec);
    for (const burst of this.vfxBursts) {
      if (burst.isPlaying()) burst.update(dt);
    }
    this.islandHandle?.animate(timeSec);
    this.cloudsHandle?.animate(timeSec);
    this.sunbeams.animate(timeSec);
    this.canyonMist.animate(timeSec);
    this.ambientParticles?.update(dt, timeSec);
    this.slashPool?.update(dt, timeSec);
    this.skyDome.followCamera(this.camera);

    // Step & prune timed VFX
    for (let i = this.timedVfx.length - 1; i >= 0; i--) {
      const fx = this.timedVfx[i];
      const progress = (nowMs - fx.createdMs) / fx.durationMs;
      if (progress >= 1) {
        this.scene.remove(fx.object);
        disposeObject(fx.object);
        this.timedVfx.splice(i, 1);
      } else {
        fx.update?.(progress);
      }
    }

    // Apply brief camera shake for big synergy/cliff-KO moments
    if (this.screenShakeMs > 0) {
      this.screenShakeMs = Math.max(0, this.screenShakeMs - dt * 1000);
      const mag = this.screenShakeIntensity * (this.screenShakeMs / 260);
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag * 0.6;
    }

    this.camera.lookAt(this.cameraTarget);
    if (this.bloom && !this.bloom.failed) {
      this.bloom.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  projectToScreen(x: number, y: number, z: number): ScreenProjection {
    this.tmpVec3.set(x, y, z).project(this.camera);
    const visible = this.tmpVec3.z >= -1 && this.tmpVec3.z <= 1;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    return {
      x: (this.tmpVec3.x * 0.5 + 0.5) * w,
      y: (-this.tmpVec3.y * 0.5 + 0.5) * h,
      visible,
    };
  }


  private bossModel: BossModelHandle | null = null;
  private bossAnimState: BossAnimState = 'idle';
  private bossAnimOpts: { phase?: 1 | 2; telegraphProgress?: number; beamAngleRad?: number } = {};
  private slamTelegraphs: BossSlamTelegraphHandle[] = [];
  private beamMeshes: BossBeamMeshHandle[] = [];
  private vfxBursts: VfxBurstHandle[] = [];
  private lastRenderMs: number | null = null;

  applyHubLevelsFromSnapshot(snapshot: unknown): void {
    if (!snapshot || typeof snapshot !== 'object') return;
    const stations = (snapshot as { stations?: Partial<Record<'forge' | 'skiff_dock' | 'alchemy_spire', number>> }).stations;
    if (stations) this.applyHubLevels(stations);
  }

  syncBoss(snapshot: unknown, nowMs: number): void {
    this.applyHubLevelsFromSnapshot(snapshot);
    const boss = readBossView(snapshot);
    if (!boss || !boss.active) {
      this.disposeBoss();
      return;
    }
    if (!this.bossModel) {
      this.bossModel = createBossModel('sunstone_colossus');
      this.scene.add(this.bossModel.group);
    }
    this.bossModel.group.visible = true;
    this.bossModel.group.position.set(boss.x, 0, boss.z);
    this.bossModel.group.rotation.y = boss.facing;
    this.bossModel.setPhase(boss.phase);

    const raw = snapshot && typeof snapshot === 'object' ? (snapshot as { boss?: Record<string, unknown> }).boss : undefined;
    const weak = Array.isArray(raw?.weakpoints) ? (raw!.weakpoints as Array<Record<string, unknown>>) : [];
    const left = weak.find((w) => w.position === 'left_shoulder') ?? weak[0];
    const chest = weak.find((w) => w.position === 'chest') ?? weak[1];
    const alive = (wp: Record<string, unknown> | undefined, fallbackShattered: boolean) => {
      if (!wp) return !fallbackShattered;
      if (wp.shattered === true) return false;
      if (typeof wp.hp === 'number' && wp.hp <= 0) return false;
      if (wp.active === false && boss.phase < 2) return false;
      return true;
    };
    this.bossModel.setWeakpoints(
      alive(left, boss.weakpoints[0]?.shattered ?? false),
      alive(chest, boss.weakpoints[1]?.shattered ?? false),
    );

    const state = typeof raw?.state === 'string' ? raw.state : '';
    const attack = typeof raw?.activeAttack === 'string' ? raw.activeAttack : '';
    this.bossAnimState = mapBossAnim(state, attack, boss.staggered);
    const telegraphs = readTelegraphs(snapshot, boss);
    const primary = telegraphs[0];
    const beamAngle = typeof raw?.beamCurrentAngle === 'number'
      ? raw.beamCurrentAngle
      : primary?.angle ?? boss.beamAngle ?? boss.facing;
    this.bossAnimOpts = {
      phase: boss.phase,
      telegraphProgress: primary?.progress ?? 0,
      beamAngleRad: beamAngle,
    };
    this.syncBossTelegraphs(snapshot, boss, nowMs);
  }

  private syncBossTelegraphs(snapshot: unknown, boss: BossView, nowMs: number): void {
    const telegraphs = readTelegraphs(snapshot, boss);
    const slams = telegraphs.filter((t) => t.kind === 'slam_ring');
    const beams = telegraphs.filter((t) => t.kind === 'beam_sweep');

    while (this.slamTelegraphs.length > slams.length) {
      const extra = this.slamTelegraphs.pop()!;
      this.scene.remove(extra.group);
      extra.dispose();
    }
    while (this.beamMeshes.length > beams.length) {
      const extra = this.beamMeshes.pop()!;
      this.scene.remove(extra.group);
      extra.dispose();
    }

    slams.forEach((t, i) => {
      let handle = this.slamTelegraphs[i];
      if (!handle) {
        handle = createBossSlamTelegraph(7, 1.5);
        this.scene.add(handle.group);
        this.slamTelegraphs[i] = handle;
      }
      handle.group.position.set(t.x, 0, t.z);
      handle.group.visible = true;
      const progress = t.radius > 1.5 ? Math.max(0, Math.min(1, (t.radius - 1.5) / (7 - 1.5))) : t.progress;
      handle.group.userData.progress = progress;
      handle.update(progress, nowMs * 0.001);
    });

    beams.forEach((t, i) => {
      let handle = this.beamMeshes[i];
      if (!handle) {
        handle = createBossBeamMesh(t.length || 22, t.width || 1.6);
        this.scene.add(handle.group);
        this.beamMeshes[i] = handle;
      }
      handle.group.position.set(t.x, 0, t.z);
      handle.group.visible = true;
      // Server angle is atan2-style from +Z: direction (sin, cos).
      // Vox's beam extends along local +X, and setAngle(a) applies rotation.y = -a.
      handle.setAngle(Math.PI / 2 - t.angle);
      const telegraphing = this.bossAnimState === 'beam_telegraph';
      handle.setTelegraph(telegraphing);
      handle.update(nowMs * 0.001);
    });
  }

  private playVfxBurst(kind: VfxBurstKind, x: number, y: number, z: number): void {
    let burst = this.vfxBursts.find((b) => !b.isPlaying() && b.group.userData.vfxKind === kind);
    if (!burst) {
      burst = createVfxBurst(kind);
      burst.group.userData.vfxKind = kind;
      this.scene.add(burst.group);
      this.vfxBursts.push(burst);
    }
    burst.play(x, y, z);
  }

  private disposeBoss(): void {
    if (this.bossModel) {
      this.scene.remove(this.bossModel.group);
      if (this.bossModel.dispose) this.bossModel.dispose();
      else disposeObject(this.bossModel.group);
      this.bossModel = null;
    }
    for (const slam of this.slamTelegraphs) {
      this.scene.remove(slam.group);
      slam.dispose();
    }
    this.slamTelegraphs = [];
    for (const beam of this.beamMeshes) {
      this.scene.remove(beam.group);
      beam.dispose();
    }
    this.beamMeshes = [];
  }

  destroy(): void {
    window.removeEventListener('resize', this.onResizeBound);
    if (this.islandHandle) disposeObject(this.islandHandle.group);
    if (this.cloudsHandle) disposeObject(this.cloudsHandle.group);
    for (const h of this.heroes.values()) disposeObject(h.handle.group);
    for (const e of this.enemies.values()) {
      disposeObject(e.handle.group);
      if (e.telegraphRing) disposeObject(e.telegraphRing);
    }
    for (const r of this.relics.values()) disposeObject(r.group);
    for (const d of this.deployables.values()) {
      disposeObject(d.handle.group);
      if (d.aura) disposeObject(d.aura);
    }
    for (const p of this.projectiles.values()) disposeObject(p);
    for (const fx of this.timedVfx) disposeObject(fx.object);
    disposeObject(this.targetLockRing);
    this.disposeBoss();
    for (const burst of this.vfxBursts) {
      this.scene.remove(burst.group);
      burst.dispose();
    }
    this.vfxBursts = [];
    this.scene.remove(this.skyDome.mesh);
    this.skyDome.dispose();
    this.scene.remove(this.sunbeams.group);
    this.sunbeams.dispose();
    this.scene.remove(this.canyonMist.group);
    this.canyonMist.dispose();
    this.bloom?.dispose();
    this.bloom = null;
    if (this.envHandle) {
      this.scene.environment = null;
      this.envHandle.dispose();
      this.envHandle = null;
    }
    if (this.ambientParticles) {
      this.scene.remove(this.ambientParticles.group);
      this.ambientParticles.dispose();
      this.ambientParticles = null;
    }
    if (this.slashPool) {
      this.scene.remove(this.slashPool.group);
      this.slashPool.dispose();
      this.slashPool = null;
    }
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private triggerShake(durationMs: number, intensity: number): void {
    this.screenShakeMs = Math.max(this.screenShakeMs, durationMs);
    this.screenShakeIntensity = Math.max(this.screenShakeIntensity, intensity);
  }

  private createTelegraphRingGroup(radius: number): THREE.Group {
    const group = new THREE.Group();

    const outerGeo = new THREE.RingGeometry(Math.max(0.15, radius - 0.18), radius, 32);
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = new THREE.MeshBasicMaterial({
      color: VFX_PALETTE.telegraph,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(outerGeo, outerMat));

    const fillGeo = new THREE.CircleGeometry(radius, 32);
    fillGeo.rotateX(-Math.PI / 2);
    const fillMat = new THREE.MeshBasicMaterial({
      color: VFX_PALETTE.telegraphWarn,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fillMesh = new THREE.Mesh(fillGeo, fillMat);
    fillMesh.name = 'fill';
    group.add(fillMesh);

    return group;
  }

  private spawnRingVfx(x: number, z: number, radius: number, color: number, durationMs: number, nowMs: number): void {
    const geo = new THREE.RingGeometry(Math.max(0.1, radius - 0.22), radius, 28);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.08, z);
    this.scene.add(mesh);
    this.timedVfx.push({
      object: mesh,
      createdMs: nowMs,
      durationMs,
      update: (p) => {
        const s = 0.65 + p * 0.45;
        mesh.scale.set(s, 1, s);
        mat.opacity = 0.85 * (1 - p);
      },
    });
  }

  private spawnBurst(x: number, y: number, z: number, color: number, size: number, durationMs: number, nowMs: number): void {
    const geo = new THREE.BoxGeometry(size, size, size);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.timedVfx.push({
      object: mesh,
      createdMs: nowMs,
      durationMs,
      update: (p) => {
        const s = 0.4 + p * 1.1;
        mesh.scale.set(s, s, s);
        mesh.rotation.y = p * Math.PI;
        mat.opacity = 0.9 * (1 - p);
      },
    });
  }

  private spawnChainLightning(points: Vec2[], isSynergy: boolean, nowMs: number): void {
    const group = new THREE.Group();
    const primaryColor = isSynergy ? VFX_PALETTE.sunstoneCore : VFX_PALETTE.arc;
    const secondaryColor = isSynergy ? VFX_PALETTE.arc : VFX_PALETTE.arcCore;
    const thickness = isSynergy ? 0.24 : 0.12;
    const durationMs = isSynergy ? 620 : 380;

    const mats: THREE.MeshBasicMaterial[] = [];

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.05) continue;

      const geo = new THREE.BoxGeometry(thickness, thickness, segLen);
      const mat = new THREE.MeshBasicMaterial({
        color: primaryColor,
        transparent: true,
        opacity: 0.98,
      });
      mats.push(mat);
      const beam = new THREE.Mesh(geo, mat);
      beam.position.set((a.x + b.x) * 0.5, 1.05, (a.z + b.z) * 0.5);
      beam.rotation.y = Math.atan2(dx, dz);
      group.add(beam);

      // Extra golden-cyan core beam on Pylon Rift Chain synergy
      if (isSynergy) {
        const outerGeo = new THREE.BoxGeometry(thickness * 1.9, thickness * 1.9, segLen);
        const outerMat = new THREE.MeshBasicMaterial({
          color: secondaryColor,
          transparent: true,
          opacity: 0.55,
        });
        mats.push(outerMat);
        const halo = new THREE.Mesh(outerGeo, outerMat);
        halo.position.copy(beam.position);
        halo.rotation.copy(beam.rotation);
        group.add(halo);
      }
    }

    // Glowing node cubes at each bounce point
    for (const pt of points) {
      const nodeSize = isSynergy ? 0.56 : 0.34;
      const nodeGeo = new THREE.BoxGeometry(nodeSize, nodeSize, nodeSize);
      const nodeMat = new THREE.MeshBasicMaterial({
        color: isSynergy ? VFX_PALETTE.sunstone : VFX_PALETTE.arcCore,
        transparent: true,
        opacity: 0.95,
      });
      mats.push(nodeMat);
      const node = new THREE.Mesh(nodeGeo, nodeMat);
      node.position.set(pt.x, 1.05, pt.z);
      group.add(node);
    }

    this.scene.add(group);
    this.timedVfx.push({
      object: group,
      createdMs: nowMs,
      durationMs,
      update: (p) => {
        const flicker = 0.7 + 0.3 * Math.sin(p * 30);
        for (const m of mats) {
          m.opacity = Math.max(0, (1 - p) * flicker);
        }
      },
    });
  }
}

function mapBossAnim(state: string, attack: string, staggered: boolean): BossAnimState {
  if (staggered || state === 'staggered') return 'staggered';
  if (state === 'chase') return 'walk';
  if (state === 'telegraph') return attack === 'solar_beam' ? 'beam_telegraph' : 'slam_telegraph';
  if (state === 'attacking') return attack === 'solar_beam' ? 'beam' : 'slam';
  if (state === 'slam_telegraph' || state === 'beam_telegraph' || state === 'slam' || state === 'beam') {
    return state;
  }
  return 'idle';
}
