import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureServerError,
  initServerSentry,
  isServerSentryEnabled,
  setupExpressSentry,
} from '../sentry.js';

describe('server Sentry (SENTRY_DSN unset)', () => {
  const originalDsn = process.env.SENTRY_DSN;

  beforeEach(() => {
    delete process.env.SENTRY_DSN;
  });

  afterEach(() => {
    if (originalDsn === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = originalDsn;
    vi.restoreAllMocks();
  });

  it('initServerSentry() is a no-op and returns false when SENTRY_DSN is unset', () => {
    expect(initServerSentry()).toBe(false);
    expect(isServerSentryEnabled()).toBe(false);
  });

  it('initServerSentry() is a no-op when SENTRY_DSN is empty or whitespace', () => {
    process.env.SENTRY_DSN = '';
    expect(initServerSentry()).toBe(false);
    process.env.SENTRY_DSN = '   ';
    expect(initServerSentry()).toBe(false);
    expect(isServerSentryEnabled()).toBe(false);
  });

  it('captureServerError() and setupExpressSentry() are safe no-ops without throwing', () => {
    expect(initServerSentry()).toBe(false);
    expect(() =>
      captureServerError(new Error('test'), { roomCode: 'TEST', zoneId: 'sky_haven' }),
    ).not.toThrow();
    expect(() => captureServerError('non-error value')).not.toThrow();

    const use = vi.fn();
    expect(() => setupExpressSentry({ use } as never)).not.toThrow();
    expect(use).not.toHaveBeenCalled();
    expect(isServerSentryEnabled()).toBe(false);
  });

  it('leaves no open timers or handles behind', async () => {
    const before = process.getActiveResourcesInfo().filter((r) => r !== 'TTYWrap').sort();
    initServerSentry();
    captureServerError(new Error('test'), { roomCode: 'TEST', zoneId: 'sky_haven' });
    await new Promise((r) => setImmediate(r));
    const after = process.getActiveResourcesInfo().filter((r) => r !== 'TTYWrap').sort();
    // Nothing new (e.g. Sentry transport timers) should have been started.
    expect(after.length).toBeLessThanOrEqual(before.length + 0);
  });
});
