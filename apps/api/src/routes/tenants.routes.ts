import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { resolvePlanTier } from '../lib/plan-catalog';
import {
  getPlatformPricing,
  calculatePlanPrice,
  buildSubscriptionFlagsForPlan,
  resolveCustomModulesWithDeps,
  type AnyPlanKey,
} from '../lib/pricing-config';
import { notifyTelegramEvent } from '../lib/telegram';
import { BUSINESS_PRESET_LIST, resolveBusinessPreset } from '../lib/business-profiles';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();

// GET /api/tenants/presets — Catálogo público de presets por rubro para onboarding y configuración
router.get('/presets', (_req: Request, res: Response) => {
  res.json({ presets: BUSINESS_PRESET_LIST });
});

const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados registros desde esta IP. Intentá en 1 hora.' },
});

// ── POST /api/tenants/signup — Crear nuevo comercio + admin + suscripción (+ comprobante opcional) ──

const signupSchema = z.object({
  storeName:       z.string().min(2).max(80).trim(),
  slug:            z.string().min(2).max(40).trim().regex(/^[a-z0-9-]+$/, 'Solo minúsculas, números y guiones'),
  storeEmail:      z.string().email().trim(),
  storePhone:      z.string().trim().optional(),
  storeAddress:    z.string().trim().optional(),
  adminName:       z.string().min(2).max(80).trim(),
  adminEmail:      z.string().email().trim().toLowerCase(),
  adminPassword:   z.string().min(6),
  planId:          z.string().optional(),
  planKey:         z.enum(['MENU_ONLY', 'BASIC', 'PLUS', 'PRO', 'CUSTOM']).optional(),
  customModules:   z.array(z.string()).optional().default([]),
  billingCycle:    z.enum(['MONTHLY', 'ANNUAL']).optional().default('MONTHLY'),
  businessPreset:  z.string().trim().max(60).optional(),
  receiptDataUrl:  z.string().min(20, 'Debés adjuntar el comprobante de transferencia para completar el registro').max(5_000_000, 'El comprobante es demasiado pesado (máx 4MB)'),
  receiptFileName: z.string().max(180).optional(),
  rememberMe:      z.boolean().optional().default(true),
});

// GET /api/tenants/check-slug?slug=mi-comercio — Verifica disponibilidad del slug antes de elegir plan
router.get('/check-slug', async (req: Request, res: Response) => {
  try {
    const slug = String(req.query.slug ?? '').trim().toLowerCase();
    if (!/^[a-z0-9-]{2,40}$/.test(slug)) {
      res.status(400).json({ available: false, error: 'Solo minúsculas, números y guiones (2 a 40 caracteres).' });
      return;
    }
    const existing = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
    res.json({ available: !existing });
  } catch (err) {
    console.error('[GET /tenants/check-slug]', err);
    res.status(500).json({ available: false, error: 'Error al verificar disponibilidad' });
  }
});

router.post('/signup', signupLimiter, async (req: Request, res: Response) => {
  try {
    const data = signupSchema.parse(req.body);

    // 1. Check slug uniqueness
    const existing = await prisma.tenant.findUnique({ where: { slug: data.slug } });
    if (existing) {
      res.status(409).json({ error: 'El identificador de comercio ya está en uso. Elegí otro.' });
      return;
    }

    const passwordHash = await bcrypt.hash(data.adminPassword, 12);

    // 2. Create tenant + subscription + admin (+ transfer proof if provided) in one transaction
    const planKey: AnyPlanKey = data.planKey ?? 'BASIC';
    const pricing = await getPlatformPricing();
    const resolvedMods = planKey === 'CUSTOM' ? resolveCustomModulesWithDeps(data.customModules) : [];
    const amount = calculatePlanPrice(pricing, planKey, data.billingCycle, resolvedMods);
    const subFlags = buildSubscriptionFlagsForPlan(planKey, resolvedMods);
    const tier = resolvePlanTier(planKey === 'MENU_ONLY' || planKey === 'CUSTOM' ? 'BASIC' : planKey);
    const preset = resolveBusinessPreset(data.businessPreset);

    const result = await prisma.$transaction(async (tx) => {
      const dbPlan = data.planId
        ? await tx.plan.findUnique({ where: { id: data.planId, isActive: true } })
        : await tx.plan.findFirst({
            where: { name: { equals: tier.name, mode: 'insensitive' }, isActive: true },
          });

      const subsData: any = {
        isActive: true,
        price: amount,
        currency: 'ARS',
        paymentStatus: data.receiptDataUrl ? 'pending_review' : 'active',
        planId: dbPlan?.id ?? null,
        ...subFlags,
      };

      const acceptedAt = new Date();
      const tenant = await tx.tenant.create({
        data: {
          name:     data.storeName,
          slug:     data.slug,
          email:    data.storeEmail,
          phone:    data.storePhone,
          address:  data.storeAddress,
          isActive: true,
          acceptedTermsAt:   acceptedAt,
          acceptedPrivacyAt: acceptedAt,
          planId:   dbPlan?.id || null,
          ...(planKey === 'MENU_ONLY' ? {
            businessProfile: 'GASTRONOMY',
            operatesWithTables: false,
            posCatalogSource: 'MENU',
          } : preset ? {
            businessPreset:     preset.key,
            businessProfile:    preset.profile,
            posCatalogSource:   preset.posCatalogSource,
            operatesWithTables: preset.operatesWithTables,
            posTurnEnabled:     preset.posTurnEnabled,
            orderMonitorIcon:   preset.orderMonitorIcon,
            deliveryModes:      preset.deliveryModes,
            disabledModules:    preset.disabledModules,
          } : {}),
        },
      });

      const subscription = await tx.subscription.create({
        data: { tenantId: tenant.id, ...subsData },
      });

      const admin = await tx.user.create({
        data: {
          tenantId:     tenant.id,
          name:         data.adminName,
          email:        data.adminEmail,
          passwordHash,
          role:         'ADMIN',
          isActive:     true,
        },
      });

      if (data.receiptDataUrl) {
        await tx.subscriptionTransferProof.create({
          data: {
            tenantId: tenant.id,
            targetPlan: tier.key,
            billingCycle: data.billingCycle,
            amount,
            receiptDataUrl: data.receiptDataUrl,
            receiptFileName: data.receiptFileName || 'comprobante',
            type: 'SIGNUP',
            status: 'PENDING',
          },
        });
      }

      return { tenant, admin, subscription };
    });

    if (data.receiptDataUrl) {
      notifyTelegramEvent({
        title: '💸 Nuevo Comprobante de Pago (Alta)',
        lines: [
          { label: 'Comercio', value: `${result.tenant.name} (/${result.tenant.slug})` },
          { label: 'Usuario', value: `${result.admin.name} <${result.admin.email}>` },
          { label: 'Plan', value: `${tier.name} (${data.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensual'})` },
          { label: 'Monto', value: `$${Number(amount).toLocaleString('es-AR')}` },
        ],
        adminPath: '/platform/billing',
        attachmentDataUrl: data.receiptDataUrl,
        attachmentFileName: data.receiptFileName || 'comprobante',
      });
    }

    const token = jwt.sign(
      { userId: result.admin.id, tenantId: result.tenant.id, role: result.admin.role },
      process.env.API_SECRET_KEY as string,
      { expiresIn: data.rememberMe ? '30d' : '8h' },
    );

    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('sm_session', token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      path: '/',
      maxAge: (data.rememberMe ? 30 * 24 : 8) * 60 * 60 * 1000,
    });

    console.log(`[SIGNUP] Nuevo tenant: ${result.tenant.slug} (Plan ${tier.name}) — admin: ${result.admin.email}`);

    res.status(201).json({
      ok:         true,
      token,
      tenantSlug: result.tenant.slug,
      user:       { id: result.admin.id, name: result.admin.name, email: result.admin.email, role: result.admin.role, hideOnboardingTour: false, avatarUrl: null },
      tenant:     { id: result.tenant.id, name: result.tenant.name, slug: result.tenant.slug, address: result.tenant.address, phone: result.tenant.phone, disabledModules: result.tenant.disabledModules, operatesWithTables: result.tenant.operatesWithTables, deliveryModes: result.tenant.deliveryModes, businessProfile: result.tenant.businessProfile, businessPreset: result.tenant.businessPreset, posCatalogSource: result.tenant.posCatalogSource, posTurnEnabled: result.tenant.posTurnEnabled, orderMonitorIcon: result.tenant.orderMonitorIcon },
      subscription: { ...result.subscription, planName: tier.name },
      message:    `Comercio "${data.storeName}" creado con Plan ${tier.name}. Ya podés operar inmediatamente.`,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[SIGNUP error]', err);
    res.status(500).json({ error: 'Error interno al crear el comercio' });
  }
});

const backupLimiter = rateLimit({
  windowMs: 2 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Esperá un par de minutos antes de generar otro respaldo completo.' },
});

// GET /api/tenants/export-backup — Exportación completa de datos del comercio (solo ADMIN, sin secretos)
router.get('/export-backup', authenticate, tenantGuard, requireAdmin, backupLimiter, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const [
      tenant,
      products,
      variants,
      clients,
      suppliers,
      sales,
      purchases,
      expenses,
      cashRegisters,
      vouchers,
      appointments,
    ] = await Promise.all([
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, slug: true, email: true, phone: true, address: true, businessProfile: true },
      }),
      prisma.product.findMany({
        where: { tenantId, deletedAt: null },
        include: { category: { select: { name: true } }, defaultSupplier: { select: { name: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.productVariant.findMany({
        where: { tenantId, isActive: true },
        include: { product: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.client.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { name: 'asc' },
        select: { customerCode: true, name: true, document: true, phone: true, email: true, address: true, pointsBalance: true, notes: true, createdAt: true },
      }),
      prisma.supplier.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { name: 'asc' },
        select: { name: true, cuit: true, contact: true, phone: true, email: true, address: true, notes: true, createdAt: true },
      }),
      prisma.sale.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 5000,
        include: {
          client: { select: { name: true } },
          user: { select: { name: true } },
          items: { select: { quantity: true, unitPrice: true, subtotal: true, variantName: true, product: { select: { name: true } } } },
        },
      }),
      prisma.purchase.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 2000,
        include: { supplier: { select: { name: true } } },
      }),
      prisma.expense.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { date: 'desc' },
        take: 2000,
        select: { date: true, category: true, description: true, amount: true, notes: true },
      }),
      prisma.cashRegister.findMany({
        where: { tenantId },
        orderBy: { openedAt: 'desc' },
        take: 500,
        select: { terminalName: true, status: true, openingAmount: true, closingAmount: true, expectedAmount: true, difference: true, openedAt: true, closedAt: true, notes: true },
      }),
      prisma.storeVoucher.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        select: { code: true, type: true, initialAmount: true, balance: true, status: true, expiresAt: true, notes: true, createdAt: true },
      }),
      prisma.appointment.findMany({
        where: { tenantId },
        orderBy: { date: 'desc' },
        take: 2000,
        include: { client: { select: { name: true, phone: true } }, service: { select: { name: true } } },
      }),
    ]);

    if (!tenant) {
      res.status(404).json({ error: 'Comercio no encontrado' });
      return;
    }

    const fmtDate = (d?: Date | null) => (d ? new Date(d).toLocaleString('es-AR') : '');

    const payload = {
      exportedAt: new Date().toISOString(),
      tenant,
      summary: {
        products: products.length,
        variants: variants.length,
        clients: clients.length,
        suppliers: suppliers.length,
        sales: sales.length,
        purchases: purchases.length,
        expenses: expenses.length,
        cashRegisters: cashRegisters.length,
        vouchers: vouchers.length,
        appointments: appointments.length,
      },
      data: {
        products: products.map((p) => ({
          SKU: p.sku ?? '',
          'Código de Barras': p.barcode ?? '',
          Nombre: p.name,
          Tipo: p.isService ? 'Servicio' : p.isInternalSupply ? 'Insumo Interno' : 'Producto',
          Categoría: p.category?.name ?? '',
          Precio: Number(p.price),
          Costo: p.costPrice != null ? Number(p.costPrice) : '',
          Stock: p.stock,
          'Stock Mínimo': p.minStock,
          IVA: p.ivaRate ?? 'IVA_21',
          Proveedor: p.defaultSupplier?.name ?? '',
          Descripción: p.description ?? '',
        })),
        variants: variants.map((v) => ({
          Producto: v.product?.name ?? '',
          Variante: v.name,
          SKU: v.sku ?? '',
          'Código de Barras': v.barcode ?? '',
          Precio: v.price != null ? Number(v.price) : '',
          Stock: v.stock,
        })),
        clients: clients.map((c) => ({
          Código: c.customerCode ?? '',
          Nombre: c.name,
          'DNI / CUIT': c.document ?? '',
          Teléfono: c.phone ?? '',
          Email: c.email ?? '',
          Dirección: c.address ?? '',
          Puntos: c.pointsBalance,
          Notas: c.notes ?? '',
          Alta: fmtDate(c.createdAt),
        })),
        suppliers: suppliers.map((s) => ({
          Nombre: s.name,
          CUIT: s.cuit ?? '',
          Contacto: s.contact ?? '',
          Teléfono: s.phone ?? '',
          Email: s.email ?? '',
          Dirección: s.address ?? '',
          Notas: s.notes ?? '',
        })),
        sales: sales.map((s) => ({
          Fecha: fmtDate(s.createdAt),
          Total: Number(s.total),
          Descuento: Number(s.discount),
          'Medio Pago': s.paymentMethod,
          Lista: s.priceListName ?? '',
          Vale: s.voucherCode ?? '',
          Cliente: s.client?.name ?? '',
          Vendedor: s.user?.name ?? '',
          Detalle: s.items.map((i) => `${i.quantity}x ${i.product?.name ?? 'Ítem'}${i.variantName ? ` (${i.variantName})` : ''}`).join(' | '),
          Notas: s.notes ?? '',
        })),
        purchases: purchases.map((p) => ({
          Fecha: fmtDate(p.createdAt),
          Proveedor: p.supplier?.name ?? '',
          Comprobante: p.invoiceNumber ? `${p.invoiceType || ''} ${p.invoiceNumber}`.trim() : '',
          Total: Number(p.total),
          Abonado: Number(p.paidAmount || 0),
          Estado: p.paymentStatus,
          Vencimiento: fmtDate(p.dueDate),
          Notas: p.notes ?? '',
        })),
        expenses: expenses.map((e) => ({
          Fecha: fmtDate(e.date),
          Categoría: e.category,
          Descripción: e.description,
          Monto: Number(e.amount),
          Notas: e.notes ?? '',
        })),
        cashRegisters: cashRegisters.map((c) => ({
          Caja: c.terminalName,
          Estado: c.status,
          Apertura: fmtDate(c.openedAt),
          Cierre: fmtDate(c.closedAt),
          'Monto Inicial': Number(c.openingAmount),
          'Monto Cierre': c.closingAmount != null ? Number(c.closingAmount) : '',
          Esperado: c.expectedAmount != null ? Number(c.expectedAmount) : '',
          Diferencia: c.difference != null ? Number(c.difference) : '',
          Notas: c.notes ?? '',
        })),
        vouchers: vouchers.map((v) => ({
          Código: v.code,
          Tipo: v.type === 'GIFT_CARD' ? 'Gift Card' : 'Vale de cambio',
          'Monto Inicial': Number(v.initialAmount),
          Saldo: Number(v.balance),
          Estado: v.status,
          Vencimiento: fmtDate(v.expiresAt),
          Notas: v.notes ?? '',
        })),
        appointments: appointments.map((a) => ({
          Fecha: fmtDate(a.date),
          Estado: a.status,
          Cliente: a.client?.name ?? '',
          Teléfono: a.client?.phone ?? '',
          Servicio: a.service?.name ?? '',
          Notas: a.notes ?? '',
        })),
      },
    };

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'EXPORT',
        entity: 'TenantBackup',
        entityId: tenantId,
        newValues: payload.summary as object,
        ipAddress: req.ip,
      },
    });

    res.json(payload);
  } catch (err) {
    console.error('[GET /tenants/export-backup]', err);
    res.status(500).json({ error: 'Error al generar el respaldo del local' });
  }
});

export default router;
