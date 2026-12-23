import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const PAYMENT_METHODS = ['CASH', 'DEBIT', 'CREDIT', 'TRANSFER', 'QR', 'CREDIT_ACCOUNT'] as const;

const paymentRuleItemSchema = z.object({
  paymentMethod: z.enum(PAYMENT_METHODS),
  adjustmentPct: z.number().min(-99).max(300).default(0),
  priceListId:   z.string().cuid().nullable().optional(),
  isActive:      z.boolean().optional().default(true),
});

const upsertRulesSchema = z.object({
  rules: z.array(paymentRuleItemSchema).min(1).max(12),
});

const installmentSchema = z.object({
  name:           z.string().trim().min(1).max(60),
  paymentMethod:  z.enum(['CREDIT', 'QR', 'TRANSFER']).optional().default('CREDIT'),
  installments:   z.number().int().min(1).max(36),
  surchargePct:   z.number().min(-50).max(300).default(0),
  isInterestFree: z.boolean().optional().default(false),
  isActive:       z.boolean().optional().default(true),
  sortOrder:      z.number().int().min(0).max(999).optional().default(0),
});

// GET /api/pricing-rules — Vista unificada de Listas de Precios + Reglas por Medio + Planes de Cuotas
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const [priceLists, paymentRules, installmentPlans] = await Promise.all([
      prisma.priceList.findMany({
        where: { tenantId, isActive: true },
        include: { _count: { select: { productPrices: true, clients: true } } },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      }),
      prisma.paymentMethodRule.findMany({
        where: { tenantId },
        orderBy: { paymentMethod: 'asc' },
      }),
      prisma.installmentPlan.findMany({
        where: { tenantId },
        orderBy: [{ sortOrder: 'asc' }, { installments: 'asc' }],
      }),
    ]);

    res.json({ priceLists, paymentRules, installmentPlans });
  } catch (err) {
    console.error('[PricingRules GET]', err);
    res.status(500).json({ error: 'Error al cargar reglas de precios y cobros' });
  }
});

// PUT /api/pricing-rules/payment-methods — Guardar reglas por medio de pago
router.put('/payment-methods', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { rules } = upsertRulesSchema.parse(req.body);

    const priceListIds = rules.map((r) => r.priceListId).filter((id): id is string => Boolean(id));
    if (priceListIds.length > 0) {
      const valid = await prisma.priceList.findMany({
        where: { tenantId, id: { in: priceListIds } },
        select: { id: true },
      });
      const validSet = new Set(valid.map((v) => v.id));
      for (const id of priceListIds) {
        if (!validSet.has(id)) {
          res.status(400).json({ error: 'Una lista de precios seleccionada no pertenece a este comercio' });
          return;
        }
      }
    }

    await prisma.$transaction(
      rules.map((r) =>
        prisma.paymentMethodRule.upsert({
          where: { tenantId_paymentMethod: { tenantId, paymentMethod: r.paymentMethod } },
          update: {
            adjustmentPct: r.adjustmentPct,
            priceListId: r.priceListId ?? null,
            isActive: r.isActive,
          },
          create: {
            tenantId,
            paymentMethod: r.paymentMethod,
            adjustmentPct: r.adjustmentPct,
            priceListId: r.priceListId ?? null,
            isActive: r.isActive,
          },
        }),
      ),
    );

    const updated = await prisma.paymentMethodRule.findMany({
      where: { tenantId },
      orderBy: { paymentMethod: 'asc' },
    });
    res.json({ ok: true, paymentRules: updated });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[PricingRules PUT]', err);
    res.status(500).json({ error: 'Error al guardar reglas por medio de pago' });
  }
});

// POST /api/pricing-rules/installments — Crear plan de cuotas
router.post('/installments', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = installmentSchema.parse(req.body);
    const created = await prisma.installmentPlan.create({
      data: {
        tenantId,
        name: data.name,
        paymentMethod: data.paymentMethod,
        installments: data.installments,
        surchargePct: data.isInterestFree ? 0 : data.surchargePct,
        isInterestFree: data.isInterestFree,
        isActive: data.isActive,
        sortOrder: data.sortOrder,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[InstallmentPlan POST]', err);
    res.status(500).json({ error: 'Error al crear plan de cuotas' });
  }
});

// PATCH /api/pricing-rules/installments/:id — Actualizar plan de cuotas
router.patch('/installments/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.installmentPlan.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Plan de cuotas no encontrado' }); return; }

    const data = installmentSchema.partial().parse(req.body);
    const updated = await prisma.installmentPlan.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.paymentMethod !== undefined ? { paymentMethod: data.paymentMethod } : {}),
        ...(data.installments !== undefined ? { installments: data.installments } : {}),
        ...(data.isInterestFree !== undefined ? { isInterestFree: data.isInterestFree } : {}),
        ...(data.surchargePct !== undefined ? { surchargePct: data.isInterestFree ? 0 : data.surchargePct } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[InstallmentPlan PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar plan de cuotas' });
  }
});

// DELETE /api/pricing-rules/installments/:id — Eliminar plan de cuotas
router.delete('/installments/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const resDel = await prisma.installmentPlan.deleteMany({ where: { id: req.params.id, tenantId } });
    if (resDel.count === 0) { res.status(404).json({ error: 'Plan de cuotas no encontrado' }); return; }
    res.json({ ok: true });
  } catch (err) {
    console.error('[InstallmentPlan DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar plan de cuotas' });
  }
});

export default router;
