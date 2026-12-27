import pino from 'pino';
import pinoHttp from 'pino-http';
import type { IncomingMessage, ServerResponse } from 'http';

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
 * Middleware HTTP estructurado: adjunta requestId, tenantId y userId en cada respuesta,
 * y omite logs ruidosos de healthchecks frecuentes.
 */
export const httpLogger = pinoHttp({
  logger: logger as any,
  genReqId: (req: IncomingMessage) => (req as any).requestId || 'unknown',
  autoLogging: {
    ignore: (req: IncomingMessage) => req.url === '/health' || req.url === '/api/health',
  },
  customLogLevel: (_req: IncomingMessage, res: ServerResponse, err?: Error): pino.LevelWithSilent => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  customProps: (req: IncomingMessage) => {
    const user = (req as any).user as { tenantId?: string; userId?: string; role?: string } | undefined;
    return {
      requestId: (req as any).requestId,
      tenantId: user?.tenantId,
      userId: user?.userId,
      role: user?.role,
    };
  },
  serializers: {
    req: (req: any) => ({
      method: req.method,
      url: req.url,
      remoteAddress: req.remoteAddress,
    }),
    res: (res: any) => ({
      statusCode: res.statusCode,
    }),
  },
});
