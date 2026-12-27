import * as Sentry from '@sentry/browser';

let sentryInitialized = false;

/**
 * Initialize client-side Sentry error tracking ONLY when a non-empty DSN is provided.
 * Clean offline-safe no-op when VITE_SENTRY_DSN is unset or blank.
 */
export function initClientSentry(dsn?: string, mode?: string): boolean {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const resolvedDsn = (dsn !== undefined ? dsn : env?.VITE_SENTRY_DSN ?? '').trim();
  if (!resolvedDsn) {
    return false;
  }

  const resolvedMode = (mode ?? env?.MODE ?? 'development').trim() || 'development';
  Sentry.init({
    dsn: resolvedDsn,
    environment: resolvedMode,
    tracesSampleRate: 0.2,
    replaysOnErrorSampleRate: 1.0,
    replaysSessionSampleRate: 0.05,
  });
  sentryInitialized = true;
  return true;
}

export function isClientSentryInitialized(): boolean {
  return sentryInitialized;
}

/**
 * Safely forwards unexpected client errors (WebSocket, WebGL, etc.) to Sentry
 * when initialized. Never throws if Sentry is disabled or uninitialized.
 */
export function captureClientError(err: unknown, context?: Record<string, unknown>): void {
  if (!sentryInitialized) return;
  try {
    Sentry.captureException(err, context ? { extra: context } : undefined);
  } catch {
    // Never let telemetry crash the game loop.
  }
}

/** Test-only helper to reset module state between unit tests. */
export function resetClientSentryForTests(): void {
  sentryInitialized = false;
}
