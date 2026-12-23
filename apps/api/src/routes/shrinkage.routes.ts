import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const createShrinkageSchema = z.object({
  productId: z.string().cuid(),
  variantId: z.string().cuid().optional().nullable(),
  quantity:  z.number().positive().max(100000),
  reason:    z.enum(['EXPIRED', 'DAMAGED', 'SPOILED', 'THEFT', 'KITCHEN_WASTE', 'OTHER']).default('OTHER'),
  notes:     z.string().trim().max(400).optional(),
});

// GET /api/shrinkage — Historial y resumen de mermas/desperdicios
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const days = Math.min(365, Math.max(1, parseInt(String(req.query.days ?? '30'), 10) || 30));
    const since = new Date(Date.now() - days * 86_400_000);

    const rows = await prisma.stockShrinkage.findMany({
      where: { tenantId, createdAt: { gte: since } },
      include: { product: { select: { id: true, name: true, sku: true, unit: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const totalCost = Math.round(rows.reduce((acc, r) => acc + Number(r.totalCost), 0) * 100) / 100;
    const byReason: Record<string, { count: number; cost: number }> = {};
    for (const r of rows) {
      if (!byReason[r.reason]) byReason[r.reason] = { count: 0, cost: 0 };
      byReason[r.reason].count += 1;
      byReason[r.reason].cost = Math.round((byReason[r.reason].cost + Number(r.totalCost)) * 100) / 100;
    }

    res.json({ shrinkages: rows, totalCost, byReason, days });
  } catch (err) {
    console.error('[Shrinkage GET]', err);
    res.status(500).json({ error: 'Error al cargar mermas' });
  }
});

// POST /api/shrinkage — Registrar merma y descontar stock atómicamente
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = createShrinkageSchema.parse(req.body);

    const created = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: data.productId, tenantId, deletedAt: null },
        select: { id: true, name: true, costPrice: true, stock: true },
      });
      if (!product) throw new Error('PRODUCTO_NO_ENCONTRADO');

      const unitCost = Number(product.costPrice ?? 0);
      const totalCost = Math.round(unitCost * data.quantity * 100) / 100;
      const qtyInt = Math.max(1, Math.round(data.quantity));

      if (data.variantId) {
        const variant = await tx.productVariant.findFirst({
          where: { id: data.variantId, tenantId, productId: product.id },
          select: { id: true, stock: true },
        });
        if (!variant) throw new Error('VARIANTE_NO_ENCONTRADA');
        await tx.productVariant.update({
          where: { id: variant.id },
          data: { stock: Math.max(0, variant.stock - qtyInt) },
        });
      }

      await tx.product.update({
        where: { id: product.id },
        data: { stock: Math.max(0, product.stock - qtyInt) },
      });

      const rec = await tx.stockShrinkage.create({
        data: {
          tenantId,
          productId: product.id,
          variantId: data.variantId || null,
          userId,
          quantity: data.quantity,
          unitCost,
          totalCost,
          reason: data.reason,
          notes: data.notes || null,
        },
        include: { product: { select: { id: true, name: true, sku: true, unit: true } } },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          userId,
          action: 'CREATE',
          entity: 'StockShrinkage',
          entityId: rec.id,
          newValues: { productName: product.name, quantity: data.quantity, reason: data.reason, totalCost } as object,
        },
      });

      return rec;
    });

    res.status(201).json(created);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' }); return; }
    if (err instanceof Error && err.message === 'PRODUCTO_NO_ENCONTRADO') { res.status(404).json({ error: 'Producto no encontrado' }); return; }
    if (err instanceof Error && err.message === 'VARIANTE_NO_ENCONTRADA') { res.status(404).json({ error: 'Variante no encontrada' }); return; }
    console.error('[Shrinkage POST]', err);
    res.status(500).json({ error: 'Error al registrar merma' });
  }
});

export default router;
