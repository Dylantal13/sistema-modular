import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { sanitizeTextOrNull } from '../lib/sanitize';
import { validateIdempotencyKey } from '../lib/idempotency';
import { realtimeBus } from '../lib/realtime';

const router = Router();

router.use(authenticate, tenantGuard);

const saleItemSchema = z.object({
  productId: z.string().cuid(),
  quantity: z.number().int().positive(),
  customPrice: z.number().nonnegative().optional(),
});

const createSaleSchema = z.object({
  paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']).default('CASH'),
  discount: z.number().min(0).default(0),
  notes: z.string().max(500).optional(),
  items: z.array(saleItemSchema).min(1),
  idempotencyKey: z.string().min(10).max(100).optional(),
  cashRegisterId: z.string().optional().nullable(),
  tableSessionId: z.string().optional().nullable(),
  assignTurn: z.boolean().optional(),
});

const saleWhereClause = (tenantId: string) => ({
  tenantId,
  deletedAt: null,
});

// GET /api/sales — Listado paginado de ventas del tenant
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page  = Math.max(1, Number(req.query.page  ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
    const skip  = (page - 1) * limit;

    const where = saleWhereClause(tenantId);

    const [total, sales] = await prisma.$transaction([
      prisma.sale.count({ where }),
      prisma.sale.findMany({
        where,
        include: { items: { include: { product: true } }, user: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    res.json({ data: sales, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/sales/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { items: { include: { product: true } }, user: { select: { name: true, email: true } } },
    });
    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }
    res.json(sale);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/sales — Crear nueva venta (POS)
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;

    const subscription = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!subscription?.hasPOS) {
      res.status(403).json({ error: 'El módulo POS no está habilitado en su plan' });
      return;
    }

    const body = createSaleSchema.parse(req.body);

    if (body.idempotencyKey && validateIdempotencyKey(body.idempotencyKey)) {
      const existingSale = await prisma.sale.findFirst({
        where: { tenantId, idempotencyKey: body.idempotencyKey },
      });

      if (existingSale) {
        res.status(200).json(existingSale);
        return;
      }
    }

    const productIds = body.items.map((i) => i.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, tenantId, isActive: true, deletedAt: null },
    });

    if (products.length !== productIds.length) {
      res.status(400).json({ error: 'Uno o más productos no existen o no están activos' });
      return;
    }

    let subtotalSum = 0;
    const itemsData = body.items.map((item) => {
      const product = products.find((p) => p.id === item.productId)!;
      const unitPrice = item.customPrice !== undefined ? item.customPrice : Number(product.price);
      const subtotal = unitPrice * item.quantity;
      subtotalSum += subtotal;
      return { productId: item.productId, quantity: item.quantity, unitPrice, subtotal };
    });

    const total = subtotalSum - body.discount;
    const sanitizedNotes = sanitizeTextOrNull(body.notes ?? null);

    // Resolver caja activa para atribución Multi-Caja
    let resolvedCashRegisterId: string | null = null;
    if (body.cashRegisterId) {
      const reg = await prisma.cashRegister.findFirst({
        where: { id: body.cashRegisterId, tenantId, status: 'OPEN' },
        select: { id: true },
      });
      if (reg) resolvedCashRegisterId = reg.id;
    } else {
      const openRegs = await prisma.cashRegister.findMany({
        where: { tenantId, status: 'OPEN' },
        select: { id: true },
        take: 2,
      });
      if (openRegs.length === 1) resolvedCashRegisterId = openRegs[0].id;
    }

    const sale = await prisma.$transaction(async (tx) => {
      for (const item of body.items) {
        const product = await tx.product.findUnique({
          where: { id: item.productId },
          select: { stock: true, name: true, isService: true, scope: true },
        });
        if (!product) {
          throw new Error(`Producto o servicio no encontrado: ${item.productId}`);
        }
        // Los servicios y platos de Carta (scope=MENU) no controlan stock físico estricto
        if (!product.isService && product.scope !== 'MENU' && product.stock < item.quantity) {
          throw new Error(
            `Stock insuficiente para "${product.name}". Disponible: ${product.stock}`,
          );
        }
      }

      for (const item of body.items) {
        const prod = products.find((p) => p.id === item.productId);
        if (prod && !prod.isService && prod.scope !== 'MENU') {
          await tx.product.update({
            where: { id: item.productId },
            data: { stock: { decrement: item.quantity } },
          });
        }
      }

      // Calcular número de turno diario si está habilitado en el comercio y solicitado
      let turnNumber: number | null = null;
      let turnStatus: string | null = null;
      if (body.assignTurn !== false) {
        const tenantCfg = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: { posTurnEnabled: true },
        });
        if (body.assignTurn === true || tenantCfg?.posTurnEnabled) {
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          const lastTurn = await tx.sale.findFirst({
            where: { tenantId, createdAt: { gte: today }, turnNumber: { not: null } },
            orderBy: { turnNumber: 'desc' },
            select: { turnNumber: true },
          });
          turnNumber = (lastTurn?.turnNumber ?? 0) + 1;
          turnStatus = 'WAITING';
        }
      }

      return tx.sale.create({
        data: {
          tenantId,
          userId,
          paymentMethod: body.paymentMethod,
          discount: body.discount,
          notes: sanitizedNotes,
          total,
          idempotencyKey: body.idempotencyKey || null,
          cashRegisterId: resolvedCashRegisterId,
          tableSessionId: body.tableSessionId || null,
          turnNumber,
          turnStatus,
          items: { create: itemsData },
        },
        include: { items: true },
      });
    });

    realtimeBus.publish(tenantId, 'sale:created', { entityId: sale.id, actorId: userId });
    if (resolvedCashRegisterId) {
      realtimeBus.publish(tenantId, 'cash:updated', { entityId: resolvedCashRegisterId, actorId: userId });
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'Sale',
        entityId: sale.id,
        newValues: { total, itemCount: body.items.length },
        ipAddress: req.ip,
      },
    });

    res.status(201).json(sale);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    if (err instanceof Error && err.message.startsWith('Stock insuficiente')) {
      res.status(422).json({ error: err.message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// DELETE /api/sales/:id — Soft delete (anular venta)
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
    });

    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }

    await prisma.$transaction(async (tx) => {
      await tx.sale.update({
        where: { id: req.params.id },
        data: { deletedAt: new Date() },
      });

      await tx.saleItem.updateMany({
        where: { saleId: req.params.id },
        data: { deletedAt: new Date() },
      });

      for (const item of await tx.saleItem.findMany({
        where: { saleId: req.params.id },
        select: { productId: true, quantity: true },
      })) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
      }
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'DELETE',
        entity: 'Sale',
        entityId: req.params.id,
        newValues: { deletedAt: new Date().toISOString() },
        ipAddress: req.ip,
      },
    });

    res.json({ message: 'Venta anulada exitosamente. Stock repuesto.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
