import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();

// ═══════════════════════════════════════════════════════════════════════════
// RUTAS PÚBLICAS — Carta Digital / Menú QR (sin login)
// ═══════════════════════════════════════════════════════════════════════════

// GET /api/menu/public/:slug — Catálogo público del comercio para la Carta QR
router.get('/public/:slug', async (req: Request, res: Response) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: req.params.slug },
      select: { id: true, name: true, slug: true, address: true, phone: true, isActive: true },
    });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Carta no encontrada' });
      return;
    }

    const now = new Date();
    const [categories, products, promotions] = await Promise.all([
      prisma.category.findMany({
        where: { tenantId: tenant.id },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
      prisma.product.findMany({
        where: { tenantId: tenant.id, isActive: true, deletedAt: null },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          description: true,
          price: true,
          stock: true,
          categoryId: true,
          category: { select: { id: true, name: true } },
        },
      }),
      prisma.promotion.findMany({
        where: {
          tenantId: tenant.id,
          isActive: true,
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
          ],
        },
        select: { id: true, name: true, description: true, type: true, value: true, scope: true, categoryId: true, productIds: true },
      }),
    ]);

    res.json({ tenant, categories, products, promotions });
  } catch (err) {
    console.error('[Menu public GET]', err);
    res.status(500).json({ error: 'Error al cargar la carta' });
  }
});

const publicOrderSchema = z.object({
  tableNumber:  z.string().trim().max(30).optional().nullable(),
  customerName: z.string().trim().max(80).optional().nullable(),
  orderType:    z.enum(['TABLE', 'TAKEAWAY', 'DELIVERY']).default('TABLE'),
  notes:        z.string().trim().max(400).optional().nullable(),
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity:  z.number().int().min(1).max(99),
    notes:     z.string().trim().max(150).optional(),
  })).min(1, 'Agregá al menos un producto'),
});

// POST /api/menu/public/:slug/orders — Enviar pedido desde la Carta QR
router.post('/public/:slug/orders', async (req: Request, res: Response) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: req.params.slug },
      select: { id: true, name: true, isActive: true },
    });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Comercio no encontrado' });
      return;
    }

    const body = publicOrderSchema.parse(req.body);
    const productIds = [...new Set(body.items.map((i) => i.productId))];
    const dbProducts = await prisma.product.findMany({
      where: { tenantId: tenant.id, id: { in: productIds }, isActive: true, deletedAt: null },
      select: { id: true, name: true, price: true },
    });
    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

    const orderItems: Array<{ productId: string; name: string; quantity: number; unitPrice: number; subtotal: number; notes?: string }> = [];
    let total = 0;

    for (const item of body.items) {
      const prod = prodMap.get(item.productId);
      if (!prod) {
        res.status(400).json({ error: 'Uno de los productos ya no está disponible' });
        return;
      }
      const unitPrice = Number(prod.price);
      const subtotal = unitPrice * item.quantity;
      total += subtotal;
      orderItems.push({
        productId: prod.id,
        name: prod.name,
        quantity: item.quantity,
        unitPrice,
        subtotal,
        ...(item.notes ? { notes: item.notes } : {}),
      });
    }

    // Número correlativo de pedido del día
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayCount = await prisma.menuOrder.count({
      where: { tenantId: tenant.id, createdAt: { gte: today } },
    });

    const order = await prisma.menuOrder.create({
      data: {
        tenantId:     tenant.id,
        orderNumber:  todayCount + 1,
        tableNumber:  body.tableNumber || null,
        customerName: body.customerName || null,
        orderType:    body.orderType,
        status:       'PENDING',
        items:        orderItems as any,
        total,
        notes:        body.notes || null,
      },
    });

    res.status(201).json(order);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[Menu public order POST]', err);
    res.status(500).json({ error: 'Error al enviar el pedido' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// RUTAS PRIVADAS — Panel del local / cocina / mostrador
// ═══════════════════════════════════════════════════════════════════════════

router.use(authenticate, tenantGuard);

// GET /api/menu/orders — Listar pedidos de la Carta Digital
router.get('/orders', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const where: any = { tenantId };
    if (status && status !== 'ALL') where.status = status;

    const orders = await prisma.menuOrder.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(orders);
  } catch (err) {
    console.error('[Menu orders GET]', err);
    res.status(500).json({ error: 'Error al cargar pedidos' });
  }
});

// PATCH /api/menu/orders/:id/status — Cambiar estado del pedido
router.patch('/orders/:id/status', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { status } = z.object({
      status: z.enum(['PENDING', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED']),
    }).parse(req.body);

    const existing = await prisma.menuOrder.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }

    const updated = await prisma.menuOrder.update({
      where: { id: existing.id },
      data: { status },
    });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Estado inválido' }); return; }
    console.error('[Menu status PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar pedido' });
  }
});

// POST /api/menu/orders/:id/convert-sale — Cobrar pedido: crea Venta real, descuenta stock y suma en Caja
router.post('/orders/:id/convert-sale', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { paymentMethod } = z.object({
      paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']).default('CASH'),
    }).parse(req.body);

    const order = await prisma.menuOrder.findFirst({ where: { id: req.params.id, tenantId } });
    if (!order) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }
    if (order.saleId) { res.status(400).json({ error: 'Este pedido ya fue cobrado y registrado como venta' }); return; }

    const items = (order.items as Array<{ productId: string; quantity: number; unitPrice: number; subtotal: number }>) || [];
    if (items.length === 0) { res.status(400).json({ error: 'El pedido no tiene productos' }); return; }

    const sale = await prisma.$transaction(async (tx) => {
      const createdSale = await tx.sale.create({
        data: {
          tenantId,
          userId,
          total:         order.total,
          discount:      0,
          paymentMethod,
          notes:         `Carta QR #${order.orderNumber}${order.tableNumber ? ` · Mesa ${order.tableNumber}` : ''}${order.customerName ? ` · ${order.customerName}` : ''}`,
          items: {
            create: items.map((i) => ({
              productId: i.productId,
              quantity:  i.quantity,
              unitPrice: i.unitPrice,
              subtotal:  i.subtotal,
            })),
          },
        },
      });

      // Descontar stock si el producto tiene stock disponible
      for (const i of items) {
        await tx.product.updateMany({
          where: { id: i.productId, tenantId, stock: { gte: i.quantity } },
          data: { stock: { decrement: i.quantity } },
        });
      }

      await tx.menuOrder.update({
        where: { id: order.id },
        data: { status: 'DELIVERED', saleId: createdSale.id },
      });

      return createdSale;
    });

    res.status(201).json({ ok: true, saleId: sale.id, orderId: order.id });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[Menu convert-sale]', err);
    res.status(500).json({ error: 'Error al cobrar el pedido' });
  }
});

export default router;
