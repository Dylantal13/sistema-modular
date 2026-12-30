import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { authenticate, requireSuperAdmin } from '../middleware/auth';
import { FEATURE_FLAGS, applyPlanToTenant, syncAllTenantFeatures } from '../services/plan.service';

import { resolvePlanTier } from '../lib/plan-catalog';
import { getTelegramConfigStatus, sendTelegramTestMessage } from '../lib/telegram';
import { evaluateBillingStatus } from '../lib/billing-status';
import { getPlatformPricing, mergePlatformPricing, buildSubscriptionFlagsForPlan, resolveCustomModulesWithDeps } from '../lib/pricing-config';
import { realtimeBus } from '../lib/realtime';
import { perfMonitor } from '../lib/perf-monitor';

const router = Router();

const telegramTestLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas pruebas de Telegram. Esperá un minuto.' },
});

const platformLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de login. Intenta de nuevo en 15 minutos.' },
});

// ─────────────────────────────────────────────────────────────────────────────
// Helpers de validación resilientes
// ─────────────────────────────────────────────────────────────────────────────

const SUBSCRIPTION_SELECT = {
  id: true,
  plan: true,
  planId: true,
  isActive: true,
  price: true,
  currency: true,
  paymentStatus: true,
  lastPaymentDate: true,
  paymentDueDate: true,
  hasPOS: true,
  hasBilling: true,
  hasStats: true,
  hasCashRegister: true,
  hasSuppliers: true,
  hasExpenses: true,
  hasQuotes: true,
  hasReturns: true,
  hasCRM: true,
  hasCreditAccount: true,
  hasFinancialReports: true,
  hasAutoPurchases: true,
  hasNotifications: true,
  hasBarcodeScanner: true,
  hasPaymentGateway: true,
  hasEcommerce: true,
  hasRoutes: true,
  hasAppointments: true,
  hasMobileApp: true,
  hasLiveDashboard: true,
  hasWhatsapp: true,
  hasExpiry: true,
  hasMenu: true,
  hasOnlineOrders: true,
  hasTables: true,
  hasHR: true,
  hasFranchise: true,
  startsAt: true,
  expiresAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const flexibleDateSchema = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    // Soporta "YYYY-MM-DD" o ISO datetime completo
    const parsed = new Date(trimmed.length === 10 ? `${trimmed}T12:00:00.000Z` : trimmed);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return val;
}, z.date().nullable().optional());

const nullableNumberSchema = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const num = Number(val);
  return isNaN(num) ? val : num;
}, z.number().min(0).nullable().optional());

function formatZodError(err: z.ZodError): string {
  const first = err.errors[0];
  if (!first) return 'Datos inválidos';
  const field = first.path.join('.');
  return field ? `Campo inválido (${field}): ${first.message}` : `Datos inválidos: ${first.message}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/platform/login — Login de super admin de plataforma
// ─────────────────────────────────────────────────────────────────────────────

const platformLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

router.post('/login', platformLoginLimiter, async (req: Request, res: Response) => {
  try {
    const { email, password } = platformLoginSchema.parse(req.body);

    const admin = await prisma.platformAdmin.findUnique({ where: { email } });
    if (!admin || !admin.isActive) {
      res.status(401).json({ error: 'Credenciales inválidas' });
      return;
    }

    const valid = await bcrypt.compare(password, admin.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Credenciales inválidas' });
      return;
    }

    const token = jwt.sign(
      { userId: admin.id, isSuperAdmin: true },
      process.env.API_SECRET_KEY as string,
      { expiresIn: '8h', algorithm: 'HS256' },
    );

    const isProd = process.env.NODE_ENV === 'production';
    const rawHost = (req.headers.host || '').toLowerCase();
    const originHeader = req.headers.origin;
    const reqHost = ((req.headers['x-forwarded-host'] as string | undefined) || rawHost).split(',')[0].trim().toLowerCase();
    let sameSite: 'lax' | 'none' = isProd ? 'none' : 'lax';
    if (
      !originHeader ||
      rawHost.startsWith('prisma-pos-api') ||
      rawHost.startsWith('api:') ||
      rawHost === 'api' ||
      rawHost.startsWith('localhost') ||
      rawHost.startsWith('127.0.0.1')
    ) {
      sameSite = 'lax';
    } else {
      try {
        if (new URL(originHeader).host.toLowerCase() === reqHost) sameSite = 'lax';
      } catch { /* ignore */ }
    }
    res.cookie('sm_platform_session', token, {
      httpOnly: true,
      secure: isProd,
      sameSite,
      path: '/',
      maxAge: 8 * 60 * 60 * 1000,
    });

    res.json({
      token,
      user: { id: admin.id, name: admin.name, email: admin.email, isSuperAdmin: true },
    });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: formatZodError(err), details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/platform/logout — Limpia la cookie HttpOnly de Super Admin
// ─────────────────────────────────────────────────────────────────────────────

router.post('/logout', (_req: Request, res: Response) => {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie('sm_platform_session', { path: '/', httpOnly: true, secure: isProd, sameSite: 'lax' });
  res.clearCookie('sm_platform_session', { path: '/', httpOnly: true, secure: isProd, sameSite: 'none' });
  res.clearCookie('platform_token', { path: '/' });
  res.json({ ok: true });
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/platform/me — Datos del super admin autenticado
// ─────────────────────────────────────────────────────────────────────────────

router.get('/me', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const admin = await prisma.platformAdmin.findUnique({
      where: { id: req.user!.userId },
      select: { id: true, name: true, email: true, isActive: true },
    });
    if (!admin) {
      res.status(404).json({ error: 'Super admin no encontrado' });
      return;
    }
    res.json({ user: { ...admin, isSuperAdmin: true } });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/platform/stats — Estadísticas globales + MRR + salud del sistema
// ─────────────────────────────────────────────────────────────────────────────

const IS_DEMO_TENANT_WHERE = {
  OR: [
    { slug: { contains: 'demo', mode: 'insensitive' as const } },
    { email: { endsWith: '.local', mode: 'insensitive' as const } },
    { name: { contains: 'demo', mode: 'insensitive' as const } },
    { slug: { in: ['pesca-del-sur', 'prueba', 'test'] } },
  ],
};
const NON_DEMO_TENANT_WHERE = { NOT: IS_DEMO_TENANT_WHERE };

router.get('/stats', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [
      totalTenants,
      activeTenants,
      demoTenantsCount,
      tenantCountByPlan,
      totalRevenue,
      revenueThisMonth,
      pendingPayments,
      mrrAggregate,
      totalUsers,
      totalProducts,
      totalSales,
      totalMenuOrders,
      totalAuditLogs,
      recentTenants,
      monthSalesByTenant,
    ] = await Promise.all([
      prisma.tenant.count({ where: NON_DEMO_TENANT_WHERE }),
      prisma.tenant.count({ where: { isActive: true, ...NON_DEMO_TENANT_WHERE } }),
      prisma.tenant.count({ where: IS_DEMO_TENANT_WHERE }),
      prisma.subscription.groupBy({
        by: ['plan'],
        where: { tenant: NON_DEMO_TENANT_WHERE },
        _count: { plan: true },
      }),
      prisma.sale.aggregate({
        _sum: { total: true },
        where: { deletedAt: null, tenant: NON_DEMO_TENANT_WHERE },
      }),
      prisma.sale.aggregate({
        _sum: { total: true },
        where: { createdAt: { gte: startOfMonth }, deletedAt: null, tenant: NON_DEMO_TENANT_WHERE },
      }),
      prisma.subscription.count({
        where: {
          tenant: NON_DEMO_TENANT_WHERE,
          OR: [
            { paymentStatus: 'overdue' },
            { paymentStatus: 'pending', paymentDueDate: { lt: now } },
          ],
        },
      }),
      prisma.subscription.aggregate({
        _sum: { price: true },
        where: { isActive: true, tenant: { isActive: true, ...NON_DEMO_TENANT_WHERE } },
      }),
      prisma.user.count({ where: { deletedAt: null, tenant: NON_DEMO_TENANT_WHERE } }),
      prisma.product.count({ where: { deletedAt: null, tenant: NON_DEMO_TENANT_WHERE } }),
      prisma.sale.count({ where: { deletedAt: null, tenant: NON_DEMO_TENANT_WHERE } }),
      prisma.menuOrder.count({ where: { tenant: NON_DEMO_TENANT_WHERE } }),
      prisma.auditLog.count({ where: { tenant: NON_DEMO_TENANT_WHERE } }),
      prisma.tenant.findMany({
        where: NON_DEMO_TENANT_WHERE,
        take: 8,
        orderBy: { createdAt: 'desc' },
        include: {
          plan: { select: { id: true, name: true } },
          subscription: {
            select: { plan: true, paymentStatus: true, price: true, isActive: true, hasMenu: true },
          },
          _count: { select: { users: true, products: true, sales: true } },
        },
      }),
      prisma.sale.groupBy({
        by: ['tenantId'],
        where: { createdAt: { gte: startOfMonth }, deletedAt: null, tenant: NON_DEMO_TENANT_WHERE },
        _sum: { total: true },
        _count: { id: true },
        orderBy: { _sum: { total: 'desc' } },
        take: 5,
      }),
    ]);

    // Enriquecer topTenants con nombres
    const topIds = monthSalesByTenant.map((m) => m.tenantId);
    const topTenantRecords = topIds.length > 0
      ? await prisma.tenant.findMany({
          where: { id: { in: topIds } },
          select: { id: true, name: true, slug: true },
        })
      : [];
    const topMap = new Map(topTenantRecords.map((t) => [t.id, t]));

    const mem = process.memoryUsage();

    res.json({
      totalTenants,
      activeTenants,
      inactiveTenants: totalTenants - activeTenants,
      demoTenantsCount,
      tenantCountByPlan: tenantCountByPlan.map((g) => ({ plan: g.plan, count: g._count.plan })),
      totalRevenue: Number(totalRevenue._sum.total ?? 0),
      revenueThisMonth: Number(revenueThisMonth._sum.total ?? 0),
      mrr: Number(mrrAggregate._sum.price ?? 0),
      pendingPayments,
      globalCounts: {
        users: totalUsers,
        products: totalProducts,
        sales: totalSales,
        menuOrders: totalMenuOrders,
        auditLogs: totalAuditLogs,
      },
      systemHealth: {
        status: 'ok',
        uptimeSeconds: Math.floor(process.uptime()),
        memoryRssMb: Math.round(mem.rss / 1024 / 1024),
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
        nodeVersion: process.version,
        serverTime: new Date().toISOString(),
      },
      topTenants: monthSalesByTenant.map((m) => {
        const t = topMap.get(m.tenantId);
        return {
          tenantId: m.tenantId,
          name: t?.name ?? 'Desconocido',
          slug: t?.slug ?? '',
          salesCount: m._count.id,
          monthRevenue: Number(m._sum.total ?? 0),
        };
      }),
      recentTenants: recentTenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        email: t.email,
        isActive: t.isActive,
        createdAt: t.createdAt,
        plan: resolvePlanTier(t.subscription?.plan ?? t.plan?.name).key,
        paymentStatus: t.subscription?.paymentStatus ?? 'pending',
        price: Number(t.subscription?.price ?? 0),
        subscriptionActive: t.subscription?.isActive ?? false,
        userCount: t._count.users,
        productCount: t._count.products,
        saleCount: t._count.sales,
      })),
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/platform/tenants — Listado de todos los tenants con paginación y filtros
// ─────────────────────────────────────────────────────────────────────────────

router.get('/tenants', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 15));
    const search = (req.query.search as string) || '';
    const status = req.query.status as string | undefined;
    const plan = req.query.plan as string | undefined;
    const paymentStatus = req.query.paymentStatus as string | undefined;
    const includeDemos = req.query.includeDemos === 'true';

    const andConditions: any[] = [];
    if (!includeDemos) {
      andConditions.push(NON_DEMO_TENANT_WHERE);
    }
    if (search) {
      andConditions.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { slug: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ],
      });
    }
    const where: any = andConditions.length > 0 ? { AND: andConditions } : {};
    if (status === 'active') where.isActive = true;
    if (status === 'inactive') where.isActive = false;
    if (plan || paymentStatus) {
      where.subscription = {};
      if (plan) where.subscription.plan = plan;
      if (paymentStatus) where.subscription.paymentStatus = paymentStatus;
    }

    const [tenants, total] = await Promise.all([
      prisma.tenant.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          plan: { select: { id: true, name: true, monthlyPrice: true } },
          subscription: { select: SUBSCRIPTION_SELECT },
          _count: { select: { users: true, products: true, sales: true } },
        },
      }),
      prisma.tenant.count({ where }),
    ]);

    const mapped = tenants.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      email: t.email,
      phone: t.phone,
      address: t.address,
      isActive: t.isActive,
      planId: t.planId,
      planName: t.plan?.name ?? null,
      createdAt: t.createdAt,
      subscription: t.subscription
        ? {
            ...t.subscription,
            price: t.subscription.price != null ? Number(t.subscription.price) : null,
            billingStatus: evaluateBillingStatus(t.subscription),
          }
        : null,
      stats: {
        users: t._count.users,
        products: t._count.products,
        sales: t._count.sales,
      },
    }));

    res.json({ tenants: mapped, total, page, limit, totalPages: Math.ceil(total / limit) });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/platform/tenants — Crear nuevo cliente + admin inicial desde Super Admin
// ─────────────────────────────────────────────────────────────────────────────

const createTenantSchema = z.object({
  name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres').max(120),
  slug: z.string().min(2).max(80).regex(/^[a-z0-9-]+$/, 'El slug solo puede tener minúsculas, números y guiones'),
  email: z.string().email('Email de negocio inválido'),
  phone: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  businessProfile: z.enum(['RETAIL', 'GASTRONOMY', 'SERVICES', 'HYBRID']).optional(),
  adminName: z.string().min(2, 'Nombre del administrador requerido'),
  adminEmail: z.string().email('Email del administrador inválido'),
  adminPassword: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres'),
  planId: z.string().optional().nullable(),
  preset: z.enum(['FULL', 'MENU_ONLY', 'BASIC_POS']).optional(),
  featureFlags: z.record(z.boolean()).optional(),
  price: nullableNumberSchema,
});

router.post('/tenants', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = createTenantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error), details: parsed.error.errors });
      return;
    }

    const d = parsed.data;
    const existingSlug = await prisma.tenant.findUnique({ where: { slug: d.slug } });
    if (existingSlug) {
      res.status(409).json({ error: `Ya existe un cliente con el slug "${d.slug}"` });
      return;
    }

    const passwordHash = await bcrypt.hash(d.adminPassword, 10);

    // Determinar flags iniciales
    let subFlags: Record<string, boolean> = {};
    let subPrice: number | null = d.price ?? null;
    let planEnum: 'FREE' | 'MENU_ONLY' | 'BASIC' | 'PLUS' | 'PRO' | 'CUSTOM' | 'ENTERPRISE' = 'CUSTOM';

    if (d.planId) {
      const plan = await prisma.plan.findUnique({ where: { id: d.planId } });
      if (plan) {
        for (const f of FEATURE_FLAGS) subFlags[f] = (plan as any)[f] === true;
        if (subPrice === null) subPrice = Number(plan.monthlyPrice);
        const normPlan = (plan.name || '').toUpperCase().trim();
        if (normPlan.includes('MENÚ') || normPlan.includes('MENU')) planEnum = 'MENU_ONLY';
        else if (normPlan.includes('PRO') || normPlan.includes('EMPRESARIAL')) planEnum = 'PRO';
        else if (normPlan.includes('PLUS')) planEnum = 'PLUS';
        else if (normPlan.includes('PERS') || normPlan.includes('CUSTOM')) planEnum = 'CUSTOM';
        else planEnum = 'BASIC';
      }
    } else if (d.preset === 'MENU_ONLY') {
      subFlags = { hasMenu: true };
      planEnum = 'MENU_ONLY';
    } else if (d.preset === 'FULL') {
      for (const f of FEATURE_FLAGS) subFlags[f] = true;
      planEnum = 'CUSTOM';
    } else {
      subFlags = { hasPOS: true, hasCashRegister: true, hasStats: true };
      planEnum = 'CUSTOM';
    }

    if (d.featureFlags) {
      for (const f of FEATURE_FLAGS) {
        if (typeof d.featureFlags[f] === 'boolean') {
          subFlags[f] = d.featureFlags[f];
        }
      }
      // Si se eligieron módulos a medida sin plan fijo del catálogo, SIEMPRE es Plan Pers. (CUSTOM)
      if (!d.planId) {
        planEnum = 'CUSTOM';
      }
    }

    const effectiveProfile = d.businessProfile ?? 'RETAIL';

    const created = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: d.name.trim(),
          slug: d.slug.trim().toLowerCase(),
          email: d.email.trim(),
          phone: d.phone?.trim() || null,
          address: d.address?.trim() || null,
          businessProfile: effectiveProfile,
          posCatalogSource: effectiveProfile === 'GASTRONOMY' ? 'MENU' : 'INVENTORY',
          planId: d.planId || null,
          isActive: true,
        },
      });

      await tx.user.create({
        data: {
          tenantId: tenant.id,
          name: d.adminName.trim(),
          email: d.adminEmail.trim().toLowerCase(),
          passwordHash,
          role: 'ADMIN',
          isActive: true,
        },
      });

      await tx.subscription.create({
        data: {
          tenantId: tenant.id,
          plan: planEnum,
          planId: d.planId || null,
          isActive: true,
          price: subPrice,
          paymentStatus: 'paid',
          ...subFlags,
        },
      });

      return tenant;
    });

    res.status(201).json(created);
  } catch (err: any) {
    if (err?.code === 'P2002') {
      res.status(409).json({ error: 'Ya existe un registro con esos datos únicos (slug o email)' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error al crear el cliente' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/platform/tenants/:id — Detalle completo de un tenant
// ─────────────────────────────────────────────────────────────────────────────

router.get('/tenants/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.params.id },
      include: {
        plan: { select: { id: true, name: true, monthlyPrice: true } },
        subscription: { select: SUBSCRIPTION_SELECT },
        _count: {
          select: {
            users: true,
            products: true,
            sales: true,
            purchases: true,
            expenses: true,
            menuOrders: true,
            promotions: true,
            auditLogs: true,
          },
        },
      },
    });

    if (!tenant) {
      res.status(404).json({ error: 'Tenant no encontrado' });
      return;
    }

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const [revenueTotal, revenueThisMonth, revenueLastMonth, lastSales] = await Promise.all([
      prisma.sale.aggregate({ where: { tenantId: tenant.id, deletedAt: null }, _sum: { total: true } }),
      prisma.sale.aggregate({
        where: { tenantId: tenant.id, createdAt: { gte: startOfMonth }, deletedAt: null },
        _sum: { total: true },
      }),
      prisma.sale.aggregate({
        where: {
          tenantId: tenant.id,
          createdAt: { gte: startOfLastMonth, lt: startOfMonth },
          deletedAt: null,
        },
        _sum: { total: true },
      }),
      prisma.sale.findMany({
        where: { tenantId: tenant.id, deletedAt: null },
        take: 15,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          total: true,
          paymentMethod: true,
          docType: true,
          invoiceStatus: true,
          createdAt: true,
          user: { select: { name: true } },
          _count: { select: { items: true } },
        },
      }),
    ]);

    res.json({
      ...tenant,
      subscription: tenant.subscription
        ? {
            ...tenant.subscription,
            price: tenant.subscription.price != null ? Number(tenant.subscription.price) : null,
          }
        : null,
      revenue: {
        total: Number(revenueTotal._sum.total ?? 0),
        thisMonth: Number(revenueThisMonth._sum.total ?? 0),
        lastMonth: Number(revenueLastMonth._sum.total ?? 0),
      },
      lastSales: lastSales.map((s) => ({
        id: s.id,
        total: Number(s.total),
        paymentMethod: s.paymentMethod,
        docType: s.docType,
        invoiceStatus: s.invoiceStatus,
        createdAt: s.createdAt,
        userName: s.user?.name ?? '—',
        itemCount: s._count.items,
      })),
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/platform/tenants/:id/activity — Usuarios, movimientos y logs de un cliente
// ─────────────────────────────────────────────────────────────────────────────

router.get('/tenants/:id/activity', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const tenantId = req.params.id;
    const [users, auditLogs, recentSales, openRegisters, afipConfig] = await Promise.all([
      prisma.user.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
      }),
      prisma.auditLog.findMany({
        where: { tenantId },
        take: 60,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { name: true, email: true } } },
      }),
      prisma.sale.findMany({
        where: { tenantId, deletedAt: null },
        take: 30,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          total: true,
          discount: true,
          paymentMethod: true,
          docType: true,
          invoiceStatus: true,
          createdAt: true,
          user: { select: { name: true } },
          _count: { select: { items: true } },
        },
      }),
      prisma.cashRegister.count({ where: { tenantId, status: 'OPEN' } }),
      prisma.afipConfig.findUnique({
        where: { tenantId },
        select: { cuit: true, production: true },
      }),
    ]);

    res.json({
      users,
      auditLogs: auditLogs.map((l) => ({
        id: l.id,
        action: l.action,
        entity: l.entity,
        entityId: l.entityId,
        ipAddress: l.ipAddress,
        createdAt: l.createdAt,
        userName: l.user?.name ?? 'Sistema',
        userEmail: l.user?.email ?? '',
        newValues: l.newValues,
      })),
      recentSales: recentSales.map((s) => ({
        id: s.id,
        total: Number(s.total),
        discount: Number(s.discount),
        paymentMethod: s.paymentMethod,
        docType: s.docType,
        invoiceStatus: s.invoiceStatus,
        createdAt: s.createdAt,
        userName: s.user?.name ?? '—',
        itemCount: s._count.items,
      })),
      openRegisters,
      afipConfig,
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar actividad del cliente' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/platform/audit — Explorador global de logs de auditoría
// ─────────────────────────────────────────────────────────────────────────────

router.get('/audit', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 25));
    const tenantId = (req.query.tenantId as string) || undefined;
    const action = (req.query.action as string) || undefined;
    const entity = (req.query.entity as string) || undefined;
    const search = (req.query.search as string) || undefined;

    const where: any = {};
    if (tenantId) where.tenantId = tenantId;
    if (action) where.action = action;
    if (entity) where.entity = entity;
    if (search) {
      where.OR = [
        { action: { contains: search, mode: 'insensitive' } },
        { entity: { contains: search, mode: 'insensitive' } },
        { entityId: { contains: search, mode: 'insensitive' } },
        { user: { name: { contains: search, mode: 'insensitive' } } },
        { tenant: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [logs, total, distinctActions, distinctEntities, tenantsList] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          tenant: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({ distinct: ['action'], select: { action: true }, take: 50 }),
      prisma.auditLog.findMany({ distinct: ['entity'], select: { entity: true }, take: 50 }),
      prisma.tenant.findMany({ select: { id: true, name: true, slug: true }, orderBy: { name: 'asc' } }),
    ]);

    res.json({
      logs: logs.map((l) => ({
        id: l.id,
        tenantId: l.tenantId,
        tenantName: l.tenant?.name ?? '—',
        tenantSlug: l.tenant?.slug ?? '',
        userName: l.user?.name ?? 'Sistema',
        userEmail: l.user?.email ?? '',
        action: l.action,
        entity: l.entity,
        entityId: l.entityId,
        ipAddress: l.ipAddress,
        newValues: l.newValues,
        createdAt: l.createdAt,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      filters: {
        actions: distinctActions.map((a) => a.action).sort(),
        entities: distinctEntities.map((e) => e.entity).sort(),
        tenants: tenantsList,
      },
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar logs globales' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /api/platform/tenants/:id — Actualizar datos del tenant (activar/bloquear)
// ─────────────────────────────────────────────────────────────────────────────

const tenantUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional(),
  phone: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

router.put('/tenants/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const data = tenantUpdateSchema.parse(req.body);
    const tenant = await prisma.tenant.update({
      where: { id: req.params.id },
      data,
    });
    res.json(tenant);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: formatZodError(err), details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /api/platform/tenants/:id/subscription — Actualizar suscripción/módulos/billing
// ─────────────────────────────────────────────────────────────────────────────

const subscriptionFeatureShape = Object.fromEntries(
  FEATURE_FLAGS.map((f) => [f, z.boolean().optional()]),
) as Record<(typeof FEATURE_FLAGS)[number], z.ZodOptional<z.ZodBoolean>>;

const subscriptionUpdateSchema = z.object({
  plan: z.enum(['FREE', 'MENU_ONLY', 'BASIC', 'PLUS', 'PRO', 'CUSTOM', 'ENTERPRISE']).optional(),
  planId: z.string().nullable().optional(),
  businessProfile: z.enum(['RETAIL', 'GASTRONOMY', 'SERVICES', 'HYBRID']).optional(),
  isActive: z.boolean().optional(),
  price: nullableNumberSchema,
  currency: z.string().optional(),
  paymentStatus: z.preprocess(
    (v) => {
      if (typeof v !== 'string') return v;
      const norm = v.trim().toLowerCase();
      if (norm === 'active' || norm === 'ok' || norm === 'approved') return 'paid';
      if (norm === 'grace' || norm === 'past_due') return 'overdue';
      if (norm === 'blocked' || norm === 'suspended') return 'cancelled';
      return norm;
    },
    z.enum(['paid', 'pending', 'overdue', 'cancelled']).optional(),
  ),
  lastPaymentDate: flexibleDateSchema,
  paymentDueDate: flexibleDateSchema,
  startsAt: flexibleDateSchema,
  expiresAt: flexibleDateSchema,
  hasOnlineOrders: z.boolean().optional(),
  ...subscriptionFeatureShape,
});

router.put('/tenants/:id/subscription', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = subscriptionUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error), details: parsed.error.errors });
      return;
    }

    const data = parsed.data;
    const requestedProfile = data.businessProfile;
    const cleanData: Record<string, any> = {};
    for (const [k, v] of Object.entries(data)) {
      if (k === 'businessProfile') continue;
      if (v !== undefined) cleanData[k] = v;
    }
    // startsAt no es nullable en Prisma; si vino null, no lo pisamos
    if (cleanData.startsAt === null) delete cleanData.startsAt;
    // Si se cambia a MENU_ONLY, desactivar Pedidos Online salvo que se haya enviado explícitamente
    if (cleanData.plan === 'MENU_ONLY' && cleanData.hasOnlineOrders === undefined) {
      cleanData.hasOnlineOrders = false;
    }
    // BASIC, PLUS y PRO siempre incluyen Pedidos Online y Clientes/Puntos salvo desactivación explícita
    if (cleanData.plan === 'BASIC' || cleanData.plan === 'PLUS' || cleanData.plan === 'PRO') {
      if (cleanData.hasOnlineOrders === undefined) cleanData.hasOnlineOrders = true;
      if (cleanData.hasCRM === undefined) cleanData.hasCRM = true;
    }

    // Actualizar maxUsers acorde al plan (Plan Personalizado / hasHR garantiza mínimo 6 usuarios)
    if (cleanData.plan === 'MENU_ONLY' || cleanData.plan === 'BASIC') cleanData.maxUsers = cleanData.hasHR ? 6 : 1;
    else if (cleanData.plan === 'PLUS') cleanData.maxUsers = 6;
    else if (cleanData.plan === 'PRO' || cleanData.plan === 'ENTERPRISE' || cleanData.hasFranchise) cleanData.maxUsers = 999;
    else if (cleanData.plan === 'CUSTOM') cleanData.maxUsers = 6;
    else if (cleanData.hasHR) cleanData.maxUsers = 6;

    const subscription = await prisma.subscription.upsert({
      where: { tenantId: req.params.id },
      update: cleanData,
      create: {
        tenantId: req.params.id,
        ...cleanData,
        plan: cleanData.plan || 'BASIC',
      },
      select: SUBSCRIPTION_SELECT,
    });

    // Sincronizar tenant.planId y quitar de disabledModules los módulos recién habilitados
    const currentTenant = await prisma.tenant.findUnique({
      where: { id: req.params.id },
      select: { disabledModules: true },
    });
    const enabledKeys = new Set<string>();
    for (const [k, v] of Object.entries(cleanData)) {
      if (k.startsWith('has') && v === true) enabledKeys.add(k);
    }
    if (cleanData.hasOnlineOrders === true) enabledKeys.add('mod:pedidos');
    if (cleanData.hasPOS === true) {
      enabledKeys.add('mod:ventas');
      enabledKeys.add('mod:promociones');
    }
    const nextDisabled = (currentTenant?.disabledModules ?? []).filter((m) => !enabledKeys.has(m));

    await prisma.tenant.update({
      where: { id: req.params.id },
      data: {
        ...(data.planId !== undefined ? { planId: data.planId } : {}),
        ...(requestedProfile !== undefined ? {
          businessProfile: requestedProfile,
          posCatalogSource: requestedProfile === 'GASTRONOMY' ? 'MENU' : 'INVENTORY',
        } : {}),
        disabledModules: nextDisabled,
      },
    });

    // Notificar en tiempo real al comercio para que refresque su sesión y vea el nuevo plan al instante
    realtimeBus.publish(req.params.id, 'tenant:updated', { actorId: req.user?.userId });

    res.json({
      ...subscription,
      price: subscription.price != null ? Number(subscription.price) : null,
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno al guardar la suscripción' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/platform/tenants/:id/revenue — Ingresos mensuales del tenant (gráfico)
// ─────────────────────────────────────────────────────────────────────────────

router.get('/tenants/:id/revenue', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const months = 6;
    const now = new Date();
    const startDate = new Date(now.getFullYear(), now.getMonth() - months + 1, 1);

    const sales = await prisma.sale.findMany({
      where: {
        tenantId: req.params.id,
        createdAt: { gte: startDate },
        deletedAt: null,
      },
      select: { total: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });

    const monthlyRevenue: Record<string, number> = {};
    for (let i = 0; i < months; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthlyRevenue[key] = 0;
    }

    for (const s of sales) {
      const key = `${s.createdAt.getFullYear()}-${String(s.createdAt.getMonth() + 1).padStart(2, '0')}`;
      if (monthlyRevenue[key] !== undefined) {
        monthlyRevenue[key] += Number(s.total);
      }
    }

    const result = Object.entries(monthlyRevenue)
      .map(([month, total]) => ({ month, total }))
      .sort((a, b) => a.month.localeCompare(b.month));

    res.json(result);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// CRUD DE PLANES
// ─────────────────────────────────────────────────────────────────────────────

const planSchema = z.object({
  name: z.string().min(1, 'El nombre es obligatorio').max(80),
  description: z.string().max(500).nullable().optional(),
  monthlyPrice: z.coerce.number().min(0),
  annualPrice: z.coerce.number().min(0),
  maxUsers: z.coerce.number().int().min(1).default(5),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().default(0),
  isDefault: z.boolean().default(false),
  ...Object.fromEntries(FEATURE_FLAGS.map((f) => [f, z.boolean().default(false)])),
});

const planUpdateSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(500).nullable().optional(),
  monthlyPrice: z.coerce.number().min(0).optional(),
  annualPrice: z.coerce.number().min(0).optional(),
  maxUsers: z.coerce.number().int().min(1).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().optional(),
  isDefault: z.boolean().optional(),
  ...Object.fromEntries(FEATURE_FLAGS.map((f) => [f, z.boolean().optional()])),
});

const assignPlanSchema = z.object({
  planId: z.string().min(1, 'Seleccioná un plan válido'),
});

router.get('/plans', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const plans = await prisma.plan.findMany({
      orderBy: { sortOrder: 'asc' },
      include: { _count: { select: { tenants: true } } },
    });
    res.json(plans.map((p) => ({
      ...p,
      monthlyPrice: Number(p.monthlyPrice),
      annualPrice: Number(p.annualPrice),
      tenantCount: p._count.tenants,
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.post('/plans', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = planSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error), details: parsed.error.flatten() });
      return;
    }
    const plan = await prisma.plan.create({ data: parsed.data as any });
    res.status(201).json(plan);
  } catch (err: any) {
    if (err?.code === 'P2002') {
      res.status(409).json({ error: 'Ya existe un plan con ese nombre' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.put('/plans/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = planUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error), details: parsed.error.flatten() });
      return;
    }
    const plan = await prisma.plan.update({
      where: { id: req.params.id },
      data: parsed.data as any,
    });
    res.json(plan);
  } catch (err: any) {
    if (err?.code === 'P2002') {
      res.status(409).json({ error: 'Ya existe otro plan con ese nombre' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.delete('/plans/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const plan = await prisma.plan.findUnique({ where: { id: req.params.id } });
    if (!plan) {
      res.status(404).json({ error: 'Plan no encontrado' });
      return;
    }

    const tenantsWithPlan = await prisma.tenant.count({ where: { planId: req.params.id } });
    if (tenantsWithPlan > 0) {
      res.status(409).json({ error: `No se puede eliminar: ${tenantsWithPlan} cliente(s) usan este plan` });
      return;
    }
    await prisma.plan.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.put('/tenants/:id/plan', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = assignPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const { planId } = parsed.data;
    const plan = await prisma.plan.findUnique({ where: { id: planId } });
    if (!plan) {
      res.status(404).json({ error: 'Plan no encontrado' });
      return;
    }

    const tenant = await prisma.tenant.findUnique({ where: { id: req.params.id } });
    if (!tenant) {
      res.status(404).json({ error: 'Cliente no encontrado' });
      return;
    }

    await applyPlanToTenant(req.params.id, planId);

    const updatedSub = await prisma.subscription.findUnique({
      where: { tenantId: req.params.id },
      select: SUBSCRIPTION_SELECT,
    });

    res.json({
      ok: true,
      planId: plan.id,
      planName: plan.name,
      subscription: updatedSub
        ? { ...updatedSub, price: updatedSub.price != null ? Number(updatedSub.price) : null }
        : null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno al aplicar el plan' });
  }
});

router.post('/plans/:id/sync', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const count = await syncAllTenantFeatures(req.params.id);
    res.json({ ok: true, syncedTenants: count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// SOPORTE / SOLICITUDES DE RECUPERO DE CONTRASEÑA
// ─────────────────────────────────────────────────────────────────────────────

router.get('/reset-requests', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const requests = await prisma.passwordResetRequest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ requests });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar solicitudes de soporte' });
  }
});

router.patch('/reset-requests/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { status, notes } = z.object({
      status: z.enum(['PENDING', 'AUTO_SENT', 'COMPLETED', 'CANCELLED']).optional(),
      notes: z.string().max(400).nullable().optional(),
    }).parse(req.body);

    const updated = await prisma.passwordResetRequest.update({
      where: { id: req.params.id },
      data: {
        ...(status ? { status, resolvedAt: status === 'COMPLETED' || status === 'CANCELLED' ? new Date() : null } : {}),
        ...(notes !== undefined ? { notes } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar ticket' });
  }
});

router.post('/reset-requests/:id/regenerate', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const reqRow = await prisma.passwordResetRequest.findUnique({ where: { id: req.params.id } });
    if (!reqRow || !reqRow.userId) {
      res.status(404).json({ error: 'Usuario no asociado a esta solicitud' });
      return;
    }
    const rawToken = randomUUID();
    const hashedToken = await bcrypt.hash(rawToken, 10);
    const expiry = new Date(Date.now() + 60 * 60 * 1000);

    await prisma.user.update({
      where: { id: reqRow.userId },
      data: { resetToken: hashedToken, resetTokenExpiry: expiry },
    });

    const baseWeb = (process.env.WEB_URL ?? 'https://pos.crmprisma.com.ar').replace(/\/$/, '');
    const resetUrl = `${baseWeb}/reset-password?token=${rawToken}&slug=${reqRow.tenantSlug}`;

    const updated = await prisma.passwordResetRequest.update({
      where: { id: reqRow.id },
      data: { resetUrl, status: 'AUTO_SENT' },
    });

    res.json({ ok: true, resetUrl, request: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al regenerar enlace' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// CONFIGURACIÓN DE ALIAS DE COBRO (TRANSFERENCIAS)
// ─────────────────────────────────────────────────────────────────────────────

router.get('/billing-config', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    let cfg = await prisma.platformBillingConfig.findUnique({ where: { id: 'default' } });
    if (!cfg) {
      cfg = await prisma.platformBillingConfig.create({
        data: {
          id: 'default',
          alias: 'helmdevs',
          holder: 'Thiago Manuel Molina',
          bank: 'Brubank',
          cbu: '1430001713051574620015',
          instructions: 'Realizá la transferencia al alias indicado y subí el comprobante (imagen o PDF) para obtener acceso inmediato.',
        },
      });
    }
    res.json(cfg);
  } catch (err) {
    console.error('[Platform billing-config GET]', err);
    res.status(500).json({ error: 'Error al cargar configuración de cobro' });
  }
});

router.put('/billing-config', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const data = z.object({
      alias: z.string().trim().min(2, 'El alias es obligatorio').max(80),
      holder: z.string().trim().min(2, 'El titular es obligatorio').max(120),
      bank: z.string().trim().min(2, 'El banco o billetera es obligatorio').max(80),
      cbu: z.string().trim().max(40).nullable().optional(),
      instructions: z.string().trim().max(500).nullable().optional(),
    }).parse(req.body);

    const cfg = await prisma.platformBillingConfig.upsert({
      where: { id: 'default' },
      update: {
        alias: data.alias,
        holder: data.holder,
        bank: data.bank,
        cbu: data.cbu || null,
        instructions: data.instructions || null,
      },
      create: {
        id: 'default',
        alias: data.alias,
        holder: data.holder,
        bank: data.bank,
        cbu: data.cbu || null,
        instructions: data.instructions || null,
      },
    });
    res.json(cfg);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' }); return; }
    console.error('[Platform billing-config PUT]', err);
    res.status(500).json({ error: 'Error al guardar alias de cobro' });
  }
});

// ── GET / PUT /api/platform/pricing — Editor exclusivo de precios (planes y módulos) ──

router.get('/pricing', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const pricing = await getPlatformPricing();
    res.json(pricing);
  } catch (err) {
    console.error('[Platform pricing GET]', err);
    res.status(500).json({ error: 'Error al cargar precios' });
  }
});

router.put('/pricing', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const existing = await getPlatformPricing();
    const merged = mergePlatformPricing({
      ...req.body,
      planModules: req.body?.planModules ?? existing.planModules,
    });
    await prisma.platformBillingConfig.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        pricingJson: merged as any,
      },
      update: {
        pricingJson: merged as any,
      },
    });
    res.json(merged);
  } catch (err) {
    console.error('[Platform pricing PUT]', err);
    res.status(500).json({ error: 'Error al guardar precios' });
  }
});

// ── PUT /api/platform/plans/:planKey/modules — Editor dinámico de módulos incluidos por plan ──
const planModulesUpdateSchema = z.object({
  modules: z.array(z.string()).min(1, 'Seleccioná al menos un módulo'),
  syncExistingTenants: z.boolean().optional(),
});

router.put('/plans/:planKey/modules', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const planKey = String(req.params.planKey || '').toUpperCase() as 'MENU_ONLY' | 'BASIC' | 'PLUS' | 'PRO';
    if (!['MENU_ONLY', 'BASIC', 'PLUS', 'PRO'].includes(planKey)) {
      res.status(400).json({ error: 'Plan inválido (usar MENU_ONLY, BASIC, PLUS o PRO)' });
      return;
    }
    const parsed = planModulesUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }

    const existing = await getPlatformPricing();
    const nextPlanModules = {
      ...(existing.planModules ?? {}),
      [planKey]: Array.from(new Set(parsed.data.modules)),
    };
    const merged = mergePlatformPricing({
      ...existing,
      planModules: nextPlanModules,
    });

    await prisma.platformBillingConfig.upsert({
      where: { id: 'default' },
      create: { id: 'default', pricingJson: merged as any },
      update: { pricingJson: merged as any },
    });

    let syncedCount = 0;
    if (parsed.data.syncExistingTenants) {
      // Solo actualiza los flags booleanos de suscripción — jamás borra datos del comercio
      const flags = buildSubscriptionFlagsForPlan(planKey, [], merged.planModules);
      const { plan: _ignoredPlan, customModules: _ignoredCustom, ...flagUpdates } = flags;
      const targetPlans = planKey === 'PRO' ? ['PRO', 'ENTERPRISE'] : [planKey];
      const result = await prisma.subscription.updateMany({
        where: { plan: { in: targetPlans as any } },
        data: flagUpdates,
      });
      syncedCount = result.count;
    }

    res.json({ ok: true, pricing: merged, syncedCount });
  } catch (err) {
    console.error('[Platform plan modules PUT]', err);
    res.status(500).json({ error: 'Error al guardar módulos del plan' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// COMPROBANTES DE TRANSFERENCIA — Ver, confirmar pago o rechazar
// ─────────────────────────────────────────────────────────────────────────────

router.get('/transfer-proofs', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const status = typeof req.query.status === 'string' && req.query.status !== 'ALL'
      ? req.query.status
      : undefined;

    const proofs = await prisma.subscriptionTransferProof.findMany({
      where: status ? { status } : {},
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            email: true,
            phone: true,
            isActive: true,
            subscription: { select: { plan: true, paymentStatus: true, isActive: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    res.json(proofs.map((p) => ({ ...p, amount: Number(p.amount) })));
  } catch (err) {
    console.error('[Platform transfer-proofs GET]', err);
    res.status(500).json({ error: 'Error al cargar comprobantes' });
  }
});

router.patch('/transfer-proofs/:id/review', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { action, notes, suspendTenant } = z.object({
      action: z.enum(['APPROVE', 'REJECT']),
      notes: z.string().trim().max(300).optional(),
      suspendTenant: z.boolean().default(false),
    }).parse(req.body);

    const proof = await prisma.subscriptionTransferProof.findUnique({
      where: { id: req.params.id },
      include: { tenant: { select: { id: true, name: true } } },
    });
    if (!proof) { res.status(404).json({ error: 'Comprobante no encontrado' }); return; }

    const tier = resolvePlanTier(proof.targetPlan);
    const customMods = Array.isArray((proof as any).customModules) ? (proof as any).customModules : [];
    const subFlags = proof.targetPlan === 'CUSTOM'
      ? buildSubscriptionFlagsForPlan('CUSTOM', resolveCustomModulesWithDeps(customMods))
      : { plan: tier.enumValue, ...tier.features };
    const now = new Date();
    const nextDue = new Date(now);
    nextDue.setDate(nextDue.getDate() + (proof.billingCycle === 'ANNUAL' ? 365 : 30));

    const updated = await prisma.$transaction(async (tx) => {
      const nextProof = await tx.subscriptionTransferProof.update({
        where: { id: proof.id },
        data: {
          status: action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          notes: notes ?? proof.notes,
          reviewedAt: now,
        },
      });

      if (action === 'APPROVE') {
        await tx.subscription.upsert({
          where: { tenantId: proof.tenantId },
          update: {
            ...subFlags,
            isActive: true,
            paymentStatus: 'paid',
            accountStatus: 'ACTIVE',
            isBlocked: false,
            lastPaymentDate: now,
            paymentDueDate: nextDue,
            price: proof.amount,
          },
          create: {
            tenantId: proof.tenantId,
            ...subFlags,
            isActive: true,
            paymentStatus: 'paid',
            accountStatus: 'ACTIVE',
            isBlocked: false,
            lastPaymentDate: now,
            paymentDueDate: nextDue,
            price: proof.amount,
          },
        });
        await tx.tenant.update({
          where: { id: proof.tenantId },
          data: { isActive: true },
        });
      } else {
        // Rechazar comprobante: NO reinicia el período; bloquea directamente la cuenta conservando sus datos
        await tx.subscription.updateMany({
          where: { tenantId: proof.tenantId },
          data: {
            paymentStatus: 'overdue',
            accountStatus: 'BLOCKED',
            isBlocked: true,
          },
        });
        if (suspendTenant) {
          await tx.tenant.update({
            where: { id: proof.tenantId },
            data: { isActive: false },
          });
        }
      }

      return nextProof;
    });

    res.json({ ok: true, proof: { ...updated, amount: Number(updated.amount) } });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[Platform transfer-proof review PATCH]', err);
    res.status(500).json({ error: 'Error al revisar comprobante' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/platform/seed-demos — Crear 12 cuentas DEMO realistas por rubro
// ─────────────────────────────────────────────────────────────────────────────

router.post('/seed-demos', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const { seedVerticalDemos } = await import('../services/demo-seed.service');
    const demos = await seedVerticalDemos();
    const createdCount = demos.filter((d) => d.status === 'created').length;
    res.json({ ok: true, createdCount, total: demos.length, demos });
  } catch (err) {
    console.error('[Platform seed-demos]', err);
    res.status(500).json({ error: 'Error al generar las cuentas demo' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// TELEGRAM — Estado y prueba de notificaciones (SuperAdmin)
// ─────────────────────────────────────────────────────────────────────────────

router.get('/telegram/status', authenticate, requireSuperAdmin, (_req: Request, res: Response) => {
  res.json(getTelegramConfigStatus());
});

router.post('/telegram/test', authenticate, requireSuperAdmin, telegramTestLimiter, async (req: Request, res: Response) => {
  try {
    const admin = await prisma.platformAdmin.findUnique({
      where: { id: req.user!.userId },
      select: { email: true, name: true },
    });
    const adminLabel = admin?.email ?? req.user!.userId;
    const result = await sendTelegramTestMessage(adminLabel);
    console.log(`[AUDIT][TelegramTest] admin=${adminLabel} ok=${result.ok} sent=${result.sent}/${result.total} ip=${req.ip}`);
    res.json(result);
  } catch (err) {
    console.error('[Platform telegram test POST]', err);
    res.status(500).json({ ok: false, sent: 0, total: 0, errors: ['Error interno al ejecutar prueba de Telegram'] });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /api/platform/tenants/:id — Eliminación permanente de cuenta/comercio
// ─────────────────────────────────────────────────────────────────────────────

router.delete('/tenants/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const targetId = req.params.id;
    if (req.user?.tenantId && req.user.tenantId === targetId) {
      res.status(400).json({ error: 'No podés eliminar tu propia cuenta activa' });
      return;
    }

    const existing = await prisma.tenant.findUnique({
      where: { id: targetId },
      select: { id: true, name: true, slug: true, email: true },
    });
    if (!existing) {
      res.status(404).json({ error: 'Cuenta / comercio no encontrado' });
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.saleItem.deleteMany({ where: { sale: { tenantId: targetId } } });
      await tx.returnItem.deleteMany({ where: { return: { tenantId: targetId } } });
      await tx.quoteItem.deleteMany({ where: { quote: { tenantId: targetId } } });
      await tx.purchaseItem.deleteMany({ where: { purchase: { tenantId: targetId } } });
      await tx.tenant.delete({ where: { id: targetId } });
    });

    console.log(`[AUDIT][TenantDelete] superAdmin=${req.user!.userId} deleted=${existing.name} (${existing.slug})`);
    res.json({ ok: true, deletedId: targetId, message: `Cuenta "${existing.name}" eliminada permanentemente.` });
  } catch (err) {
    console.error('[Platform tenant DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar permanentemente la cuenta' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /api/platform/tenants/:id/billing — Vencimiento (due_date), desbloqueo y pago
// ─────────────────────────────────────────────────────────────────────────────

router.patch('/tenants/:id/billing', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const data = z.object({
      paymentDueDate: z.string().nullable().optional(),
      action: z.enum(['SET_DUE_DATE', 'UNLOCK', 'REGISTER_PAYMENT', 'BLOCK']).optional(),
      extendDays: z.number().int().min(1).max(730).default(30),
    }).parse(req.body);

    const sub = await prisma.subscription.findUnique({ where: { tenantId: req.params.id } });
    if (!sub) { res.status(404).json({ error: 'Suscripción no encontrada' }); return; }

    const now = new Date();
    const updateData: Record<string, unknown> = {};

    if (data.action === 'REGISTER_PAYMENT') {
      const base = sub.paymentDueDate && sub.paymentDueDate > now ? new Date(sub.paymentDueDate) : now;
      const nextDue = new Date(base.getTime() + data.extendDays * 86_400_000);
      updateData.paymentDueDate = nextDue;
      updateData.lastPaymentDate = now;
      updateData.paymentStatus = 'paid';
      updateData.accountStatus = 'ACTIVE';
      updateData.isBlocked = false;
      updateData.isActive = true;
    } else if (data.action === 'UNLOCK') {
      updateData.isBlocked = false;
      updateData.accountStatus = 'ACTIVE';
      updateData.isActive = true;
      if (sub.paymentDueDate && now.getTime() - sub.paymentDueDate.getTime() >= 3 * 86_400_000) {
        updateData.paymentDueDate = new Date(now.getTime() + 7 * 86_400_000);
      }
    } else if (data.action === 'BLOCK') {
      updateData.isBlocked = true;
      updateData.accountStatus = 'BLOCKED';
      updateData.paymentStatus = 'overdue';
    }

    if (data.paymentDueDate !== undefined) {
      const parsedDate = data.paymentDueDate ? new Date(data.paymentDueDate) : null;
      updateData.paymentDueDate = parsedDate;
      const evalNext = evaluateBillingStatus({ paymentDueDate: parsedDate, isBlocked: false, accountStatus: 'ACTIVE' });
      updateData.accountStatus = evalNext.accountStatus;
      updateData.isBlocked = evalNext.isBlocked;
      if (!evalNext.isBlocked) updateData.paymentStatus = evalNext.accountStatus === 'GRACE' ? 'overdue' : 'paid';
    }

    const updated = await prisma.subscription.update({
      where: { id: sub.id },
      data: updateData,
    });

    if (data.action === 'REGISTER_PAYMENT' || data.action === 'UNLOCK') {
      await prisma.tenant.update({ where: { id: req.params.id }, data: { isActive: true } });
    }

    res.json({
      ok: true,
      subscription: {
        ...updated,
        price: updated.price != null ? Number(updated.price) : null,
        billingStatus: evaluateBillingStatus(updated),
      },
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de vencimiento inválidos' }); return; }
    console.error('[Platform tenant billing PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar vencimiento / estado de cuenta' });
  }
});

// ── Análisis de Rendimiento Global (Super Admin) ───────────────────────────
router.get('/performance', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const dbStart = process.hrtime.bigint();
    await prisma.$queryRaw`SELECT 1`;
    const dbPingMs = Math.round((Number(process.hrtime.bigint() - dbStart) / 1_000_000) * 10) / 10;

    const [
      dbSizeRows,
      tenantsCount,
      activeTenantsCount,
      usersCount,
      productsCount,
      salesCount,
      ordersCount,
      invoicesCount,
    ] = await Promise.all([
      prisma.$queryRaw<Array<{ size_bytes: bigint }>>`SELECT pg_database_size(current_database()) AS size_bytes`.catch(() => []),
      prisma.tenant.count(),
      prisma.tenant.count({ where: { isActive: true } }),
      prisma.user.count(),
      prisma.product.count({ where: { deletedAt: null } }),
      prisma.sale.count(),
      prisma.menuOrder.count(),
      prisma.saleDocument.count(),
    ]);

    const dbSizeBytes = dbSizeRows[0]?.size_bytes ? Number(dbSizeRows[0].size_bytes) : 0;
    const snapshot = perfMonitor.getSnapshot();
    const sse = realtimeBus.getActiveStats();

    // Evaluación de salud general
    let healthStatus: 'OPTIMAL' | 'WARNING' | 'CRITICAL' = 'OPTIMAL';
    const alerts: string[] = [];

    if (dbPingMs > 250 || snapshot.http.p95LatencyMs > 1200 || snapshot.http.serverErrorRatePct > 5) {
      healthStatus = 'CRITICAL';
    } else if (dbPingMs > 80 || snapshot.http.p95LatencyMs > 500 || snapshot.process.memory.heapUsedMb > 450) {
      healthStatus = 'WARNING';
    }

    if (dbPingMs > 80) alerts.push(`Latencia de PostgreSQL elevada (${dbPingMs} ms)`);
    if (snapshot.http.p95LatencyMs > 500) alerts.push(`Latencia P95 de la API alta (${snapshot.http.p95LatencyMs} ms)`);
    if (snapshot.http.serverErrorRatePct > 1) alerts.push(`Errores 5xx detectados (${snapshot.http.status5xx} respuestas)`);
    if (snapshot.process.memory.heapUsedMb > 450) alerts.push(`Uso de Heap Node.js elevado (${snapshot.process.memory.heapUsedMb} MB)`);

    res.json({
      healthStatus,
      alerts,
      generatedAt: new Date().toISOString(),
      ...snapshot,
      realtime: sse,
      database: {
        pingMs: dbPingMs,
        sizeBytes: dbSizeBytes,
        sizeMb: Math.round((dbSizeBytes / (1024 * 1024)) * 10) / 10,
        counts: {
          tenants: tenantsCount,
          activeTenants: activeTenantsCount,
          users: usersCount,
          products: productsCount,
          sales: salesCount,
          orders: ordersCount,
          invoices: invoicesCount,
        },
      },
    });
  } catch (err) {
    console.error('[Platform performance GET]', err);
    res.status(500).json({ error: 'No se pudieron obtener las métricas de rendimiento' });
  }
});

router.post('/performance/reset', authenticate, requireSuperAdmin, (_req: Request, res: Response) => {
  perfMonitor.reset();
  res.json({ ok: true, message: 'Métricas de rendimiento reiniciadas' });
});

export default router;
