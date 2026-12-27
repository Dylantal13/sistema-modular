import pino from 'pino';
import type { Request, Response, NextFunction } from 'express';

const isTest = process.env.NODE_ENV === 'test';
const level = process.env.LOG_LEVEL || (isTest ? 'silent' : 'info');

/**
 * Logger estructurado JSON (Pino).
 * Redacta automáticamente cabeceras y campos sensibles (tokens, cookies, claves y certificados).
 */
export const logger = pino({
  level,
  base: {
    service: 'prisma-pos-api',
    env: process.env.NODE_ENV || 'development',
  },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      '*.password',
      '*.pin',
      '*.certContent',
      '*.keyContent',
      '*.apiKey',
      '*.apiSecret',
    ],
    censor: '[REDACTED]',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

/**
 * Middleware HTTP estructurado directo sobre Pino (sin acoplarse a símbolos internos de pino-http).
 * Adjunta requestId, tenantId, userId, método, ruta, statusCode y duración en ms; omite /health.
 */
export function httpLogger(req: Request, res: Response, next: NextFunction): void {
  if (req.url === '/health' || req.url === '/api/health') {
    next();
    return;
  }

  const startMs = Date.now();
  res.on('finish', () => {
    const statusCode = res.statusCode;
    const durationMs = Date.now() - startMs;
    const payload = {
      requestId: (req as any).requestId as string | undefined,
      tenantId: req.user?.tenantId,
      userId: req.user?.userId,
      role: req.user?.role,
      req: {
        method: req.method,
        url: req.originalUrl || req.url,
        remoteAddress: req.ip,
      },
      res: {
        statusCode,
      },
      durationMs,
    };

    if (statusCode >= 500) {
      logger.error(payload, 'HTTP request failed');
    } else if (statusCode >= 400) {
      logger.warn(payload, 'HTTP client error');
    } else {
      logger.info(payload, 'HTTP request completed');
    }
  });

  next();
}
