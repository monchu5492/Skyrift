import {
  CLASS_IDS,
  SKYRIFT_DATA,
  type ClassId,
  type CombatEvent,
  type EnemyState,
  type ExpeditionSummary,
  type PlayerState,
  type WorldSnapshot,
} from '../shared/index.js';
import type { ConnectionStatus } from './network.js';
import type { PortalProximity } from './state.js';
import type { ScreenProjection } from './scene.js';
import type { HubStatePayload } from './network.js';
import {
  canAfford,
  filterForgeRecipes,
  formatBonuses,
  formatCost,
  getStationDef,
  nextStationUpgrade,
  readBossView,
  ringFromZone,
  type BossView,
  type DockBeaconView,
  type ForgeRecipe,
  type StationId,
} from './progression.js';

export interface ClassUiMeta {
  icon: string;
  color: string;
  weapon: string;
  skill1Icon: string;
  skill2Icon: string;
}

export const CLASS_UI_META: Record<ClassId, ClassUiMeta> = {
  sky_knight: {
    icon: '🛡️',
    color: '#4c92ff',
    weapon: 'Wind-Sword & Shield',
    skill1Icon: '🌪️',
    skill2Icon: '🚩',
  },
  gale_tamer: {
    icon: '🦅',
    color: '#34c49c',
    weapon: 'Sky-Bow & Hawk',
    skill1Icon: '🦅',
    skill2Icon: '💨',
  },
  runesmith: {
    icon: '🔨',
    color: '#e07b42',
    weapon: 'Runehammer & Pylons',
    skill1Icon: '⚡',
    skill2Icon: '💚',
  },
  tide_weaver: {
    icon: '🔮',
    color: '#9b7bff',
    weapon: 'Alchemy Staff',
    skill1Icon: '🧪',
    skill2Icon: '⛓️',
  },
};

interface FloatingLabel {
  el: HTMLDivElement;
  worldX: number;
  worldY: number;
  worldZ: number;
  createdMs: number;
  durationMs: number;
  risePx: number;
}

export interface HudCallbacks {
  onCreateRoom: (name: string, classId: ClassId) => void;
  onJoinRoom: (roomCode: string, name: string, classId: ClassId) => void;
  onSelectClass: (classId: ClassId) => void;
  onDockChoice?: (choice: 'fly_home' | 'sail_deeper') => void;
  onCraft?: (recipeId: string) => void;
  onEquip?: (itemId: string, slot: 'weapon' | 'armor') => void;
  onUpgradeStation?: (stationId: StationId) => void;
  onToggleMute?: () => boolean;
  onUiClick?: () => void;
}

export class SkyriftHud {
  private selectedClass: ClassId = 'sky_knight';
  private activeRoomCode = '';
  private bannerTimeout: number | null = null;
  private copyTimeout: number | null = null;
  private readonly floatingLabels: FloatingLabel[] = [];
  private readonly unitBars = new Map<string, HTMLDivElement>();

  // DOM refs
  private readonly lobbyOverlay = document.getElementById('lobby-overlay')!;
  private readonly gameHud = document.getElementById('game-hud')!;
  private readonly worldOverlay = document.getElementById('world-overlay')!;
  private readonly playerNameInput = document.getElementById('player-name') as HTMLInputElement;
  private readonly classPicker = document.getElementById('class-picker')!;
  private readonly roomCodeInput = document.getElementById('room-code-input') as HTMLInputElement;
  private readonly btnCreateRoom = document.getElementById('btn-create-room')!;
  private readonly btnJoinRoom = document.getElementById('btn-join-room')!;
  private readonly lobbyStatus = document.getElementById('lobby-status')!;

  private readonly roomCodePill = document.getElementById('room-code-pill')!;
  private readonly roomCodeValue = document.getElementById('room-code-value')!;
  private readonly roomCopyFeedback = document.getElementById('room-copy-feedback')!;
  private readonly classSwitchBtn = document.getElementById('class-switch-btn')!;
  private readonly classSwitchPopover = document.getElementById('class-switch-popover')!;
  private readonly connBadge = document.getElementById('conn-badge')!;
  private readonly partyList = document.getElementById('party-list')!;

  private readonly zoneBadge = document.getElementById('zone-badge')!;
  private readonly zoneNameEl = document.getElementById('zone-name')!;
  private readonly zoneSubEl = document.getElementById('zone-sub')!;
  private readonly relicsCarriedEl = document.getElementById('relics-carried')!;
  private readonly relicsBankedEl = document.getElementById('relics-banked')!;
  private readonly synergyBanner = document.getElementById('synergy-banner')!;

  private readonly btnPortal = document.getElementById('btn-portal')!;
  private readonly btnPortalLabel = document.getElementById('btn-portal-label')!;
  private readonly btnFlyHome = document.getElementById('btn-fly-home')!;
  private readonly btnSkill1Icon = document.getElementById('btn-skill1-icon')!;
  private readonly btnSkill1Name = document.getElementById('btn-skill1-name')!;
  private readonly btnSkill2Icon = document.getElementById('btn-skill2-icon')!;
  private readonly btnSkill2Name = document.getElementById('btn-skill2-name')!;
  private readonly btnBasicIcon = document.getElementById('btn-basic-icon')!;
  private readonly cdBasic = document.getElementById('cd-basic')!;
  private readonly cdDash = document.getElementById('cd-dash')!;
  private readonly cdSkill1 = document.getElementById('cd-skill1')!;
  private readonly cdSkill2 = document.getElementById('cd-skill2')!;

  private readonly summaryModal = document.getElementById('summary-modal')!;
  private readonly summaryBadge = document.getElementById('summary-badge')!;
  private readonly summaryTitle = document.getElementById('summary-title')!;
  private readonly summaryStats = document.getElementById('summary-stats')!;
  private readonly summaryPlayers = document.getElementById('summary-players')!;
  private readonly summaryCloseBtn = document.getElementById('summary-close-btn')!;
  private readonly toastContainer = document.getElementById('toast-container')!;
  private readonly rotateBanner = document.getElementById('rotate-banner')!;
  private readonly rotateDismiss = document.getElementById('rotate-dismiss')!;

  private readonly callbacks: HudCallbacks;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;

    // Restore saved player name & prefill ?room= URL param
    const savedName = this.safeStorageGet('skyrift_player_name');
    this.playerNameInput.value = savedName || 'Skyfarer';

    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      this.roomCodeInput.value = roomParam.trim().toUpperCase().slice(0, 6);
    }

    this.renderClassPicker();
    this.renderClassSwitchPopover();
    this.bindEvents();
    this.bindMilestone2();
  }

  showInGame(roomCode: string): void {
    this.activeRoomCode = roomCode;
    this.roomCodeValue.textContent = roomCode;
    this.lobbyOverlay.classList.add('hidden');
    this.gameHud.classList.remove('hidden');
    this.lobbyStatus.textContent = '';

    // Update URL ?room= without reloading
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('room', roomCode);
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history API restrictions
    }
  }

  setLobbyStatus(msg: string, isError = false): void {
    this.lobbyStatus.textContent = msg;
    this.lobbyStatus.classList.toggle('error', isError);
  }

  setConnectionStatus(status: ConnectionStatus): void {
    this.connBadge.className = `conn-badge ${status}`;
    this.connBadge.title = `Connection: ${status}`;
    if (status === 'disconnected' && !this.gameHud.classList.contains('hidden')) {
      this.showToast('Disconnected from server.', 'error');
    }
  }

  updateFromSnapshot(
    snapshot: WorldSnapshot,
    localPlayer: PlayerState | null,
    portal: PortalProximity,
  ): void {
    const zoneDef = (SKYRIFT_DATA.zones as Record<string, { name: string } | undefined>)[snapshot.zoneId];
    const isHaven = snapshot.zoneId === 'sky_haven';

    this.zoneBadge.className = `zone-badge ${isHaven ? 'haven' : 'sunbloom'}`;
    this.zoneNameEl.textContent = zoneDef?.name ?? snapshot.zoneId;
    this.zoneSubEl.textContent = isHaven
      ? 'Safe Hub · Swap Class'
      : `Sunbloom Tide · Wave ${snapshot.waveNumber}`;

    this.classSwitchBtn.classList.toggle('hidden', !isHaven);
    document.getElementById('btn-forge')?.classList.toggle('hidden', !isHaven);
    const ring = ringFromZone(snapshot.zoneId);
    if (!isHaven && ring > 0) {
      this.zoneSubEl.textContent = `Sunbloom Tide · Ring ${ring} · Wave ${snapshot.waveNumber}`;
    }
    this.updateBossBar(readBossView(snapshot));
    if (!isHaven) {
      this.classSwitchPopover.classList.add('hidden');
    }

    // Contextual portal & fly-home buttons
    this.btnPortal.classList.toggle('hidden', !portal.nearPortal);
    if (portal.nearPortal) {
      this.btnPortalLabel.textContent = portal.label;
      this.btnPortal.classList.add('pulse');
    } else {
      this.btnPortal.classList.remove('pulse');
    }
    this.btnFlyHome.classList.toggle('hidden', isHaven);

    // Local player relics & skill buttons/cooldowns
    if (localPlayer) {
      this.relicsCarriedEl.textContent = String(localPlayer.carriedRelics);
      this.relicsBankedEl.textContent = String(localPlayer.bankedRelics);

      const cls = SKYRIFT_DATA.classes[localPlayer.classId];
      const meta = CLASS_UI_META[localPlayer.classId];
      this.btnBasicIcon.textContent = cls.basicAttack.type === 'ranged' ? '🏹' : '⚔️';
      this.btnSkill1Icon.textContent = meta.skill1Icon;
      this.btnSkill1Name.textContent = cls.skill1.name;
      this.btnSkill2Icon.textContent = meta.skill2Icon;
      this.btnSkill2Name.textContent = cls.skill2.name;

      this.updateCooldownBadge(this.cdBasic, localPlayer.cooldowns.basic);
      this.updateCooldownBadge(this.cdDash, localPlayer.cooldowns.dash);
      this.updateCooldownBadge(this.cdSkill1, localPlayer.cooldowns.skill1);
      this.updateCooldownBadge(this.cdSkill2, localPlayer.cooldowns.skill2);
    }

    // Party HP bars
    this.renderPartyList(snapshot.players, localPlayer?.id ?? null);
  }

  handleCombatEvent(ev: CombatEvent, nowMs: number, players: PlayerState[]): void {
    switch (ev.type) {
      case 'hit': {
        const text = ev.evaded ? 'EVADE' : `-${Math.round(ev.damage)}`;
        const cls = ev.evaded ? 'float-evade' : ev.targetKind === 'player' ? 'float-player-hit' : 'float-dmg';
        this.spawnFloatingLabel(text, ev.x, 1.8, ev.z, cls, 760, 42, nowMs);
        break;
      }
      case 'heal': {
        this.spawnFloatingLabel(`+${Math.round(ev.amount)}`, ev.x, 2.0, ev.z, 'float-heal', 820, 44, nowMs);
        break;
      }
      case 'relic_pickup': {
        this.spawnFloatingLabel(`+${ev.value} 💎`, ev.x, 1.9, ev.z, 'float-relic', 950, 48, nowMs);
        break;
      }
      case 'enemy_ko': {
        if (ev.reason === 'cliff_knockback') {
          this.spawnFloatingLabel('💨 CLIFF KO!', ev.x, 2.1, ev.z, 'float-cliff-ko', 1200, 56, nowMs);
          this.showSynergyBanner('💨 CLIFF KNOCKBACK KO!', 'gold');
        }
        break;
      }
      case 'skill': {
        if (ev.synergy === 'pylon_rift_chain') {
          this.showSynergyBanner('⚡ PYLON RIFT CHAIN SYNERGY!', 'arc');
        }
        break;
      }
      case 'ping_emote': {
        const sender = players.find((p) => p.id === ev.playerId);
        const label = sender ? `${sender.name}: ${ev.emote}` : ev.emote;
        this.spawnFloatingLabel(label, ev.x, 2.4, ev.z, 'float-emote', 2200, 26, nowMs);
        break;
      }
      case 'zone_change': {
        const dest = SKYRIFT_DATA.zones[ev.toZone];
        this.showSynergyBanner(`⛵ Arrived at ${dest.name}`, ev.toZone === 'sky_haven' ? 'haven' : 'gold');
        break;
      }
    }
  }

  updateWorldOverlays(
    nowMs: number,
    players: PlayerState[],
    enemies: EnemyState[],
    localPlayerId: string | null,
    project: (x: number, y: number, z: number) => ScreenProjection,
  ): void {
    // Floating combat numbers & emote bubbles
    for (let i = this.floatingLabels.length - 1; i >= 0; i--) {
      const item = this.floatingLabels[i];
      const progress = (nowMs - item.createdMs) / item.durationMs;
      if (progress >= 1) {
        item.el.remove();
        this.floatingLabels.splice(i, 1);
        continue;
      }
      const pos = project(item.worldX, item.worldY, item.worldZ);
      if (!pos.visible) {
        item.el.style.display = 'none';
      } else {
        item.el.style.display = 'block';
        const yOff = -progress * item.risePx;
        item.el.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${(pos.y + yOff).toFixed(1)}px, 0) translate(-50%, -50%)`;
        item.el.style.opacity = String(Math.max(0, 1 - Math.max(0, progress - 0.55) / 0.45));
      }
    }

    // Overhead mini HP bars for enemies and teammates
    const activeBarIds = new Set<string>();
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      const key = `e:${e.id}`;
      activeBarIds.add(key);
      const pos = project(e.x, e.kind === 'crystal_golem' ? 2.5 : 1.5, e.z);
      this.positionUnitBar(key, pos, e.hp / Math.max(1, e.maxHp), e.kind === 'crystal_golem' ? 'Crystal Golem' : '', 'enemy');
    }

    for (const p of players) {
      if (!p.alive || p.id === localPlayerId) continue;
      const key = `p:${p.id}`;
      activeBarIds.add(key);
      const pos = project(p.x, 2.2, p.z);
      this.positionUnitBar(key, pos, p.hp / Math.max(1, p.maxHp), p.name, 'ally');
    }

    for (const [key, el] of this.unitBars) {
      if (!activeBarIds.has(key)) {
        el.remove();
        this.unitBars.delete(key);
      }
    }
  }

  showExpeditionSummary(summary: ExpeditionSummary): void {
    const banked = summary.outcome === 'banked';
    this.summaryBadge.textContent = banked ? 'EXPEDITION BANKED' : 'PARTY WIPED';
    this.summaryBadge.className = `summary-badge ${banked ? 'banked' : 'wiped'}`;
    this.summaryTitle.textContent = banked ? 'Sunstone Shards Secured!' : 'Emergency Sky-Skiff Rescue';

    this.summaryStats.innerHTML = `
      <div class="stat-box"><span>Shards Banked</span><strong>💎 ${summary.relicsBankedThisRun}</strong></div>
      <div class="stat-box"><span>Enemies Defeated</span><strong>⚔️ ${summary.totalKills}</strong></div>
      <div class="stat-box"><span>Wave Reached</span><strong>🌊 ${summary.waveReached}</strong></div>
    `;

    this.summaryPlayers.innerHTML = summary.playerResults
      .map((r) => {
        const meta = CLASS_UI_META[r.classId];
        return `<div class="summary-player-row">
          <span>${meta.icon} <strong>${this.escapeHtml(r.name)}</strong> · Lv ${r.level}</span>
          <span>+${r.relicsBanked} 💎 (Total: ${r.totalBankedRelics})</span>
        </div>`;
      })
      .join('');

    this.summaryModal.classList.remove('hidden');
  }

  showToast(message: string, kind: 'info' | 'error' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    this.toastContainer.appendChild(el);
    window.setTimeout(() => {
      el.classList.add('fade-out');
      window.setTimeout(() => el.remove(), 300);
    }, 3200);
  }

  showWebGLError(message: string): void {
    const modal = document.getElementById('webgl-error');
    const msgEl = document.getElementById('webgl-error-msg');
    if (msgEl) msgEl.textContent = message;
    modal?.classList.remove('hidden');
  }

  private renderClassPicker(): void {
    this.classPicker.innerHTML = '';
    for (const id of CLASS_IDS) {
      const def = SKYRIFT_DATA.classes[id];
      const meta = CLASS_UI_META[id];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `class-card ${id === this.selectedClass ? 'selected' : ''}`;
      card.dataset.classId = id;
      card.setAttribute('role', 'radio');
      card.setAttribute('aria-checked', String(id === this.selectedClass));
      card.style.setProperty('--class-accent', meta.color);
      card.innerHTML = `
        <div class="class-card-top">
          <span class="class-emoji">${meta.icon}</span>
          <div>
            <div class="class-name">${def.name}</div>
            <div class="class-role">${def.role} · ${meta.weapon}</div>
          </div>
        </div>
        <div class="class-skills">
          <span>${meta.skill1Icon} ${def.skill1.name}</span>
          <span>${meta.skill2Icon} ${def.skill2.name}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.selectedClass = id;
        this.classPicker.querySelectorAll('.class-card').forEach((el) => {
          const isSel = (el as HTMLElement).dataset.classId === id;
          el.classList.toggle('selected', isSel);
          el.setAttribute('aria-checked', String(isSel));
        });
      });
      this.classPicker.appendChild(card);
    }
  }

  private renderClassSwitchPopover(): void {
    this.classSwitchPopover.innerHTML = '';
    for (const id of CLASS_IDS) {
      const def = SKYRIFT_DATA.classes[id];
      const meta = CLASS_UI_META[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'popover-class-btn';
      btn.innerHTML = `<span>${meta.icon}</span> <strong>${def.name}</strong> <small>${def.role}</small>`;
      btn.addEventListener('click', () => {
        this.selectedClass = id;
        this.callbacks.onSelectClass(id);
        this.classSwitchPopover.classList.add('hidden');
      });
      this.classSwitchPopover.appendChild(btn);
    }
  }

  private renderPartyList(players: PlayerState[], localId: string | null): void {
    this.partyList.innerHTML = players
      .map((p) => {
        const meta = CLASS_UI_META[p.classId];
        const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
        const shieldPct = Math.max(0, Math.min(100, (p.shield / Math.max(1, p.maxHp)) * 100));
        const isLocal = p.id === localId;
        return `
          <div class="party-row ${isLocal ? 'local' : ''} ${p.alive ? '' : 'downed'}">
            <span class="party-icon">${meta.icon}</span>
            <div class="party-info">
              <div class="party-name-row">
                <span class="party-name">${this.escapeHtml(p.name)}</span>
                <span class="party-hp-num">${Math.ceil(p.hp)}/${p.maxHp}</span>
              </div>
              <div class="hp-track">
                <div class="hp-fill" style="width:${hpPct.toFixed(1)}%"></div>
                ${shieldPct > 0 ? `<div class="shield-fill" style="width:${shieldPct.toFixed(1)}%"></div>` : ''}
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  private updateCooldownBadge(el: HTMLElement, remainingMs: number): void {
    if (remainingMs > 80) {
      el.classList.remove('hidden');
      el.textContent = (remainingMs / 1000).toFixed(remainingMs >= 1000 ? 1 : 1);
    } else {
      el.classList.add('hidden');
    }
  }

  private positionUnitBar(
    key: string,
    pos: ScreenProjection,
    ratio: number,
    label: string,
    kind: 'enemy' | 'ally',
  ): void {
    let el = this.unitBars.get(key);
    if (!el) {
      el = document.createElement('div');
      el.className = `world-bar ${kind}`;
      el.innerHTML = `<div class="world-bar-label"></div><div class="world-bar-track"><div class="world-bar-fill"></div></div>`;
      this.worldOverlay.appendChild(el);
      this.unitBars.set(key, el);
    }

    if (!pos.visible) {
      el.style.display = 'none';
      return;
    }

    el.style.display = 'block';
    el.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    const lbl = el.firstElementChild as HTMLElement;
    lbl.textContent = label;
    lbl.style.display = label ? 'block' : 'none';
    const fill = el.querySelector('.world-bar-fill') as HTMLElement;
    fill.style.width = `${Math.max(0, Math.min(100, ratio * 100)).toFixed(1)}%`;
  }

  private spawnFloatingLabel(
    text: string,
    worldX: number,
    worldY: number,
    worldZ: number,
    className: string,
    durationMs: number,
    risePx: number,
    nowMs: number,
  ): void {
    const el = document.createElement('div');
    el.className = `float-label ${className}`;
    el.textContent = text;
    this.worldOverlay.appendChild(el);
    this.floatingLabels.push({ el, worldX, worldY, worldZ, createdMs: nowMs, durationMs, risePx });
  }

  private showSynergyBanner(text: string, tone: 'arc' | 'gold' | 'haven'): void {
    this.synergyBanner.textContent = text;
    this.synergyBanner.className = `synergy-banner ${tone}`;
    if (this.bannerTimeout !== null) window.clearTimeout(this.bannerTimeout);
    this.bannerTimeout = window.setTimeout(() => {
      this.synergyBanner.classList.add('hidden');
    }, 2200);
  }

  private bindEvents(): void {
    const readName = () => {
      const cleaned = this.playerNameInput.value.trim().slice(0, 24) || 'Skyfarer';
      this.safeStorageSet('skyrift_player_name', cleaned);
      return cleaned;
    };

    this.btnCreateRoom.addEventListener('click', () => {
      this.setLobbyStatus('Creating room...');
      this.callbacks.onCreateRoom(readName(), this.selectedClass);
    });

    this.btnJoinRoom.addEventListener('click', () => {
      const code = this.roomCodeInput.value.trim().toUpperCase();
      if (!/^[A-Z0-9]{4,6}$/.test(code)) {
        this.setLobbyStatus('Enter a valid 4–6 character room code.', true);
        return;
      }
      this.setLobbyStatus(`Joining room ${code}...`);
      this.callbacks.onJoinRoom(code, readName(), this.selectedClass);
    });

    this.roomCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.btnJoinRoom.click();
    });

    this.roomCodePill.addEventListener('click', async () => {
      if (!this.activeRoomCode) return;
      try {
        await navigator.clipboard.writeText(this.activeRoomCode);
        this.roomCopyFeedback.textContent = 'COPIED!';
        if (this.copyTimeout !== null) window.clearTimeout(this.copyTimeout);
        this.copyTimeout = window.setTimeout(() => {
          this.roomCopyFeedback.textContent = 'COPY';
        }, 1600);
      } catch {
        this.showToast(`Room code: ${this.activeRoomCode}`);
      }
    });

    this.classSwitchBtn.addEventListener('click', () => {
      this.classSwitchPopover.classList.toggle('hidden');
    });

    this.summaryCloseBtn.addEventListener('click', () => {
      this.summaryModal.classList.add('hidden');
    });

    this.rotateDismiss.addEventListener('click', () => {
      this.rotateBanner.classList.add('dismissed');
    });
  }

  private escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  private safeStorageGet(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private safeStorageSet(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore storage errors in private mode
    }
  }

  private hub: HubStatePayload | null = null;
  private forgeFilter: 'mine' | 'all' | ClassId = 'mine';
  private forgeTab: 'recipes' | 'hub' = 'recipes';
  private dockOpen = false;

  setHubState(hub: HubStatePayload): void {
    this.hub = hub;
    if (!document.getElementById('forge-modal')?.classList.contains('hidden')) this.renderForgePanel();
  }

  setMuteIcon(muted: boolean): void {
    const btn = document.getElementById('btn-mute');
    if (btn) btn.textContent = muted ? '🔇' : '🔊';
  }

  toggleForgePanel(force?: boolean): void {
    const modal = document.getElementById('forge-modal');
    if (!modal) return;
    const open = force ?? modal.classList.contains('hidden');
    modal.classList.toggle('hidden', !open);
    if (open) this.renderForgePanel();
  }

  updateBossBar(boss: BossView | null): void {
    const bar = document.getElementById('boss-bar');
    if (!bar) return;
    if (!boss || !boss.active) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    const name = document.getElementById('boss-name');
    const phase = document.getElementById('boss-phase');
    const stagger = document.getElementById('boss-stagger');
    const fill = document.getElementById('boss-hp-fill');
    const text = document.getElementById('boss-hp-text');
    const weak = document.getElementById('boss-weakpoints');
    if (name) name.textContent = boss.name;
    if (phase) phase.textContent = `Phase ${boss.phase}`;
    stagger?.classList.toggle('hidden', !boss.staggered);
    const pct = Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100));
    if (fill) fill.style.width = `${pct.toFixed(1)}%`;
    if (text) text.textContent = `${Math.ceil(boss.hp)} / ${boss.maxHp}`;
    if (weak) {
      weak.innerHTML = boss.weakpoints
        .map((wp) => `<span class="weakpoint ${wp.shattered ? 'shattered' : 'intact'}" title="${wp.label}">${wp.shattered ? '◇' : '◆'} ${wp.label}</span>`)
        .join('');
    }
  }

  updateDockBeacon(view: DockBeaconView | null, carriedRelics: number): void {
    const modal = document.getElementById('dock-beacon-modal');
    if (!modal) return;
    if (!view || !view.active) {
      modal.classList.add('hidden');
      this.dockOpen = false;
      return;
    }
    modal.classList.remove('hidden');
    this.dockOpen = true;
    const stats = document.getElementById('dock-beacon-stats');
    if (stats) {
      stats.innerHTML = `
        <div class="stat-box"><span>Ring</span><strong>${view.ring} / 4</strong></div>
        <div class="stat-box"><span>Relic Multiplier</span><strong>×${view.relicMultiplier.toFixed(2)}</strong></div>
        <div class="stat-box"><span>Carried Shards</span><strong>💎 ${carriedRelics}</strong></div>
      `;
    }
    const seconds = view.remainingMs / 1000;
    const text = document.getElementById('dock-countdown-text');
    const fill = document.getElementById('dock-countdown-fill');
    if (text) text.textContent = `${seconds.toFixed(1)}s`;
    if (fill) fill.style.width = `${Math.max(0, Math.min(100, (view.remainingMs / 30000) * 100)).toFixed(1)}%`;
    const tally = document.getElementById('dock-vote-tally');
    if (tally) {
      const votes = view.votesFlyHome + view.votesSailDeeper;
      tally.textContent = votes > 0
        ? `Party votes — Fly Home ${view.votesFlyHome} · Sail Deeper ${view.votesSailDeeper}`
        : 'First valid choice from any living player applies to the whole party.';
    }
    const sail = document.getElementById('btn-dock-sail-deeper') as HTMLButtonElement | null;
    if (sail) {
      const locked = view.sailDeeperLocked || view.nextRing == null;
      sail.disabled = locked;
      sail.textContent = view.lockReason === 'max_ring' || view.nextRing == null
        ? '⛵ Max Ring'
        : locked
          ? '⛵ Sail Deeper (Locked)'
          : `⛵ Sail Deeper · Ring ${view.nextRing}`;
    }
  }

  private renderForgePanel(): void {
    const recipesEl = document.getElementById('forge-recipe-list');
    const hubEl = document.getElementById('hub-upgrade-list');
    const filters = document.querySelector('.forge-filters');
    if (!recipesEl || !hubEl) return;
    const recipesTab = this.forgeTab === 'recipes';
    recipesEl.classList.toggle('hidden', !recipesTab);
    hubEl.classList.toggle('hidden', recipesTab);
    filters?.classList.toggle('hidden', !recipesTab);
    document.getElementById('forge-tab-recipes')?.classList.toggle('selected', recipesTab);
    document.getElementById('forge-tab-hub')?.classList.toggle('selected', !recipesTab);

    const playerClass = this.hub?.player?.classId ?? this.selectedClass;
    const banked = this.hub?.player?.bankedMaterials ?? {};
    const crafted = new Set(this.hub?.player?.craftedItems ?? []);
    const equipped = this.hub?.player?.equippedGear ?? { weapon: null, armor: null };
    const forgeLevel = this.hub?.stations.forge ?? 1;

    let recipes: ForgeRecipe[];
    if (this.forgeFilter === 'mine') recipes = filterForgeRecipes('all', playerClass);
    else if (this.forgeFilter === 'all') recipes = filterForgeRecipes('all');
    else recipes = filterForgeRecipes(this.forgeFilter, playerClass);

    recipesEl.innerHTML = recipes.map((recipe) => {
      const owned = crafted.has(recipe.id);
      const isEquipped = equipped[recipe.slot] === recipe.id;
      const locked = forgeLevel < recipe.requiredForgeLevel;
      const affordable = canAfford(recipe.cost, banked);
      const wrongClass = recipe.classId !== playerClass;
      let action = '';
      if (isEquipped) action = '<span class="gear-badge equipped">Equipped</span>';
      else if (owned) action = `<button class="btn btn-secondary forge-equip" data-item="${recipe.id}" data-slot="${recipe.slot}" type="button" ${wrongClass ? 'disabled' : ''}>Equip</button>`;
      else action = `<button class="btn btn-primary forge-craft" data-recipe="${recipe.id}" type="button" ${locked || !affordable || wrongClass ? 'disabled' : ''}>Craft</button>`;
      const badge = isEquipped ? 'Equipped' : owned ? 'Owned' : locked ? `Forge Lv ${recipe.requiredForgeLevel}` : `Tier ${recipe.tier}`;
      return `<article class="forge-row">
        <div>
          <strong>${recipe.name}</strong>
          <div class="forge-meta">${recipe.classId.replace('_', ' ')} · ${recipe.slot} · T${recipe.tier} · ${badge}</div>
          <div class="forge-meta">${formatCost(recipe.cost)}</div>
          <div class="forge-meta">${formatBonuses(recipe.bonuses)}</div>
        </div>
        ${action}
      </article>`;
    }).join('');

    const stations: StationId[] = ['forge', 'skiff_dock', 'alchemy_spire'];
    hubEl.innerHTML = stations.map((id) => {
      const def = getStationDef(id);
      const level = this.hub?.stations[id] ?? 1;
      const next = nextStationUpgrade(id, level);
      const affordable = !next.maxed && canAfford(next.cost ?? undefined, banked);
      return `<article class="forge-row">
        <div>
          <strong>${def?.name ?? id}</strong>
          <div class="forge-meta">Level ${level} / ${def?.maxLevel ?? 3}</div>
          <div class="forge-meta">${next.benefit}</div>
          <div class="forge-meta">${next.maxed ? 'Fully upgraded' : formatCost(next.cost ?? undefined)}</div>
        </div>
        <button class="btn btn-primary hub-upgrade" data-station="${id}" type="button" ${next.maxed || !affordable ? 'disabled' : ''}>Upgrade</button>
      </article>`;
    }).join('');
  }

  bindMilestone2(): void {
    document.getElementById('btn-forge')?.addEventListener('click', () => {
      this.callbacks.onUiClick?.();
      this.toggleForgePanel();
    });
    document.getElementById('forge-close-btn')?.addEventListener('click', () => this.toggleForgePanel(false));
    document.getElementById('forge-tab-recipes')?.addEventListener('click', () => {
      this.forgeTab = 'recipes';
      this.renderForgePanel();
    });
    document.getElementById('forge-tab-hub')?.addEventListener('click', () => {
      this.forgeTab = 'hub';
      this.renderForgePanel();
    });
    document.getElementById('forge-class-filter')?.addEventListener('change', (e) => {
      this.forgeFilter = (e.target as HTMLSelectElement).value as 'mine' | 'all' | ClassId;
      this.renderForgePanel();
    });
    document.getElementById('forge-recipe-list')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      this.callbacks.onUiClick?.();
      if (btn.classList.contains('forge-craft') && btn.dataset.recipe) this.callbacks.onCraft?.(btn.dataset.recipe);
      if (btn.classList.contains('forge-equip') && btn.dataset.item && btn.dataset.slot) {
        this.callbacks.onEquip?.(btn.dataset.item, btn.dataset.slot as 'weapon' | 'armor');
      }
    });
    document.getElementById('hub-upgrade-list')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn?.dataset.station) return;
      this.callbacks.onUiClick?.();
      this.callbacks.onUpgradeStation?.(btn.dataset.station as StationId);
    });
    document.getElementById('btn-dock-fly-home')?.addEventListener('click', () => {
      this.callbacks.onUiClick?.();
      this.callbacks.onDockChoice?.('fly_home');
    });
    document.getElementById('btn-dock-sail-deeper')?.addEventListener('click', () => {
      this.callbacks.onUiClick?.();
      this.callbacks.onDockChoice?.('sail_deeper');
    });
    document.getElementById('btn-mute')?.addEventListener('click', () => {
      const muted = this.callbacks.onToggleMute?.() ?? false;
      this.setMuteIcon(muted);
    });
  }

}
