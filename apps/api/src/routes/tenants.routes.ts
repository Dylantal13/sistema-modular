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

      const tenant = await tx.tenant.create({
        data: {
          name:     data.storeName,
          slug:     data.slug,
          email:    data.storeEmail,
          phone:    data.storePhone,
          address:  data.storeAddress,
          isActive: true,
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

export default router;
