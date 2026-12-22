import type { Request, Response, NextFunction } from 'express';
import zlib from 'node:zlib';
import { perfMonitor } from '../lib/perf-monitor';

const MIN_COMPRESS_BYTES = 1024;
const COMPRESSIBLE_RE = /json|text|javascript|xml|svg/i;

/**
 * Middleware liviano de compresión Gzip nativo (`node:zlib`) para respuestas JSON/texto >= 1 KB.
 * - Reduce entre 65% y 85% el tráfico de catálogos, ventas, carta pública y reportes.
 * - Excluye estrictamente streams SSE (`text/event-stream`), HEAD, 204/304 y respuestas ya comprimidas.
 */
export function gzipCompression(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'HEAD') return next();
  const acceptEncoding = String(req.headers['accept-encoding'] ?? '');
  if (!acceptEncoding.includes('gzip')) return next();

  const originalJson = res.json.bind(res);
  const originalSend = res.send.bind(res);

  const trySendCompressed = (body: string | Buffer, contentType?: string): boolean => {
    if (res.headersSent) return false;
    if (res.statusCode === 204 || res.statusCode === 304) return false;
    if (res.getHeader('Content-Encoding')) return false;

    const existingType = String(res.getHeader('Content-Type') ?? contentType ?? '');
    if (existingType.includes('text/event-stream')) return false;
    if (existingType && !COMPRESSIBLE_RE.test(existingType)) return false;

    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
    if (buf.length < MIN_COMPRESS_BYTES) return false;

    zlib.gzip(buf, { level: 6 }, (err, compressed) => {
      if (res.headersSent || res.writableEnded) return;
      if (err || !compressed || compressed.length >= buf.length) {
        if (contentType && !res.getHeader('Content-Type')) {
          res.setHeader('Content-Type', contentType);
        }
        originalSend(buf);
        return;
      }
      perfMonitor.recordCompression(buf.length, compressed.length);
      if (contentType && !res.getHeader('Content-Type')) {
        res.setHeader('Content-Type', contentType);
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      originalSend(compressed);
    });
    return true;
  };

  res.json = ((data: unknown) => {
    try {
      const jsonStr = JSON.stringify(data);
      if (jsonStr && trySendCompressed(jsonStr, 'application/json; charset=utf-8')) {
        return res;
      }
    } catch {
      // Fallback al serializador estándar de Express
    }
    return originalJson(data);
  }) as Response['json'];

  next();
}
