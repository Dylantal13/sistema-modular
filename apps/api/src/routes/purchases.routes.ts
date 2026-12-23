import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { recalculateRecipeCostsForIngredientsTx } from '../lib/recipe-stock';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasSuppliers'));

const itemSchema = z.object({
  productId:  z.string().cuid(),
  quantity:   z.number().int().positive(),
  unitCost:   z.number().nonnegative(),
  expiryDate: z.string().optional(),
});

const purchaseSchema = z.object({
  supplierId:      z.string().cuid(),
  notes:           z.string().optional(),
  items:           z.array(itemSchema).min(1),
  updateCostPrice: z.boolean().default(true),
  invoiceNumber:   z.string().trim().max(40).optional(),
  invoiceType:     z.enum(['FA', 'FB', 'FC', 'TICKET', 'REMITO']).optional(),
  netAmount:       z.number().nonnegative().optional(),
  ivaAmount:       z.number().nonnegative().optional(),
  paymentStatus:   z.enum(['PAID', 'PARTIAL', 'UNPAID']).optional().default('PAID'),
  paidAmount:      z.number().nonnegative().optional(),
  dueDate:         z.string().optional(),
});

// GET /api/purchases — Lista de órdenes de compra
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const purchases = await prisma.purchase.findMany({
      where: { tenantId, deletedAt: null },
      include: {
        supplier: { select: { id: true, name: true } },
        user:     { select: { id: true, name: true } },
        items:    { include: { product: { select: { id: true, name: true, sku: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(purchases);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/purchases/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const purchase = await prisma.purchase.findFirst({
      where: { id: req.params.id, tenantId },
      include: {
        supplier: true,
        user:     { select: { name: true } },
        items:    { include: { product: { select: { id: true, name: true, sku: true } } } },
      },
    });
    if (!purchase) { res.status(404).json({ error: 'Compra no encontrada' }); return; }
    res.json(purchase);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/purchases — Crear una orden de compra y actualizar stock + costPrice
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const {
      supplierId, notes, items, updateCostPrice,
      invoiceNumber, invoiceType, netAmount, ivaAmount,
      paymentStatus, paidAmount, dueDate,
    } = purchaseSchema.parse(req.body);

    // Verify supplier belongs to tenant
    const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, tenantId } });
    if (!supplier) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }

    // Verify all products belong to tenant
    const productIds = items.map((i) => i.productId);
    const products = await prisma.product.findMany({ where: { id: { in: productIds }, tenantId } });
    if (products.length !== productIds.length) {
      res.status(400).json({ error: 'Uno o más productos no encontrados' }); return;
    }

    const total = items.reduce((sum, i) => sum + i.quantity * i.unitCost, 0);
    const resolvedPaid = paymentStatus === 'PAID'
      ? total
      : paymentStatus === 'UNPAID'
        ? 0
        : Math.min(total, Math.max(0, paidAmount ?? 0));
    const resolvedStatus = resolvedPaid >= total - 0.01 ? 'PAID' : resolvedPaid > 0 ? 'PARTIAL' : 'UNPAID';

    // Transaction: create purchase + update stock (and optionally costPrice)
    const purchase = await prisma.$transaction(async (tx) => {
      const p = await tx.purchase.create({
        data: {
          tenantId,
          supplierId,
          userId,
          total,
          invoiceNumber: invoiceNumber || null,
          invoiceType:   invoiceType || null,
          netAmount:     netAmount ?? null,
          ivaAmount:     ivaAmount ?? null,
          paymentStatus: resolvedStatus,
          paidAmount:    resolvedPaid,
          dueDate:       dueDate ? new Date(dueDate) : null,
          notes,
          items: {
            create: items.map((i) => ({
              productId:        i.productId,
              quantity:         i.quantity,
              unitCost:         i.unitCost,
              subtotal:         i.quantity * i.unitCost,
              expiryDate:       i.expiryDate ? new Date(i.expiryDate) : null,
              remainingQuantity: i.quantity,
            })),
          },
        },
        include: {
          supplier: { select: { name: true } },
          user:     { select: { name: true } },
          items:    { include: { product: { select: { id: true, name: true } } } },
        },
      });

      // Update stock and optionally costPrice for each product
      await Promise.all(
        items.map((i) =>
          tx.product.update({
            where: { id: i.productId },
            data: {
              stock: { increment: i.quantity },
              ...(updateCostPrice ? { costPrice: i.unitCost } : {}),
            },
          }),
        ),
      );

      // Si cambió el costo de insumos, recalcular automáticamente el costo real de los platos con receta
      if (updateCostPrice) {
        await recalculateRecipeCostsForIngredientsTx(
          tx,
          tenantId,
          items.map((i) => i.productId),
        );
      }

      return p;
    });

    await prisma.auditLog.create({
      data: {
        tenantId, userId, action: 'CREATE', entity: 'Purchase', entityId: purchase.id,
        newValues: { supplierId, total, itemCount: items.length } as object,
      },
    });

    res.status(201).json(purchase);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
