import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { authenticate, requireSuperAdmin } from '../middleware/auth';

const router = Router();

const platformLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de login. Intenta de nuevo en 15 minutos.' },
});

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
      { expiresIn: '8h' },
    );

    res.json({
      token,
      user: { id: admin.id, name: admin.name, email: admin.email, isSuperAdmin: true },
    });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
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
// GET /api/platform/stats — Estadísticas globales de la plataforma
// ─────────────────────────────────────────────────────────────────────────────

router.get('/stats', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const [
      totalTenants,
      activeTenants,
      tenantCountByPlan,
      totalRevenue,
      revenueThisMonth,
      pendingPayments,
      recentTenants,
    ] = await Promise.all([
      prisma.tenant.count(),
      prisma.tenant.count({ where: { isActive: true } }),
      prisma.subscription.groupBy({ by: ['plan'], _count: { plan: true } }),
      prisma.sale.aggregate({ _sum: { total: true } }),
      prisma.sale.aggregate({
        _sum: { total: true },
        where: { createdAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } },
      }),
      prisma.subscription.count({
        where: { paymentStatus: 'pending', paymentDueDate: { lt: new Date() } },
      }),
      prisma.tenant.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          subscription: {
            select: { plan: true, paymentStatus: true, price: true, isActive: true },
          },
          _count: { select: { users: true, products: true, sales: true } },
        },
      }),
    ]);

    res.json({
      totalTenants,
      activeTenants,
      inactiveTenants: totalTenants - activeTenants,
      tenantCountByPlan: tenantCountByPlan.map((g) => ({ plan: g.plan, count: g._count.plan })),
      totalRevenue: totalRevenue._sum.total ?? 0,
      revenueThisMonth: revenueThisMonth._sum.total ?? 0,
      pendingPayments,
      recentTenants: recentTenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        email: t.email,
        isActive: t.isActive,
        createdAt: t.createdAt,
        plan: t.subscription?.plan ?? 'FREE',
        paymentStatus: t.subscription?.paymentStatus ?? 'pending',
        price: t.subscription?.price ?? 0,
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
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 10));
    const search = (req.query.search as string) || '';
    const status = req.query.status as string | undefined;
    const plan = req.query.plan as string | undefined;
    const paymentStatus = req.query.paymentStatus as string | undefined;

    const where: any = {};
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }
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
          subscription: {
            select: {
              plan: true,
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
              hasAppointments: true,
              hasMobileApp: true,
              hasLiveDashboard: true,
              startsAt: true,
              expiresAt: true,
            },
          },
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
      createdAt: t.createdAt,
      subscription: t.subscription,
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
// GET /api/platform/tenants/:id — Detalle completo de un tenant
// ─────────────────────────────────────────────────────────────────────────────

router.get('/tenants/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.params.id },
      include: {
        subscription: {
          select: {
            id: true,
            plan: true,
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
            hasAppointments: true,
            hasMobileApp: true,
            hasLiveDashboard: true,
            startsAt: true,
            expiresAt: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        _count: { select: { users: true, products: true, sales: true, purchases: true, expenses: true } },
      },
    });

    if (!tenant) {
      res.status(404).json({ error: 'Tenant no encontrado' });
      return;
    }

    // Obtener ingresos del tenant
    const [revenueTotal, revenueThisMonth, revenueLastMonth, lastSales] = await Promise.all([
      prisma.sale.aggregate({ where: { tenantId: tenant.id }, _sum: { total: true } }),
      prisma.sale.aggregate({
        where: {
          tenantId: tenant.id,
          createdAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
        },
        _sum: { total: true },
      }),
      prisma.sale.aggregate({
        where: {
          tenantId: tenant.id,
          createdAt: {
            gte: new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1),
            lt: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
          },
        },
        _sum: { total: true },
      }),
      prisma.sale.findMany({
        where: { tenantId: tenant.id },
        take: 5,
        orderBy: { createdAt: 'desc' },
        select: { id: true, total: true, paymentMethod: true, createdAt: true },
      }),
    ]);

    res.json({
      ...tenant,
      revenue: {
        total: revenueTotal._sum.total ?? 0,
        thisMonth: revenueThisMonth._sum.total ?? 0,
        lastMonth: revenueLastMonth._sum.total ?? 0,
      },
      lastSales,
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /api/platform/tenants/:id — Actualizar datos del tenant (activar/bloquear)
// ─────────────────────────────────────────────────────────────────────────────

const tenantUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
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
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /api/platform/tenants/:id/subscription — Actualizar suscripción/módulos/billing
// ─────────────────────────────────────────────────────────────────────────────

const subscriptionUpdateSchema = z.object({
  plan: z.enum(['FREE', 'BASIC', 'PRO', 'ENTERPRISE']).optional(),
  isActive: z.boolean().optional(),
  price: z.number().min(0).optional(),
  currency: z.string().optional(),
  paymentStatus: z.enum(['paid', 'pending', 'overdue', 'cancelled']).optional(),
  lastPaymentDate: z.string().datetime().nullable().optional(),
  paymentDueDate: z.string().datetime().nullable().optional(),
  startsAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  hasPOS: z.boolean().optional(),
  hasBilling: z.boolean().optional(),
  hasStats: z.boolean().optional(),
  hasCashRegister: z.boolean().optional(),
  hasSuppliers: z.boolean().optional(),
  hasExpenses: z.boolean().optional(),
  hasQuotes: z.boolean().optional(),
  hasReturns: z.boolean().optional(),
  hasCRM: z.boolean().optional(),
  hasCreditAccount: z.boolean().optional(),
  hasFinancialReports: z.boolean().optional(),
  hasAutoPurchases: z.boolean().optional(),
  hasNotifications: z.boolean().optional(),
  hasBarcodeScanner: z.boolean().optional(),
  hasPaymentGateway: z.boolean().optional(),
  hasEcommerce: z.boolean().optional(),
  hasAppointments: z.boolean().optional(),
  hasMobileApp: z.boolean().optional(),
  hasLiveDashboard: z.boolean().optional(),
});

router.put('/tenants/:id/subscription', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const data = subscriptionUpdateSchema.parse(req.body);

    const cleanData: any = { ...data };
    if (cleanData.lastPaymentDate !== undefined) {
      cleanData.lastPaymentDate = cleanData.lastPaymentDate ? new Date(cleanData.lastPaymentDate) : null;
    }
    if (cleanData.paymentDueDate !== undefined) {
      cleanData.paymentDueDate = cleanData.paymentDueDate ? new Date(cleanData.paymentDueDate) : null;
    }
    if (cleanData.startsAt) cleanData.startsAt = new Date(cleanData.startsAt);
    if (cleanData.expiresAt !== undefined) {
      cleanData.expiresAt = cleanData.expiresAt ? new Date(cleanData.expiresAt) : null;
    }

    const subscription = await prisma.subscription.upsert({
      where: { tenantId: req.params.id },
      update: cleanData,
      create: { tenantId: req.params.id, ...cleanData, plan: cleanData.plan || 'FREE' },
    });

    res.json(subscription);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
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
      },
      select: { total: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });

    // Agrupar por mes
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

const FEATURE_FLAGS_ARRAY = [
  'hasPOS','hasBilling','hasStats','hasCashRegister','hasSuppliers',
  'hasExpenses','hasQuotes','hasReturns','hasCRM','hasCreditAccount',
  'hasFinancialReports','hasAutoPurchases','hasNotifications',
  'hasBarcodeScanner','hasPaymentGateway','hasEcommerce',
  'hasAppointments','hasMobileApp','hasLiveDashboard',
  'hasWhatsapp','hasExpiry',
] as const;

const planSchema = z.object({
  name:          z.string().min(1).max(80),
  description:   z.string().max(500).optional(),
  monthlyPrice:  z.number().min(0),
  annualPrice:   z.number().min(0),
  maxUsers:      z.number().int().min(1).default(5),
  isActive:      z.boolean().default(true),
  sortOrder:     z.number().int().default(0),
  isDefault:     z.boolean().default(false),
  ...Object.fromEntries(FEATURE_FLAGS_ARRAY.map((f) => [f, z.boolean().default(false)])),
});

const planUpdateSchema = z.object({
  name:          z.string().min(1).max(80).optional(),
  description:   z.string().max(500).nullable().optional(),
  monthlyPrice:  z.number().min(0).optional(),
  annualPrice:   z.number().min(0).optional(),
  maxUsers:      z.number().int().min(1).optional(),
  isActive:      z.boolean().optional(),
  sortOrder:     z.number().int().optional(),
  isDefault:     z.boolean().optional(),
  ...Object.fromEntries(FEATURE_FLAGS_ARRAY.map((f) => [f, z.boolean().optional()])),
});

const assignPlanSchema = z.object({
  planId: z.string().min(1),
});

router.get('/plans', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const plans = await prisma.plan.findMany({
      orderBy: { sortOrder: 'asc' },
    });
    res.json(plans);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.post('/plans', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = planSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() });
      return;
    }
    const data = parsed.data;
    const plan = await prisma.plan.create({ data: data as any });
    res.status(201).json(plan);
  } catch (err: any) {
    if (err?.code === 'P2002') { res.status(409).json({ error: 'Ya existe un plan con ese nombre' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.put('/plans/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = planUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() });
      return;
    }
    const plan = await prisma.plan.update({
      where: { id: req.params.id },
      data: parsed.data as any,
    });
    res.json(plan);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.delete('/plans/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const plan = await prisma.plan.findUnique({ where: { id: req.params.id } });
    if (!plan) { res.status(404).json({ error: 'Plan no encontrado' }); return; }

    const tenantsWithPlan = await prisma.tenant.count({ where: { planId: req.params.id } });
    if (tenantsWithPlan > 0) {
      res.status(409).json({ error: `No se puede eliminar: ${tenantsWithPlan} tenant(s) usan este plan` });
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
    const { planId } = assignPlanSchema.parse(req.body);
    const plan = await prisma.plan.findUnique({ where: { id: planId } });
    if (!plan) { res.status(404).json({ error: 'Plan no encontrado' }); return; }

    const tenant = await prisma.tenant.findUnique({ where: { id: req.params.id } });
    if (!tenant) { res.status(404).json({ error: 'Tenant no encontrado' }); return; }

    const { applyPlanToTenant } = await import('../services/plan.service');
    await applyPlanToTenant(req.params.id, planId);

    res.json({ ok: true, planName: plan.name });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.post('/plans/:id/sync', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { syncAllTenantFeatures } = await import('../services/plan.service');
    const count = await syncAllTenantFeatures(req.params.id);
    res.json({ ok: true, syncedTenants: count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
