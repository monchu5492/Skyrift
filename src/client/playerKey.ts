const STORAGE_KEY = 'skyrift.playerKey.v1';
const KEY_RE = /^k_[A-Za-z0-9]{16,32}$/;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

let memoryFallback: string | null = null;

function randomBody(length = 24): string {
  const bytes = new Uint8Array(length);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export function generatePlayerKey(): string {
  return `k_${randomBody(24)}`;
}

export function isValidPlayerKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_RE.test(value);
}

function defaultStore(): KeyValueStore | null {
  try {
    const store = globalThis.localStorage;
    if (!store) return null;
    return store;
  } catch {
    return null;
  }
}

/**
 * Load or create the persistent Milestone 2 player key (`k_` + 16–32 alphanumerics).
 * Falls back to an in-memory key when localStorage is unavailable.
 */
export function getOrCreatePlayerKey(store?: KeyValueStore | null): string {
  const resolved = store === undefined ? defaultStore() : store;
  if (resolved) {
    try {
      const existing = resolved.getItem(STORAGE_KEY);
      if (isValidPlayerKey(existing)) return existing;
      const created = generatePlayerKey();
      resolved.setItem(STORAGE_KEY, created);
      return created;
    } catch {
      // Private mode / blocked storage.
    }
  }
  if (!isValidPlayerKey(memoryFallback)) memoryFallback = generatePlayerKey();
  return memoryFallback!;
}

export function resetPlayerKeyMemoryForTests(): void {
  memoryFallback = null;
}

export const PLAYER_KEY_STORAGE = STORAGE_KEY;
