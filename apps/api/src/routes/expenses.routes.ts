import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const CATEGORY_LABELS: Record<string, string> = {
  RENT: 'Alquiler', UTILITIES: 'Servicios', SALARIES: 'Sueldos',
  SUPPLIES: 'Insumos', MAINTENANCE: 'Mantenimiento', MARKETING: 'Marketing', OTHER: 'Otro',
};

const createSchema = z.object({
  category:    z.enum(['RENT','UTILITIES','SALARIES','SUPPLIES','MAINTENANCE','MARKETING','OTHER']).default('OTHER'),
  description: z.string().min(1).trim(),
  amount:      z.number().positive(),
  date:        z.string().optional(),
  notes:       z.string().optional(),
});

// GET /api/expenses — list with optional date filter + summary
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasExpenses) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const from = req.query.from ? new Date(req.query.from as string) : (() => { const d = new Date(); d.setDate(1); return d; })();
    const to   = req.query.to   ? new Date(req.query.to   as string) : new Date();
    to.setHours(23, 59, 59, 999);

    const [expenses, totalAgg] = await Promise.all([
      prisma.expense.findMany({
        where: { tenantId, deletedAt: null, date: { gte: from, lte: to } },
        include: { user: { select: { name: true } } },
        orderBy: { date: 'desc' },
      }),
      prisma.expense.aggregate({
        where: { tenantId, deletedAt: null, date: { gte: from, lte: to } },
        _sum: { amount: true },
      }),
    ]);

    // Group by category for chart
    const byCategory = expenses.reduce<Record<string, number>>((acc, e) => {
      acc[e.category] = (acc[e.category] ?? 0) + Number(e.amount);
      return acc;
    }, {});

    res.json({
      expenses,
      total: Number(totalAgg._sum.amount ?? 0),
      byCategory: Object.entries(byCategory).map(([cat, amount]) => ({
        category: cat, label: CATEGORY_LABELS[cat] ?? cat, amount,
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/expenses
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasExpenses) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const data = createSchema.parse(req.body);
    const expense = await prisma.expense.create({
      data: {
        tenantId, userId,
        category:    data.category,
        description: data.description,
        amount:      data.amount,
        date:        data.date ? new Date(data.date) : new Date(),
        notes:       data.notes,
      },
      include: { user: { select: { name: true } } },
    });
    res.status(201).json(expense);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// DELETE /api/expenses/:id — Soft delete
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.expense.findFirst({ where: { id: req.params.id, tenantId, deletedAt: null } });
    if (!existing) { res.status(404).json({ error: 'Gasto no encontrado' }); return; }
    await prisma.expense.update({ where: { id: req.params.id }, data: { deletedAt: new Date() } });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'DELETE', entity: 'Expense', entityId: req.params.id, oldValues: { description: existing.description, amount: Number(existing.amount) } as object },
    });
    res.json({ message: 'Gasto eliminado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
