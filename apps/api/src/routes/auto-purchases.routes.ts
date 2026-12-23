import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const generateItemSchema = z.object({
  productId: z.string().cuid(),
  quantity: z.number().int().positive(),
  unitCost: z.number().nonnegative(),
});

const generateSchema = z.object({
  supplierId: z.string().cuid(),
  items: z.array(generateItemSchema).min(1).max(200),
  notes: z.string().max(500).optional(),
  updateCostPrice: z.boolean().default(true),
  assignDefaultSupplier: z.boolean().default(true),
});

async function computeSuggestions(tenantId: string) {
  const products = await prisma.product.findMany({
    where: {
      tenantId,
      isActive: true,
      deletedAt: null,
      isService: false,
      stock: { lte: prisma.product.fields.minStock },
      minStock: { gt: 0 },
    },
    include: {
      category: { select: { name: true } },
      defaultSupplier: { select: { id: true, name: true, phone: true } },
    },
    orderBy: [{ stock: 'asc' }, { name: 'asc' }],
  });

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  // 1 sola query agregada (elimina N+1 y excluye ventas anuladas)
  const productIds = products.map((p) => p.id);
  const salesAgg = productIds.length > 0
    ? await prisma.saleItem.groupBy({
        by: ['productId'],
        where: {
          productId: { in: productIds },
          deletedAt: null,
          sale: { tenantId, deletedAt: null, createdAt: { gte: thirtyDaysAgo } },
        },
        _sum: { quantity: true },
      })
    : [];
  const soldByProduct = new Map(salesAgg.map((r) => [r.productId, r._sum.quantity || 0]));

  return products.map((p) => {
    const monthlyAvg = (soldByProduct.get(p.id) || 0) / 30;
    const suggestedQuantity = Math.max(
      1,
      p.minStock - p.stock,
      Math.ceil(monthlyAvg * 7),
    );

    return {
      productId: p.id,
      name: p.name,
      sku: p.sku,
      category: p.category?.name ?? 'Sin categoría',
      stock: p.stock,
      minStock: p.minStock,
      dailyAvg: Math.round(monthlyAvg * 100) / 100,
      suggestedQuantity,
      lastCost: Number(p.costPrice || 0),
      estimatedCost: suggestedQuantity * Number(p.costPrice || 0),
      defaultSupplierId: p.defaultSupplier?.id ?? null,
      defaultSupplierName: p.defaultSupplier?.name ?? null,
      defaultSupplierPhone: p.defaultSupplier?.phone ?? null,
    };
  });
}

// GET /api/auto-purchases/suggestions — compatibilidad
router.get('/suggestions', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasAutoPurchases) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const suggestions = await computeSuggestions(tenantId!);
    res.json(suggestions);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/auto-purchases/overview — sugerencias + proveedores + productos sin stock mínimo configurado
router.get('/overview', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasAutoPurchases) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const [suggestions, unconfiguredCount, trackedCount, suppliers] = await Promise.all([
      computeSuggestions(tenantId!),
      prisma.product.count({
        where: { tenantId, isActive: true, deletedAt: null, isService: false, minStock: 0 },
      }),
      prisma.product.count({
        where: { tenantId, isActive: true, deletedAt: null, isService: false, minStock: { gt: 0 } },
      }),
      prisma.supplier.findMany({
        where: { tenantId, isActive: true, deletedAt: null },
        select: { id: true, name: true, phone: true, contact: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    res.json({
      suggestions,
      unconfiguredCount,
      trackedCount,
      suppliers,
    });
  } catch (err) {
    console.error('[AutoPurchases overview GET]', err);
    res.status(500).json({ error: 'Error al cargar reposición' });
  }
});

// PATCH /api/auto-purchases/min-stock — configurar stock mínimo por producto o umbral global para los que están en 0
router.patch('/min-stock', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasAutoPurchases) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const body = z.object({
      productId: z.string().cuid().optional(),
      applyToUnconfigured: z.boolean().optional(),
      minStock: z.number().int().min(0).max(100000),
      defaultSupplierId: z.string().cuid().nullable().optional(),
    }).parse(req.body);

    if (body.applyToUnconfigured) {
      const result = await prisma.product.updateMany({
        where: { tenantId, isActive: true, deletedAt: null, isService: false, minStock: 0 },
        data: { minStock: body.minStock },
      });
      res.json({ ok: true, updatedCount: result.count });
      return;
    }

    if (!body.productId) {
      res.status(400).json({ error: 'Indicá un producto o applyToUnconfigured' });
      return;
    }

    // Evitar IDOR cross-tenant en defaultSupplierId
    if (body.defaultSupplierId) {
      const validSupplier = await prisma.supplier.findFirst({
        where: { id: body.defaultSupplierId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!validSupplier) {
        res.status(404).json({ error: 'Proveedor no encontrado en este comercio' });
        return;
      }
    }

    const updated = await prisma.product.updateMany({
      where: { id: body.productId, tenantId, deletedAt: null },
      data: {
        minStock: body.minStock,
        ...(body.defaultSupplierId !== undefined ? { defaultSupplierId: body.defaultSupplierId } : {}),
      },
    });
    if (updated.count === 0) {
      res.status(404).json({ error: 'Producto no encontrado' });
      return;
    }

    res.json({ ok: true, updatedCount: 1 });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[AutoPurchases min-stock PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar stock mínimo' });
  }
});

// POST /api/auto-purchases/generate — genera compra real vinculada a proveedor y suma stock
router.post('/generate', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasAutoPurchases) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const parsed = generateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() });
      return;
    }

    const { supplierId, items, notes, updateCostPrice, assignDefaultSupplier } = parsed.data;

    const supplier = await prisma.supplier.findFirst({
      where: { id: supplierId, tenantId, deletedAt: null },
    });
    if (!supplier) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }

    const productIds = items.map((i) => i.productId);
    const uniqueIds = new Set(productIds);
    if (uniqueIds.size !== productIds.length) {
      res.status(400).json({ error: 'Hay productIds duplicados en los items' });
      return;
    }

    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, tenantId, deletedAt: null },
      select: { id: true, defaultSupplierId: true },
    });
    if (products.length !== uniqueIds.size) {
      res.status(400).json({ error: 'Uno o más productos no pertenecen a este comercio' });
      return;
    }

    const prodMap = new Map(products.map((p) => [p.id, p]));
    const total = items.reduce((sum, i) => sum + i.quantity * i.unitCost, 0);

    const purchase = await prisma.$transaction(async (tx) => {
      const p = await tx.purchase.create({
        data: {
          tenantId: tenantId!,
          supplierId,
          userId: userId!,
          total,
          notes: notes ?? 'Reposición automática por stock bajo',
          items: {
            create: items.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              unitCost: i.unitCost,
              subtotal: i.quantity * i.unitCost,
            })),
          },
        },
        include: { items: true },
      });

      await Promise.all(
        items.map((i) => {
          const existing = prodMap.get(i.productId);
          return tx.product.update({
            where: { id: i.productId },
            data: {
              stock: { increment: i.quantity },
              ...(updateCostPrice && i.unitCost > 0 ? { costPrice: i.unitCost } : {}),
              ...(assignDefaultSupplier && !existing?.defaultSupplierId ? { defaultSupplierId: supplierId } : {}),
            },
          });
        }),
      );

      return p;
    });

    await prisma.auditLog.create({
      data: {
        tenantId: tenantId!,
        userId: userId!,
        action: 'CREATE',
        entity: 'Purchase',
        entityId: purchase.id,
        newValues: { supplierId, supplierName: supplier.name, total, itemCount: items.length },
      },
    });

    res.status(201).json(purchase);
  } catch (err) {
    console.error('[AutoPurchases generate POST]', err);
    res.status(500).json({ error: 'Error al generar orden de reposición' });
  }
});

export default router;
