import { beforeEach, describe, expect, it, vi } from 'vitest';

const initMock = vi.fn();
const captureExceptionMock = vi.fn();

vi.mock('@sentry/browser', () => ({
  init: (...args: unknown[]) => initMock(...args),
  captureException: (...args: unknown[]) => captureExceptionMock(...args),
}));

import {
  captureClientError,
  initClientSentry,
  isClientSentryInitialized,
  resetClientSentryForTests,
} from '../sentry.js';

describe('client sentry safe-init guard', () => {
  beforeEach(() => {
    initMock.mockReset();
    captureExceptionMock.mockReset();
    resetClientSentryForTests();
  });

  it('is a clean no-op when DSN is empty, whitespace, or undefined', () => {
    expect(initClientSentry('')).toBe(false);
    expect(initClientSentry('   ')).toBe(false);
    expect(initClientSentry(undefined)).toBe(false);
    expect(initMock).not.toHaveBeenCalled();
    expect(isClientSentryInitialized()).toBe(false);
  });

  it('never throws from captureClientError when uninitialized', () => {
    expect(() => captureClientError(new Error('offline error'), { phase: 'test' })).not.toThrow();
    expect(captureExceptionMock).not.toHaveBeenCalled();
  });

  it('initializes Sentry and forwards errors when a valid DSN is provided', () => {
    const ok = initClientSentry('https://public@sentry.example.com/123', 'production');
    expect(ok).toBe(true);
    expect(isClientSentryInitialized()).toBe(true);
    expect(initMock).toHaveBeenCalledWith({
      dsn: 'https://public@sentry.example.com/123',
      environment: 'production',
      tracesSampleRate: 0.2,
      replaysOnErrorSampleRate: 1.0,
      replaysSessionSampleRate: 0.05,
    });

    const err = new Error('ws boom');
    captureClientError(err, { phase: 'ws_error' });
    expect(captureExceptionMock).toHaveBeenCalledWith(err, { extra: { phase: 'ws_error' } });
  });
});
