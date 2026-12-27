import * as Sentry from '@sentry/node';
import type { Express } from 'express';

let initialized = false;

/**
 * Initialize Sentry for the Skyrift server.
 *
 * Clean no-op when `SENTRY_DSN` is unset or blank, so local dev and Vitest stay
 * completely offline-safe (no transport, no timers, no leaked handles).
 * Idempotent: calling it again after a successful init just returns `true`.
 */
export function initServerSentry(): boolean {
  if (initialized) return true;

  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return false;

  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? 'development',
    tracesSampleRate: 0.2,
  });
  initialized = true;
  return true;
}

export function isServerSentryEnabled(): boolean {
  return initialized;
}

/**
 * Attach Sentry's Express error handler. Must be called after all routes and
 * other middleware are registered. No-op when Sentry is not initialized.
 */
export function setupExpressSentry(app: Express): void {
  if (!initialized) return;
  Sentry.setupExpressErrorHandler(app);
}

/**
 * Report an unexpected server error to Sentry with optional context
 * (e.g. `{ roomCode, zoneId, source }`). No-op when Sentry is not initialized.
 * Never throws.
 */
export function captureServerError(err: unknown, context?: Record<string, unknown>): void {
  if (!initialized) return;
  try {
    Sentry.withScope((scope) => {
      if (context) {
        scope.setContext('skyrift', context);
        scope.setExtras(context);
        if (typeof context.roomCode === 'string') scope.setTag('roomCode', context.roomCode);
        if (typeof context.zoneId === 'string') scope.setTag('zoneId', context.zoneId);
        if (typeof context.source === 'string') scope.setTag('source', context.source);
      }
      Sentry.captureException(err);
    });
  } catch {
    // Error reporting must never take down the game server.
  }
}
