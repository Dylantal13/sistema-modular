import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { prisma } from '../lib/prisma';
import { deductProductStockTx } from '../lib/menu-stock';
import { enqueueBilling, processBillingQueue } from '../services/billing-queue.service';
import { realtimeBus } from '../lib/realtime';

const router = Router();

const saleItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
  unitPrice: z.number().nonnegative().optional(),
});

const offlineBillingSchema = z.object({
  invoiceType: z.enum(['AFIP_A', 'AFIP_B', 'AFIP_C']),
  recipientName: z.string().max(120).optional(),
  recipientCuit: z.string().max(20).optional(),
  recipientDocType: z.number().int().optional(),
}).optional();

const syncSaleSchema = z.object({
  idempotencyKey: z.string().min(10).max(100),
  paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']),
  discount: z.number().min(0).default(0),
  notes: z.string().max(500).optional(),
  cashRegisterId: z.string().optional().nullable(),
  provisionalNumber: z.string().max(40).optional(),
  billing: offlineBillingSchema,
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

  const [subscription, openRegs] = await Promise.all([
    prisma.subscription.findUnique({ where: { tenantId }, select: { hasBilling: true } }),
    prisma.cashRegister.findMany({ where: { tenantId, status: 'OPEN' }, select: { id: true }, take: 2 }),
  ]);
  const fallbackCashRegisterId = openRegs.length === 1 ? openRegs[0].id : null;

  let enqueuedAnyBilling = false;

  const results: Array<{
    idempotencyKey: string;
    status: 'created' | 'duplicate' | 'rejected';
    saleId?: string;
    billingQueued?: boolean;
    warnings?: string[];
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

    const productIds = [...new Set(saleData.items.map((i) => i.productId))];
    const products = await prisma.product.findMany({
      where: {
        id: { in: productIds },
        tenantId,
        deletedAt: null,
      },
    });

    const productMap = new Map(products.map((p) => [p.id, p]));
    const missingProducts = saleData.items.filter((item) => !productMap.has(item.productId));

    if (missingProducts.length > 0) {
      results.push({
        idempotencyKey: saleData.idempotencyKey,
        status: 'rejected',
        error: `Productos no encontrados: ${missingProducts.map((m) => m.productId).join(', ')}`,
      });
      continue;
    }

    try {
      let subtotal = 0;
      const itemsData = saleData.items.map((item) => {
        const product = productMap.get(item.productId)!;
        const unitPrice = item.unitPrice !== undefined ? item.unitPrice : Number(product.price);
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

      let resolvedCashRegisterId: string | null = fallbackCashRegisterId;
      if (saleData.cashRegisterId) {
        const reg = await prisma.cashRegister.findFirst({
          where: { id: saleData.cashRegisterId, tenantId },
          select: { id: true },
        });
        if (reg) resolvedCashRegisterId = reg.id;
      }

      const { sale, discrepancies } = await prisma.$transaction(async (tx) => {
        // Aplicar deltas relativos de stock (INVENTORY y MENU con trackMenuStock) sin rechazar la venta ya cobrada offline
        const { discrepancies: stockWarnings } = await deductProductStockTx(
          tx,
          tenantId,
          saleData.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          { allowNegativeForOffline: true },
        );

        const noteParts: string[] = [];
        if (saleData.provisionalNumber) noteParts.push(`Offline #${saleData.provisionalNumber}`);
        if (saleData.notes) noteParts.push(saleData.notes);
        if (stockWarnings.length > 0) noteParts.push(`[Desfasaje offline: ${stockWarnings.join('; ')}]`);

        const newSale = await tx.sale.create({
          data: {
            tenantId,
            userId,
            total,
            discount,
            paymentMethod: saleData.paymentMethod as 'CASH' | 'CARD' | 'TRANSFER',
            notes: noteParts.length > 0 ? noteParts.join(' · ') : null,
            idempotencyKey: saleData.idempotencyKey,
            cashRegisterId: resolvedCashRegisterId,
            ...(saleData.billing && subscription?.hasBilling
              ? {
                  docType: saleData.billing.invoiceType,
                  invoiceStatus: 'PENDING',
                  recipientName: saleData.billing.recipientName || null,
                  recipientDoc: saleData.billing.recipientCuit || null,
                }
              : {}),
            items: { create: itemsData },
          },
        });

        return { sale: newSale, discrepancies: stockWarnings };
      });

      // Encolar automáticamente en BillingQueueItem si corresponde facturación ARCA
      let billingQueued = false;
      if (saleData.billing && subscription?.hasBilling) {
        await enqueueBilling(
          tenantId,
          {
            saleId: sale.id,
            total,
            invoiceType: saleData.billing.invoiceType,
            recipientCuit: saleData.billing.recipientCuit,
            recipientDocType: saleData.billing.recipientDocType,
            recipientName: saleData.billing.recipientName,
          },
          { immediate: true },
        );
        billingQueued = true;
        enqueuedAnyBilling = true;
      }

      realtimeBus.publish(tenantId, 'sale:created', { entityId: sale.id, actorId: userId });
      realtimeBus.publish(tenantId, 'menu:updated', { entityId: sale.id, actorId: userId });
      if (resolvedCashRegisterId) {
        realtimeBus.publish(tenantId, 'cash:updated', { entityId: resolvedCashRegisterId, actorId: userId });
      }

      results.push({
        idempotencyKey: saleData.idempotencyKey,
        status: 'created',
        saleId: sale.id,
        billingQueued,
        ...(discrepancies.length > 0 ? { warnings: discrepancies } : {}),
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

  // Disparar procesamiento de cola fiscal en background si se encoló alguna venta
  if (enqueuedAnyBilling) {
    processBillingQueue(tenantId).catch((err) => console.error('[Sync BillingQueue] Error:', err));
  }

  const created = results.filter((r) => r.status === 'created').length;
  const duplicates = results.filter((r) => r.status === 'duplicate').length;
  const rejected = results.filter((r) => r.status === 'rejected').length;

  res.status(200).json({
    summary: { total: sales.length, created, duplicates, rejected },
    results,
  });
});

router.get('/status', async (req: Request, res: Response) => {
  const tenantId = req.user!.tenantId!;

  const [lastSale, productCount, pendingBillingCount] = await Promise.all([
    prisma.sale.findFirst({
      where: { tenantId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true },
    }),
    prisma.product.count({
      where: { tenantId, isActive: true, deletedAt: null },
    }),
    prisma.billingQueueItem.count({
      where: { tenantId, status: { in: ['pending', 'processing'] } },
    }),
  ]);

  res.json({
    serverTime: new Date().toISOString(),
    lastSaleAt: lastSale?.createdAt ?? null,
    productCount,
    pendingBillingCount,
  });
});

export default router;
