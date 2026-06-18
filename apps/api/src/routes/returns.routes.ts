import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const itemSchema = z.object({
  productId: z.string().cuid(),
  quantity:  z.number().int().positive(),
  unitPrice: z.number().positive(),
});

const createSchema = z.object({
  saleId:  z.string().cuid().optional(),
  reason:  z.enum(['DEFECTIVE','WRONG_ITEM','CUSTOMER_CHANGE','OTHER']).default('OTHER'),
  notes:   z.string().optional(),
  items:   z.array(itemSchema).min(1),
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

// POST /api/returns — creates return + restores stock in a transaction
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasReturns) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const data = createSchema.parse(req.body);

    if (data.saleId) {
      const sale = await prisma.sale.findFirst({
        where: { id: data.saleId, tenantId },
        select: { id: true },
      });
      if (!sale) { res.status(400).json({ error: 'La venta referenciada no pertenece a este comercio' }); return; }
    }

    const subtotals = data.items.map((i) => i.quantity * i.unitPrice);
    const refundAmount = subtotals.reduce((a, b) => a + b, 0);

    const returnRecord = await prisma.$transaction(async (tx) => {
      // Restore stock for each returned product
      for (const item of data.items) {
        // Verify product belongs to tenant
        const product = await tx.product.findFirst({ where: { id: item.productId, tenantId } });
        if (!product) throw new Error(`Producto ${item.productId} no encontrado`);
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
      }

      return tx.return.create({
        data: {
          tenantId, userId,
          saleId:       data.saleId || null,
          reason:       data.reason,
          refundAmount,
          notes:        data.notes,
          items: {
            create: data.items.map((item, idx) => ({
              productId: item.productId,
              quantity:  item.quantity,
              unitPrice: item.unitPrice,
              subtotal:  subtotals[idx],
            })),
          },
        },
        include: {
          user:  { select: { name: true } },
          items: { include: { product: { select: { name: true } } } },
        },
      });
    });

    res.status(201).json(returnRecord);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    if (err instanceof Error) { res.status(400).json({ error: err.message }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
