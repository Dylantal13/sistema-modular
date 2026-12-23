import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { getTenantOperationalAlerts } from '../services/health-alerts.service';

const router = Router();
router.use(authenticate, tenantGuard);

export const NOTIFICATION_EVENTS = [
  'low_stock',
  'recipe_stock_low',
  'new_online_order',
  'expiring_batches',
  'payment_due',
  'cash_unclosed',
  'cash_diff',
  'cash_drawer_open',
  'daily_summary',
] as const;

// GET /api/notifications/health-alerts — Alertas operativas proactivas (WhatsApp, ARCA, Proveedores)
router.get('/health-alerts', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const alerts = await getTenantOperationalAlerts(tenantId);
    res.json(alerts);
  } catch (err) {
    console.error('[HealthAlerts GET]', err);
    res.status(500).json({ error: 'Error al consultar alertas operativas' });
  }
});

// GET /api/notifications/rules
router.get('/rules', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const rules = await prisma.notificationRule.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
    res.json(rules);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/notifications/rules
const ruleSchema = z.object({
  event: z.enum(NOTIFICATION_EVENTS),
  channel: z.enum(['email', 'whatsapp']).default('email'),
  recipientEmail: z.string().trim().email('Email destino inválido').optional().nullable().or(z.literal('')),
  recipientPhone: z.string().trim().max(40).optional().nullable().or(z.literal('')),
});

router.post('/rules', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = ruleSchema.parse(req.body);
    if (data.channel === 'email' && !data.recipientEmail) {
      res.status(400).json({ error: 'Ingresá un email destino para las alertas por Email' });
      return;
    }
    if (data.channel === 'whatsapp' && (!data.recipientPhone || data.recipientPhone.replace(/\D/g, '').length < 8)) {
      res.status(400).json({ error: 'Ingresá un número de WhatsApp válido (mínimo 8 dígitos)' });
      return;
    }
    const rule = await prisma.notificationRule.create({
      data: {
        tenantId,
        event: data.event,
        channel: data.channel,
        recipientEmail: data.channel === 'email' ? (data.recipientEmail || null) : null,
        recipientPhone: data.channel === 'whatsapp' ? (data.recipientPhone || null) : null,
      },
    });
    res.status(201).json(rule);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// PATCH /api/notifications/rules/:id — activar o pausar regla
router.patch('/rules/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
    const existing = await prisma.notificationRule.findFirst({
      where: { id: req.params.id, tenantId },
    });
    if (!existing) {
      res.status(404).json({ error: 'Regla no encontrada' });
      return;
    }
    const updated = await prisma.notificationRule.update({
      where: { id: existing.id },
      data: { isActive },
    });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// DELETE /api/notifications/rules/:id
router.delete('/rules/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.notificationRule.deleteMany({ where: { id: req.params.id, tenantId } });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/notifications/logs
router.get('/logs', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const logs = await prisma.notificationLog.findMany({
      where: { tenantId },
      take: 60,
      orderBy: { sentAt: 'desc' },
    });
    res.json(logs);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/notifications/send — disparar notificación manual o de prueba
router.post('/send', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { event, ruleId } = z.object({
      event: z.string(),
      message: z.string().optional(),
      ruleId: z.string().optional(),
    }).parse(req.body);

    const rules = ruleId
      ? await prisma.notificationRule.findMany({ where: { id: ruleId, tenantId } })
      : await prisma.notificationRule.findMany({ where: { tenantId, event, isActive: true } });

    let sent = 0;
    for (const rule of rules) {
      await prisma.notificationLog.create({
        data: { tenantId, ruleId: rule.id, event: rule.event, channel: rule.channel, status: 'sent' },
      });
      sent++;
    }

    res.json({ sent, rules: rules.length });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/notifications/alerts — alertas activas en vivo
router.get('/alerts', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const inSevenDays = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const [lowStock, lowStockCount, expiringSoon, pendingOrdersCount, openRegisters] = await Promise.all([
      prisma.product.findMany({
        where: {
          tenantId,
          isActive: true,
          deletedAt: null,
          stock: { lte: prisma.product.fields.minStock },
          minStock: { gt: 0 },
        },
        select: { id: true, name: true, stock: true, minStock: true, isInternalSupply: true },
        orderBy: { stock: 'asc' },
        take: 15,
      }),
      prisma.product.count({
        where: {
          tenantId,
          isActive: true,
          deletedAt: null,
          stock: { lte: prisma.product.fields.minStock },
          minStock: { gt: 0 },
        },
      }),
      prisma.expiryAlert.findMany({
        where: { tenantId, status: 'active', expiryDate: { lte: inSevenDays } },
        include: { product: { select: { name: true } } },
        orderBy: { expiryDate: 'asc' },
        take: 10,
      }),
      prisma.menuOrder.count({
        where: { tenantId, status: 'PENDING' },
      }),
      prisma.cashRegister.findMany({
        where: { tenantId, status: 'OPEN' },
        select: { id: true, terminalName: true, openedAt: true },
        orderBy: { openedAt: 'asc' },
        take: 10,
      }),
    ]);

    res.json({
      lowStock: { count: lowStockCount, items: lowStock },
      expiringSoon: {
        count: expiringSoon.length,
        items: expiringSoon.map((e) => ({
          id: e.id,
          productName: e.product?.name ?? 'Producto',
          expiryDate: e.expiryDate,
        })),
      },
      pendingOrders: { count: pendingOrdersCount },
      openRegisters: {
        count: openRegisters.length,
        items: openRegisters.map((r) => ({
          id: r.id,
          terminalName: r.terminalName || 'Caja Principal',
          openedAt: r.openedAt,
          hoursOpen: Math.max(0, Math.round((Date.now() - new Date(r.openedAt).getTime()) / 3600000)),
        })),
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
