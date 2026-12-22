import { Router, Request, Response } from 'express';
import { realtimeBus, RealtimePayload } from '../lib/realtime';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();

/**
 * GET /api/realtime/events
 * Stream Server-Sent Events (SSE) aislado por tenantId para sincronización
 * multi-dispositivo en tiempo real (mesas, KDS, multi-caja, POS).
 * Autenticado únicamente vía cookie HttpOnly (sm_session) o header Authorization (sin token en query string).
 */
router.get('/events', authenticate, tenantGuard, (req: Request, res: Response) => {
  const tenantId = req.user?.tenantId;
  if (!tenantId) {
    res.status(400).json({ error: 'Tenant no identificado' });
    return;
  }

  req.setTimeout(0);
  res.setTimeout(0);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Evita buffering en Nginx/Dokploy
  res.flushHeaders?.();

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    if (!res.writableEnded) res.end();
  };

  const send = (event: RealtimePayload) => {
    if (closed || res.writableEnded) return;
    try {
      res.write(`event: ${event.type}\n`);
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    } catch {
      cleanup();
    }
  };

  send({
    type: 'ping',
    tenantId,
    timestamp: new Date().toISOString(),
    meta: { connected: true },
  });

  const unsubscribe = realtimeBus.subscribe(tenantId, send);

  const heartbeat = setInterval(() => {
    if (closed || res.writableEnded) { cleanup(); return; }
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      cleanup();
    }
  }, 25_000);

  req.on('close', cleanup);
  res.on('error', cleanup);
});

export default router;
