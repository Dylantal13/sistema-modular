import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();
router.use(authenticate);

// GET /api/notifications/rules
router.get('/rules', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const rules = await prisma.notificationRule.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
    res.json(rules);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/notifications/rules
const ruleSchema = z.object({
  event: z.enum(['low_stock', 'payment_due', 'daily_summary', 'cash_unclosed']),
  channel: z.enum(['email', 'whatsapp']).default('email'),
  recipientEmail: z.string().email().optional().nullable(),
  recipientPhone: z.string().optional().nullable(),
});

router.post('/rules', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = ruleSchema.parse(req.body);
    const rule = await prisma.notificationRule.create({
      data: { tenantId, ...data, recipientEmail: data.recipientEmail || null, recipientPhone: data.recipientPhone || null } as any,
    });
    res.status(201).json(rule);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// DELETE /api/notifications/rules/:id
router.delete('/rules/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.notificationRule.deleteMany({ where: { id: req.params.id, tenantId } });
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// GET /api/notifications/logs
router.get('/logs', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const logs = await prisma.notificationLog.findMany({
      where: { tenantId },
      take: 50,
      orderBy: { sentAt: 'desc' },
    });
    res.json(logs);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/notifications/send — disparar notificación manual
router.post('/send', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { event, message } = z.object({ event: z.string(), message: z.string() }).parse(req.body);

    const rules = await prisma.notificationRule.findMany({ where: { tenantId, event, isActive: true } });
    let sent = 0;
    for (const rule of rules) {
      // En producción enviaría email/WhatsApp. Por ahora logueamos.
      await prisma.notificationLog.create({
        data: { tenantId, ruleId: rule.id, event, channel: rule.channel, status: 'sent' } as any,
      });
      sent++;
    }

    res.json({ sent, rules: rules.length });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/notifications/alerts — alertas activas (stock bajo, pagos vencidos)
router.get('/alerts', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const [lowStock, lowStockCount] = await Promise.all([
      prisma.product.findMany({ where: { tenantId, isActive: true, stock: { lte: prisma.product.fields.minStock }, minStock: { gt: 0 } }, take: 10 }),
      prisma.product.count({ where: { tenantId, isActive: true, stock: { lte: prisma.product.fields.minStock }, minStock: { gt: 0 } } }),
    ]);

    res.json({
      lowStock: { count: lowStockCount, items: lowStock },
    });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

export default router;
