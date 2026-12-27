import { describe, expect, it } from 'vitest';
import { AudioManager } from '../audio.js';
import { getOrCreatePlayerKey, isValidPlayerKey, resetPlayerKeyMemoryForTests, type KeyValueStore } from '../playerKey.js';
import {
  bossPhaseFromHp,
  canAfford,
  dockCountdownRemaining,
  filterForgeRecipes,
  listForgeRecipes,
  nextStationUpgrade,
  readBossView,
  sailDeeperEligibility,
} from '../progression.js';

function memoryStore(initial: Record<string, string> = {}): KeyValueStore {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('playerKey', () => {
  it('generates and persists a valid key', () => {
    const store = memoryStore();
    const first = getOrCreatePlayerKey(store);
    const second = getOrCreatePlayerKey(store);
    expect(isValidPlayerKey(first)).toBe(true);
    expect(second).toBe(first);
  });

  it('falls back safely when localStorage is absent', () => {
    resetPlayerKeyMemoryForTests();
    const a = getOrCreatePlayerKey(null);
    const b = getOrCreatePlayerKey(null);
    expect(isValidPlayerKey(a)).toBe(true);
    expect(b).toBe(a);
  });
});

describe('audio manager', () => {
  it('toggles mute and survives missing audio APIs', () => {
    const audio = new AudioManager(() => null);
    const before = audio.isMuted();
    const after = audio.toggleMute();
    expect(after).toBe(!before);
    expect(() => audio.unlock()).not.toThrow();
    expect(() => audio.setZoneMusic('sky_haven')).not.toThrow();
    expect(() => audio.playSfx('hit')).not.toThrow();
    expect(() => audio.playSfx('boss_slam')).not.toThrow();
    audio.setMuted(before);
  });
});

describe('boss and dock helpers', () => {
  it('formats phase and weakpoints from a boss snapshot', () => {
    expect(bossPhaseFromHp(800, 1400)).toBe(1);
    expect(bossPhaseFromHp(700, 1400)).toBe(2);
    const view = readBossView({
      boss: {
        hp: 600,
        maxHp: 1400,
        phase: 2,
        x: 1,
        z: -12,
        facing: 0.2,
        staggerRemainingMs: 1200,
        weakpoints: [
          { id: 'left', position: 'left_shoulder', hp: 0, shattered: true },
          { id: 'chest', position: 'chest', hp: 120 },
        ],
      },
    });
    expect(view?.name).toBe('Sunstone Colossus');
    expect(view?.phase).toBe(2);
    expect(view?.staggered).toBe(true);
    expect(view?.weakpoints[0].shattered).toBe(true);
    expect(view?.weakpoints[1].shattered).toBe(false);
  });

  it('computes sail deeper eligibility and countdown', () => {
    expect(sailDeeperEligibility(1, 1).allowed).toBe(true);
    expect(sailDeeperEligibility(2, 1).reason).toBe('ring_locked');
    expect(sailDeeperEligibility(4, 3).reason).toBe('max_ring');
    expect(dockCountdownRemaining(1000, 6000, 30000)).toBe(25000);
    expect(dockCountdownRemaining(1000, 50000, 30000)).toBe(0);
  });
});

describe('forge helpers', () => {
  it('lists 24 recipes and prefers the player class', () => {
    expect(listForgeRecipes()).toHaveLength(24);
    const ordered = filterForgeRecipes('all', 'tide_weaver');
    expect(ordered[0].classId).toBe('tide_weaver');
    expect(filterForgeRecipes('runesmith')).toHaveLength(6);
  });

  it('checks affordability and next station upgrade', () => {
    expect(canAfford({ sunwood: 6, sunstone_shard: 8 }, { sunwood: 6, sunstone_shard: 8 })).toBe(true);
    expect(canAfford({ sunwood: 6 }, { sunwood: 2 })).toBe(false);
    const next = nextStationUpgrade('skiff_dock', 1);
    expect(next.nextLevel).toBe(2);
    expect(next.benefit).toContain('Ring 3');
    expect(nextStationUpgrade('forge', 3).maxed).toBe(true);
  });
});
