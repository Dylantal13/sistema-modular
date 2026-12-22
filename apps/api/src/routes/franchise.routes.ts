import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireFranchiseAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { PLAN_CATALOG } from '../lib/plan-catalog';

const router = Router();
router.use(authenticate, tenantGuard, checkFeature('hasFranchise'), requireFranchiseAdmin);

// Helper: obtiene la franquicia asociada al tenant o al usuario corporativo
async function resolveFranchise(tenantId: string, userFranchiseId?: string) {
  if (userFranchiseId) {
    return prisma.franchise.findUnique({ where: { id: userFranchiseId } });
  }
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { franchiseId: true, isHeadquarters: true },
  });
  if (!tenant?.franchiseId) return null;
  return prisma.franchise.findUnique({ where: { id: tenant.franchiseId } });
}

// ── GET /api/franchise/overview — Dashboard comparativo Multi-Sucursal + Regalías ──
router.get('/overview', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const franchise = await resolveFranchise(tenantId, jwtFranchiseId);
    if (!franchise) {
      res.json({ franchise: null, branches: [], totals: null });
      return;
    }

    const days = Math.min(365, Math.max(1, Number(req.query.days ?? 30)));
    const since = new Date(Date.now() - days * 86400_000);

    // Aislamiento estricto: SOLO sucursales de ESTA franquicia
    const branches = await prisma.tenant.findMany({
      where: { franchiseId: franchise.id },
      select: {
        id: true,
        name: true,
        slug: true,
        branchCode: true,
        isHeadquarters: true,
        address: true,
        phone: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: [{ isHeadquarters: 'desc' }, { name: 'asc' }],
    });

    const royaltyPct = Number(franchise.royaltyPercent);

    const branchMetrics = await Promise.all(
      branches.map(async (b) => {
        const [salesAgg, expensesAgg, openRegisters, activeUsers, productsCount] = await Promise.all([
          prisma.sale.aggregate({
            where: { tenantId: b.id, deletedAt: null, createdAt: { gte: since } },
            _sum: { total: true },
            _count: { id: true },
          }),
          prisma.expense.aggregate({
            where: { tenantId: b.id, deletedAt: null, date: { gte: since } },
            _sum: { amount: true },
          }),
          prisma.cashRegister.count({ where: { tenantId: b.id, status: 'OPEN' } }),
          prisma.user.count({ where: { tenantId: b.id, isActive: true, deletedAt: null } }),
          prisma.product.count({ where: { tenantId: b.id, isActive: true, deletedAt: null } }),
        ]);

        const revenue = Number(salesAgg._sum.total ?? 0);
        const expenses = Number(expensesAgg._sum.amount ?? 0);
        const royaltyDue = b.isHeadquarters ? 0 : Math.round((revenue * royaltyPct) / 100);

        return {
          ...b,
          revenue,
          salesCount: salesAgg._count.id,
          expenses,
          netResult: revenue - expenses,
          royaltyDue,
          openRegisters,
          activeUsers,
          productsCount,
        };
      }),
    );

    const totals = branchMetrics.reduce(
      (acc, b) => ({
        branchCount: acc.branchCount + 1,
        revenue: acc.revenue + b.revenue,
        salesCount: acc.salesCount + b.salesCount,
        expenses: acc.expenses + b.expenses,
        netResult: acc.netResult + b.netResult,
        totalRoyalties: acc.totalRoyalties + b.royaltyDue,
        openRegisters: acc.openRegisters + b.openRegisters,
      }),
      { branchCount: 0, revenue: 0, salesCount: 0, expenses: 0, netResult: 0, totalRoyalties: 0, openRegisters: 0 },
    );

    res.json({ franchise, branches: branchMetrics, totals, periodDays: days });
  } catch (err) {
    console.error('[Franchise overview GET]', err);
    res.status(500).json({ error: 'Error al cargar panel corporativo' });
  }
});

// ── POST /api/franchise/create — Crear Marca / Franquicia (HQ) desde el tenant actual ──
router.post('/create', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = z.object({
      name: z.string().trim().min(2).max(100),
      slug: z.string().trim().min(2).max(60).regex(/^[a-z0-9-]+$/),
      royaltyPercent: z.number().min(0).max(50).default(5),
      allowBranchPriceOverride: z.boolean().default(false),
      allowBranchStockOverride: z.boolean().default(true),
    }).parse(req.body);

    const franchise = await prisma.$transaction(async (tx) => {
      const created = await tx.franchise.create({
        data: {
          name: data.name,
          slug: data.slug,
          royaltyPercent: data.royaltyPercent,
          allowBranchPriceOverride: data.allowBranchPriceOverride,
          allowBranchStockOverride: data.allowBranchStockOverride,
        },
      });
      await tx.tenant.update({
        where: { id: tenantId },
        data: { franchiseId: created.id, isHeadquarters: true, branchCode: 'HQ' },
      });
      await tx.user.update({
        where: { id: userId },
        data: { franchiseId: created.id },
      });
      return created;
    });

    res.status(201).json(franchise);
  } catch (err: any) {
    if (err?.code === 'P2002') { res.status(409).json({ error: 'Ya existe una franquicia con ese slug' }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de franquicia inválidos' }); return; }
    console.error('[Franchise create POST]', err);
    res.status(500).json({ error: 'Error al crear franquicia' });
  }
});

// ── PATCH /api/franchise/settings — Actualizar regalías y políticas de catálogo ──
router.patch('/settings', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const franchise = await resolveFranchise(tenantId, jwtFranchiseId);
    if (!franchise) { res.status(404).json({ error: 'No pertenecés a una franquicia' }); return; }

    const data = z.object({
      name: z.string().trim().min(2).max(100).optional(),
      royaltyPercent: z.number().min(0).max(50).optional(),
      allowBranchPriceOverride: z.boolean().optional(),
      allowBranchStockOverride: z.boolean().optional(),
    }).parse(req.body);

    const updated = await prisma.franchise.update({
      where: { id: franchise.id },
      data,
    });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    res.status(500).json({ error: 'Error al actualizar configuración corporativa' });
  }
});

// ── POST /api/franchise/branches — Alta de nueva sucursal bajo la franquicia ──
router.post('/branches', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const franchise = await resolveFranchise(tenantId, jwtFranchiseId);
    if (!franchise) { res.status(404).json({ error: 'Primero creá tu Casa Matriz (HQ)' }); return; }

    const data = z.object({
      name: z.string().trim().min(2).max(100),
      slug: z.string().trim().min(2).max(60).regex(/^[a-z0-9-]+$/),
      branchCode: z.string().trim().min(1).max(20),
      address: z.string().trim().max(200).optional(),
      phone: z.string().trim().max(40).optional(),
      adminName: z.string().trim().min(2).max(80),
      adminEmail: z.string().email().toLowerCase(),
      adminPassword: z.string().min(6),
    }).parse(req.body);

    const passwordHash = await bcrypt.hash(data.adminPassword, 10);
    const proFeatures = PLAN_CATALOG.PRO.features;

    const branch = await prisma.$transaction(async (tx) => {
      const created = await tx.tenant.create({
        data: {
          name: data.name,
          slug: data.slug,
          email: data.adminEmail,
          address: data.address || null,
          phone: data.phone || null,
          franchiseId: franchise.id,
          branchCode: data.branchCode,
          isHeadquarters: false,
        },
      });
      await tx.subscription.create({
        data: {
          tenantId: created.id,
          plan: PLAN_CATALOG.PRO.enumValue,
          ...proFeatures,
          isActive: false,
          paymentStatus: 'pending_review',
        },
      });
      await tx.user.create({
        data: {
          tenantId: created.id,
          name: data.adminName,
          email: data.adminEmail,
          passwordHash,
          role: 'ADMIN',
        },
      });
      return created;
    });

    res.status(201).json(branch);
  } catch (err: any) {
    if (err?.code === 'P2002') { res.status(409).json({ error: 'Ya existe una sucursal con ese slug' }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de sucursal inválidos' }); return; }
    console.error('[Franchise branch POST]', err);
    res.status(500).json({ error: 'Error al crear sucursal' });
  }
});

// ── POST /api/franchise/catalog/sync — Sincronizar catálogo maestro desde HQ hacia sucursales ──
router.post('/catalog/sync', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const franchise = await resolveFranchise(tenantId, jwtFranchiseId);
    if (!franchise) { res.status(404).json({ error: 'Franquicia no encontrada' }); return; }

    const hqProducts = await prisma.product.findMany({
      where: { tenantId, isActive: true, deletedAt: null },
      include: { category: { select: { name: true, scope: true } } },
    });

    const targetBranches = await prisma.tenant.findMany({
      where: { franchiseId: franchise.id, id: { not: tenantId }, isActive: true },
      select: { id: true, name: true },
    });

    let syncedProducts = 0;

    for (const branch of targetBranches) {
      for (const p of hqProducts) {
        // Asegurar categoría equivalente en la sucursal (si el producto tiene categoría)
        const cat = p.category
          ? await prisma.category.upsert({
              where: {
                tenantId_name_scope: {
                  tenantId: branch.id,
                  name: p.category.name,
                  scope: p.category.scope,
                },
              },
              update: {},
              create: {
                tenantId: branch.id,
                name: p.category.name,
                scope: p.category.scope,
              },
            })
          : null;

        const existing = await prisma.product.findFirst({
          where: { tenantId: branch.id, masterProductId: p.id, deletedAt: null },
        });

        const lockPrice = !franchise.allowBranchPriceOverride;

        if (existing) {
          await prisma.product.update({
            where: { id: existing.id },
            data: {
              name: p.name,
              description: p.description,
              categoryId: cat?.id ?? null,
              imageUrl: p.imageUrl,
              menuTags: p.menuTags,
              priceLockedByHq: lockPrice,
              ...(lockPrice ? { price: p.price } : {}),
            },
          });
        } else {
          await prisma.product.create({
            data: {
              tenantId: branch.id,
              categoryId: cat?.id ?? null,
              name: p.name,
              description: p.description,
              scope: p.scope,
              isService: p.isService,
              isInternalSupply: p.isInternalSupply,
              imageUrl: p.imageUrl,
              menuTags: p.menuTags,
              featured: p.featured,
              price: p.price,
              costPrice: p.costPrice,
              stock: 0,
              minStock: p.minStock,
              masterProductId: p.id,
              priceLockedByHq: lockPrice,
            },
          });
        }
        syncedProducts++;
      }
    }

    res.json({
      ok: true,
      branchesUpdated: targetBranches.length,
      hqProductsCount: hqProducts.length,
      syncedProducts,
    });
  } catch (err) {
    console.error('[Franchise catalog sync POST]', err);
    res.status(500).json({ error: 'Error al sincronizar catálogo corporativo' });
  }
});

export default router;
