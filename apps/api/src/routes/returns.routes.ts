import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { requirePermission } from '../lib/permissions';
import { restoreProductStockTx } from '../lib/menu-stock';
import { generateVoucherCode } from './vouchers.routes';

const router = Router();
router.use(authenticate, tenantGuard);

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
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasReturns) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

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
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasReturns) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const data = createSchema.parse(req.body);

    let salePaymentMethod: string = 'CASH';
    const saleItemMap = new Map<string, { quantity: number; unitPrice: number }>();

    if (data.saleId) {
      const sale = await prisma.sale.findFirst({
        where: { id: data.saleId, tenantId, deletedAt: null },
        include: { items: true },
      });
      if (!sale) { res.status(400).json({ error: 'La venta referenciada no pertenece a este comercio' }); return; }
      salePaymentMethod = sale.paymentMethod;

      for (const si of sale.items) {
        const prev = saleItemMap.get(si.productId);
        saleItemMap.set(si.productId, {
          quantity: (prev?.quantity ?? 0) + si.quantity,
          unitPrice: Number(si.unitPrice),
        });
      }

      const priorReturns = await prisma.return.findMany({
        where: { tenantId, saleId: data.saleId, deletedAt: null },
        include: { items: true },
      });
      const returnedQty = new Map<string, number>();
      for (const pr of priorReturns) {
        for (const ri of pr.items) {
          returnedQty.set(ri.productId, (returnedQty.get(ri.productId) ?? 0) + ri.quantity);
        }
      }

      for (const item of data.items) {
        const sold = saleItemMap.get(item.productId);
        if (!sold) {
          res.status(400).json({ error: 'Uno de los productos no corresponde a la venta referenciada' });
          return;
        }
        const alreadyReturned = returnedQty.get(item.productId) ?? 0;
        if (alreadyReturned + item.quantity > sold.quantity) {
          res.status(400).json({
            error: `La cantidad a devolver excede lo vendido disponible (máximo: ${Math.max(0, sold.quantity - alreadyReturned)})`,
          });
          return;
        }
      }
    }

    const prodIds = Array.from(new Set(data.items.map((i) => i.productId)));
    const dbProducts = await prisma.product.findMany({
      where: { id: { in: prodIds }, tenantId, deletedAt: null },
      select: { id: true, price: true },
    });
    const prodPriceMap = new Map(dbProducts.map((p) => [p.id, Number(p.price)]));
    if (dbProducts.length !== prodIds.length) {
      res.status(400).json({ error: 'Uno o más productos no existen en este comercio' });
      return;
    }

    const resolvedItems = data.items.map((item) => {
      const serverPrice = saleItemMap.get(item.productId)?.unitPrice ?? prodPriceMap.get(item.productId)!;
      const subtotal = Math.round(serverPrice * item.quantity * 100) / 100;
      return {
        productId: item.productId,
        ...(item.variantId ? { variantId: item.variantId } : {}),
        quantity: item.quantity,
        unitPrice: serverPrice,
        subtotal,
      };
    });
    const refundAmount = resolvedItems.reduce((a, b) => a + b.subtotal, 0);

    const { created: returnRecord, emittedVoucher } = await prisma.$transaction(async (tx) => {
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

      if (data.refundDestination === 'CASH' && salePaymentMethod === 'CASH' && refundAmount > 0) {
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
              amount: refundAmount,
              description: `Devolución #${created.id.slice(-6)}${data.saleId ? ` (Venta ${data.saleId.slice(-6)})` : ''}`,
            },
          });
        }
      }

      return { created, emittedVoucher };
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
