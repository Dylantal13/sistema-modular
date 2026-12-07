import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const createSchema = z.object({
  clientId: z.string().min(1, 'Seleccioná un cliente'),
  planId: z.string().optional().nullable(),
  name: z.string().trim().min(2, 'Ingresá el nombre del abono o servicio').max(120),
  amount: z.coerce.number().positive('El monto debe ser mayor a 0'),
  billingDay: z.coerce.number().int().min(1).max(31).default(1),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']).default('MONTHLY'),
  weeklyLimit: z.coerce.number().int().min(1).max(31).nullable().optional(),
  monthlyLimit: z.coerce.number().int().min(1).max(100).nullable().optional(),
  nextDueDate: z.string().min(8, 'Seleccioná la próxima fecha de vencimiento'),
  alertDaysBefore: z.coerce.number().int().min(0).max(30).default(5),
  notes: z.string().trim().max(400).optional().nullable(),
  autoCreatePlan: z.boolean().optional().default(true),
});

const updateSchema = z.object({
  planId: z.string().nullable().optional(),
  name: z.string().trim().min(2).max(120).optional(),
  amount: z.coerce.number().positive().optional(),
  billingDay: z.coerce.number().int().min(1).max(31).optional(),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']).optional(),
  weeklyLimit: z.coerce.number().int().min(1).max(31).nullable().optional(),
  monthlyLimit: z.coerce.number().int().min(1).max(100).nullable().optional(),
  status: z.enum(['ACTIVE', 'PAUSED', 'CANCELLED']).optional(),
  nextDueDate: z.string().optional(),
  alertDaysBefore: z.coerce.number().int().min(0).max(30).optional(),
  notes: z.string().trim().max(400).nullable().optional(),
});

const planSchema = z.object({
  name: z.string().trim().min(2, 'Nombre del plan requerido').max(120),
  description: z.string().trim().max(300).optional().nullable(),
  amount: z.coerce.number().positive('El monto debe ser mayor a 0'),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']).default('MONTHLY'),
  weeklyLimit: z.coerce.number().int().min(1).max(31).nullable().optional(),
  monthlyLimit: z.coerce.number().int().min(1).max(100).nullable().optional(),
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

// ═══════════════════════════════════════════════════════════════════════════
// CATÁLOGO DE PLANES REUTILIZABLES (ABM)
// ═══════════════════════════════════════════════════════════════════════════

// GET /api/abonos/plans
router.get('/plans', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const plans = await prisma.clientSubscriptionPlan.findMany({
      where: { tenantId, isActive: true },
      orderBy: { name: 'asc' },
      include: { _count: { select: { subscriptions: true } } },
    });
    res.json(plans.map((p) => ({ ...p, amount: Number(p.amount) })));
  } catch (err) {
    console.error('[Abonos Plans GET]', err);
    res.status(500).json({ error: 'Error al cargar planes' });
  }
});

// POST /api/abonos/plans
router.post('/plans', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = planSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    const d = parsed.data;
    const existing = await prisma.clientSubscriptionPlan.findUnique({
      where: { tenantId_name: { tenantId, name: d.name } },
    });
    if (existing && existing.isActive) {
      res.status(409).json({ error: 'Ya existe un plan con ese nombre' });
      return;
    }
    const plan = existing
      ? await prisma.clientSubscriptionPlan.update({
          where: { id: existing.id },
          data: {
            description: d.description ?? null,
            amount: d.amount,
            frequency: d.frequency,
            weeklyLimit: d.weeklyLimit ?? null,
            monthlyLimit: d.monthlyLimit ?? null,
            isActive: true,
          },
        })
      : await prisma.clientSubscriptionPlan.create({
          data: {
            tenantId,
            name: d.name,
            description: d.description ?? null,
            amount: d.amount,
            frequency: d.frequency,
            weeklyLimit: d.weeklyLimit ?? null,
            monthlyLimit: d.monthlyLimit ?? null,
          },
        });
    res.status(201).json({ ...plan, amount: Number(plan.amount) });
  } catch (err) {
    console.error('[Abonos Plans POST]', err);
    res.status(500).json({ error: 'Error al crear el plan' });
  }
});

// PATCH /api/abonos/plans/:id
router.patch('/plans/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.clientSubscriptionPlan.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Plan no encontrado' }); return; }
    const parsed = planSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    const d = parsed.data;
    const updated = await prisma.clientSubscriptionPlan.update({
      where: { id: existing.id },
      data: {
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.description !== undefined ? { description: d.description } : {}),
        ...(d.amount !== undefined ? { amount: d.amount } : {}),
        ...(d.frequency !== undefined ? { frequency: d.frequency } : {}),
        ...(d.weeklyLimit !== undefined ? { weeklyLimit: d.weeklyLimit } : {}),
        ...(d.monthlyLimit !== undefined ? { monthlyLimit: d.monthlyLimit } : {}),
      },
    });
    res.json({ ...updated, amount: Number(updated.amount) });
  } catch (err) {
    console.error('[Abonos Plans PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar el plan' });
  }
});

// DELETE /api/abonos/plans/:id
router.delete('/plans/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.clientSubscriptionPlan.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Plan no encontrado' }); return; }
    await prisma.clientSubscriptionPlan.update({ where: { id: existing.id }, data: { isActive: false } });
    res.status(204).send();
  } catch (err) {
    console.error('[Abonos Plans DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar el plan' });
  }
});

// DELETE /api/abonos/attendances/:attendanceId
router.delete('/attendances/:attendanceId', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.clientAttendance.findFirst({ where: { id: req.params.attendanceId, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Asistencia no encontrada' }); return; }
    await prisma.clientAttendance.delete({ where: { id: existing.id } });
    res.status(204).send();
  } catch (err) {
    console.error('[Abonos Attendance DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar asistencia' });
  }
});

// GET /api/abonos — Listado completo + métricas + estado de vencimiento + asistencias
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const filter = String(req.query.filter ?? 'ALL');

    const now = new Date();
    const startOfWeek = new Date(now);
    const day = startOfWeek.getDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    startOfWeek.setDate(startOfWeek.getDate() + diffToMon);
    startOfWeek.setHours(0, 0, 0, 0);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const subs = await prisma.clientSubscription.findMany({
      where: { tenantId },
      orderBy: [{ status: 'asc' }, { nextDueDate: 'asc' }],
      include: {
        client: { select: { id: true, name: true, phone: true, email: true } },
        plan: { select: { id: true, name: true, weeklyLimit: true, monthlyLimit: true } },
        payments: { orderBy: { paidAt: 'desc' }, take: 12 },
        attendances: {
          where: { checkedInAt: { gte: startOfMonth } },
          orderBy: { checkedInAt: 'desc' },
        },
      },
    });

    const enriched = subs.map((s) => {
      const { dueStatus, daysUntilDue } = computeDueStatus(s);
      const weekCheckIns = s.attendances.filter((a) => new Date(a.checkedInAt) >= startOfWeek).length;
      const monthCheckIns = s.attendances.length;
      const checkedInToday = s.attendances.some((a) => new Date(a.checkedInAt) >= startOfToday);
      return {
        ...s,
        amount: Number(s.amount),
        dueStatus,
        daysUntilDue,
        weekCheckIns,
        monthCheckIns,
        checkedInToday,
        lastCheckInAt: s.attendances[0]?.checkedInAt ?? null,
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

    let resolvedPlanId = d.planId || null;
    if (!resolvedPlanId && d.autoCreatePlan !== false) {
      const existingPlan = await prisma.clientSubscriptionPlan.findUnique({
        where: { tenantId_name: { tenantId, name: d.name } },
      });
      if (existingPlan) {
        resolvedPlanId = existingPlan.id;
        if (!existingPlan.isActive) {
          await prisma.clientSubscriptionPlan.update({ where: { id: existingPlan.id }, data: { isActive: true } });
        }
      } else {
        const newPlan = await prisma.clientSubscriptionPlan.create({
          data: {
            tenantId,
            name: d.name,
            amount: d.amount,
            frequency: d.frequency,
            weeklyLimit: d.weeklyLimit ?? null,
            monthlyLimit: d.monthlyLimit ?? null,
          },
        });
        resolvedPlanId = newPlan.id;
      }
    }

    const created = await prisma.clientSubscription.create({
      data: {
        tenantId,
        clientId: d.clientId,
        planId: resolvedPlanId,
        name: d.name,
        amount: d.amount,
        billingDay: d.billingDay,
        frequency: d.frequency,
        weeklyLimit: d.weeklyLimit ?? null,
        monthlyLimit: d.monthlyLimit ?? null,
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
        ...(d.planId !== undefined ? { planId: d.planId } : {}),
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.amount !== undefined ? { amount: d.amount } : {}),
        ...(d.billingDay !== undefined ? { billingDay: d.billingDay } : {}),
        ...(d.frequency !== undefined ? { frequency: d.frequency } : {}),
        ...(d.weeklyLimit !== undefined ? { weeklyLimit: d.weeklyLimit } : {}),
        ...(d.monthlyLimit !== undefined ? { monthlyLimit: d.monthlyLimit } : {}),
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

// GET /api/abonos/:id/attendances — Historial de asistencias del abono
router.get('/:id/attendances', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.clientSubscription.findFirst({ where: { id: req.params.id, tenantId } });
    if (!sub) { res.status(404).json({ error: 'Abono no encontrado' }); return; }
    const attendances = await prisma.clientAttendance.findMany({
      where: { subscriptionId: sub.id, tenantId },
      orderBy: { checkedInAt: 'desc' },
      take: 60,
    });
    res.json(attendances);
  } catch (err) {
    console.error('[Abonos Attendances GET]', err);
    res.status(500).json({ error: 'Error al cargar asistencias' });
  }
});

// POST /api/abonos/:id/check-in — Registrar asistencia / ingreso diario
router.post('/:id/check-in', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.clientSubscription.findFirst({
      where: { id: req.params.id, tenantId },
      include: { client: { select: { id: true, name: true } } },
    });
    if (!sub) { res.status(404).json({ error: 'Abono no encontrado' }); return; }

    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 200) : null;
    const { dueStatus } = computeDueStatus(sub);

    const now = new Date();
    const startOfWeek = new Date(now);
    const day = startOfWeek.getDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    startOfWeek.setDate(startOfWeek.getDate() + diffToMon);
    startOfWeek.setHours(0, 0, 0, 0);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [weekCount, monthCount] = await Promise.all([
      prisma.clientAttendance.count({ where: { subscriptionId: sub.id, checkedInAt: { gte: startOfWeek } } }),
      prisma.clientAttendance.count({ where: { subscriptionId: sub.id, checkedInAt: { gte: startOfMonth } } }),
    ]);

    const attendance = await prisma.clientAttendance.create({
      data: {
        tenantId,
        clientId: sub.clientId,
        subscriptionId: sub.id,
        notes: notes || null,
      },
    });

    const warnings: string[] = [];
    if (sub.status !== 'ACTIVE') warnings.push('El abono no está activo');
    if (dueStatus === 'OVERDUE') warnings.push('Cuota vencida');
    if (sub.weeklyLimit && weekCount + 1 > sub.weeklyLimit) {
      warnings.push(`Superó el límite semanal (${weekCount + 1}/${sub.weeklyLimit})`);
    }
    if (sub.monthlyLimit && monthCount + 1 > sub.monthlyLimit) {
      warnings.push(`Superó el límite mensual (${monthCount + 1}/${sub.monthlyLimit})`);
    }

    res.status(201).json({
      attendance,
      dueStatus,
      weekCheckIns: weekCount + 1,
      monthCheckIns: monthCount + 1,
      weeklyLimit: sub.weeklyLimit,
      monthlyLimit: sub.monthlyLimit,
      warnings,
    });
  } catch (err) {
    console.error('[Abonos Check-in POST]', err);
    res.status(500).json({ error: 'Error al registrar asistencia' });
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
