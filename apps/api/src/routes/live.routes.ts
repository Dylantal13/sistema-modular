import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasLiveDashboard'));

// GET /api/live/snapshot — snapshot actual del negocio
router.get('/snapshot', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [todaySales, todayRevenue, todayTransactions, openRegister, lowStockCount] = await Promise.all([
      prisma.saleItem.count({
        where: { sale: { tenantId, createdAt: { gte: today } } },
      }),
      prisma.sale.aggregate({
        where: { tenantId, createdAt: { gte: today } },
        _sum: { total: true },
      }),
      prisma.sale.count({
        where: { tenantId, createdAt: { gte: today } },
      }),
      prisma.cashRegister.findFirst({
        where: { tenantId, status: 'OPEN' },
        select: { id: true, openingAmount: true, openedAt: true, openedBy: { select: { name: true } } },
      }),
      prisma.product.count({
        where: { tenantId, isActive: true, stock: { lte: prisma.product.fields.minStock }, minStock: { gt: 0 } },
      }),
    ]);

    // Últimas 5 ventas
    const lastSales = await prisma.sale.findMany({
      where: { tenantId },
      take: 5,
      orderBy: { createdAt: 'desc' },
      select: { id: true, total: true, paymentMethod: true, createdAt: true, user: { select: { name: true } } },
    });

    res.json({
      today: {
        itemsSold: todaySales,
        revenue: todayRevenue._sum.total ?? 0,
        transactions: todayTransactions,
      },
      openRegister,
      lowStockCount,
      lastSales,
      timestamp: new Date().toISOString(),
    });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

export default router;
