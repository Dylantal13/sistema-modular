import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const createSchema = z.object({
  clientId: z.string().min(1, 'Seleccioná un cliente'),
  name: z.string().trim().min(2, 'Ingresá el nombre del abono o servicio').max(120),
  amount: z.coerce.number().positive('El monto debe ser mayor a 0'),
  billingDay: z.coerce.number().int().min(1).max(31).default(1),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']).default('MONTHLY'),
  nextDueDate: z.string().min(8, 'Seleccioná la próxima fecha de vencimiento'),
  alertDaysBefore: z.coerce.number().int().min(0).max(30).default(5),
  notes: z.string().trim().max(400).optional().nullable(),
});

const updateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  amount: z.coerce.number().positive().optional(),
  billingDay: z.coerce.number().int().min(1).max(31).optional(),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']).optional(),
  status: z.enum(['ACTIVE', 'PAUSED', 'CANCELLED']).optional(),
  nextDueDate: z.string().optional(),
  alertDaysBefore: z.coerce.number().int().min(0).max(30).optional(),
  notes: z.string().trim().max(400).nullable().optional(),
});

const paySchema = z.object({
  amount: z.coerce.number().positive().optional(),
  paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']).default('TRANSFER'),
  periodLabel: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

function parseDateInput(s: string): Date {
  return new Date(s.length === 10 ? `${s}T12:00:00.000Z` : s);
}

function advanceDueDate(current: Date, frequency: string, billingDay: number): Date {
  const next = new Date(current);
  const months = frequency === 'ANNUAL' ? 12 : frequency === 'QUARTERLY' ? 3 : 1;
  next.setMonth(next.getMonth() + months);
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(billingDay, lastDay));
  return next;
}

function computeDueStatus(sub: { status: string; nextDueDate: Date; alertDaysBefore: number }) {
  if (sub.status !== 'ACTIVE') return { dueStatus: sub.status, daysUntilDue: null };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(sub.nextDueDate);
  due.setHours(0, 0, 0, 0);
  const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { dueStatus: 'OVERDUE', daysUntilDue: diffDays };
  if (diffDays <= sub.alertDaysBefore) return { dueStatus: 'DUE_SOON', daysUntilDue: diffDays };
  return { dueStatus: 'UP_TO_DATE', daysUntilDue: diffDays };
}

// GET /api/abonos — Listado completo + métricas + estado de vencimiento
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const filter = String(req.query.filter ?? 'ALL');

    const subs = await prisma.clientSubscription.findMany({
      where: { tenantId },
      orderBy: [{ status: 'asc' }, { nextDueDate: 'asc' }],
      include: {
        client: { select: { id: true, name: true, phone: true, email: true } },
        payments: { orderBy: { paidAt: 'desc' }, take: 12 },
      },
    });

    const enriched = subs.map((s) => {
      const { dueStatus, daysUntilDue } = computeDueStatus(s);
      return {
        ...s,
        amount: Number(s.amount),
        dueStatus,
        daysUntilDue,
        payments: s.payments.map((p) => ({ ...p, amount: Number(p.amount) })),
      };
    });

    const summary = {
      totalActive: enriched.filter((s) => s.status === 'ACTIVE').length,
      overdueCount: enriched.filter((s) => s.dueStatus === 'OVERDUE').length,
      dueSoonCount: enriched.filter((s) => s.dueStatus === 'DUE_SOON').length,
      monthlyRecurring: enriched
        .filter((s) => s.status === 'ACTIVE')
        .reduce((acc, s) => {
          const monthly = s.frequency === 'ANNUAL' ? s.amount / 12 : s.frequency === 'QUARTERLY' ? s.amount / 3 : s.amount;
          return acc + monthly;
        }, 0),
    };

    const filtered = enriched.filter((s) => {
      if (filter === 'OVERDUE' && s.dueStatus !== 'OVERDUE') return false;
      if (filter === 'DUE_SOON' && s.dueStatus !== 'DUE_SOON') return false;
      if (filter === 'UP_TO_DATE' && s.dueStatus !== 'UP_TO_DATE') return false;
      if (filter === 'PAUSED' && s.status !== 'PAUSED' && s.status !== 'CANCELLED') return false;
      if (search) {
        const hay = `${s.name} ${s.client.name} ${s.client.phone ?? ''} ${s.client.email ?? ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ subscriptions: filtered, summary });
  } catch (err) {
    console.error('[Abonos GET]', err);
    res.status(500).json({ error: 'Error al cargar abonos' });
  }
});

// POST /api/abonos — Crear abono/cuota mensual para un cliente
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const d = parsed.data;
    const client = await prisma.client.findFirst({ where: { id: d.clientId, tenantId } });
    if (!client) {
      res.status(404).json({ error: 'Cliente no encontrado' });
      return;
    }

    const created = await prisma.clientSubscription.create({
      data: {
        tenantId,
        clientId: d.clientId,
        name: d.name,
        amount: d.amount,
        billingDay: d.billingDay,
        frequency: d.frequency,
        nextDueDate: parseDateInput(d.nextDueDate),
        alertDaysBefore: d.alertDaysBefore,
        notes: d.notes || null,
      },
      include: { client: { select: { id: true, name: true, phone: true, email: true } } },
    });

    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'ClientSubscription', entityId: created.id, newValues: { name: d.name, amount: d.amount, clientId: d.clientId } },
    });

    res.status(201).json({ ...created, amount: Number(created.amount) });
  } catch (err) {
    console.error('[Abonos POST]', err);
    res.status(500).json({ error: 'Error al crear el abono' });
  }
});

// PATCH /api/abonos/:id — Editar abono o cambiar estado/vencimiento
router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.clientSubscription.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Abono no encontrado' }); return; }

    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const d = parsed.data;
    const updated = await prisma.clientSubscription.update({
      where: { id: existing.id },
      data: {
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.amount !== undefined ? { amount: d.amount } : {}),
        ...(d.billingDay !== undefined ? { billingDay: d.billingDay } : {}),
        ...(d.frequency !== undefined ? { frequency: d.frequency } : {}),
        ...(d.status !== undefined ? { status: d.status } : {}),
        ...(d.nextDueDate ? { nextDueDate: parseDateInput(d.nextDueDate) } : {}),
        ...(d.alertDaysBefore !== undefined ? { alertDaysBefore: d.alertDaysBefore } : {}),
        ...(d.notes !== undefined ? { notes: d.notes } : {}),
      },
      include: { client: { select: { id: true, name: true, phone: true, email: true } } },
    });

    res.json({ ...updated, amount: Number(updated.amount) });
  } catch (err) {
    console.error('[Abonos PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar el abono' });
  }
});

// POST /api/abonos/:id/pay — Registrar pago de cuota y avanzar próximo vencimiento
router.post('/:id/pay', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.clientSubscription.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Abono no encontrado' }); return; }

    const parsed = paySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const d = parsed.data;
    const payAmount = d.amount ?? Number(existing.amount);
    const dueRef = new Date(existing.nextDueDate);
    const defaultLabel = `${dueRef.getFullYear()}-${String(dueRef.getMonth() + 1).padStart(2, '0')}`;
    const nextDue = advanceDueDate(dueRef, existing.frequency, existing.billingDay);

    const [payment, updated] = await prisma.$transaction([
      prisma.clientSubscriptionPayment.create({
        data: {
          tenantId,
          subscriptionId: existing.id,
          amount: payAmount,
          periodLabel: d.periodLabel || defaultLabel,
          paymentMethod: d.paymentMethod,
          notes: d.notes || null,
        },
      }),
      prisma.clientSubscription.update({
        where: { id: existing.id },
        data: { lastPaidAt: new Date(), nextDueDate: nextDue, status: 'ACTIVE' },
        include: { client: { select: { id: true, name: true, phone: true, email: true } } },
      }),
    ]);

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'ClientSubscriptionPayment',
        entityId: payment.id,
        newValues: { subscriptionId: existing.id, amount: payAmount, periodLabel: payment.periodLabel },
      },
    });

    res.status(201).json({
      payment: { ...payment, amount: Number(payment.amount) },
      subscription: { ...updated, amount: Number(updated.amount) },
    });
  } catch (err) {
    console.error('[Abonos PAY]', err);
    res.status(500).json({ error: 'Error al registrar el pago' });
  }
});

// DELETE /api/abonos/:id
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.clientSubscription.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Abono no encontrado' }); return; }
    await prisma.clientSubscription.delete({ where: { id: existing.id } });
    res.status(204).send();
  } catch (err) {
    console.error('[Abonos DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar el abono' });
  }
});

export default router;
