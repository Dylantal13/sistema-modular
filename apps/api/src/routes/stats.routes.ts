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

    // ── 1-4. Consultas principales en paralelo (elimina waterfall secuencial de 4 queries) ──
    const [todayAgg, monthAgg, monthItems, recentSales] = await Promise.all([
      prisma.sale.aggregate({
        where: { tenantId, deletedAt: null, createdAt: { gte: today, lt: tomorrow } },
        _count: { id: true },
        _sum:   { total: true },
      }),
      prisma.sale.aggregate({
        where: { tenantId, deletedAt: null, createdAt: { gte: firstOfMonth } },
        _count: { id: true },
        _sum:   { total: true },
      }),
      prisma.saleItem.findMany({
        where: { deletedAt: null, sale: { tenantId, deletedAt: null, createdAt: { gte: firstOfMonth } } },
        select: {
          productId: true,
          quantity:  true,
          subtotal:  true,
          product:   { select: { name: true } },
        },
      }),
      prisma.sale.findMany({
        where: { tenantId, deletedAt: null, createdAt: { gte: sevenDaysAgo } },
        select: { createdAt: true, total: true },
      }),
    ]);

    const todaySales = {
      count: todayAgg._count.id,
      total: Number(todayAgg._sum.total ?? 0),
    };
    const monthSales = {
      count: monthAgg._count.id,
      total: Number(monthAgg._sum.total ?? 0),
    };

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

// GET /api/stats/profitability — Ganancia neta por Producto y por Zona / Ruta
router.get('/profitability', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const now = new Date();
    const fromRaw = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
    const toRaw = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;
    const fromDate = fromRaw
      ? new Date(fromRaw.length === 10 ? `${fromRaw}T00:00:00.000-03:00` : fromRaw)
      : new Date(now.getFullYear(), now.getMonth(), 1);
    const toDate = toRaw
      ? new Date(toRaw.length === 10 ? `${toRaw}T23:59:59.999-03:00` : toRaw)
      : now;

    const [saleItems, routeOrders] = await Promise.all([
      prisma.saleItem.findMany({
        where: {
          sale: { tenantId, deletedAt: null, createdAt: { gte: fromDate, lte: toDate } },
        },
        include: {
          product: { select: { id: true, name: true, unit: true, costPrice: true } },
        },
      }),
      prisma.menuOrder.findMany({
        where: {
          tenantId,
          status: { not: 'CANCELLED' },
          routeId: { not: null },
          createdAt: { gte: fromDate, lte: toDate },
        },
        select: { id: true, routeId: true, routeName: true, total: true, items: true },
      }),
    ]);

    const prodCostMap = new Map<string, number>();
    const prodAgg = new Map<string, {
      productId: string;
      name: string;
      unit: string;
      qtySold: number;
      revenue: number;
      cost: number;
      profit: number;
      marginPct: number;
    }>();

    for (const si of saleItems) {
      const unitCost = Number(si.product?.costPrice ?? 0);
      prodCostMap.set(si.productId, unitCost);
      const rev = Number(si.subtotal);
      const qty = Number(si.quantity);
      const cost = unitCost * qty;
      const prev = prodAgg.get(si.productId) ?? {
        productId: si.productId,
        name: si.product?.name ?? 'Producto',
        unit: si.product?.unit ?? 'u',
        qtySold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        marginPct: 0,
      };
      prev.qtySold += qty;
      prev.revenue += rev;
      prev.cost += cost;
      prev.profit += rev - cost;
      prodAgg.set(si.productId, prev);
    }

    const byProduct = Array.from(prodAgg.values())
      .map((p) => ({
        ...p,
        qtySold: Math.round(p.qtySold * 1000) / 1000,
        revenue: Math.round(p.revenue * 100) / 100,
        cost: Math.round(p.cost * 100) / 100,
        profit: Math.round(p.profit * 100) / 100,
        marginPct: p.revenue > 0 ? Math.round((p.profit / p.revenue) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 40);

    // Ganancia estimada por Zona / Ruta a partir de los pedidos de cada ruta
    const routeAgg = new Map<string, { routeId: string; routeName: string; orderCount: number; revenue: number; estimatedCost: number; profit: number; marginPct: number }>();
    for (const o of routeOrders) {
      const rid = o.routeId || 'sin-ruta';
      const rname = o.routeName || 'Ruta sin nombre';
      const prev = routeAgg.get(rid) ?? { routeId: rid, routeName: rname, orderCount: 0, revenue: 0, estimatedCost: 0, profit: 0, marginPct: 0 };
      const rev = Number(o.total);
      let estCost = 0;
      const items = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
      for (const it of items) {
        const c = typeof it.productId === 'string' ? (prodCostMap.get(it.productId) ?? 0) : 0;
        const q = Number(it.actualWeight ?? it.estimatedWeight ?? it.quantity ?? 0);
        estCost += c * q;
      }
      prev.orderCount += 1;
      prev.revenue += rev;
      prev.estimatedCost += estCost;
      prev.profit += rev - estCost;
      routeAgg.set(rid, prev);
    }

    const byRoute = Array.from(routeAgg.values())
      .map((r) => ({
        ...r,
        revenue: Math.round(r.revenue * 100) / 100,
        estimatedCost: Math.round(r.estimatedCost * 100) / 100,
        profit: Math.round(r.profit * 100) / 100,
        marginPct: r.revenue > 0 ? Math.round((r.profit / r.revenue) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    res.json({
      period: { from: fromDate.toISOString(), to: toDate.toISOString() },
      byProduct,
      byRoute,
    });
  } catch (err: unknown) {
    console.error('[GET /api/stats/profitability]', err);
    res.status(500).json({ error: 'Error al calcular rentabilidad' });
  }
});

export default router;
