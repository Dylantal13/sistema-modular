import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const monthsQuerySchema = z.object({
  months: z.string().optional().default('6'),
});

router.get('/pnl', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasFinancialReports) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const query = monthsQuerySchema.parse(req.query);
    const months = Math.min(24, Math.max(1, parseInt(query.months) || 6));
    const startDate = new Date();
    startDate.setMonth(startDate.getMonth() - months);

    const [sales, purchases, expenses] = await Promise.all([
      prisma.sale.findMany({ where: { tenantId, deletedAt: null, createdAt: { gte: startDate } }, select: { total: true, createdAt: true } }),
      prisma.purchase.findMany({ where: { tenantId, deletedAt: null, createdAt: { gte: startDate } }, select: { total: true, createdAt: true } }),
      prisma.expense.findMany({ where: { tenantId, deletedAt: null, date: { gte: startDate } }, select: { amount: true, date: true, category: true } }),
    ]);

    const monthlyData: Record<string, { month: string; sales: number; purchases: number; expenses: number; profit: number }> = {};
    for (let i = 0; i < months; i++) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthlyData[key] = { month: key, sales: 0, purchases: 0, expenses: 0, profit: 0 };
    }

    for (const s of sales) {
      const key = `${s.createdAt.getFullYear()}-${String(s.createdAt.getMonth() + 1).padStart(2, '0')}`;
      if (monthlyData[key]) { monthlyData[key].sales += Number(s.total); monthlyData[key].profit += Number(s.total); }
    }
    for (const p of purchases) {
      const key = `${p.createdAt.getFullYear()}-${String(p.createdAt.getMonth() + 1).padStart(2, '0')}`;
      if (monthlyData[key]) { monthlyData[key].purchases += Number(p.total); monthlyData[key].profit -= Number(p.total); }
    }
    for (const e of expenses) {
      const key = `${e.date.getFullYear()}-${String(e.date.getMonth() + 1).padStart(2, '0')}`;
      if (monthlyData[key]) { monthlyData[key].expenses += Number(e.amount); monthlyData[key].profit -= Number(e.amount); }
    }

    const result = Object.values(monthlyData).sort((a, b) => a.month.localeCompare(b.month));
    const totals = result.reduce((acc, m) => ({ sales: acc.sales + m.sales, purchases: acc.purchases + m.purchases, expenses: acc.expenses + m.expenses, profit: acc.profit + m.profit }), { sales: 0, purchases: 0, expenses: 0, profit: 0 });

    res.json({ monthly: result, totals });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// GET /api/financial/margins — márgenes por producto/categoría
router.get('/margins', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasFinancialReports) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const products = await prisma.product.findMany({
      where: { tenantId, isActive: true, deletedAt: null },
      include: {
        category: { select: { name: true } },
        saleItems: { where: { deletedAt: null, sale: { deletedAt: null } }, select: { quantity: true, subtotal: true } },
      },
    });

    const margins = products.map((p) => {
      const cost = Number(p.costPrice || 0);
      const margin = cost > 0 ? ((Number(p.price) - cost) / cost) * 100 : 0;
      const sold = p.saleItems.reduce((s, i) => s + i.quantity, 0);
      const revenue = p.saleItems.reduce((s, i) => s + Number(i.subtotal), 0);
      return { id: p.id, name: p.name, category: p.category?.name, price: Number(p.price), cost, margin: Math.round(margin * 100) / 100, sold, revenue };
    });
    margins.sort((a, b) => b.revenue - a.revenue);

    res.json(margins);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// PATCH /api/financial/margins/:productId — Editar costo y/o precio de venta directo desde Márgenes
router.patch('/margins/:productId', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasFinancialReports) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const body = z.object({
      costPrice: z.number().nonnegative().optional(),
      price:     z.number().positive().optional(),
    }).parse(req.body);

    const product = await prisma.product.findFirst({
      where: { id: req.params.productId, tenantId, deletedAt: null },
    });
    if (!product) { res.status(404).json({ error: 'Producto no encontrado' }); return; }

    const updated = await prisma.product.update({
      where: { id: product.id },
      data: {
        ...(body.costPrice !== undefined && { costPrice: body.costPrice }),
        ...(body.price !== undefined && { price: body.price }),
      },
      select: { id: true, name: true, price: true, costPrice: true },
    });

    const cost = Number(updated.costPrice || 0);
    const price = Number(updated.price);
    const margin = cost > 0 ? Math.round(((price - cost) / cost) * 10000) / 100 : 0;

    res.json({ id: updated.id, price, cost, margin });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Valores inválidos' }); return; }
    console.error('[Financial margins PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar costo/precio' });
  }
});

// GET /api/financial/cashflow — flujo de caja
router.get('/cashflow', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasFinancialReports) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const months = 6;
    const startDate = new Date();
    startDate.setMonth(startDate.getMonth() - months);

    const [sales, purchases, expenses] = await Promise.all([
      prisma.sale.findMany({ where: { tenantId, deletedAt: null, createdAt: { gte: startDate } }, select: { total: true, paymentMethod: true, createdAt: true } }),
      prisma.purchase.findMany({ where: { tenantId, deletedAt: null, createdAt: { gte: startDate } }, select: { total: true, createdAt: true } }),
      prisma.expense.findMany({ where: { tenantId, deletedAt: null, date: { gte: startDate } }, select: { amount: true, date: true } }),
    ]);

    const cashflow: Record<string, { month: string; inflow: number; outflow: number; net: number }> = {};
    for (let i = 0; i < months; i++) {
      const d = new Date(); d.setMonth(d.getMonth() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      cashflow[key] = { month: key, inflow: 0, outflow: 0, net: 0 };
    }

    for (const s of sales) {
      const key = `${s.createdAt.getFullYear()}-${String(s.createdAt.getMonth() + 1).padStart(2, '0')}`;
      if (cashflow[key]) { cashflow[key].inflow += Number(s.total); cashflow[key].net += Number(s.total); }
    }
    for (const p of purchases) {
      const key = `${p.createdAt.getFullYear()}-${String(p.createdAt.getMonth() + 1).padStart(2, '0')}`;
      if (cashflow[key]) { cashflow[key].outflow += Number(p.total); cashflow[key].net -= Number(p.total); }
    }
    for (const e of expenses) {
      const key = `${e.date.getFullYear()}-${String(e.date.getMonth() + 1).padStart(2, '0')}`;
      if (cashflow[key]) { cashflow[key].outflow += Number(e.amount); cashflow[key].net -= Number(e.amount); }
    }

    res.json(Object.values(cashflow).sort((a, b) => a.month.localeCompare(b.month)));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

export default router;
