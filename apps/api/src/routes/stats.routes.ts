import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

// GET /api/stats/dashboard — KPIs básicos para el dashboard principal (sin flag hasStats)
router.get('/dashboard', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const now      = new Date();
    const today    = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const [salesAgg, userCount, productCount] = await Promise.all([
      prisma.sale.aggregate({
        where: { tenantId, deletedAt: null, createdAt: { gte: today, lt: tomorrow } },
        _count: { id: true },
        _sum:   { total: true },
      }),
      prisma.user.count({ where: { tenantId, isActive: true, deletedAt: null } }),
      prisma.product.count({ where: { tenantId, isActive: true, deletedAt: null } }),
    ]);

    res.json({
      todayCount:   salesAgg._count.id,
      todayRevenue: Number(salesAgg._sum.total ?? 0),
      userCount,
      productCount,
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/stats/overview — KPIs + chart data para el dashboard de estadísticas
router.get('/overview', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    // Verificar feature flag hasStats
    const subscription = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!subscription?.hasStats) {
      res.status(403).json({ error: 'El módulo de estadísticas no está habilitado en su plan' });
      return;
    }

    // ── Date ranges ─────────────────────────────────────────────────────
    const now   = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const firstOfMonth  = new Date(now.getFullYear(), now.getMonth(), 1);
    const sevenDaysAgo  = new Date(today);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

    // ── 1. Ventas de hoy ─────────────────────────────────────────────────
    const todayAgg = await prisma.sale.aggregate({
      where: { tenantId, deletedAt: null, createdAt: { gte: today, lt: tomorrow } },
      _count: { id: true },
      _sum:   { total: true },
    });
    const todaySales = {
      count: todayAgg._count.id,
      total: Number(todayAgg._sum.total ?? 0),
    };

    // ── 2. Ventas del mes ────────────────────────────────────────────────
    const monthAgg = await prisma.sale.aggregate({
      where: { tenantId, deletedAt: null, createdAt: { gte: firstOfMonth } },
      _count: { id: true },
      _sum:   { total: true },
    });
    const monthSales = {
      count: monthAgg._count.id,
      total: Number(monthAgg._sum.total ?? 0),
    };

    // ── 3. Producto más vendido del mes ───────────────────────────────────
    const monthItems = await prisma.saleItem.findMany({
      where: { deletedAt: null, sale: { tenantId, deletedAt: null, createdAt: { gte: firstOfMonth } } },
      select: {
        productId: true,
        quantity:  true,
        subtotal:  true,
        product:   { select: { name: true } },
      },
    });

    const productMap = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const item of monthItems) {
      const cur = productMap.get(item.productId) ?? { name: item.product.name, qty: 0, revenue: 0 };
      productMap.set(item.productId, {
        name:    item.product.name,
        qty:     cur.qty     + item.quantity,
        revenue: cur.revenue + Number(item.subtotal),
      });
    }
    const bestSellerMonth =
      Array.from(productMap.values()).sort((a, b) => b.qty - a.qty)[0] ?? null;

    // ── 4. Últimos 7 días (con ceros para días sin ventas) ────────────────
    const recentSales = await prisma.sale.findMany({
      where: { tenantId, deletedAt: null, createdAt: { gte: sevenDaysAgo } },
      select: { createdAt: true, total: true },
    });

    const dayMap = new Map<string, { count: number; total: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      dayMap.set(d.toISOString().split('T')[0], { count: 0, total: 0 });
    }
    for (const sale of recentSales) {
      const key = sale.createdAt.toISOString().split('T')[0];
      if (dayMap.has(key)) {
        const cur = dayMap.get(key)!;
        dayMap.set(key, { count: cur.count + 1, total: cur.total + Number(sale.total) });
      }
    }
    const last7Days = Array.from(dayMap.entries()).map(([date, data]) => ({ date, ...data }));

    // ── 5. Top 5 productos del mes ────────────────────────────────────────
    const top5 = Array.from(productMap.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    res.json({ todaySales, monthSales, bestSellerMonth, last7Days, top5 });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/stats/employee-ranking — Ranking de empleados por ventas
router.get('/employee-ranking', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasStats) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const from = req.query.from ? new Date(req.query.from as string) : (() => { const d = new Date(); d.setDate(d.getDate() - 30); return d; })();
    const to   = req.query.to   ? new Date(req.query.to   as string) : new Date();

    const sales = await prisma.sale.findMany({
      where: { tenantId, deletedAt: null, createdAt: { gte: from, lte: to } },
      select: { userId: true, total: true, user: { select: { name: true } } },
    });

    const map = new Map<string, { name: string; count: number; total: number }>();
    for (const s of sales) {
      const cur = map.get(s.userId) ?? { name: s.user.name, count: 0, total: 0 };
      map.set(s.userId, { name: s.user.name, count: cur.count + 1, total: cur.total + Number(s.total) });
    }

    const ranking = Array.from(map.entries())
      .map(([userId, data]) => ({ userId, ...data }))
      .sort((a, b) => b.total - a.total);

    res.json(ranking);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/stats/zero-sales — Productos sin ventas (raw SQL NOT IN, eficiente)
router.get('/zero-sales', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasStats) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const days  = parseInt(req.query.days as string) || 30;
    const since = new Date();
    since.setDate(since.getDate() - days);

    type ProductRow = { id: string; name: string; sku: string | null; stock: number; price: number; category: string };

    const zeroSales = await prisma.$queryRaw<ProductRow[]>`
      SELECT p.id, p.name, p.sku, p.stock, p.price::float,
             c.name AS category
      FROM   products p
      JOIN   categories c ON c.id = p."categoryId"
      WHERE  p."tenantId" = ${tenantId}
        AND  p."isActive"  = true
        AND  p."deletedAt" IS NULL
        AND  p.id NOT IN (
          SELECT DISTINCT si."productId"
          FROM   sale_items si
          JOIN   sales s ON s.id = si."saleId"
          WHERE  s."tenantId"  = ${tenantId}
            AND  s."deletedAt" IS NULL
            AND  si."deletedAt" IS NULL
            AND  s."createdAt" >= ${since}
        )
      ORDER BY p.name`;

    res.json({ days, count: zeroSales.length, products: zeroSales });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/stats/low-stock — Productos por debajo de su stock mínimo
router.get('/low-stock', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const all = await prisma.product.findMany({
      where: { tenantId, isActive: true, minStock: { gt: 0 } },
      include: { category: { select: { name: true } } },
      orderBy: { stock: 'asc' },
    });
    res.json(all.filter((p) => p.stock < p.minStock));
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/stats/trends — Últimos 6 meses: ventas vs compras (raw SQL, 2 queries)
router.get('/trends', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const now   = new Date();
    const since = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    type MonthRow = { yr: number; mo: number; total: bigint | number };

    const [salesRows, purchaseRows] = await Promise.all([
      prisma.$queryRaw<MonthRow[]>`
        SELECT EXTRACT(YEAR  FROM "createdAt")::int AS yr,
               EXTRACT(MONTH FROM "createdAt")::int AS mo,
               COALESCE(SUM(total), 0)              AS total
        FROM   sales
        WHERE  "tenantId" = ${tenantId}
          AND  "deletedAt" IS NULL
          AND  "createdAt" >= ${since}
        GROUP  BY yr, mo
        ORDER  BY yr, mo`,
      prisma.$queryRaw<MonthRow[]>`
        SELECT EXTRACT(YEAR  FROM "createdAt")::int AS yr,
               EXTRACT(MONTH FROM "createdAt")::int AS mo,
               COALESCE(SUM(total), 0)              AS total
        FROM   purchases
        WHERE  "tenantId" = ${tenantId}
          AND  "deletedAt" IS NULL
          AND  "createdAt" >= ${since}
        GROUP  BY yr, mo
        ORDER  BY yr, mo`,
    ]);

    const salesMap    = new Map(salesRows.map((r)    => [`${r.yr}-${r.mo}`, Number(r.total)]));
    const purchaseMap = new Map(purchaseRows.map((r) => [`${r.yr}-${r.mo}`, Number(r.total)]));

    const results = [];
    for (let i = 5; i >= 0; i--) {
      const d     = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key   = `${d.getFullYear()}-${d.getMonth() + 1}`;
      const label = d.toLocaleDateString('es-AR', { month: 'short', year: '2-digit' });
      results.push({ mes: label, ventas: salesMap.get(key) ?? 0, compras: purchaseMap.get(key) ?? 0 });
    }
    res.json(results);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
