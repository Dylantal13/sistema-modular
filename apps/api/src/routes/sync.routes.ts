import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { prisma } from '../lib/prisma';

const router = Router();

const saleItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
});

const syncSaleSchema = z.object({
  idempotencyKey: z.string().min(10).max(100),
  paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']),
  discount: z.number().min(0).default(0),
  notes: z.string().max(500).optional(),
  items: z.array(saleItemSchema).min(1).max(100),
  createdAt: z.string().optional(),
});

const syncSalesSchema = z.object({
  sales: z.array(syncSaleSchema).min(1).max(50),
});

router.use(authenticate, tenantGuard);

router.post('/sales', async (req: Request, res: Response) => {
  const parsed = syncSalesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() });
    return;
  }

  const tenantId = req.user!.tenantId!;
  const userId = req.user!.userId;
  const { sales } = parsed.data;

  const results: Array<{
    idempotencyKey: string;
    status: 'created' | 'duplicate' | 'rejected';
    saleId?: string;
    error?: string;
  }> = [];

  for (const saleData of sales) {
    const existingSale = await prisma.sale.findFirst({
      where: { tenantId, idempotencyKey: saleData.idempotencyKey },
    });

    if (existingSale) {
      results.push({
        idempotencyKey: saleData.idempotencyKey,
        status: 'duplicate',
        saleId: existingSale.id,
      });
      continue;
    }

    const productIds = saleData.items.map((i) => i.productId);
    const products = await prisma.product.findMany({
      where: {
        id: { in: productIds },
        tenantId,
        isActive: true,
        deletedAt: null,
      },
    });

    const productMap = new Map(products.map((p) => [p.id, p]));
    const stockErrors: string[] = [];

    for (const item of saleData.items) {
      const product = productMap.get(item.productId);
      if (!product) {
        stockErrors.push(`Producto ${item.productId} no encontrado o inactivo`);
      } else if (product.stock < item.quantity) {
        stockErrors.push(
          `Stock insuficiente para "${product.name}": disponible ${product.stock}, solicitado ${item.quantity}`,
        );
      }
    }

    if (stockErrors.length > 0) {
      results.push({
        idempotencyKey: saleData.idempotencyKey,
        status: 'rejected',
        error: stockErrors.join('; '),
      });
      continue;
    }

    try {
      let subtotal = 0;
      const itemsData = saleData.items.map((item) => {
        const product = productMap.get(item.productId)!;
        const unitPrice = Number(product.price);
        const lineSubtotal = unitPrice * item.quantity;
        subtotal += lineSubtotal;
        return {
          productId: item.productId,
          quantity: item.quantity,
          unitPrice,
          subtotal: lineSubtotal,
        };
      });

      const discount = Math.min(saleData.discount, subtotal);
      const total = subtotal - discount;

      const sale = await prisma.$transaction(async (tx) => {
        const newSale = await tx.sale.create({
          data: {
            tenantId,
            userId,
            total,
            discount,
            paymentMethod: saleData.paymentMethod as 'CASH' | 'CARD' | 'TRANSFER',
            notes: saleData.notes || null,
            idempotencyKey: saleData.idempotencyKey,
            items: { create: itemsData },
          },
        });

        for (const item of saleData.items) {
          await tx.product.update({
            where: { id: item.productId },
            data: { stock: { decrement: item.quantity } },
          });
        }

        return newSale;
      });

      results.push({
        idempotencyKey: saleData.idempotencyKey,
        status: 'created',
        saleId: sale.id,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al procesar venta';
      results.push({
        idempotencyKey: saleData.idempotencyKey,
        status: 'rejected',
        error: msg,
      });
    }
  }

  const created = results.filter((r) => r.status === 'created').length;
  const duplicates = results.filter((r) => r.status === 'duplicate').length;
  const rejected = results.filter((r) => r.status === 'rejected').length;

  res.status(created > 0 ? 201 : 200).json({
    summary: { total: results.length, created, duplicates, rejected },
    results,
  });
});

router.get('/catalog-checksum', async (req: Request, res: Response) => {
  const tenantId = req.user!.tenantId!;

  const count = await prisma.product.count({
    where: { tenantId, isActive: true, deletedAt: null },
  });

  const lastUpdate = await prisma.product.findFirst({
    where: { tenantId, isActive: true, deletedAt: null },
    orderBy: { updatedAt: 'desc' },
    select: { updatedAt: true },
  });

  res.json({
    productCount: count,
    lastUpdatedAt: lastUpdate?.updatedAt?.toISOString() || null,
  });
});

export default router;
