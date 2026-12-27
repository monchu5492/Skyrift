import { describe, expect, it } from 'vitest';
import { computeJoystickVector, computeKeyboardMoveVector } from '../controls.js';

describe('computeJoystickVector', () => {
  it('returns zeroed inactive vector inside deadzone', () => {
    const out = computeJoystickVector(3, 2, 50, 0.14);
    expect(out.active).toBe(false);
    expect(out.moveX).toBe(0);
    expect(out.moveZ).toBe(0);
    expect(out.knobX).toBeCloseTo(3, 5);
    expect(out.knobY).toBeCloseTo(2, 5);
  });

  it('returns zeroed vector for zero input or invalid radius', () => {
    expect(computeJoystickVector(0, 0, 50).active).toBe(false);
    expect(computeJoystickVector(10, 10, 0).active).toBe(false);
    expect(computeJoystickVector(Number.NaN, 10, 50).active).toBe(false);
  });

  it('clamps knob and normalizes movement to unit circle beyond maxRadius', () => {
    const out = computeJoystickVector(100, 100, 40, 0.15);
    expect(out.active).toBe(true);
    expect(Math.hypot(out.knobX, out.knobY)).toBeCloseTo(40, 5);
    expect(Math.hypot(out.moveX, out.moveZ)).toBeCloseTo(1, 5);
    expect(out.moveX).toBeCloseTo(Math.SQRT1_2, 5);
    expect(out.moveZ).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it('scales magnitude smoothly between deadzone and maxRadius', () => {
    const half = computeJoystickVector(25, 0, 50, 0.2);
    expect(half.active).toBe(true);
    // (0.5 - 0.2) / (1 - 0.2) = 0.375
    expect(half.moveX).toBeCloseTo(0.375, 5);
    expect(half.moveZ).toBe(0);
  });
});

describe('computeKeyboardMoveVector', () => {
  it('returns zero when no movement keys are held', () => {
    expect(computeKeyboardMoveVector(new Set())).toEqual({ moveX: 0, moveZ: 0 });
  });

  it('handles cardinal WASD and Arrow keys', () => {
    expect(computeKeyboardMoveVector(new Set(['KeyW']))).toEqual({ moveX: 0, moveZ: -1 });
    expect(computeKeyboardMoveVector(new Set(['ArrowDown']))).toEqual({ moveX: 0, moveZ: 1 });
    expect(computeKeyboardMoveVector(new Set(['KeyA']))).toEqual({ moveX: -1, moveZ: 0 });
    expect(computeKeyboardMoveVector(new Set(['ArrowRight']))).toEqual({ moveX: 1, moveZ: 0 });
  });

  it('normalizes diagonal keyboard movement to unit length', () => {
    const diag = computeKeyboardMoveVector(new Set(['KeyW', 'KeyD']));
    expect(Math.hypot(diag.moveX, diag.moveZ)).toBeCloseTo(1, 5);
    expect(diag.moveX).toBeCloseTo(Math.SQRT1_2, 5);
    expect(diag.moveZ).toBeCloseTo(-Math.SQRT1_2, 5);
  });

  it('cancels opposing keys cleanly', () => {
    expect(computeKeyboardMoveVector(new Set(['KeyA', 'KeyD']))).toEqual({ moveX: 0, moveZ: 0 });
  });
});
