import type { ActionType } from '../shared/index.js';

export interface JoystickOutput {
  moveX: number;
  moveZ: number;
  knobX: number;
  knobY: number;
  active: boolean;
}

/**
 * Pure dual-thumb virtual joystick math.
 * Clamps the thumb knob to maxRadius, applies radial deadzone,
 * and returns a normalized XZ movement vector with length <= 1.
 */
export function computeJoystickVector(
  dx: number,
  dy: number,
  maxRadius: number,
  deadzone = 0.14,
): JoystickOutput {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(maxRadius) || maxRadius <= 0) {
    return { moveX: 0, moveZ: 0, knobX: 0, knobY: 0, active: false };
  }

  const clampedDeadzone = Math.max(0, Math.min(0.95, deadzone));
  const dist = Math.hypot(dx, dy);
  if (dist === 0) {
    return { moveX: 0, moveZ: 0, knobX: 0, knobY: 0, active: false };
  }

  const clampedDist = Math.min(dist, maxRadius);
  const nx = dx / dist;
  const ny = dy / dist;
  const knobX = nx * clampedDist;
  const knobY = ny * clampedDist;

  const rawMag = clampedDist / maxRadius;
  if (rawMag < clampedDeadzone) {
    return { moveX: 0, moveZ: 0, knobX, knobY, active: false };
  }

  const scaledMag = Math.min(1, (rawMag - clampedDeadzone) / (1 - clampedDeadzone));
  return {
    moveX: nx * scaledMag,
    moveZ: ny * scaledMag,
    knobX,
    knobY,
    active: true,
  };
}

/**
 * Pure WASD / Arrow keyboard movement vector helper.
 * Normalizes diagonal movement so length is always <= 1.
 */
export function computeKeyboardMoveVector(keys: ReadonlySet<string>): { moveX: number; moveZ: number } {
  let x = 0;
  let z = 0;

  if (keys.has('KeyA') || keys.has('ArrowLeft') || keys.has('a') || keys.has('A')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight') || keys.has('d') || keys.has('D')) x += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp') || keys.has('w') || keys.has('W')) z -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown') || keys.has('s') || keys.has('S')) z += 1;

  if (x === 0 && z === 0) {
    return { moveX: 0, moveZ: 0 };
  }

  const len = Math.hypot(x, z);
  return { moveX: x / len, moveZ: z / len };
}

export interface InputCallbacks {
  onAction: (action: ActionType) => void;
  onInteract: (target: 'portal' | 'fly_home') => void;
  onPingEmote: (emote: string) => void;
}

export class InputController {
  private readonly pressedKeys = new Set<string>();
  private joystickPointerId: number | null = null;
  private joystickOriginX = 0;
  private joystickOriginY = 0;
  private joystickVec: JoystickOutput = { moveX: 0, moveZ: 0, knobX: 0, knobY: 0, active: false };
  private readonly maxRadius = 46;
  private enabled = false;
  private emoteWheelOpen = false;

  private readonly zoneEl: HTMLElement;
  private readonly baseEl: HTMLElement;
  private readonly knobEl: HTMLElement;
  private readonly canvasContainer: HTMLElement;
  private readonly emoteWheelEl: HTMLElement;
  private readonly callbacks: InputCallbacks;
  private readonly cleanups: Array<() => void> = [];

  constructor(
    elements: {
      joystickZone: HTMLElement;
      joystickBase: HTMLElement;
      joystickKnob: HTMLElement;
      canvasContainer: HTMLElement;
      btnBasic: HTMLElement;
      btnDash: HTMLElement;
      btnSkill1: HTMLElement;
      btnSkill2: HTMLElement;
      btnPortal: HTMLElement;
      btnFlyHome: HTMLElement;
      btnEmote: HTMLElement;
      emoteWheel: HTMLElement;
    },
    callbacks: InputCallbacks,
  ) {
    this.zoneEl = elements.joystickZone;
    this.baseEl = elements.joystickBase;
    this.knobEl = elements.joystickKnob;
    this.canvasContainer = elements.canvasContainer;
    this.emoteWheelEl = elements.emoteWheel;
    this.callbacks = callbacks;

    this.bindJoystick();
    this.bindActionButton(elements.btnBasic, () => this.callbacks.onAction('basic'));
    this.bindActionButton(elements.btnDash, () => this.callbacks.onAction('dash'));
    this.bindActionButton(elements.btnSkill1, () => this.callbacks.onAction('skill1'));
    this.bindActionButton(elements.btnSkill2, () => this.callbacks.onAction('skill2'));
    this.bindActionButton(elements.btnPortal, () => this.callbacks.onInteract('portal'));
    this.bindActionButton(elements.btnFlyHome, () => this.callbacks.onInteract('fly_home'));
    this.bindEmoteControls(elements.btnEmote, elements.emoteWheel);
    this.bindKeyboardAndMouse();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.pressedKeys.clear();
      this.resetJoystick();
      this.setEmoteWheel(false);
    }
  }

  getMoveVector(): { moveX: number; moveZ: number } {
    if (!this.enabled) return { moveX: 0, moveZ: 0 };
    if (this.joystickPointerId !== null) {
      return { moveX: this.joystickVec.moveX, moveZ: this.joystickVec.moveZ };
    }
    return computeKeyboardMoveVector(this.pressedKeys);
  }

  destroy(): void {
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
  }

  private bindActionButton(el: HTMLElement, handler: () => void): void {
    const onDown = (e: PointerEvent) => {
      if (!this.enabled) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('pressed');
      handler();
    };
    const onUp = () => el.classList.remove('pressed');
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('pointerleave', onUp);
    this.cleanups.push(() => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('pointerleave', onUp);
    });
  }

  private bindEmoteControls(btnEmote: HTMLElement, wheel: HTMLElement): void {
    const onToggle = (e: PointerEvent) => {
      if (!this.enabled) return;
      e.preventDefault();
      e.stopPropagation();
      this.setEmoteWheel(!this.emoteWheelOpen);
    };
    btnEmote.addEventListener('pointerdown', onToggle);
    this.cleanups.push(() => btnEmote.removeEventListener('pointerdown', onToggle));

    const options = wheel.querySelectorAll<HTMLElement>('.emote-opt');
    options.forEach((opt) => {
      const onPick = (e: PointerEvent) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        const emote = opt.dataset.emote ?? '⚔️ Group Up!';
        this.callbacks.onPingEmote(emote);
        this.setEmoteWheel(false);
      };
      opt.addEventListener('pointerdown', onPick);
      this.cleanups.push(() => opt.removeEventListener('pointerdown', onPick));
    });
  }

  private setEmoteWheel(open: boolean): void {
    this.emoteWheelOpen = open;
    this.emoteWheelEl.classList.toggle('hidden', !open);
  }

  private bindJoystick(): void {
    const onDown = (e: PointerEvent) => {
      if (!this.enabled || this.joystickPointerId !== null) return;
      e.preventDefault();
      this.joystickPointerId = e.pointerId;
      try {
        this.zoneEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable in synthetic tests
      }

      const rect = this.zoneEl.getBoundingClientRect();
      this.joystickOriginX = e.clientX;
      this.joystickOriginY = e.clientY;

      // Floating base positioned at touch origin, clamped inside zone
      const localX = Math.max(54, Math.min(rect.width - 54, e.clientX - rect.left));
      const localY = Math.max(54, Math.min(rect.height - 54, e.clientY - rect.top));
      this.baseEl.style.left = `${localX}px`;
      this.baseEl.style.top = `${localY}px`;
      this.baseEl.style.bottom = 'auto';
      this.baseEl.classList.add('active');
      this.updateJoystick(e.clientX, e.clientY);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== this.joystickPointerId) return;
      e.preventDefault();
      this.updateJoystick(e.clientX, e.clientY);
    };

    const onEnd = (e: PointerEvent) => {
      if (e.pointerId !== this.joystickPointerId) return;
      this.resetJoystick();
    };

    this.zoneEl.addEventListener('pointerdown', onDown);
    this.zoneEl.addEventListener('pointermove', onMove);
    this.zoneEl.addEventListener('pointerup', onEnd);
    this.zoneEl.addEventListener('pointercancel', onEnd);

    this.cleanups.push(() => {
      this.zoneEl.removeEventListener('pointerdown', onDown);
      this.zoneEl.removeEventListener('pointermove', onMove);
      this.zoneEl.removeEventListener('pointerup', onEnd);
      this.zoneEl.removeEventListener('pointercancel', onEnd);
    });
  }

  private updateJoystick(clientX: number, clientY: number): void {
    const dx = clientX - this.joystickOriginX;
    const dy = clientY - this.joystickOriginY;
    this.joystickVec = computeJoystickVector(dx, dy, this.maxRadius);
    this.knobEl.style.transform = `translate(${this.joystickVec.knobX}px, ${this.joystickVec.knobY}px)`;
  }

  private resetJoystick(): void {
    this.joystickPointerId = null;
    this.joystickVec = { moveX: 0, moveZ: 0, knobX: 0, knobY: 0, active: false };
    this.knobEl.style.transform = 'translate(0px, 0px)';
    this.baseEl.classList.remove('active');
    this.baseEl.style.left = '';
    this.baseEl.style.top = '';
    this.baseEl.style.bottom = '';
  }

  private bindKeyboardAndMouse(): void {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.enabled || isTypingTarget(e.target)) return;
      this.pressedKeys.add(e.code);

      if (e.repeat) return;
      switch (e.code) {
        case 'Space':
          e.preventDefault();
          this.callbacks.onAction('basic');
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          e.preventDefault();
          this.callbacks.onAction('dash');
          break;
        case 'KeyQ':
        case 'Digit1':
          e.preventDefault();
          this.callbacks.onAction('skill1');
          break;
        case 'KeyE':
        case 'Digit2':
          e.preventDefault();
          this.callbacks.onAction('skill2');
          break;
        case 'KeyF':
          e.preventDefault();
          this.callbacks.onInteract('portal');
          break;
        case 'KeyH':
          e.preventDefault();
          this.callbacks.onInteract('fly_home');
          break;
        case 'KeyT':
          e.preventDefault();
          this.callbacks.onPingEmote('⚔️ Group Up!');
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.pressedKeys.delete(e.code);
    };

    const onBlur = () => {
      this.pressedKeys.clear();
      this.resetJoystick();
    };

    const onCanvasDown = (e: PointerEvent) => {
      if (!this.enabled || e.pointerType !== 'mouse' || e.button !== 0) return;
      this.callbacks.onAction('basic');
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    this.canvasContainer.addEventListener('pointerdown', onCanvasDown);

    this.cleanups.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      this.canvasContainer.removeEventListener('pointerdown', onCanvasDown);
    });
  }
}
