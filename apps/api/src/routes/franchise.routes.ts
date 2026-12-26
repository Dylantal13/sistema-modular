import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireFranchiseAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { realtimeBus } from '../lib/realtime';

const router = Router();
router.use(authenticate, tenantGuard, requireFranchiseAdmin);

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = 'HQ-';
  for (let i = 0; i < 6; i++) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

async function resolveContext(tenantId: string, userFranchiseId?: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      slug: true,
      franchiseId: true,
      isHeadquarters: true,
      branchCode: true,
    },
  });
  const fId = tenant?.franchiseId ?? userFranchiseId ?? null;
  if (!fId) return { tenant, franchise: null };
  const franchise = await prisma.franchise.findUnique({ where: { id: fId } });
  return { tenant, franchise };
}

// ── GET /api/franchise/overview — Dashboard comparativo Multi-Sucursal + Regalías ──
router.get('/overview', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise) {
      res.json({
        franchise: null,
        isHeadquarters: false,
        currentTenantId: tenantId,
        branches: [],
        totals: null,
      });
      return;
    }

    // Asegurar que franquicias existentes tengan código de invitación generado
    let activeFranchise = franchise;
    if (!activeFranchise.inviteCode) {
      activeFranchise = await prisma.franchise.update({
        where: { id: activeFranchise.id },
        data: { inviteCode: generateInviteCode() },
      });
    }

    const isHq = Boolean(tenant?.isHeadquarters);

    // Si es una sucursal (no HQ), devolver vista acotada de vinculación
    if (!isHq) {
      const hq = await prisma.tenant.findFirst({
        where: { franchiseId: activeFranchise.id, isHeadquarters: true },
        select: { id: true, name: true, slug: true },
      });
      res.json({
        franchise: {
          id: activeFranchise.id,
          name: activeFranchise.name,
          slug: activeFranchise.slug,
          mode: activeFranchise.mode,
          royaltyPercent: activeFranchise.royaltyPercent,
          allowBranchPriceOverride: activeFranchise.allowBranchPriceOverride,
          allowBranchStockOverride: activeFranchise.allowBranchStockOverride,
          inviteCode: null,
        },
        isHeadquarters: false,
        currentTenantId: tenantId,
        branchCode: tenant?.branchCode ?? null,
        hqName: hq?.name ?? activeFranchise.name,
        branches: [],
        totals: null,
      });
      return;
    }

    const days = Math.min(365, Math.max(1, Number(req.query.days ?? 30)));
    const since = new Date(Date.now() - days * 86400_000);

    const branches = await prisma.tenant.findMany({
      where: { franchiseId: activeFranchise.id },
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
        subscription: {
          select: { plan: true, isActive: true, paymentStatus: true },
        },
      },
      orderBy: [{ isHeadquarters: 'desc' }, { name: 'asc' }],
    });

    const isFranchiseMode = activeFranchise.mode === 'FRANCHISE';
    const royaltyPct = isFranchiseMode ? Number(activeFranchise.royaltyPercent) : 0;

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
        const royaltyDue = b.isHeadquarters || !isFranchiseMode ? 0 : Math.round((revenue * royaltyPct) / 100);

        return {
          id: b.id,
          name: b.name,
          slug: b.slug,
          branchCode: b.branchCode,
          isHeadquarters: b.isHeadquarters,
          address: b.address,
          phone: b.phone,
          isActive: b.isActive,
          subscriptionPlan: b.subscription?.plan ?? null,
          subscriptionActive: Boolean(b.subscription?.isActive),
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

    res.json({
      franchise: activeFranchise,
      isHeadquarters: true,
      currentTenantId: tenantId,
      branches: branchMetrics,
      totals,
      periodDays: days,
    });
  } catch (err) {
    console.error('[Franchise overview GET]', err);
    res.status(500).json({ error: 'Error al cargar panel corporativo' });
  }
});

// ── POST /api/franchise/create — Activar Casa Matriz (HQ) desde el comercio actual (solo Plan Pro / hasFranchise) ──
router.post('/create', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const currentTenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        franchiseId: true,
        slug: true,
        subscription: { select: { hasFranchise: true, isActive: true } },
      },
    });
    if (currentTenant?.franchiseId) {
      res.status(409).json({ error: 'Este comercio ya pertenece a una red o franquicia' });
      return;
    }
    if (!currentTenant?.subscription?.hasFranchise) {
      res.status(403).json({
        error: 'Activar una Casa Matriz requiere el Plan Pro o el módulo Multi-Sucursal y Franquicias.',
      });
      return;
    }

    const data = z.object({
      name: z.string().trim().min(2).max(100),
      slug: z.string().trim().min(2).max(60).regex(/^[a-z0-9-]+$/).optional(),
      mode: z.enum(['MULTI_BRANCH', 'FRANCHISE']).default('MULTI_BRANCH'),
      royaltyPercent: z.number().min(0).max(50).default(0),
      allowBranchPriceOverride: z.boolean().default(false),
      allowBranchStockOverride: z.boolean().default(true),
    }).parse(req.body);

    const cleanSlug =
      data.slug ||
      `${data.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${crypto.randomBytes(2).toString('hex')}`;

    const franchise = await prisma.$transaction(async (tx) => {
      const created = await tx.franchise.create({
        data: {
          name: data.name,
          slug: cleanSlug,
          mode: data.mode,
          inviteCode: generateInviteCode(),
          royaltyPercent: data.mode === 'FRANCHISE' ? data.royaltyPercent : 0,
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
    if (err?.code === 'P2002') { res.status(409).json({ error: 'Ya existe una marca con ese identificador' }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de marca inválidos' }); return; }
    console.error('[Franchise create POST]', err);
    res.status(500).json({ error: 'Error al activar Casa Matriz' });
  }
});

// ── PATCH /api/franchise/settings — Actualizar modo, regalías y políticas de catálogo ──
router.patch('/settings', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant?.isHeadquarters) {
      res.status(403).json({ error: 'Solo Casa Matriz puede modificar estas políticas' });
      return;
    }

    const data = z.object({
      name: z.string().trim().min(2).max(100).optional(),
      mode: z.enum(['MULTI_BRANCH', 'FRANCHISE']).optional(),
      royaltyPercent: z.number().min(0).max(50).optional(),
      allowBranchPriceOverride: z.boolean().optional(),
      allowBranchStockOverride: z.boolean().optional(),
    }).parse(req.body);

    const nextMode = data.mode ?? franchise.mode;
    const updated = await prisma.franchise.update({
      where: { id: franchise.id },
      data: {
        ...data,
        ...(nextMode === 'MULTI_BRANCH' ? { royaltyPercent: 0 } : {}),
      },
    });

    // Propagar bloqueo/desbloqueo de precios a productos sincronizados en todas las sucursales
    if (data.allowBranchPriceOverride !== undefined) {
      const branches = await prisma.tenant.findMany({
        where: { franchiseId: franchise.id, isHeadquarters: false },
        select: { id: true },
      });
      if (branches.length > 0) {
        await prisma.product.updateMany({
          where: {
            tenantId: { in: branches.map((b) => b.id) },
            masterProductId: { not: null },
          },
          data: { priceLockedByHq: !data.allowBranchPriceOverride },
        });
      }
    }

    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    res.status(500).json({ error: 'Error al actualizar configuración corporativa' });
  }
});

// ── POST /api/franchise/invite-code/regenerate — Regenerar código de vinculación ──
router.post('/invite-code/regenerate', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant?.isHeadquarters) {
      res.status(403).json({ error: 'Solo Casa Matriz puede regenerar el código' });
      return;
    }

    const updated = await prisma.franchise.update({
      where: { id: franchise.id },
      data: { inviteCode: generateInviteCode() },
      select: { inviteCode: true },
    });
    res.json(updated);
  } catch (err) {
    console.error('[Franchise invite-code POST]', err);
    res.status(500).json({ error: 'Error al regenerar código de invitación' });
  }
});

// ── POST /api/franchise/join — Vincular este comercio (con suscripción propia) a una Casa Matriz ──
router.post('/join', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { inviteCode, branchCode } = z.object({
      inviteCode: z.string().trim().min(4).max(32),
      branchCode: z.string().trim().min(1).max(20).optional(),
    }).parse(req.body);

    const currentTenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        franchiseId: true,
        subscription: { select: { isActive: true } },
      },
    });
    if (!currentTenant) {
      res.status(404).json({ error: 'Comercio no encontrado' });
      return;
    }
    if (currentTenant.franchiseId) {
      res.status(409).json({ error: 'Este comercio ya está vinculado a una Casa Matriz' });
      return;
    }
    if (!currentTenant.subscription?.isActive) {
      res.status(403).json({ error: 'Cada sucursal debe contar con su propia suscripción activa para vincularse' });
      return;
    }

    const franchise = await prisma.franchise.findUnique({
      where: { inviteCode: inviteCode.toUpperCase() },
    });
    if (!franchise || !franchise.isActive) {
      res.status(404).json({ error: 'Código de invitación inválido o vencido' });
      return;
    }

    const existingBranches = await prisma.tenant.count({ where: { franchiseId: franchise.id } });
    const assignedCode = (branchCode?.trim() || `SUC-${String(existingBranches + 1).padStart(2, '0')}`).toUpperCase();

    await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        franchiseId: franchise.id,
        isHeadquarters: false,
        branchCode: assignedCode,
      },
    });

    // Sincronizar automáticamente el catálogo del local central hacia esta sucursal recién vinculada
    let syncedProducts = 0;
    const hqTenant = await prisma.tenant.findFirst({
      where: { franchiseId: franchise.id, isHeadquarters: true, isActive: true },
      select: { id: true },
    });
    if (hqTenant) {
      const result = await syncHqCatalogToBranches(hqTenant.id, franchise, [{ id: tenantId }]);
      syncedProducts = result.syncedProducts;
    }

    res.json({
      ok: true,
      franchiseName: franchise.name,
      branchCode: assignedCode,
      syncedProducts,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Ingresá un código de invitación válido' }); return; }
    console.error('[Franchise join POST]', err);
    res.status(500).json({ error: 'Error al vincular sucursal' });
  }
});

// ── DELETE /api/franchise/branches/:branchId — Desvincular sucursal (sin borrar sus datos) ──
router.delete('/branches/:branchId', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { branchId } = req.params;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise) {
      res.status(404).json({ error: 'No pertenecés a ninguna red' });
      return;
    }

    const isSelf = branchId === tenantId;
    if (!tenant?.isHeadquarters && !isSelf) {
      res.status(403).json({ error: 'No tenés permiso para desvincular otra sucursal' });
      return;
    }

    const target = await prisma.tenant.findFirst({
      where: { id: branchId, franchiseId: franchise.id },
      select: { id: true, isHeadquarters: true },
    });
    if (!target) {
      res.status(404).json({ error: 'Sucursal no encontrada en esta red' });
      return;
    }
    if (target.isHeadquarters) {
      res.status(400).json({ error: 'No se puede desvincular la Casa Matriz' });
      return;
    }

    await prisma.$transaction([
      prisma.tenant.update({
        where: { id: target.id },
        data: { franchiseId: null, branchCode: null },
      }),
      prisma.product.updateMany({
        where: { tenantId: target.id, priceLockedByHq: true },
        data: { priceLockedByHq: false },
      }),
    ]);

    res.json({ ok: true });
  } catch (err) {
    console.error('[Franchise branch DELETE]', err);
    res.status(500).json({ error: 'Error al desvincular sucursal' });
  }
});

// ── POST /api/franchise/branches — Deprecado: cada sucursal requiere suscripción propia ──
router.post('/branches', (_req: Request, res: Response) => {
  res.status(400).json({
    error: 'Cada sucursal debe contratar su propia suscripción y vincularse usando el código de invitación de Casa Matriz.',
  });
});

async function syncHqCatalogToBranches(
  hqTenantId: string,
  franchise: { id: string; allowBranchPriceOverride: boolean },
  targetBranches: Array<{ id: string }>,
) {
  const hqProducts = await prisma.product.findMany({
    where: { tenantId: hqTenantId, isActive: true, deletedAt: null },
    include: { category: { select: { name: true, scope: true } } },
  });

  let syncedProducts = 0;

  for (const branch of targetBranches) {
    for (const p of hqProducts) {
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

      // Evitar colisión con @@unique([tenantId, sku]) si la sucursal ya tiene otro producto con ese SKU
      let safeSku: string | null = p.sku ?? null;
      if (safeSku) {
        const skuConflict = await prisma.product.findFirst({
          where: {
            tenantId: branch.id,
            sku: safeSku,
            ...(existing ? { id: { not: existing.id } } : {}),
          },
          select: { id: true },
        });
        if (skuConflict) safeSku = null;
      }

      const lockPrice = !franchise.allowBranchPriceOverride;

      if (existing) {
        await prisma.product.update({
          where: { id: existing.id },
          data: {
            name: p.name,
            sku: safeSku,
            description: p.description,
            categoryId: cat?.id ?? null,
            imageUrl: p.imageUrl,
            menuTags: p.menuTags,
            showInMenu: p.showInMenu,
            menuSortOrder: p.menuSortOrder,
            unit: p.unit,
            costPrice: p.costPrice,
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
            sku: safeSku,
            description: p.description,
            scope: p.scope,
            showInMenu: p.showInMenu,
            menuSortOrder: p.menuSortOrder,
            unit: p.unit,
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
    realtimeBus.publish(branch.id, 'menu:updated', { entityId: branch.id });
  }

  return { hqProductsCount: hqProducts.length, syncedProducts };
}

// ── POST /api/franchise/catalog/sync — Sincronizar catálogo maestro (central → todas, o sucursal → traer del central) ──
router.post('/catalog/sync', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant) {
      res.status(404).json({ error: 'No pertenecés a ninguna red' });
      return;
    }

    let hqTenantId = tenantId;
    let targetBranches: Array<{ id: string }> = [];

    if (tenant.isHeadquarters) {
      targetBranches = await prisma.tenant.findMany({
        where: { franchiseId: franchise.id, id: { not: tenantId }, isActive: true },
        select: { id: true },
      });
    } else {
      const hq = await prisma.tenant.findFirst({
        where: { franchiseId: franchise.id, isHeadquarters: true, isActive: true },
        select: { id: true },
      });
      if (!hq) {
        res.status(404).json({ error: 'No se encontró el local central activo de esta red' });
        return;
      }
      hqTenantId = hq.id;
      targetBranches = [{ id: tenantId }];
    }

    const { hqProductsCount, syncedProducts } = await syncHqCatalogToBranches(hqTenantId, franchise, targetBranches);

    res.json({
      ok: true,
      branchesUpdated: targetBranches.length,
      hqProductsCount,
      syncedProducts,
    });
  } catch (err) {
    console.error('[Franchise catalog sync POST]', err);
    res.status(500).json({ error: 'Error al sincronizar catálogo corporativo' });
  }
});

// ── POST /api/franchise/switch-branch — Cambiar de sucursal en 1 clic sin cerrar sesión (solo admin HQ) ──
router.post('/switch-branch', async (req: Request, res: Response) => {
  try {
    const { userId, tenantId, homeTenantId, role, franchiseId: jwtFranchiseId } = req.user!;
    const { branchId } = z.object({ branchId: z.string().min(1) }).parse(req.body);

    const originTenantId = homeTenantId ?? tenantId!;
    const originTenant = await prisma.tenant.findUnique({
      where: { id: originTenantId },
      select: { id: true, franchiseId: true, isHeadquarters: true },
    });

    if (!originTenant?.isHeadquarters || !originTenant.franchiseId) {
      res.status(403).json({ error: 'Solo el administrador de Casa Matriz puede cambiar de sucursal' });
      return;
    }

    const target = await prisma.tenant.findFirst({
      where: { id: branchId, franchiseId: originTenant.franchiseId, isActive: true },
      select: { id: true, name: true, isHeadquarters: true },
    });
    if (!target) {
      res.status(404).json({ error: 'Sucursal no encontrada o inactiva en tu red' });
      return;
    }

    const returningHome = target.id === originTenant.id;
    const token = jwt.sign(
      {
        userId,
        tenantId: target.id,
        role: role ?? 'ADMIN',
        franchiseId: jwtFranchiseId ?? originTenant.franchiseId,
        ...(returningHome ? {} : { homeTenantId: originTenant.id }),
      },
      process.env.API_SECRET_KEY as string,
      { expiresIn: '12h' },
    );

    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('sm_session', token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      path: '/',
      maxAge: 12 * 60 * 60 * 1000,
    });

    res.json({ ok: true, tenantId: target.id, tenantName: target.name, returningHome });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Sucursal inválida' }); return; }
    console.error('[Franchise switch-branch POST]', err);
    res.status(500).json({ error: 'No se pudo cambiar de sucursal' });
  }
});

// ── GET /api/franchise/royalties — Liquidación mensual de regalías por sucursal ──
router.get('/royalties', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant?.isHeadquarters) {
      res.status(403).json({ error: 'Solo Casa Matriz puede consultar liquidaciones de regalías' });
      return;
    }

    const now = new Date();
    const defaultPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const period = typeof req.query.period === 'string' && /^\d{4}-\d{2}$/.test(req.query.period)
      ? req.query.period
      : defaultPeriod;

    const [yearStr, monthStr] = period.split('-');
    const start = new Date(Number(yearStr), Number(monthStr) - 1, 1, 0, 0, 0);
    const end = new Date(Number(yearStr), Number(monthStr), 1, 0, 0, 0);

    const [branches, settlements] = await Promise.all([
      prisma.tenant.findMany({
        where: { franchiseId: franchise.id, isHeadquarters: false },
        select: { id: true, name: true, branchCode: true, isActive: true },
        orderBy: { name: 'asc' },
      }),
      prisma.royaltySettlement.findMany({
        where: { franchiseId: franchise.id, period },
      }),
    ]);

    const settlementMap = new Map(settlements.map((s) => [s.branchTenantId, s]));
    const royaltyPct = Number(franchise.royaltyPercent);

    const items = await Promise.all(
      branches.map(async (b) => {
        const agg = await prisma.sale.aggregate({
          where: { tenantId: b.id, deletedAt: null, createdAt: { gte: start, lt: end } },
          _sum: { total: true },
          _count: { id: true },
        });
        const liveRevenue = Number(agg._sum.total ?? 0);
        const computedAmount = Math.round((liveRevenue * royaltyPct) / 100);
        const existing = settlementMap.get(b.id);

        return {
          branchTenantId: b.id,
          branchName: b.name,
          branchCode: b.branchCode,
          period,
          salesCount: agg._count.id,
          revenue: existing ? Number(existing.revenue) : liveRevenue,
          liveRevenue,
          royaltyPercent: existing ? Number(existing.royaltyPercent) : royaltyPct,
          amount: existing ? Number(existing.amount) : computedAmount,
          status: (existing?.status ?? 'PENDING') as 'PENDING' | 'PAID',
          paidAt: existing?.paidAt ?? null,
          notes: existing?.notes ?? null,
        };
      }),
    );

    res.json({ period, royaltyPercent: royaltyPct, items });
  } catch (err) {
    console.error('[Franchise royalties GET]', err);
    res.status(500).json({ error: 'Error al cargar liquidaciones de regalías' });
  }
});

// ── POST /api/franchise/royalties/settle — Marcar regalía de un mes como PAGADA o PENDIENTE ──
router.post('/royalties/settle', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant?.isHeadquarters) {
      res.status(403).json({ error: 'Solo Casa Matriz puede registrar liquidaciones' });
      return;
    }

    const data = z.object({
      branchTenantId: z.string().min(1),
      period: z.string().regex(/^\d{4}-\d{2}$/),
      revenue: z.number().min(0),
      amount: z.number().min(0),
      status: z.enum(['PENDING', 'PAID']),
      notes: z.string().trim().max(300).optional().nullable(),
    }).parse(req.body);

    const branch = await prisma.tenant.findFirst({
      where: { id: data.branchTenantId, franchiseId: franchise.id, isHeadquarters: false },
      select: { id: true },
    });
    if (!branch) {
      res.status(404).json({ error: 'Sucursal no encontrada' });
      return;
    }

    const saved = await prisma.royaltySettlement.upsert({
      where: {
        franchiseId_branchTenantId_period: {
          franchiseId: franchise.id,
          branchTenantId: data.branchTenantId,
          period: data.period,
        },
      },
      create: {
        franchiseId: franchise.id,
        branchTenantId: data.branchTenantId,
        period: data.period,
        revenue: data.revenue,
        royaltyPercent: Number(franchise.royaltyPercent),
        amount: data.amount,
        status: data.status,
        paidAt: data.status === 'PAID' ? new Date() : null,
        notes: data.notes || null,
      },
      update: {
        revenue: data.revenue,
        amount: data.amount,
        status: data.status,
        paidAt: data.status === 'PAID' ? new Date() : null,
        notes: data.notes ?? undefined,
      },
    });

    res.json(saved);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de liquidación inválidos' }); return; }
    console.error('[Franchise royalties settle POST]', err);
    res.status(500).json({ error: 'Error al registrar liquidación' });
  }
});

// ── GET /api/franchise/transfers — Historial de transferencias de stock y productos disponibles ──
router.get('/transfers', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant?.isHeadquarters) {
      res.status(403).json({ error: 'Solo Casa Matriz puede gestionar transferencias de stock' });
      return;
    }

    const [transfers, branches, products] = await Promise.all([
      prisma.stockTransfer.findMany({
        where: { franchiseId: franchise.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.tenant.findMany({
        where: { franchiseId: franchise.id, isActive: true },
        select: { id: true, name: true, branchCode: true, isHeadquarters: true },
        orderBy: [{ isHeadquarters: 'desc' }, { name: 'asc' }],
      }),
      prisma.product.findMany({
        where: { tenantId, isActive: true, deletedAt: null, isService: false },
        select: { id: true, name: true, sku: true, stock: true, unit: true },
        orderBy: { name: 'asc' },
        take: 500,
      }),
    ]);

    const branchMap = new Map(branches.map((b) => [b.id, b.name]));
    res.json({
      branches,
      products,
      transfers: transfers.map((t) => ({
        ...t,
        fromTenantName: branchMap.get(t.fromTenantId) ?? 'Sucursal',
        toTenantName: branchMap.get(t.toTenantId) ?? 'Sucursal',
      })),
    });
  } catch (err) {
    console.error('[Franchise transfers GET]', err);
    res.status(500).json({ error: 'Error al cargar transferencias de stock' });
  }
});

// ── POST /api/franchise/transfers — Enviar mercadería entre sucursales de la red ──
router.post('/transfers', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant?.isHeadquarters) {
      res.status(403).json({ error: 'Solo Casa Matriz puede realizar transferencias de stock' });
      return;
    }

    const data = z.object({
      fromTenantId: z.string().min(1),
      toTenantId: z.string().min(1),
      productId: z.string().min(1),
      quantity: z.number().int().positive().max(100000),
      notes: z.string().trim().max(300).optional(),
    }).parse(req.body);

    if (data.fromTenantId === data.toTenantId) {
      res.status(400).json({ error: 'El origen y el destino deben ser sucursales distintas' });
      return;
    }

    const [fromBranch, toBranch, actor] = await Promise.all([
      prisma.tenant.findFirst({ where: { id: data.fromTenantId, franchiseId: franchise.id, isActive: true }, select: { id: true, name: true } }),
      prisma.tenant.findFirst({ where: { id: data.toTenantId, franchiseId: franchise.id, isActive: true }, select: { id: true, name: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    ]);

    if (!fromBranch || !toBranch) {
      res.status(404).json({ error: 'Sucursal de origen o destino no encontrada en tu red' });
      return;
    }

    const sourceProduct = await prisma.product.findFirst({
      where: { id: data.productId, tenantId: fromBranch.id, deletedAt: null },
      include: { category: { select: { name: true, scope: true } } },
    });
    if (!sourceProduct) {
      res.status(404).json({ error: 'Producto no encontrado en la sucursal de origen' });
      return;
    }
    if (sourceProduct.stock < data.quantity) {
      res.status(400).json({ error: `Stock insuficiente en ${fromBranch.name} (disponible: ${sourceProduct.stock})` });
      return;
    }

    const masterId = sourceProduct.masterProductId ?? sourceProduct.id;

    const transfer = await prisma.$transaction(async (tx) => {
      // 1. Descontar stock en origen de forma atómica condicional (evita stock negativo concurrente)
      const dec = await tx.product.updateMany({
        where: { id: sourceProduct.id, tenantId: fromBranch.id, stock: { gte: data.quantity } },
        data: { stock: { decrement: data.quantity } },
      });
      if (dec.count === 0) {
        throw new Error(`Stock insuficiente en ${fromBranch.name} para transferir ${data.quantity} u.`);
      }

      // 2. Buscar o crear producto equivalente en destino y sumar stock
      const destProduct = await tx.product.findFirst({
        where: {
          tenantId: toBranch.id,
          deletedAt: null,
          OR: [
            { id: masterId },
            { masterProductId: masterId },
            ...(sourceProduct.sku ? [{ sku: sourceProduct.sku }] : []),
            { name: sourceProduct.name },
          ],
        },
      });

      if (destProduct) {
        await tx.product.update({
          where: { id: destProduct.id },
          data: { stock: { increment: data.quantity } },
        });
      } else {
        const destCat = sourceProduct.category
          ? await tx.category.upsert({
              where: {
                tenantId_name_scope: {
                  tenantId: toBranch.id,
                  name: sourceProduct.category.name,
                  scope: sourceProduct.category.scope,
                },
              },
              update: {},
              create: {
                tenantId: toBranch.id,
                name: sourceProduct.category.name,
                scope: sourceProduct.category.scope,
              },
            })
          : null;

        await tx.product.create({
          data: {
            tenantId: toBranch.id,
            categoryId: destCat?.id ?? null,
            name: sourceProduct.name,
            description: sourceProduct.description,
            scope: sourceProduct.scope,
            showInMenu: sourceProduct.showInMenu,
            unit: sourceProduct.unit,
            price: sourceProduct.price,
            costPrice: sourceProduct.costPrice,
            stock: data.quantity,
            minStock: sourceProduct.minStock,
            masterProductId: masterId,
            priceLockedByHq: !franchise.allowBranchPriceOverride,
          },
        });
      }

      // 3. Registrar remito interno
      return tx.stockTransfer.create({
        data: {
          franchiseId: franchise.id,
          fromTenantId: fromBranch.id,
          toTenantId: toBranch.id,
          productName: sourceProduct.name,
          masterProductId: masterId,
          sku: sourceProduct.sku,
          quantity: data.quantity,
          notes: data.notes || null,
          createdByName: actor?.name ?? 'Casa Matriz',
        },
      });
    });

    res.status(201).json(transfer);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de transferencia inválidos' }); return; }
    console.error('[Franchise transfers POST]', err);
    res.status(500).json({ error: 'Error al registrar transferencia de stock' });
  }
});

// GET /api/franchise/stock-lookup — Consulta de stock en otras sucursales de la red desde el POS
router.get('/stock-lookup', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) {
      res.json({ branches: [] });
      return;
    }

    const me = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { franchiseId: true },
    });
    if (!me?.franchiseId) {
      res.json({ branches: [] });
      return;
    }

    const siblings = await prisma.tenant.findMany({
      where: { franchiseId: me.franchiseId, isActive: true, id: { not: tenantId } },
      select: { id: true, name: true, phone: true, address: true },
      orderBy: { name: 'asc' },
    });
    if (siblings.length === 0) {
      res.json({ branches: [] });
      return;
    }

    const siblingIds = siblings.map((s) => s.id);
    const matchedProducts = await prisma.product.findMany({
      where: {
        tenantId: { in: siblingIds },
        isActive: true,
        deletedAt: null,
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { sku: { contains: q, mode: 'insensitive' } },
          { barcode: { contains: q, mode: 'insensitive' } },
        ],
      },
      select: {
        id: true,
        tenantId: true,
        name: true,
        sku: true,
        stock: true,
        variants: {
          where: { isActive: true, stock: { gt: 0 } },
          select: { id: true, name: true, stock: true },
        },
      },
      take: 80,
    });

    const byTenant = new Map<string, typeof matchedProducts>();
    for (const p of matchedProducts) {
      const hasAvail = p.variants.length > 0 || p.stock > 0;
      if (!hasAvail) continue;
      const arr = byTenant.get(p.tenantId) ?? [];
      arr.push(p);
      byTenant.set(p.tenantId, arr);
    }

    const branches = siblings
      .filter((s) => byTenant.has(s.id))
      .map((s) => ({
        branchId: s.id,
        branchName: s.name,
        branchPhone: s.phone,
        branchAddress: s.address,
        products: (byTenant.get(s.id) ?? []).map(({ tenantId: _tid, ...rest }) => rest),
      }));

    res.json({ branches });
  } catch (err) {
    console.error('[Franchise stock-lookup GET]', err);
    res.status(500).json({ error: 'Error al consultar stock en otras sucursales' });
  }
});

export default router;
