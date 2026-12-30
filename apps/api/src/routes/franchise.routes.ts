import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireFranchiseAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { realtimeBus } from '../lib/realtime';

const router = Router();
router.use(authenticate, tenantGuard, requireFranchiseAdmin);

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_TTL_MS = 2 * 60 * 1000; // 2 minutos exactos

const joinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de vinculación. Esperá unos minutos antes de volver a intentar.' },
});

function generateInviteCode(): string {
  const bytes = crypto.randomBytes(16);
  let raw = '';
  for (let i = 0; i < 16; i++) {
    raw += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

function normalizeInviteCode(input: string): string {
  const clean = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length === 16) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}`;
  }
  return input.trim().toUpperCase();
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
      franchiseJoinStatus: true,
    },
  });
  const fId = tenant?.franchiseId ?? userFranchiseId ?? null;
  if (!fId) return { tenant, franchise: null };
  const franchise = await prisma.franchise.findUnique({ where: { id: fId } });
  return { tenant, franchise };
}

// ── GET /api/franchise/overview — Dashboard comparativo Multi-Sucursal + Regalías + Solicitudes ──
router.get('/overview', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise) {
      res.json({
        franchise: null,
        isHeadquarters: false,
        joinStatus: null,
        currentTenantId: tenantId,
        branches: [],
        pendingRequests: [],
        connectedStores: [],
        totals: null,
      });
      return;
    }

    const now = new Date();
    const hasValidCode = Boolean(
      franchise.inviteCode &&
      franchise.inviteCodeExpiresAt &&
      franchise.inviteCodeExpiresAt.getTime() > now.getTime(),
    );

    const activeFranchise = {
      ...franchise,
      inviteCode: hasValidCode ? franchise.inviteCode : null,
      inviteCodeExpiresAt: hasValidCode ? franchise.inviteCodeExpiresAt : null,
    };

    const isHq = Boolean(tenant?.isHeadquarters);
    const joinStatus = (tenant?.franchiseJoinStatus ?? 'APPROVED') as 'PENDING' | 'APPROVED';

    // Si es una sucursal (no HQ), devolver vista de vinculación o estado pendiente
    if (!isHq) {
      const hq = await prisma.tenant.findFirst({
        where: { franchiseId: activeFranchise.id, isHeadquarters: true },
        select: { id: true, name: true, slug: true },
      });
      const connectedStores = joinStatus === 'APPROVED'
        ? await prisma.tenant.findMany({
            where: { franchiseId: activeFranchise.id, franchiseJoinStatus: 'APPROVED', isActive: true },
            select: { id: true, name: true, branchCode: true, isHeadquarters: true, address: true },
            orderBy: [{ isHeadquarters: 'desc' }, { name: 'asc' }],
          })
        : [];
      res.json({
        franchise: {
          id: activeFranchise.id,
          name: activeFranchise.name,
          slug: activeFranchise.slug,
          mode: activeFranchise.mode,
          royaltyPercent: activeFranchise.royaltyPercent,
          allowBranchPriceOverride: activeFranchise.allowBranchPriceOverride,
          allowBranchStockOverride: activeFranchise.allowBranchStockOverride,
          shareInventoryBetweenStores: activeFranchise.shareInventoryBetweenStores,
          allowCrossBranchPosSales: activeFranchise.allowCrossBranchPosSales,
          allowBranchStockTransfers: activeFranchise.allowBranchStockTransfers,
          requireTransferConfirmation: activeFranchise.requireTransferConfirmation,
          shareInventoryInOnlineStore: activeFranchise.shareInventoryInOnlineStore,
          inviteCode: null,
          inviteCodeExpiresAt: null,
        },
        isHeadquarters: false,
        joinStatus,
        currentTenantId: tenantId,
        branchCode: tenant?.branchCode ?? null,
        hqName: hq?.name ?? activeFranchise.name,
        branches: [],
        pendingRequests: [],
        connectedStores,
        totals: null,
      });
      return;
    }

    const days = Math.min(365, Math.max(1, Number(req.query.days ?? 30)));
    const since = new Date(Date.now() - days * 86400_000);

    const allTenants = await prisma.tenant.findMany({
      where: { franchiseId: activeFranchise.id },
      select: {
        id: true,
        name: true,
        slug: true,
        branchCode: true,
        isHeadquarters: true,
        franchiseJoinStatus: true,
        address: true,
        phone: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        subscription: {
          select: { plan: true, isActive: true, paymentStatus: true },
        },
      },
      orderBy: [{ isHeadquarters: 'desc' }, { name: 'asc' }],
    });

    const branches = allTenants.filter((t) => t.isHeadquarters || t.franchiseJoinStatus === 'APPROVED');
    const pendingRequests = allTenants
      .filter((t) => !t.isHeadquarters && t.franchiseJoinStatus === 'PENDING')
      .map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        branchCode: t.branchCode,
        address: t.address,
        phone: t.phone,
        subscriptionPlan: t.subscription?.plan ?? null,
        requestedAt: t.updatedAt,
      }));

    const isFranchiseMode = activeFranchise.mode === 'FRANCHISE';
    const royaltyPct = isFranchiseMode ? Number(activeFranchise.royaltyPercent) : 0;

    const branchIds = branches.map((b) => b.id);
    // 5 queries agrupadas en paralelo en lugar de 5*N queries (elimina N+1 al escalar a muchas sucursales)
    const [salesByTenant, expensesByTenant, openRegsByTenant, usersByTenant, productsByTenant] = branchIds.length > 0
      ? await Promise.all([
          prisma.sale.groupBy({
            by: ['tenantId'],
            where: { tenantId: { in: branchIds }, deletedAt: null, createdAt: { gte: since } },
            _sum: { total: true },
            _count: { id: true },
          }),
          prisma.expense.groupBy({
            by: ['tenantId'],
            where: { tenantId: { in: branchIds }, deletedAt: null, date: { gte: since } },
            _sum: { amount: true },
          }),
          prisma.cashRegister.groupBy({
            by: ['tenantId'],
            where: { tenantId: { in: branchIds }, status: 'OPEN' },
            _count: { id: true },
          }),
          prisma.user.groupBy({
            by: ['tenantId'],
            where: { tenantId: { in: branchIds }, isActive: true, deletedAt: null },
            _count: { id: true },
          }),
          prisma.product.groupBy({
            by: ['tenantId'],
            where: { tenantId: { in: branchIds }, isActive: true, deletedAt: null },
            _count: { id: true },
          }),
        ])
      : [[], [], [], [], []];

    const salesMap = new Map(salesByTenant.map((r) => [r.tenantId, { rev: Number(r._sum.total ?? 0), cnt: r._count.id }]));
    const expMap = new Map(expensesByTenant.map((r) => [r.tenantId, Number(r._sum.amount ?? 0)]));
    const regMap = new Map(openRegsByTenant.map((r) => [r.tenantId, r._count.id]));
    const usrMap = new Map(usersByTenant.map((r) => [r.tenantId, r._count.id]));
    const prdMap = new Map(productsByTenant.map((r) => [r.tenantId, r._count.id]));

    const branchMetrics = branches.map((b) => {
      const revenue = salesMap.get(b.id)?.rev ?? 0;
      const salesCount = salesMap.get(b.id)?.cnt ?? 0;
      const expenses = expMap.get(b.id) ?? 0;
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
        salesCount,
        expenses,
        netResult: revenue - expenses,
        royaltyDue,
        openRegisters: regMap.get(b.id) ?? 0,
        activeUsers: usrMap.get(b.id) ?? 0,
        productsCount: prdMap.get(b.id) ?? 0,
      };
    });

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
      joinStatus: 'APPROVED',
      currentTenantId: tenantId,
      branches: branchMetrics,
      pendingRequests,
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
          inviteCode: null,
          inviteCodeExpiresAt: null,
          royaltyPercent: data.mode === 'FRANCHISE' ? data.royaltyPercent : 0,
          allowBranchPriceOverride: data.allowBranchPriceOverride,
          allowBranchStockOverride: data.allowBranchStockOverride,
        },
      });
      await tx.tenant.update({
        where: { id: tenantId },
        data: { franchiseId: created.id, isHeadquarters: true, branchCode: 'HQ', franchiseJoinStatus: 'APPROVED' },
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
      shareInventoryBetweenStores: z.boolean().optional(),
      allowCrossBranchPosSales: z.boolean().optional(),
      allowBranchStockTransfers: z.boolean().optional(),
      requireTransferConfirmation: z.boolean().optional(),
      shareInventoryInOnlineStore: z.boolean().optional(),
    }).parse(req.body);

    const nextMode = data.mode ?? franchise.mode;
    const updated = await prisma.franchise.update({
      where: { id: franchise.id },
      data: {
        ...data,
        ...(nextMode === 'MULTI_BRANCH' ? { royaltyPercent: 0 } : {}),
      },
    });

    // Notificar a todas las tiendas aprobadas de la red para que las nuevas políticas apliquen al instante
    const peers = await prisma.tenant.findMany({
      where: { franchiseId: franchise.id, franchiseJoinStatus: 'APPROVED', isActive: true },
      select: { id: true },
    });
    for (const p of peers) {
      realtimeBus.publish(p.id, 'menu:updated', { entityId: franchise.id });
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

    const expiresAt = new Date(Date.now() + INVITE_CODE_TTL_MS);
    const updated = await prisma.franchise.update({
      where: { id: franchise.id },
      data: { inviteCode: generateInviteCode(), inviteCodeExpiresAt: expiresAt },
      select: { inviteCode: true, inviteCodeExpiresAt: true },
    });
    res.json(updated);
  } catch (err) {
    console.error('[Franchise invite-code POST]', err);
    res.status(500).json({ error: 'Error al generar código de invitación' });
  }
});

// ── POST /api/franchise/join — Solicitar ingreso a una red con código efímero de 2 min (1 solo uso) ──
router.post('/join', joinLimiter, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { inviteCode, branchCode } = z.object({
      inviteCode: z.string().trim().min(8).max(32),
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
      res.status(409).json({ error: 'Este comercio ya pertenece a una red o tiene una solicitud pendiente' });
      return;
    }
    if (!currentTenant.subscription?.isActive) {
      res.status(403).json({ error: 'Cada sucursal debe contar con su propia suscripción activa para vincularse' });
      return;
    }

    const normalizedCode = normalizeInviteCode(inviteCode);
    const franchise = await prisma.franchise.findUnique({
      where: { inviteCode: normalizedCode },
    });
    if (!franchise || !franchise.isActive) {
      res.status(404).json({ error: 'Código inválido o ya utilizado. Pedí uno nuevo al local central.' });
      return;
    }

    if (!franchise.inviteCodeExpiresAt || franchise.inviteCodeExpiresAt.getTime() <= Date.now()) {
      await prisma.franchise.update({
        where: { id: franchise.id },
        data: { inviteCode: null, inviteCodeExpiresAt: null },
      }).catch(() => {});
      res.status(410).json({ error: 'El código venció (dura 2 minutos). Pedí uno nuevo al local central.' });
      return;
    }

    const existingBranches = await prisma.tenant.count({ where: { franchiseId: franchise.id } });
    const assignedCode = (branchCode?.trim() || `SUC-${String(existingBranches + 1).padStart(2, '0')}`).toUpperCase();

    // Quemar el código de inmediato (1 solo uso) y dejar la tienda en PENDING hasta aprobación de la central
    await prisma.$transaction([
      prisma.franchise.update({
        where: { id: franchise.id },
        data: { inviteCode: null, inviteCodeExpiresAt: null },
      }),
      prisma.tenant.update({
        where: { id: tenantId },
        data: {
          franchiseId: franchise.id,
          isHeadquarters: false,
          branchCode: assignedCode,
          franchiseJoinStatus: 'PENDING',
        },
      }),
    ]);

    const hqTenant = await prisma.tenant.findFirst({
      where: { franchiseId: franchise.id, isHeadquarters: true, isActive: true },
      select: { id: true },
    });
    if (hqTenant) {
      realtimeBus.publish(hqTenant.id, 'menu:updated', { entityId: tenantId });
    }

    res.json({
      ok: true,
      status: 'PENDING',
      franchiseName: franchise.name,
      branchCode: assignedCode,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Ingresá un código de invitación válido' }); return; }
    console.error('[Franchise join POST]', err);
    res.status(500).json({ error: 'Error al enviar solicitud de vinculación' });
  }
});

// ── POST /api/franchise/requests/:branchId/approve — Aprobar ingreso de una tienda pendiente (solo HQ) ──
router.post('/requests/:branchId/approve', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { branchId } = req.params;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant?.isHeadquarters) {
      res.status(403).json({ error: 'Solo el local central puede aprobar solicitudes' });
      return;
    }

    const target = await prisma.tenant.findFirst({
      where: { id: branchId, franchiseId: franchise.id, franchiseJoinStatus: 'PENDING' },
      select: { id: true, name: true },
    });
    if (!target) {
      res.status(404).json({ error: 'Solicitud pendiente no encontrada' });
      return;
    }

    await prisma.tenant.update({
      where: { id: target.id },
      data: { franchiseJoinStatus: 'APPROVED' },
    });

    const peers = await prisma.tenant.findMany({
      where: { franchiseId: franchise.id, franchiseJoinStatus: 'APPROVED', isActive: true },
      select: { id: true },
    });
    for (const p of peers) {
      realtimeBus.publish(p.id, 'menu:updated', { entityId: target.id });
    }

    res.json({ ok: true, approvedTenantId: target.id, approvedTenantName: target.name });
  } catch (err) {
    console.error('[Franchise approve POST]', err);
    res.status(500).json({ error: 'No se pudo aprobar la solicitud' });
  }
});

// ── POST /api/franchise/requests/:branchId/reject — Rechazar o cancelar solicitud pendiente ──
router.post('/requests/:branchId/reject', async (req: Request, res: Response) => {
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
      res.status(403).json({ error: 'No tenés permiso para rechazar esta solicitud' });
      return;
    }

    const target = await prisma.tenant.findFirst({
      where: { id: branchId, franchiseId: franchise.id, franchiseJoinStatus: 'PENDING' },
      select: { id: true },
    });
    if (!target) {
      res.status(404).json({ error: 'Solicitud pendiente no encontrada' });
      return;
    }

    await prisma.tenant.update({
      where: { id: target.id },
      data: { franchiseId: null, branchCode: null, franchiseJoinStatus: 'APPROVED' },
    });

    const hq = await prisma.tenant.findFirst({
      where: { franchiseId: franchise.id, isHeadquarters: true },
      select: { id: true },
    });
    if (hq) {
      realtimeBus.publish(hq.id, 'menu:updated', { entityId: target.id });
      realtimeBus.publish(hq.id, 'tenant:updated', { entityId: target.id });
    }
    realtimeBus.publish(target.id, 'menu:updated', { entityId: target.id });
    realtimeBus.publish(target.id, 'tenant:updated', { entityId: target.id });

    res.json({ ok: true });
  } catch (err) {
    console.error('[Franchise reject POST]', err);
    res.status(500).json({ error: 'No se pudo rechazar la solicitud' });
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

    const peersBeforeUnlink = await prisma.tenant.findMany({
      where: { franchiseId: franchise.id, isActive: true },
      select: { id: true },
    });

    await prisma.tenant.update({
      where: { id: target.id },
      data: { franchiseId: null, branchCode: null, franchiseJoinStatus: 'APPROVED' },
    });

    // Notificar en tiempo real a toda la red y a la tienda desvinculada:
    // al no haber copias, los productos de la otra tienda desaparecen instantáneamente.
    for (const p of peersBeforeUnlink) {
      realtimeBus.publish(p.id, 'menu:updated', { entityId: target.id });
      realtimeBus.publish(p.id, 'tenant:updated', { entityId: target.id });
    }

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

// ── POST /api/franchise/catalog/sync — El inventario compartido ahora es 100% dinámico en vivo ──
router.post('/catalog/sync', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    dynamic: true,
    message: 'El inventario compartido funciona 100% en tiempo real entre todas las tiendas aprobadas de la red.',
  });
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

// Helper interno para acreditar stock en destino (usado en transferencia directa o al confirmar recepción)
async function creditTransferredStockTx(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  toTenantId: string,
  sourceProduct: {
    id: string;
    name: string;
    sku: string | null;
    description: string | null;
    scope: string;
    showInMenu: boolean;
    unit: string;
    imageUrl: string | null;
    price: any;
    costPrice: any;
    minStock: any;
    category: { name: string; scope: string } | null;
  },
  quantity: number,
) {
  const destProduct = await tx.product.findFirst({
    where: {
      tenantId: toTenantId,
      deletedAt: null,
      OR: [
        ...(sourceProduct.sku ? [{ sku: sourceProduct.sku }] : []),
        { name: { equals: sourceProduct.name, mode: 'insensitive' } },
      ],
    },
  });

  if (destProduct) {
    await tx.product.update({
      where: { id: destProduct.id },
      data: { stock: { increment: quantity }, isActive: true },
    });
    return;
  }

  const destCat = sourceProduct.category
    ? await tx.category.upsert({
        where: {
          tenantId_name_scope: {
            tenantId: toTenantId,
            name: sourceProduct.category.name,
            scope: sourceProduct.category.scope,
          },
        },
        update: {},
        create: {
          tenantId: toTenantId,
          name: sourceProduct.category.name,
          scope: sourceProduct.category.scope,
        },
      })
    : null;

  let safeSku: string | null = sourceProduct.sku ?? null;
  if (safeSku) {
    const skuConflict = await tx.product.findFirst({
      where: { tenantId: toTenantId, sku: safeSku },
      select: { id: true },
    });
    if (skuConflict) safeSku = null;
  }

  await tx.product.create({
    data: {
      tenantId: toTenantId,
      categoryId: destCat?.id ?? null,
      name: sourceProduct.name,
      sku: safeSku,
      description: sourceProduct.description,
      scope: sourceProduct.scope,
      showInMenu: sourceProduct.showInMenu,
      unit: sourceProduct.unit,
      imageUrl: sourceProduct.imageUrl,
      price: sourceProduct.price,
      costPrice: sourceProduct.costPrice,
      stock: quantity,
      minStock: sourceProduct.minStock,
    },
  });
}

// ── GET /api/franchise/transfers — Resumen unificado de Movimientos (transferencias + ventas cruzadas) ──
router.get('/transfers', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant || (!tenant.isHeadquarters && tenant.franchiseJoinStatus !== 'APPROVED')) {
      res.status(403).json({ error: 'No tenés acceso a los movimientos de la red' });
      return;
    }

    const isHq = Boolean(tenant.isHeadquarters);
    const branches = await prisma.tenant.findMany({
      where: { franchiseId: franchise.id, franchiseJoinStatus: 'APPROVED', isActive: true },
      select: { id: true, name: true, branchCode: true, isHeadquarters: true },
      orderBy: [{ isHeadquarters: 'desc' }, { name: 'asc' }],
    });
    const branchIds = branches.map((b) => b.id);

    const [transfers, products] = await Promise.all([
      prisma.stockTransfer.findMany({
        where: {
          franchiseId: franchise.id,
          ...(isHq ? {} : { OR: [{ fromTenantId: tenantId }, { toTenantId: tenantId }] }),
        },
        orderBy: { createdAt: 'desc' },
        take: 120,
      }),
      prisma.product.findMany({
        where: {
          tenantId: { in: branchIds },
          isActive: true,
          deletedAt: null,
          isService: false,
          stock: { gt: 0 },
        },
        select: { id: true, tenantId: true, name: true, sku: true, stock: true, unit: true },
        orderBy: { name: 'asc' },
        take: 1000,
      }),
    ]);

    const branchMap = new Map(branches.map((b) => [b.id, b.name]));
    const mapped = transfers.map((t) => ({
      ...t,
      amount: t.amount !== null && t.amount !== undefined ? Number(t.amount) : null,
      fromTenantName: branchMap.get(t.fromTenantId) ?? 'Tienda',
      toTenantName: branchMap.get(t.toTenantId) ?? 'Tienda',
    }));

    const summary = mapped.reduce(
      (acc, m) => {
        if (m.type === 'CROSS_SALE') {
          acc.crossSalesCount += 1;
          acc.crossSalesUnits += m.quantity;
          acc.crossSalesAmount += m.amount ?? 0;
        } else {
          acc.totalTransfers += 1;
          if (m.status === 'IN_TRANSIT') acc.inTransitCount += 1;
        }
        return acc;
      },
      { totalTransfers: 0, inTransitCount: 0, crossSalesCount: 0, crossSalesUnits: 0, crossSalesAmount: 0 },
    );

    res.json({
      branches,
      products,
      transfers: mapped,
      summary,
      canCreateTransfer: isHq || franchise.allowBranchStockTransfers,
      requireTransferConfirmation: franchise.requireTransferConfirmation,
    });
  } catch (err) {
    console.error('[Franchise transfers GET]', err);
    res.status(500).json({ error: 'Error al cargar movimientos de stock' });
  }
});

// ── POST /api/franchise/transfers — Mover mercadería entre tiendas de la red (directa o en tránsito) ──
router.post('/transfers', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant) {
      res.status(403).json({ error: 'No pertenecés a una red activa' });
      return;
    }

    const isHq = Boolean(tenant.isHeadquarters);
    if (!isHq && (!franchise.allowBranchStockTransfers || tenant.franchiseJoinStatus !== 'APPROVED')) {
      res.status(403).json({ error: 'Solo el local central puede iniciar transferencias (activá la política para habilitar sucursales)' });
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
      res.status(400).json({ error: 'El origen y el destino deben ser tiendas distintas' });
      return;
    }
    if (!isHq && data.fromTenantId !== tenantId && data.toTenantId !== tenantId) {
      res.status(403).json({ error: 'Una sucursal solo puede mover stock desde o hacia su propio local' });
      return;
    }

    const [fromBranch, toBranch, actor] = await Promise.all([
      prisma.tenant.findFirst({ where: { id: data.fromTenantId, franchiseId: franchise.id, franchiseJoinStatus: 'APPROVED', isActive: true }, select: { id: true, name: true } }),
      prisma.tenant.findFirst({ where: { id: data.toTenantId, franchiseId: franchise.id, franchiseJoinStatus: 'APPROVED', isActive: true }, select: { id: true, name: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    ]);

    if (!fromBranch || !toBranch) {
      res.status(404).json({ error: 'Tienda de origen o destino no encontrada en tu red' });
      return;
    }

    const sourceProduct = await prisma.product.findFirst({
      where: { id: data.productId, tenantId: fromBranch.id, deletedAt: null },
      include: { category: { select: { name: true, scope: true } } },
    });
    if (!sourceProduct) {
      res.status(404).json({ error: 'Producto no encontrado en la tienda de origen' });
      return;
    }
    if (Number(sourceProduct.stock) < data.quantity) {
      res.status(400).json({ error: `Stock insuficiente en ${fromBranch.name} (disponible: ${Number(sourceProduct.stock)})` });
      return;
    }

    const requiresConfirm = Boolean(franchise.requireTransferConfirmation);

    const transfer = await prisma.$transaction(async (tx) => {
      // 1. Descontar stock en origen de forma atómica condicional
      const dec = await tx.product.updateMany({
        where: { id: sourceProduct.id, tenantId: fromBranch.id, stock: { gte: data.quantity } },
        data: { stock: { decrement: data.quantity } },
      });
      if (dec.count === 0) {
        throw new Error(`Stock insuficiente en ${fromBranch.name} para transferir ${data.quantity} u.`);
      }

      // 2. Si es directa (sin confirmación), sumar en destino al instante
      if (!requiresConfirm) {
        await creditTransferredStockTx(tx, toBranch.id, sourceProduct, data.quantity);
      }

      // 3. Registrar movimiento
      return tx.stockTransfer.create({
        data: {
          franchiseId: franchise.id,
          fromTenantId: fromBranch.id,
          toTenantId: toBranch.id,
          type: 'TRANSFER',
          status: requiresConfirm ? 'IN_TRANSIT' : 'COMPLETED',
          productName: sourceProduct.name,
          sourceProductId: sourceProduct.id,
          sku: sourceProduct.sku,
          quantity: data.quantity,
          notes: data.notes || null,
          createdByName: actor?.name ?? tenant.name,
          confirmedAt: requiresConfirm ? null : new Date(),
          confirmedByName: requiresConfirm ? null : (actor?.name ?? tenant.name),
        },
      });
    });

    realtimeBus.publish(fromBranch.id, 'menu:updated', { entityId: transfer.id });
    realtimeBus.publish(toBranch.id, 'menu:updated', { entityId: transfer.id });

    res.status(201).json(transfer);
  } catch (err: any) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de transferencia inválidos' }); return; }
    if (err instanceof Error && err.message.startsWith('Stock insuficiente')) {
      res.status(400).json({ error: err.message });
      return;
    }
    console.error('[Franchise transfers POST]', err);
    res.status(500).json({ error: 'Error al registrar movimiento de stock' });
  }
});

// ── POST /api/franchise/transfers/:id/confirm — Confirmar recepción de envío "En tránsito" ──
router.post('/transfers/:id/confirm', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant) { res.status(403).json({ error: 'No autorizado' }); return; }

    const transfer = await prisma.stockTransfer.findFirst({
      where: { id: req.params.id, franchiseId: franchise.id, type: 'TRANSFER', status: 'IN_TRANSIT' },
    });
    if (!transfer) {
      res.status(404).json({ error: 'Envío en tránsito no encontrado o ya confirmado' });
      return;
    }
    if (!tenant.isHeadquarters && transfer.toTenantId !== tenantId) {
      res.status(403).json({ error: 'Solo la tienda destino o el local central pueden confirmar la recepción' });
      return;
    }

    const [sourceProduct, actor] = await Promise.all([
      transfer.sourceProductId
        ? prisma.product.findUnique({
            where: { id: transfer.sourceProductId },
            include: { category: { select: { name: true, scope: true } } },
          })
        : null,
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    ]);

    const updated = await prisma.$transaction(async (tx) => {
      const claim = await tx.stockTransfer.updateMany({
        where: { id: transfer.id, status: 'IN_TRANSIT' },
        data: {
          status: 'COMPLETED',
          confirmedAt: new Date(),
          confirmedByName: actor?.name ?? tenant.name,
        },
      });
      if (claim.count === 0) throw new Error('ALREADY_HANDLED');

      if (sourceProduct) {
        await creditTransferredStockTx(tx, transfer.toTenantId, sourceProduct, transfer.quantity);
      } else {
        const fallback = await tx.product.findFirst({
          where: { tenantId: transfer.toTenantId, deletedAt: null, name: { equals: transfer.productName, mode: 'insensitive' } },
        });
        if (fallback) {
          await tx.product.update({ where: { id: fallback.id }, data: { stock: { increment: transfer.quantity } } });
        }
      }
      return tx.stockTransfer.findUnique({ where: { id: transfer.id } });
    });

    realtimeBus.publish(transfer.fromTenantId, 'menu:updated', { entityId: transfer.id });
    realtimeBus.publish(transfer.toTenantId, 'menu:updated', { entityId: transfer.id });

    res.json(updated);
  } catch (err: any) {
    if (err?.message === 'ALREADY_HANDLED') { res.status(409).json({ error: 'Esta transferencia ya fue procesada' }); return; }
    console.error('[Franchise transfer confirm POST]', err);
    res.status(500).json({ error: 'Error al confirmar recepción' });
  }
});

// ── POST /api/franchise/transfers/:id/cancel — Cancelar envío en tránsito y devolver stock al origen ──
router.post('/transfers/:id/cancel', async (req: Request, res: Response) => {
  try {
    const { tenantId, franchiseId: jwtFranchiseId } = req.user!;
    const { tenant, franchise } = await resolveContext(tenantId, jwtFranchiseId);
    if (!franchise || !tenant) { res.status(403).json({ error: 'No autorizado' }); return; }

    const transfer = await prisma.stockTransfer.findFirst({
      where: { id: req.params.id, franchiseId: franchise.id, type: 'TRANSFER', status: 'IN_TRANSIT' },
    });
    if (!transfer) {
      res.status(404).json({ error: 'Envío en tránsito no encontrado' });
      return;
    }
    if (!tenant.isHeadquarters && transfer.fromTenantId !== tenantId && transfer.toTenantId !== tenantId) {
      res.status(403).json({ error: 'No tenés permiso para cancelar este envío' });
      return;
    }

    await prisma.$transaction(async (tx) => {
      const claim = await tx.stockTransfer.updateMany({
        where: { id: transfer.id, status: 'IN_TRANSIT' },
        data: { status: 'CANCELLED' },
      });
      if (claim.count === 0) throw new Error('ALREADY_HANDLED');

      if (transfer.sourceProductId) {
        await tx.product.updateMany({
          where: { id: transfer.sourceProductId, tenantId: transfer.fromTenantId },
          data: { stock: { increment: transfer.quantity } },
        });
      }
    });

    realtimeBus.publish(transfer.fromTenantId, 'menu:updated', { entityId: transfer.id });
    realtimeBus.publish(transfer.toTenantId, 'menu:updated', { entityId: transfer.id });

    res.json({ ok: true });
  } catch (err: any) {
    if (err?.message === 'ALREADY_HANDLED') { res.status(409).json({ error: 'Esta transferencia ya fue procesada' }); return; }
    console.error('[Franchise transfer cancel POST]', err);
    res.status(500).json({ error: 'Error al cancelar transferencia' });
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
      const hasAvail = p.variants.length > 0 || Number(p.stock) > 0;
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
