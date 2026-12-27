export type MusicTrack = 'sky_haven' | 'sunbloom';
export type SfxId =
  | 'sword'
  | 'bow'
  | 'magic'
  | 'hit'
  | 'dash'
  | 'pickup'
  | 'boss_slam'
  | 'boss_beam'
  | 'fanfare'
  | 'ui_click';

export const MUSIC_URLS: Record<MusicTrack, string> = {
  sky_haven: '/audio/music/sky-haven.mp3',
  sunbloom: '/audio/music/sunbloom.mp3',
};

export const SFX_URLS: Record<SfxId, string> = {
  sword: '/audio/sfx/sword.wav',
  bow: '/audio/sfx/bow.wav',
  magic: '/audio/sfx/magic.wav',
  hit: '/audio/sfx/hit.wav',
  dash: '/audio/sfx/dash.wav',
  pickup: '/audio/sfx/pickup.wav',
  boss_slam: '/audio/sfx/boss_slam.wav',
  boss_beam: '/audio/sfx/boss_beam.wav',
  fanfare: '/audio/sfx/fanfare.wav',
  ui_click: '/audio/sfx/ui_click.wav',
};

const MUTE_KEY = 'skyrift.audioMuted.v1';

export interface AudioLike {
  loop: boolean;
  volume: number;
  src: string;
  paused: boolean;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener?(type: string, listener: () => void): void;
}

export type AudioFactory = (src: string) => AudioLike | null;

function defaultFactory(src: string): AudioLike | null {
  try {
    if (typeof Audio === 'undefined') return null;
    return new Audio(src);
  } catch {
    return null;
  }
}

function readMuted(): boolean {
  try {
    return globalThis.localStorage?.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuted(muted: boolean): void {
  try {
    globalThis.localStorage?.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage failures.
  }
}

export class AudioManager {
  private muted: boolean;
  private unlocked = false;
  private desired: MusicTrack | null = null;
  private current: MusicTrack | null = null;
  private music: AudioLike | null = null;
  private fadeTimer: ReturnType<typeof setInterval> | null = null;
  private readonly missing = new Set<string>();
  private readonly factory: AudioFactory;
  private gestureBound = false;

  constructor(factory: AudioFactory = defaultFactory) {
    this.factory = factory;
    this.muted = readMuted();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): boolean {
    this.muted = muted;
    writeMuted(muted);
    if (this.music) this.music.volume = muted ? 0 : 0.42;
    if (!muted && this.unlocked && this.desired) this.playMusic(this.desired);
    return this.muted;
  }

  toggleMute(): boolean {
    return this.setMuted(!this.muted);
  }

  /** Call from the first pointer/key gesture so autoplay policies allow music. */
  unlock(): void {
    this.unlocked = true;
    if (this.desired) this.playMusic(this.desired);
  }

  bindUnlockGesture(target: Pick<Window, 'addEventListener'> | null = typeof window === 'undefined' ? null : window): void {
    if (this.gestureBound || !target) return;
    this.gestureBound = true;
    const unlock = () => this.unlock();
    target.addEventListener('pointerdown', unlock, { once: true } as AddEventListenerOptions);
    target.addEventListener('keydown', unlock, { once: true } as AddEventListenerOptions);
  }

  setZoneMusic(zoneId: string): void {
    const track: MusicTrack = zoneId === 'sky_haven' ? 'sky_haven' : 'sunbloom';
    this.desired = track;
    if (this.unlocked) this.playMusic(track);
  }

  playSfx(id: SfxId): void {
    if (this.muted || !this.unlocked) return;
    const url = SFX_URLS[id];
    if (this.missing.has(url)) return;
    const audio = this.safeCreate(url);
    if (!audio) return;
    audio.volume = 0.7;
    audio.loop = false;
    this.safePlay(audio, url);
  }

  dispose(): void {
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    this.fadeTimer = null;
    try {
      this.music?.pause();
    } catch {
      // Ignore
    }
    this.music = null;
  }

  private playMusic(track: MusicTrack): void {
    if (this.current === track && this.music) {
      if (!this.muted) this.music.volume = 0.42;
      return;
    }
    const url = MUSIC_URLS[track];
    if (this.missing.has(url)) {
      this.current = track;
      return;
    }
    const next = this.safeCreate(url);
    if (!next) {
      this.missing.add(url);
      this.current = track;
      return;
    }
    next.loop = true;
    next.volume = this.muted ? 0 : 0;
    const previous = this.music;
    this.music = next;
    this.current = track;
    this.safePlay(next, url);
    this.crossfade(previous, next);
  }

  private crossfade(previous: AudioLike | null, next: AudioLike): void {
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    const steps = 8;
    let step = 0;
    this.fadeTimer = setInterval(() => {
      step += 1;
      const t = step / steps;
      try {
        if (!this.muted) next.volume = 0.42 * t;
        if (previous) previous.volume = Math.max(0, 0.42 * (1 - t));
      } catch {
        // Ignore
      }
      if (step >= steps) {
        if (this.fadeTimer) clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        try {
          previous?.pause();
        } catch {
          // Ignore
        }
      }
    }, 60);
  }

  private safeCreate(url: string): AudioLike | null {
    try {
      const audio = this.factory(url);
      if (!audio) return null;
      audio.addEventListener?.('error', () => {
        this.missing.add(url);
      });
      return audio;
    } catch {
      this.missing.add(url);
      return null;
    }
  }

  private safePlay(audio: AudioLike, url: string): void {
    try {
      const result = audio.play();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => {
          // Autoplay rejection or missing file: stay silent.
        });
      }
    } catch {
      this.missing.add(url);
    }
  }
}

export function attackSfxForClass(classId: string): SfxId {
  if (classId === 'gale_tamer') return 'bow';
  if (classId === 'tide_weaver') return 'magic';
  return 'sword';
}
