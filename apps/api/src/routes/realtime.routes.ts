import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { realtimeBus, RealtimePayload } from '../lib/realtime';
import { extractCookieValue, type JwtPayload } from '../middleware/auth';

const router = Router();

/**
 * GET /api/realtime/events?token=<JWT>
 * Stream Server-Sent Events (SSE) aislado por tenantId para sincronización
 * multi-dispositivo en tiempo real (mesas, KDS, multi-caja, POS).
 */
router.get('/events', (req: Request, res: Response) => {
  const cookieToken = extractCookieValue(req.headers.cookie, 'sm_session') ?? '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  const headerToken = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.split(' ')[1]
    : '';
  const token = cookieToken || headerToken || queryToken;

  if (!token) {
    res.status(401).json({ error: 'Token requerido para conexión en tiempo real' });
    return;
  }

  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, process.env.API_SECRET_KEY as string) as JwtPayload;
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado' });
    return;
  }

  const tenantId = payload.tenantId;
  if (!tenantId) {
    res.status(400).json({ error: 'Tenant no identificado' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Evita buffering en Nginx/Dokploy
  res.flushHeaders?.();

  const send = (event: RealtimePayload) => {
    res.write(`event: ${event.type}\n`);
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  send({
    type: 'ping',
    tenantId,
    timestamp: new Date().toISOString(),
    meta: { connected: true },
  });

  const unsubscribe = realtimeBus.subscribe(tenantId, send);

  const heartbeat = setInterval(() => {
    res.write(`: heartbeat ${Date.now()}\n\n`);
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  });
});

export default router;
