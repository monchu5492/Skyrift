import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getAtmospherePreset, getColorGradePreset, type SkyTideKey } from '../atmosphere.js';
import { HitStopController, createAmbientParticles, createSlashArcPool } from '../particles.js';

describe('color grade presets', () => {
  const tides: SkyTideKey[] = ['haven', 'sunbloom', 'stormfront', 'ash_drift', 'starfall'];

  it('defines exposure and grade bounds for active and future tides', () => {
    for (const tide of tides) {
      const preset = getColorGradePreset(tide);
      expect(preset.exposure).toBeGreaterThanOrEqual(0.95);
      expect(preset.exposure).toBeLessThanOrEqual(1.25);
      expect(preset.grade.saturation).toBeGreaterThanOrEqual(1.0);
      expect(preset.grade.saturation).toBeLessThanOrEqual(1.16);
      expect(preset.grade.contrast).toBeGreaterThanOrEqual(1.0);
      expect(preset.grade.contrast).toBeLessThanOrEqual(1.12);
      expect(preset.grade.vignetteStrength).toBeGreaterThanOrEqual(0.12);
      expect(preset.grade.vignetteStrength).toBeLessThanOrEqual(0.26);
      expect(preset.grade.lift).toHaveLength(3);
      expect(preset.grade.gain).toHaveLength(3);
    }
    expect(getColorGradePreset('haven').exposure).toBeCloseTo(1.10, 5);
    expect(getColorGradePreset('sunbloom').exposure).toBeCloseTo(1.14, 5);
    expect(getAtmospherePreset('haven').exposure).toBeCloseTo(1.10, 5);
    expect(getAtmospherePreset('sunbloom').grade.saturation).toBeCloseTo(1.12, 5);
    expect(getColorGradePreset('haven').grade.gain[0]).not.toBe(getColorGradePreset('stormfront').grade.gain[0]);
  });
});

describe('HitStopController', () => {
  it('freezes for 35ms, respects cooldown, and never goes negative', () => {
    const hit = new HitStopController(35, 120);
    expect(hit.trigger()).toBe(true);
    expect(hit.getRemainingMs()).toBe(35);
    expect(hit.trigger()).toBe(false);

    expect(hit.update(0.020)).toBe(0);
    expect(hit.getRemainingMs()).toBeCloseTo(15, 5);
    expect(hit.update(0.020)).toBeCloseTo(0.005, 5);
    expect(hit.getRemainingMs()).toBe(0);

    // Still inside the 120ms cooldown from the trigger (40ms elapsed).
    expect(hit.trigger()).toBe(false);
    hit.update(0.090);
    expect(hit.trigger()).toBe(true);
    expect(hit.getRemainingMs()).toBe(35);
    hit.update(1);
    expect(hit.getRemainingMs()).toBe(0);
    expect(hit.getRemainingMs()).toBeGreaterThanOrEqual(0);
  });
});

describe('ambient particles and slash arcs', () => {
  it('builds bounded ambient particles for both tides', () => {
    for (const tide of ['haven', 'sunbloom'] as const) {
      const particles = createAmbientParticles(tide);
      expect(particles.group).toBeInstanceOf(THREE.Group);
      expect(particles.pollenCount).toBeGreaterThanOrEqual(70);
      expect(particles.pollenCount).toBeLessThanOrEqual(90);
      expect(particles.mistCount).toBeGreaterThanOrEqual(30);
      expect(particles.mistCount).toBeLessThanOrEqual(40);
      if (tide === 'haven') {
        expect(particles.sparkCount).toBeGreaterThanOrEqual(25);
        expect(particles.sparkCount).toBeLessThanOrEqual(30);
      } else {
        expect(particles.sparkCount).toBe(0);
      }
      expect(() => particles.update(0.016, 1.2)).not.toThrow();
      expect(() => particles.dispose()).not.toThrow();
    }
  });

  it('pools slash arcs and updates without throwing', () => {
    const pool = createSlashArcPool(8);
    expect(pool.capacity).toBe(8);
    expect(pool.group.children.length).toBe(8);
    expect(() => pool.play(1, 2, 0.4, 'sky_knight', 0)).not.toThrow();
    expect(() => pool.play(0, 0, 1.1, 'tide_weaver', 0.2)).not.toThrow();
    expect(() => pool.update(0.05, 0.3)).not.toThrow();
    expect(() => pool.dispose()).not.toThrow();
  });
});
