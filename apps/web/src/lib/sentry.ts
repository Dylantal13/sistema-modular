'use client';

import * as Sentry from '@sentry/browser';

let initialized = false;

/**
 * Inicializa error tracking en el navegador (compatible con Sentry Cloud y GlitchTip self-hosted).
 * Es 100% opt-in: si NEXT_PUBLIC_SENTRY_DSN no está definido, queda inactivo con 0 overhead.
 */
export function initWebSentry(): boolean {
  if (initialized || typeof window === 'undefined') return initialized;
  const dsn = (process.env.NEXT_PUBLIC_SENTRY_DSN || '').trim();
  if (!dsn) return false;

  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'production',
    tracesSampleRate: 0.1,
    ignoreErrors: [
      'ResizeObserver loop limit exceeded',
      'ResizeObserver loop completed with undelivered notifications',
      'Network Error',
      'ChunkLoadError',
    ],
  });

  initialized = true;
  return true;
}

export function captureWebException(err: unknown, extra?: Record<string, unknown>): void {
  if (!initialized) return;
  Sentry.withScope((scope) => {
    if (extra) scope.setExtras(extra);
    Sentry.captureException(err);
  });
}

export function setWebSentryContext(ctx: { userId?: string; tenantId?: string; tenantSlug?: string } | null): void {
  if (!initialized) return;
  if (!ctx) {
    Sentry.setUser(null);
    return;
  }
  Sentry.setUser({ id: ctx.userId });
  if (ctx.tenantId) Sentry.setTag('tenantId', ctx.tenantId);
  if (ctx.tenantSlug) Sentry.setTag('tenantSlug', ctx.tenantSlug);
}
