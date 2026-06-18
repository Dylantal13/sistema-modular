import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { SubscriptionPlan } from '../../../../packages/database/generated/client';

const router = Router();

const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados registros desde esta IP. Intentá en 1 hora.' },
});

// ── POST /api/tenants/signup — Crear nuevo comercio + admin + suscripción ──

const signupSchema = z.object({
  storeName:    z.string().min(2).max(80).trim(),
  slug:         z.string().min(2).max(40).trim().regex(/^[a-z0-9-]+$/, 'Solo minúsculas, números y guiones'),
  storeEmail:   z.string().email().trim(),
  storePhone:   z.string().trim().optional(),
  storeAddress: z.string().trim().optional(),
  adminName:    z.string().min(2).max(80).trim(),
  adminEmail:   z.string().email().trim(),
  adminPassword:z.string().min(8),
  planId:       z.string().optional(),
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

    // 2. Create tenant + subscription + admin in one transaction
    const result = await prisma.$transaction(async (tx) => {
      const plan = data.planId
        ? await tx.plan.findUnique({ where: { id: data.planId, isActive: true } })
        : await tx.plan.findFirst({ where: { isActive: true, isDefault: true }, orderBy: { sortOrder: 'asc' } });

      const subsData: any = {
        plan: SubscriptionPlan.FREE,
        isActive: true,
      };

      if (plan) {
        const PLAN_FEATURES = [
          'hasPOS','hasBilling','hasStats','hasCashRegister','hasSuppliers',
          'hasExpenses','hasQuotes','hasReturns','hasCRM','hasCreditAccount',
          'hasFinancialReports','hasAutoPurchases','hasNotifications',
          'hasBarcodeScanner','hasPaymentGateway','hasEcommerce',
          'hasAppointments','hasMobileApp','hasLiveDashboard',
          'hasWhatsapp','hasExpiry',
        ];
        for (const f of PLAN_FEATURES) {
          subsData[f] = (plan as any)[f] === true;
        }
        subsData.planId = plan.id;
      } else {
        // Fallback: all features enabled
        subsData.hasPOS = true; subsData.hasBilling = true; subsData.hasStats = true;
        subsData.hasCashRegister = true; subsData.hasSuppliers = true;
        subsData.hasExpenses = true; subsData.hasQuotes = true; subsData.hasReturns = true;
        subsData.hasCRM = true; subsData.hasCreditAccount = true;
        subsData.hasFinancialReports = true; subsData.hasAutoPurchases = true;
        subsData.hasNotifications = true; subsData.hasBarcodeScanner = true;
        subsData.hasPaymentGateway = true; subsData.hasEcommerce = true;
        subsData.hasAppointments = true; subsData.hasMobileApp = true;
        subsData.hasLiveDashboard = true; subsData.hasWhatsapp = true; subsData.hasExpiry = true;
      }

      const tenant = await tx.tenant.create({
        data: {
          name:     data.storeName,
          slug:     data.slug,
          email:    data.storeEmail,
          phone:    data.storePhone,
          address:  data.storeAddress,
          isActive: true,
          planId:   plan?.id || null,
        },
      });

      await tx.subscription.create({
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

      return { tenant, admin };
    });

    console.log(`[SIGNUP] Nuevo tenant: ${result.tenant.slug} — admin: ${result.admin.email}`);

    res.status(201).json({
      ok:         true,
      tenantSlug: result.tenant.slug,
      message:    `Comercio "${data.storeName}" creado. Ya podés iniciar sesión en /login`,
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
