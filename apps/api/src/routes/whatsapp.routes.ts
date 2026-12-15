import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { prisma } from '../lib/prisma';
import {
  getOrCreateConnection,
  sendWhatsAppMessage,
  sendWhatsAppPdf,
  getWhatsAppStatus,
  disconnectWhatsApp,
  ensureReconnectedIfSaved,
} from '../services/whatsapp.service';

const router = Router();

const sendMessageSchema = z.object({
  to: z.string().min(8).max(20),
  message: z.string().min(1).max(4096),
});

router.use(authenticate, tenantGuard);

router.get('/status', async (req: Request, res: Response) => {
  const tenantId = req.user!.tenantId!;
  ensureReconnectedIfSaved(tenantId);
  const status = getWhatsAppStatus(tenantId);

  if (status.status === 'connected') {
    await prisma.whatsappSession.upsert({
      where: { tenantId },
      update: { status: 'connected', phoneNumber: status.phoneNumber || undefined, lastActiveAt: new Date() },
      create: { tenantId, status: 'connected', phoneNumber: status.phoneNumber || undefined, lastActiveAt: new Date() },
    }).catch(() => {});
  }

  const dbSession = await prisma.whatsappSession.findUnique({
    where: { tenantId },
  });

  res.json({
    wsStatus: status.status,
    qr: status.qr,
    phoneNumber: status.phoneNumber || dbSession?.phoneNumber || null,
    dbStatus: dbSession?.status || 'disconnected',
    lastActiveAt: dbSession?.lastActiveAt || null,
    error: status.lastError,
  });
});

router.post('/scan', async (req: Request, res: Response) => {
  const tenantId = req.user!.tenantId!;

  try {
    const { qr, status, phoneNumber, error } = await getOrCreateConnection(tenantId);

    await prisma.whatsappSession.upsert({
      where: { tenantId },
      update: {
        status: status === 'qr_pending' ? 'qr_pending' : status === 'connected' ? 'connected' : 'connecting',
        phoneNumber: phoneNumber || undefined,
        lastQrAt: qr ? new Date() : undefined,
        lastActiveAt: new Date(),
      },
      create: {
        tenantId,
        status: status === 'qr_pending' ? 'qr_pending' : status === 'connected' ? 'connected' : 'connecting',
        phoneNumber: phoneNumber || undefined,
        lastQrAt: qr ? new Date() : undefined,
        lastActiveAt: new Date(),
      },
    });

    res.json({ qr, status, phoneNumber, error });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error al iniciar WhatsApp';
    res.status(500).json({ error: msg });
  }
});

router.post('/send-message', async (req: Request, res: Response) => {
  const parsed = sendMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() });
    return;
  }

  const tenantId = req.user!.tenantId!;
  const { to, message } = parsed.data;

  const result = await sendWhatsAppMessage(tenantId, to, message);

  await prisma.notificationLog.create({
    data: {
      tenantId,
      event: 'whatsapp_manual',
      channel: 'whatsapp',
      status: result.success ? 'sent' : 'failed',
      error: result.error || null,
    },
  });

  if (!result.success) {
    res.status(400).json({ error: result.error });
    return;
  }

  res.json({ success: true });
});

router.post('/send-pdf', async (req: Request, res: Response) => {
  const schema = z.object({
    to: z.string().min(8).max(20),
    pdfBase64: z.string().min(1),
    filename: z.string().min(1).max(200),
    caption: z.string().max(1000).optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() });
    return;
  }

  const tenantId = req.user!.tenantId!;
  const { to, pdfBase64, filename, caption } = parsed.data;

  const pdfBuffer = Buffer.from(pdfBase64, 'base64');
  const result = await sendWhatsAppPdf(tenantId, to, pdfBuffer, filename, caption);

  if (!result.success) {
    res.status(400).json({ error: result.error });
    return;
  }

  res.json({ success: true });
});

router.post('/disconnect', async (req: Request, res: Response) => {
  const tenantId = req.user!.tenantId!;

  await disconnectWhatsApp(tenantId);

  await prisma.whatsappSession.upsert({
    where: { tenantId },
    update: { status: 'disconnected', phoneNumber: null },
    create: { tenantId, status: 'disconnected' },
  });

  res.json({ success: true, message: 'WhatsApp desconectado exitosamente' });
});

export default router;
