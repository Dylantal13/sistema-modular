import * as Sentry from '@sentry/node';
import { logger } from './logger';

let initialized = false;

/**
 * Inicializa error tracking en la API (compatible con Sentry Cloud y GlitchTip self-hosted).
 * Es 100% opt-in: si SENTRY_DSN no está definido (o en NODE_ENV=test), queda desactivado sin overhead.
 */
export function initApiSentry(): boolean {
  if (initialized) return true;
  const dsn = (process.env.SENTRY_DSN || '').trim();
  if (!dsn || process.env.NODE_ENV === 'test') {
    return false;
  }

  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'production',
    release: process.env.SENTRY_RELEASE || undefined,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
  });

  initialized = true;
  logger.info({ environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV }, 'Sentry/GlitchTip API habilitado');
  return true;
}

export function captureApiException(
  err: unknown,
  context?: {
    requestId?: string;
    tenantId?: string;
    userId?: string;
    route?: string;
    method?: string;
    extra?: Record<string, unknown>;
  },
): void {
  if (!initialized) return;
  Sentry.withScope((scope) => {
    if (context?.requestId) scope.setTag('requestId', context.requestId);
    if (context?.tenantId) scope.setTag('tenantId', context.tenantId);
    if (context?.route) scope.setTag('route', context.route);
    if (context?.method) scope.setTag('method', context.method);
    if (context?.userId) scope.setUser({ id: context.userId });
    if (context?.extra) scope.setExtras(context.extra);
    Sentry.captureException(err);
  });
}

export async function flushApiSentry(timeoutMs = 2000): Promise<void> {
  if (!initialized) return;
  try {
    await Sentry.flush(timeoutMs);
  } catch {
    // No bloquear el apagado si el servidor de Sentry no responde
  }
}
