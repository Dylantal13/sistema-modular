import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { requirePermission } from '../lib/permissions';
import { restoreProductStockTx } from '../lib/menu-stock';
import { generateVoucherCode } from './vouchers.routes';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasReturns'));

const itemSchema = z.object({
  productId: z.string().cuid(),
  variantId: z.string().cuid().optional().nullable(),
  quantity:  z.number().int().positive(),
  unitPrice: z.number().positive(),
});

const createSchema = z.object({
  saleId:             z.string().cuid().optional(),
  reason:             z.enum(['DEFECTIVE', 'WRONG_ITEM', 'CUSTOMER_CHANGE', 'OTHER']).default('OTHER'),
  refundDestination:  z.enum(['CASH', 'VOUCHER']).optional().default('CASH'),
  voucherExpiresDays: z.number().int().positive().max(3650).optional(),
  notes:              z.string().optional(),
  items:              z.array(itemSchema).min(1),
});

// GET /api/returns
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const returns = await prisma.return.findMany({
      where: { tenantId, deletedAt: null },
      include: {
        user:  { select: { name: true } },
        items: { include: { product: { select: { name: true, sku: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(returns);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/returns — creates return + restores stock + adjusts open cash register in a transaction
router.post('/', requirePermission('void_item'), async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;

    const data = createSchema.parse(req.body);

    // Agrupar ítems repetidos por (productId, variantId) para evitar bypass de validación de cantidad
    const mergedItemsMap = new Map<string, { productId: string; variantId: string | null; quantity: number }>();
    for (const item of data.items) {
      const key = `${item.productId}::${item.variantId ?? ''}`;
      const prev = mergedItemsMap.get(key);
      if (prev) {
        prev.quantity += item.quantity;
      } else {
        mergedItemsMap.set(key, {
          productId: item.productId,
          variantId: item.variantId ?? null,
          quantity: item.quantity,
        });
      }
    }
    const mergedItems = Array.from(mergedItemsMap.values());

    const prodIds = Array.from(new Set(mergedItems.map((i) => i.productId)));
    const dbProducts = await prisma.product.findMany({
      where: { id: { in: prodIds }, tenantId, deletedAt: null },
      select: { id: true, price: true },
    });
    const prodPriceMap = new Map(dbProducts.map((p) => [p.id, Number(p.price)]));
    if (dbProducts.length !== prodIds.length) {
      res.status(400).json({ error: 'Uno o más productos no existen en este comercio' });
      return;
    }

    // Validar que todas las variantes indicadas pertenezcan al producto y al tenant
    const variantChecks = mergedItems.filter((i) => i.variantId);
    if (variantChecks.length > 0) {
      const dbVariants = await prisma.productVariant.findMany({
        where: {
          tenantId,
          id: { in: variantChecks.map((v) => v.variantId!) },
        },
        select: { id: true, productId: true },
      });
      const varMap = new Map(dbVariants.map((v) => [v.id, v.productId]));
      for (const vc of variantChecks) {
        if (varMap.get(vc.variantId!) !== vc.productId) {
          res.status(400).json({ error: 'Una de las variantes no corresponde al producto indicado' });
          return;
        }
      }
    }

    const { created: returnRecord, emittedVoucher, refundAmount, resolvedItems } = await prisma.$transaction(async (tx) => {
      if (data.saleId) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`return_sale:${tenantId}:${data.saleId}`}))`;
      }

      let saleCashPaid = 0;
      const saleItemMap = new Map<string, { quantity: number; effectiveUnitPrice: number }>();

      if (data.saleId) {
        const sale = await tx.sale.findFirst({
          where: { id: data.saleId, tenantId, deletedAt: null },
          include: { items: true, payments: true },
        });
        if (!sale) {
          throw new Error('La venta referenciada no pertenece a este comercio');
        }

        // Calcular efectivo real cobrado (soporta pagos mixtos y legacy)
        if (sale.payments && sale.payments.length > 0) {
          saleCashPaid = sale.payments
            .filter((p) => p.method === 'CASH')
            .reduce((acc, p) => acc + Number(p.amount), 0);
        } else if (sale.paymentMethod === 'CASH') {
          saleCashPaid = Number(sale.total);
        }

        // Factor de descuento prorrateado para no devolver más de lo efectivamente cobrado
        const grossItemsSum = sale.items.reduce((acc, si) => acc + Number(si.subtotal), 0);
        const saleTotal = Number(sale.total);
        const discountRatio = grossItemsSum > 0 && saleTotal < grossItemsSum
          ? Math.max(0, Math.min(1, saleTotal / grossItemsSum))
          : 1;

        for (const si of sale.items) {
          const prev = saleItemMap.get(si.productId);
          const effectiveUnitPrice = Math.round(Number(si.unitPrice) * discountRatio * 100) / 100;
          saleItemMap.set(si.productId, {
            quantity: (prev?.quantity ?? 0) + si.quantity,
            effectiveUnitPrice,
          });
        }

        const priorReturns = await tx.return.findMany({
          where: { tenantId, saleId: data.saleId, deletedAt: null },
          include: { items: true },
        });
        const returnedQty = new Map<string, number>();
        for (const pr of priorReturns) {
          for (const ri of pr.items) {
            returnedQty.set(ri.productId, (returnedQty.get(ri.productId) ?? 0) + ri.quantity);
          }
        }

        // Agrupar solicitud por productId (puede haber múltiples variantes del mismo producto)
        const requestedByProduct = new Map<string, number>();
        for (const item of mergedItems) {
          requestedByProduct.set(item.productId, (requestedByProduct.get(item.productId) ?? 0) + item.quantity);
        }
        for (const [productId, reqQty] of requestedByProduct.entries()) {
          const sold = saleItemMap.get(productId);
          if (!sold) {
            throw new Error('Uno de los productos no corresponde a la venta referenciada');
          }
          const alreadyReturned = returnedQty.get(productId) ?? 0;
          if (alreadyReturned + reqQty > sold.quantity) {
            throw new Error(
              `La cantidad a devolver excede lo vendido disponible (máximo: ${Math.max(0, sold.quantity - alreadyReturned)})`,
            );
          }
        }
      }

      const resolvedItems = mergedItems.map((item) => {
        const serverPrice = saleItemMap.get(item.productId)?.effectiveUnitPrice ?? prodPriceMap.get(item.productId)!;
        const subtotal = Math.round(serverPrice * item.quantity * 100) / 100;
        return {
          productId: item.productId,
          ...(item.variantId ? { variantId: item.variantId } : {}),
          quantity: item.quantity,
          unitPrice: serverPrice,
          subtotal,
        };
      });
      const refundAmount = Math.round(resolvedItems.reduce((a, b) => a + b.subtotal, 0) * 100) / 100;

      for (const ri of resolvedItems) {
        if (ri.variantId) {
          await tx.productVariant.updateMany({
            where: { id: ri.variantId, tenantId, productId: ri.productId },
            data: { stock: { increment: ri.quantity } },
          });
        }
      }
      await restoreProductStockTx(
        tx,
        tenantId,
        resolvedItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      );

      let emittedVoucher: { id: string; code: string; balance: number } | null = null;
      if (data.refundDestination === 'VOUCHER' && refundAmount > 0) {
        const code = generateVoucherCode('RETURN_CREDIT');
        const expiresAt = data.voucherExpiresDays
          ? new Date(Date.now() + data.voucherExpiresDays * 86_400_000)
          : null;
        const v = await tx.storeVoucher.create({
          data: {
            tenantId,
            code,
            type: 'RETURN_CREDIT',
            initialAmount: refundAmount,
            balance: refundAmount,
            notes: data.notes ? `Devolución: ${data.notes}` : 'Crédito por devolución',
            expiresAt,
            createdById: userId,
          },
        });
        emittedVoucher = { id: v.id, code: v.code, balance: Number(v.balance) };
      }

      const created = await tx.return.create({
        data: {
          tenantId,
          userId,
          saleId:            data.saleId || null,
          reason:            data.reason,
          refundAmount,
          refundDestination: data.refundDestination,
          voucherId:         emittedVoucher?.id ?? null,
          notes:             data.notes,
          items: {
            create: resolvedItems,
          },
        },
        include: {
          user:  { select: { name: true } },
          items: { include: { product: { select: { name: true, sku: true } } } },
        },
      });

      if (emittedVoucher) {
        await tx.storeVoucher.update({
          where: { id: emittedVoucher.id },
          data: { originReturnId: created.id },
        });
      }

      const cashOutAmount = data.saleId ? Math.min(refundAmount, saleCashPaid) : refundAmount;
      if (data.refundDestination === 'CASH' && cashOutAmount > 0) {
        const openReg = await tx.cashRegister.findFirst({
          where: { tenantId, status: 'OPEN' },
          orderBy: { openedAt: 'desc' },
          select: { id: true },
        });
        if (openReg) {
          await tx.cashMovement.create({
            data: {
              cashRegisterId: openReg.id,
              type: 'OUT',
              amount: Math.round(cashOutAmount * 100) / 100,
              description: `Devolución #${created.id.slice(-6)}${data.saleId ? ` (Venta ${data.saleId.slice(-6)})` : ''}`,
            },
          });
        }
      }

      return { created, emittedVoucher, refundAmount, resolvedItems };
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'Return',
        entityId: returnRecord.id,
        newValues: {
          saleId: data.saleId ?? null,
          refundAmount,
          refundDestination: data.refundDestination,
          voucherCode: emittedVoucher?.code ?? null,
          itemCount: resolvedItems.length,
          reason: data.reason,
        },
        ipAddress: req.ip,
      },
    });

    res.status(201).json({ ...returnRecord, emittedVoucher });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    if (err instanceof Error) { res.status(400).json({ error: err.message }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
