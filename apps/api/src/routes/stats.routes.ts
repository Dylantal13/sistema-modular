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

// ── GET /api/stats/debtors — Resumen de deudores (Cuenta Corriente) con filtro por Ruta / Zona ──
router.get('/debtors', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const routeIdFilter = typeof req.query.routeId === 'string' && req.query.routeId.trim() ? req.query.routeId.trim() : '';

    const [accounts, routes, stops] = await Promise.all([
      prisma.creditAccount.findMany({
        where: { tenantId, isActive: true, balance: { gt: 0 } },
        include: {
          client: { select: { id: true, name: true, phone: true, email: true, address: true } },
        },
        orderBy: { balance: 'desc' },
      }),
      prisma.deliveryRoute.findMany({
        where: { tenantId, status: { not: 'CANCELLED' } },
        select: { id: true, name: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.deliveryRouteStop.findMany({
        where: { tenantId, clientId: { not: null }, route: { status: { not: 'CANCELLED' } } },
        select: { clientId: true, routeId: true, route: { select: { id: true, name: true } } },
      }),
    ]);

    const routesByClient = new Map<string, Array<{ id: string; name: string }>>();
    for (const s of stops) {
      if (!s.clientId || !s.route) continue;
      const list = routesByClient.get(s.clientId) ?? [];
      if (!list.some((r) => r.id === s.route.id)) {
        list.push({ id: s.route.id, name: s.route.name });
        routesByClient.set(s.clientId, list);
      }
    }

    const allDebtors = accounts.map((a) => ({
      accountId: a.id,
      clientId: a.client.id,
      name: a.client.name,
      phone: a.client.phone,
      email: a.client.email,
      address: a.client.address,
      balance: Number(a.balance),
      limit: Number(a.limit),
      routes: routesByClient.get(a.client.id) ?? [],
    }));

    const filtered = routeIdFilter === 'UNASSIGNED'
      ? allDebtors.filter((d) => d.routes.length === 0)
      : routeIdFilter
        ? allDebtors.filter((d) => d.routes.some((r) => r.id === routeIdFilter))
        : allDebtors;

    const totalDebt = Math.round(filtered.reduce((acc, d) => acc + d.balance, 0) * 100) / 100;

    res.json({
      totalDebt,
      debtorsCount: filtered.length,
      routes,
      debtors: filtered,
    });
  } catch (err: unknown) {
    console.error('[GET /api/stats/debtors]', err);
    res.status(500).json({ error: 'Error al cargar resumen de deudores' });
  }
});

// ── GET /api/stats/top-products-filtered — Productos más vendidos por Ruta/Zona, Categoría (Marca) y Proveedor ──
router.get('/top-products-filtered', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const days = Math.min(365, Math.max(1, parseInt(String(req.query.days || '30'), 10) || 30));
    const routeId = typeof req.query.routeId === 'string' && req.query.routeId.trim() ? req.query.routeId.trim() : '';
    const categoryId = typeof req.query.categoryId === 'string' && req.query.categoryId.trim() ? req.query.categoryId.trim() : '';
    const supplierId = typeof req.query.supplierId === 'string' && req.query.supplierId.trim() ? req.query.supplierId.trim() : '';

    const since = new Date();
    since.setDate(since.getDate() - days);

    const [routes, categories, suppliers, products] = await Promise.all([
      prisma.deliveryRoute.findMany({
        where: { tenantId, status: { not: 'CANCELLED' } },
        select: { id: true, name: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.category.findMany({
        where: { tenantId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.supplier.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.product.findMany({
        where: { tenantId },
        select: {
          id: true,
          name: true,
          unit: true,
          categoryId: true,
          defaultSupplierId: true,
        },
      }),
    ]);

    const catNameById = new Map(categories.map((c) => [c.id, c.name]));
    const supNameById = new Map(suppliers.map((s) => [s.id, s.name]));
    const productMeta = new Map(products.map((p) => [p.id, p]));
    const agg = new Map<string, {
      productId: string;
      name: string;
      unit: string;
      categoryName: string;
      supplierName: string | null;
      qty: number;
      revenue: number;
    }>();

    const matchesMeta = (pid: string | null | undefined): boolean => {
      if (!categoryId && !supplierId) return true;
      if (!pid) return false;
      const meta = productMeta.get(pid);
      if (!meta) return false;
      if (categoryId && meta.categoryId !== categoryId) return false;
      if (supplierId && meta.defaultSupplierId !== supplierId) return false;
      return true;
    };

    if (routeId) {
      // Ventas por ruta: pedidos asignados a esa ruta + ventas directas de clientes que pertenecen a esa ruta
      const [routeOrders, routeStops] = await Promise.all([
        prisma.menuOrder.findMany({
          where: { tenantId, routeId, status: { not: 'CANCELLED' }, createdAt: { gte: since } },
          select: { items: true },
        }),
        prisma.deliveryRouteStop.findMany({
          where: { tenantId, routeId, clientId: { not: null } },
          select: { clientId: true },
        }),
      ]);

      for (const ord of routeOrders) {
        const items = Array.isArray(ord.items) ? (ord.items as Array<Record<string, any>>) : [];
        for (const it of items) {
          const pid = String(it.productId || '');
          if (!matchesMeta(pid)) continue;
          const meta = pid ? productMeta.get(pid) : undefined;
          const key = pid || String(it.name || 'Producto');
          const qty = Number(it.actualWeight ?? it.estimatedWeight ?? it.quantity ?? 0);
          const unitPrice = Number(it.unitPrice ?? it.price ?? 0);
          const rev = Number(it.subtotal ?? qty * unitPrice);
          const prev = agg.get(key) ?? {
            productId: key,
            name: meta?.name ?? String(it.name || 'Producto'),
            unit: meta?.unit ?? String(it.unit || 'u'),
            categoryName: (meta?.categoryId ? catNameById.get(meta.categoryId) : null) ?? 'Sin categoría',
            supplierName: meta?.defaultSupplierId ? (supNameById.get(meta.defaultSupplierId) ?? null) : null,
            qty: 0,
            revenue: 0,
          };
          prev.qty += qty;
          prev.revenue += rev;
          agg.set(key, prev);
        }
      }

      const routeClientIds = Array.from(new Set(routeStops.map((s) => s.clientId).filter(Boolean) as string[]));
      if (routeClientIds.length > 0 && routeOrders.length === 0) {
        const saleItems = await prisma.saleItem.findMany({
          where: {
            sale: { tenantId, deletedAt: null, clientId: { in: routeClientIds }, createdAt: { gte: since } },
          },
          select: { productId: true, quantity: true, subtotal: true },
        });
        for (const it of saleItems) {
          if (!matchesMeta(it.productId)) continue;
          const meta = productMeta.get(it.productId);
          const prev = agg.get(it.productId) ?? {
            productId: it.productId,
            name: meta?.name ?? 'Producto',
            unit: meta?.unit ?? 'u',
            categoryName: (meta?.categoryId ? catNameById.get(meta.categoryId) : null) ?? 'Sin categoría',
            supplierName: meta?.defaultSupplierId ? (supNameById.get(meta.defaultSupplierId) ?? null) : null,
            qty: 0,
            revenue: 0,
          };
          prev.qty += Number(it.quantity);
          prev.revenue += Number(it.subtotal);
          agg.set(it.productId, prev);
        }
      }
    } else {
      const saleItems = await prisma.saleItem.findMany({
        where: {
          sale: { tenantId, deletedAt: null, createdAt: { gte: since } },
          ...(categoryId || supplierId
            ? {
                product: {
                  ...(categoryId ? { categoryId } : {}),
                  ...(supplierId ? { defaultSupplierId: supplierId } : {}),
                },
              }
            : {}),
        },
        select: { productId: true, quantity: true, subtotal: true },
      });

      for (const it of saleItems) {
        const meta = productMeta.get(it.productId);
        const prev = agg.get(it.productId) ?? {
          productId: it.productId,
          name: meta?.name ?? 'Producto',
          unit: meta?.unit ?? 'u',
          categoryName: (meta?.categoryId ? catNameById.get(meta.categoryId) : null) ?? 'Sin categoría',
          supplierName: meta?.defaultSupplierId ? (supNameById.get(meta.defaultSupplierId) ?? null) : null,
          qty: 0,
          revenue: 0,
        };
        prev.qty += Number(it.quantity);
        prev.revenue += Number(it.subtotal);
        agg.set(it.productId, prev);
      }
    }

    const items = Array.from(agg.values())
      .map((r) => ({
        ...r,
        qty: Math.round(r.qty * 100) / 100,
        revenue: Math.round(r.revenue * 100) / 100,
      }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 20);

    res.json({
      days,
      items,
      routes,
      categories,
      suppliers,
    });
  } catch (err: unknown) {
    console.error('[GET /api/stats/top-products-filtered]', err);
    res.status(500).json({ error: 'Error al consultar productos más vendidos' });
  }
});

export default router;
