import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();

router.use(authenticate, tenantGuard);

const saleItemSchema = z.object({
  productId: z.string().cuid(),
  quantity: z.number().int().positive(),
});

const createSaleSchema = z.object({
  paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']).default('CASH'),
  discount: z.number().min(0).default(0),
  notes: z.string().optional(),
  items: z.array(saleItemSchema).min(1),
});

// GET /api/sales — Listado paginado de ventas del tenant
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page  = Math.max(1, Number(req.query.page  ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
    const skip  = (page - 1) * limit;

    const [total, sales] = await prisma.$transaction([
      prisma.sale.count({ where: { tenantId } }),
      prisma.sale.findMany({
        where: { tenantId },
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
      where: { id: req.params.id, tenantId },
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

    // Verificar feature flag has_pos
    const subscription = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!subscription?.hasPOS) {
      res.status(403).json({ error: 'El módulo POS no está habilitado en su plan' });
      return;
    }

    const body = createSaleSchema.parse(req.body);

    // Obtener precios y stock actuales
    const productIds = body.items.map((i) => i.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, tenantId, isActive: true },
    });

    if (products.length !== productIds.length) {
      res.status(400).json({ error: 'Uno o más productos no existen o no están activos' });
      return;
    }

    // Calcular subtotales y total
    let subtotalSum = 0;
    const itemsData = body.items.map((item) => {
      const product = products.find((p) => p.id === item.productId)!;
      const unitPrice = Number(product.price);
      const subtotal = unitPrice * item.quantity;
      subtotalSum += subtotal;
      return { productId: item.productId, quantity: item.quantity, unitPrice, subtotal };
    });

    const total = subtotalSum - body.discount;

    const sale = await prisma.$transaction(async (tx) => {
      // Verificar stock suficiente en tiempo real (dentro de la transacción)
      for (const item of body.items) {
        const product = await tx.product.findUnique({
          where: { id: item.productId },
          select: { stock: true, name: true },
        });
        if (!product || product.stock < item.quantity) {
          throw new Error(
            `Stock insuficiente para "${product?.name ?? item.productId}". Disponible: ${product?.stock ?? 0}`,
          );
        }
      }

      // Descontar stock
      for (const item of body.items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { decrement: item.quantity } },
        });
      }

      return tx.sale.create({
        data: {
          tenantId,
          userId,
          paymentMethod: body.paymentMethod,
          discount: body.discount,
          notes: body.notes,
          total,
          items: { create: itemsData },
        },
        include: { items: true },
      });
    });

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

export default router;
