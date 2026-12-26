import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { realtimeBus } from '../lib/realtime';
import {
  normalizePhone,
  generateNextCustomerCodeTx,
  getTenantLoyaltyConfig,
  computeEarnPoints,
  evaluateRewardDiscount,
} from '../services/loyalty.service';

const router = Router();
router.use(authenticate, tenantGuard);

// GET /api/loyalty/config — Obtener configuración, reglas y recompensas del comercio
router.get('/config', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const cfg = await getTenantLoyaltyConfig(tenantId);
    res.json(cfg);
  } catch (err) {
    console.error('[GET /api/loyalty/config]', err);
    res.status(500).json({ error: 'Error al cargar la configuración de puntos' });
  }
});

// PUT /api/loyalty/config — Guardar programa, reglas por producto/categoría y catálogo de recompensas (Admin)
const saveConfigSchema = z.object({
  program: z.object({
    isEnabled: z.boolean(),
    pointsLabel: z.string().trim().min(1).max(30).default('Puntos'),
    earnMode: z.enum(['AMOUNT', 'ITEMS', 'BOTH']).default('AMOUNT'),
    pointsPerAmount: z.number().int().min(1).max(10000).default(1),
    amountPerPoint: z.number().positive().max(10_000_000).default(1000),
    roundingMode: z.enum(['FLOOR', 'ROUND']).default('FLOOR'),
    awardOnQrMenu: z.boolean().default(true),
  }),
  rules: z.array(
    z.object({
      id: z.string().optional(),
      targetType: z.enum(['PRODUCT', 'CATEGORY']),
      productId: z.string().nullable().optional(),
      categoryId: z.string().nullable().optional(),
      targetName: z.string().trim().max(120).nullable().optional(),
      pointsPerUnit: z.number().int().min(1).max(1000),
      isActive: z.boolean().optional().default(true),
    }),
  ).optional().default([]),
  rewards: z.array(
    z.object({
      id: z.string().optional(),
      name: z.string().trim().min(2).max(100),
      description: z.string().trim().max(240).nullable().optional(),
      pointsCost: z.number().int().min(1).max(1_000_000),
      rewardType: z.enum(['FREE_ITEM', 'DISCOUNT_FIXED', 'DISCOUNT_PERCENT']),
      productId: z.string().nullable().optional(),
      categoryId: z.string().nullable().optional(),
      targetName: z.string().trim().max(120).nullable().optional(),
      discountValue: z.number().nonnegative().nullable().optional(),
      isActive: z.boolean().optional().default(true),
    }),
  ).optional().default([]),
});

router.put('/config', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const parsed = saveConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const { program, rules, rewards } = parsed.data;

    await prisma.$transaction(async (tx) => {
      await tx.loyaltyProgram.upsert({
        where: { tenantId },
        update: {
          isEnabled: program.isEnabled,
          pointsLabel: program.pointsLabel,
          earnMode: program.earnMode,
          pointsPerAmount: program.pointsPerAmount,
          amountPerPoint: program.amountPerPoint,
          roundingMode: program.roundingMode,
          awardOnQrMenu: program.awardOnQrMenu,
        },
        create: {
          tenantId,
          isEnabled: program.isEnabled,
          pointsLabel: program.pointsLabel,
          earnMode: program.earnMode,
          pointsPerAmount: program.pointsPerAmount,
          amountPerPoint: program.amountPerPoint,
          roundingMode: program.roundingMode,
          awardOnQrMenu: program.awardOnQrMenu,
        },
      });

      // Reemplazar reglas activas de forma limpia
      await tx.loyaltyItemRule.deleteMany({ where: { tenantId } });
      if (rules.length > 0) {
        await tx.loyaltyItemRule.createMany({
          data: rules.map((r) => ({
            tenantId,
            targetType: r.targetType,
            productId: r.targetType === 'PRODUCT' ? (r.productId || null) : null,
            categoryId: r.targetType === 'CATEGORY' ? (r.categoryId || null) : null,
            targetName: r.targetName || null,
            pointsPerUnit: r.pointsPerUnit,
            isActive: r.isActive ?? true,
          })),
        });
      }

      // Reemplazar catálogo de recompensas
      await tx.loyaltyReward.deleteMany({ where: { tenantId } });
      if (rewards.length > 0) {
        await tx.loyaltyReward.createMany({
          data: rewards.map((rw) => ({
            tenantId,
            name: rw.name,
            description: rw.description || null,
            pointsCost: rw.pointsCost,
            rewardType: rw.rewardType,
            productId: rw.rewardType === 'FREE_ITEM' ? (rw.productId || null) : null,
            categoryId: rw.rewardType === 'FREE_ITEM' ? (rw.categoryId || null) : null,
            targetName: rw.targetName || null,
            discountValue: rw.rewardType !== 'FREE_ITEM' ? (rw.discountValue ?? 0) : null,
            isActive: rw.isActive ?? true,
          })),
        });
      }
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPDATE',
        entity: 'LoyaltyProgram',
        entityId: tenantId,
        newValues: { isEnabled: program.isEnabled, earnMode: program.earnMode, rulesCount: rules.length, rewardsCount: rewards.length },
      },
    }).catch(() => {});

    realtimeBus.publish(tenantId, 'tenant:updated', { actorId: userId });
    const updated = await getTenantLoyaltyConfig(tenantId);
    res.json(updated);
  } catch (err) {
    console.error('[PUT /api/loyalty/config]', err);
    res.status(500).json({ error: 'Error al guardar la configuración de puntos' });
  }
});

// GET /api/loyalty/clients/search?q=... — Búsqueda rápida en POS (código, teléfono, nombre o documento)
router.get('/clients/search', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const q = String(req.query.q ?? '').trim();
    const digits = q.replace(/\D/g, '');
    const phoneNorm = normalizePhone(q);

    const where: any = { tenantId, isActive: true, deletedAt: null };
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { customerCode: { contains: q, mode: 'insensitive' } },
        { document: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ phoneNormalized: { contains: digits } }] : []),
        ...(phoneNorm ? [{ phoneNormalized: phoneNorm }] : []),
      ];
    }

    const clients = await prisma.client.findMany({
      where,
      orderBy: [{ pointsBalance: 'desc' }, { name: 'asc' }],
      take: 12,
      select: {
        id: true,
        customerCode: true,
        name: true,
        phone: true,
        phoneNormalized: true,
        document: true,
        pointsBalance: true,
        source: true,
      },
    });

    res.json(clients);
  } catch (err) {
    console.error('[GET /api/loyalty/clients/search]', err);
    res.status(500).json({ error: 'Error al buscar clientes' });
  }
});

// POST /api/loyalty/clients/quick — Alta rápida desde el POS (Admin o Empleado)
const quickClientSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre del cliente').max(100),
  phone: z.string().trim().max(30).optional().nullable().or(z.literal('')),
  document: z.string().trim().max(30).optional().nullable().or(z.literal('')),
  email: z.string().trim().email('Ingresá un email válido').optional().nullable().or(z.literal('')),
  address: z.string().trim().max(240).optional().nullable().or(z.literal('')),
});

router.post('/clients/quick', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const parsed = quickClientSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const { name, phone, document, email, address } = parsed.data;
    const cleanPhone = phone?.trim() || null;
    const phoneNorm = cleanPhone ? normalizePhone(cleanPhone) : null;

    // Si ya existe un cliente con el mismo teléfono normalizado, devolverlo sin duplicar
    if (phoneNorm && phoneNorm.length >= 6) {
      const tail10 = phoneNorm.length >= 10 ? phoneNorm.slice(-10) : phoneNorm;
      const existing = await prisma.client.findFirst({
        where: {
          tenantId,
          deletedAt: null,
          OR: [
            { phoneNormalized: phoneNorm },
            { phoneNormalized: { endsWith: tail10 } },
          ],
        },
        select: {
          id: true, customerCode: true, name: true, phone: true,
          phoneNormalized: true, document: true, email: true, address: true,
          pointsBalance: true, source: true,
        },
      });
      if (existing) {
        res.json({ ...existing, alreadyExisted: true });
        return;
      }
    }

    const client = await prisma.$transaction(async (tx) => {
      const customerCode = await generateNextCustomerCodeTx(tx, tenantId);
      return tx.client.create({
        data: {
          tenantId,
          customerCode,
          name,
          phone: cleanPhone,
          phoneNormalized: phoneNorm,
          document: document?.trim() || null,
          email: email?.trim() || null,
          address: address?.trim() || null,
          source: 'POS',
          isActive: true,
        },
        select: {
          id: true, customerCode: true, name: true, phone: true,
          phoneNormalized: true, document: true, email: true, address: true,
          pointsBalance: true, source: true,
        },
      });
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'Client',
        entityId: client.id,
        newValues: { name, phone: cleanPhone, address: address?.trim() || null, source: 'POS' },
      },
    }).catch(() => {});

    res.status(201).json(client);
  } catch (err) {
    console.error('[POST /api/loyalty/clients/quick]', err);
    res.status(500).json({ error: 'Error al crear el cliente' });
  }
});

// POST /api/loyalty/preview — Estima puntos a ganar y evalúa recompensas disponibles para el ticket POS
const previewSchema = z.object({
  clientId: z.string().optional().nullable(),
  subtotal: z.number().nonnegative(),
  manualDiscount: z.number().nonnegative().default(0),
  redeemRewardId: z.string().optional().nullable(),
  items: z.array(
    z.object({
      productId: z.string(),
      categoryId: z.string().nullable().optional(),
      quantity: z.number().int().positive(),
      unitPrice: z.number().nonnegative(),
    }),
  ),
});

router.post('/preview', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = previewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos inválidos' });
      return;
    }

    const { clientId, subtotal, manualDiscount, redeemRewardId, items } = parsed.data;
    const cartItems = items.map((i) => ({
      productId: i.productId,
      categoryId: i.categoryId ?? null,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    }));
    const cfg = await getTenantLoyaltyConfig(tenantId);
    const client = clientId
      ? await prisma.client.findFirst({
          where: { id: clientId, tenantId, deletedAt: null },
          select: { id: true, pointsBalance: true },
        })
      : null;

    const balance = client?.pointsBalance ?? 0;

    // Evaluar todas las recompensas activas
    const rewardsEvaluated = cfg.rewards.map((rw) => {
      const evalRes = evaluateRewardDiscount(rw, cartItems, subtotal);
      const hasEnoughPoints = balance >= rw.pointsCost;
      return {
        ...rw,
        hasEnoughPoints,
        applicable: hasEnoughPoints && evalRes.applicable,
        discountAmount: evalRes.discountAmount,
        bonifiedProductId: evalRes.bonifiedProductId,
        reason: !hasEnoughPoints
          ? `Faltan ${rw.pointsCost - balance} ${cfg.program.pointsLabel.toLowerCase()}`
          : evalRes.reason,
      };
    });

    const selectedReward = redeemRewardId
      ? rewardsEvaluated.find((r) => r.id === redeemRewardId && r.applicable) ?? null
      : null;

    const rewardDiscount = selectedReward?.discountAmount ?? 0;
    const netPaid = Math.max(0, subtotal - manualDiscount - rewardDiscount);
    const estimatedEarn = computeEarnPoints(
      cfg.program,
      cfg.rules,
      cartItems,
      netPaid,
      selectedReward?.bonifiedProductId ?? null,
    );

    res.json({
      isEnabled: cfg.program.isEnabled,
      pointsLabel: cfg.program.pointsLabel,
      currentBalance: balance,
      estimatedEarn,
      selectedRewardDiscount: rewardDiscount,
      selectedRewardPointsCost: selectedReward?.pointsCost ?? 0,
      projectedBalance: Math.max(0, balance - (selectedReward?.pointsCost ?? 0) + estimatedEarn),
      rewards: rewardsEvaluated,
    });
  } catch (err) {
    console.error('[POST /api/loyalty/preview]', err);
    res.status(500).json({ error: 'Error al calcular puntos' });
  }
});

// GET /api/loyalty/clients/:id/ledger — Historial completo de puntos y transacciones del cliente
router.get('/clients/:id/ledger', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const client = await prisma.client.findFirst({
      where: { id: req.params.id, tenantId },
      select: {
        id: true, customerCode: true, name: true, phone: true, email: true,
        document: true, pointsBalance: true, source: true, createdAt: true,
      },
    });
    if (!client) {
      res.status(404).json({ error: 'Cliente no encontrado' });
      return;
    }

    const [ledger, sales, menuOrders, cfg] = await Promise.all([
      prisma.pointLedger.findMany({
        where: { tenantId, clientId: client.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.sale.findMany({
        where: { tenantId, clientId: client.id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true, total: true, discount: true, paymentMethod: true,
          pointsEarned: true, pointsRedeemed: true, rewardAppliedName: true,
          createdAt: true,
        },
      }),
      prisma.menuOrder.findMany({
        where: { tenantId, clientId: client.id },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true, orderNumber: true, total: true, status: true, orderType: true,
          pointsEarned: true, pointsAwarded: true, createdAt: true,
        },
      }),
      getTenantLoyaltyConfig(tenantId),
    ]);

    const availableRewards = cfg.rewards.filter((r) => client.pointsBalance >= r.pointsCost);

    res.json({
      client,
      pointsLabel: cfg.program.pointsLabel,
      programEnabled: cfg.program.isEnabled,
      availableRewards,
      ledger,
      sales: sales.map((s) => ({ ...s, total: Number(s.total), discount: Number(s.discount) })),
      menuOrders: menuOrders.map((o) => ({ ...o, total: Number(o.total) })),
    });
  } catch (err) {
    console.error('[GET /api/loyalty/clients/:id/ledger]', err);
    res.status(500).json({ error: 'Error al obtener historial del cliente' });
  }
});

// POST /api/loyalty/clients/:id/adjust — Ajuste manual de puntos con motivo obligatorio (Admin)
const adjustSchema = z.object({
  pointsDelta: z.number().int().refine((n) => n !== 0, 'La variación debe ser distinta de 0'),
  reason: z.string().trim().min(3, 'Ingresá un motivo de al menos 3 caracteres').max(200),
});

router.post('/clients/:id/adjust', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const parsed = adjustSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const { pointsDelta, reason } = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      const client = await tx.client.findFirst({
        where: { id: req.params.id, tenantId, deletedAt: null },
      });
      if (!client) return null;

      let updatedClient;
      if (pointsDelta >= 0) {
        updatedClient = await tx.client.update({
          where: { id: client.id },
          data: { pointsBalance: { increment: pointsDelta } },
          select: { pointsBalance: true },
        });
      } else {
        const deduct = Math.min(client.pointsBalance, Math.abs(pointsDelta));
        const res = await tx.client.updateMany({
          where: { id: client.id, tenantId, pointsBalance: { gte: deduct } },
          data: { pointsBalance: { decrement: deduct } },
        });
        if (res.count === 0) {
          throw new Error('El saldo de puntos cambió concurrentemente. Reintentá el ajuste.');
        }
        updatedClient = await tx.client.findUniqueOrThrow({
          where: { id: client.id },
          select: { pointsBalance: true },
        });
      }

      const newBalance = updatedClient.pointsBalance;
      const actualDelta = newBalance - client.pointsBalance;

      const entry = await tx.pointLedger.create({
        data: {
          tenantId,
          clientId: client.id,
          orderRef: 'Ajuste manual',
          source: 'MANUAL',
          type: 'ADJUSTMENT',
          pointsDelta: actualDelta,
          balanceAfter: newBalance,
          description: reason,
          createdById: userId,
        },
      });

      return { newBalance, entry };
    });

    if (!result) {
      res.status(404).json({ error: 'Cliente no encontrado' });
      return;
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPDATE',
        entity: 'Client',
        entityId: req.params.id,
        newValues: { pointsAdjustment: pointsDelta, reason, newBalance: result.newBalance },
      },
    }).catch(() => {});

    res.json(result);
  } catch (err) {
    console.error('[POST /api/loyalty/clients/:id/adjust]', err);
    res.status(500).json({ error: 'Error al ajustar los puntos' });
  }
});

export default router;
