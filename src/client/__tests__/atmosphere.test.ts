import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getLightingPreset } from '../../assets/index.js';
import {
  createCanyonMist,
  createSkyDome,
  createSunbeams,
  getAtmospherePreset,
} from '../atmosphere.js';

describe('getAtmospherePreset', () => {
  it('returns distinct valid palettes, bloom config, and normalized sun directions', () => {
    const haven = getAtmospherePreset('haven');
    const sunbloom = getAtmospherePreset('sunbloom');

    expect(haven.horizon).not.toBe(sunbloom.horizon);
    expect(haven.midSky).not.toBe(sunbloom.midSky);
    expect(haven.zenith).not.toBe(sunbloom.zenith);

    for (const preset of [haven, sunbloom]) {
      expect(preset.bloom.threshold).toBeGreaterThanOrEqual(0.8);
      expect(preset.bloom.threshold).toBeLessThanOrEqual(0.9);
      expect(preset.bloom.strength).toBeGreaterThanOrEqual(0.3);
      expect(preset.bloom.strength).toBeLessThanOrEqual(0.5);
      expect(preset.bloom.radius).toBeGreaterThan(0);
      const len = Math.hypot(preset.sunDirection.x, preset.sunDirection.y, preset.sunDirection.z);
      expect(len).toBeCloseTo(1, 5);
      expect(preset.fogFar).toBeGreaterThan(85);
    }

    for (const preset of [haven, sunbloom]) {
      // Upper-left -Z horizon, visible from the +Z follow camera.
      expect(preset.sunDirection.x).toBeLessThan(0);
      expect(preset.sunDirection.y).toBeGreaterThan(0);
      expect(preset.sunDirection.z).toBeLessThan(0);
    }

    // Visual sun is the lighting sun mirrored in X and Z, not the shadow light itself.
    const havenSun = getLightingPreset('haven').sunPosition;
    const havenLen = Math.hypot(havenSun.x, havenSun.y, havenSun.z);
    expect(haven.sunDirection.x).toBeCloseTo(-Math.abs(havenSun.x) / havenLen, 5);
    expect(haven.sunDirection.y).toBeCloseTo(Math.abs(havenSun.y) / havenLen, 5);
    expect(haven.sunDirection.z).toBeCloseTo(-Math.abs(havenSun.z) / havenLen, 5);
  });
});

describe('atmosphere builders', () => {
  it('builds, animates, retints, and disposes the sky dome', () => {
    const dome = createSkyDome('haven');
    expect(dome.mesh).toBeInstanceOf(THREE.Mesh);
    expect(dome.mesh.geometry).toBeInstanceOf(THREE.SphereGeometry);
    const mat = dome.mesh.material as THREE.ShaderMaterial;
    expect(mat.side).toBe(THREE.BackSide);
    expect(mat.depthWrite).toBe(false);
    expect(mat.fog).toBe(false);

    const camera = new THREE.PerspectiveCamera();
    camera.position.set(3, 12, 9);
    dome.followCamera(camera);
    expect(dome.mesh.position.x).toBeCloseTo(3);
    expect(dome.mesh.position.y).toBeCloseTo(12);
    expect(dome.mesh.position.z).toBeCloseTo(9);

    expect(() => dome.setTide('sunbloom')).not.toThrow();
    expect(() => dome.dispose()).not.toThrow();
  });

  it('builds four sunbeam planes and animates without throwing', () => {
    const beams = createSunbeams('haven');
    expect(beams.group).toBeInstanceOf(THREE.Group);
    expect(beams.group.children.length).toBe(4);
    for (const child of beams.group.children) {
      const mesh = child as THREE.Mesh;
      const mat = mesh.material as THREE.ShaderMaterial;
      expect(mat.blending).toBe(THREE.AdditiveBlending);
      expect(mat.depthWrite).toBe(false);
      expect(mat.transparent).toBe(true);
      const opacity = mat.uniforms.uOpacity.value as number;
      expect(opacity).toBeGreaterThanOrEqual(0.08);
      expect(opacity).toBeLessThanOrEqual(0.14);
    }
    expect(() => beams.animate(1.25)).not.toThrow();
    expect(() => beams.setTide('sunbloom')).not.toThrow();
    expect(() => beams.dispose()).not.toThrow();
  });

  it('builds canyon mist layers below the island and disposes cleanly', () => {
    const mist = createCanyonMist('sunbloom');
    expect(mist.group.children.length).toBeGreaterThanOrEqual(3);
    expect(mist.group.children.length).toBeLessThanOrEqual(4);
    for (const child of mist.group.children) {
      expect(child.position.y).toBeLessThan(-3);
      expect(child.position.y).toBeGreaterThanOrEqual(-14);
    }
    expect(() => mist.animate(2.5)).not.toThrow();
    expect(() => mist.setTide('haven')).not.toThrow();
    expect(() => mist.dispose()).not.toThrow();
  });
});
