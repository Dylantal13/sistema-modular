import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { prisma } from '../lib/prisma';
import { generateExpiryAlerts, EXPIRY_WINDOWS } from '../services/expiry-cron';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasExpiry'));

router.get('/dashboard', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const today = new Date();
    const counts: Record<string, number> = {};
    let totalBatches = 0;

    for (const days of EXPIRY_WINDOWS) {
      const maxDate = new Date(today);
      maxDate.setDate(maxDate.getDate() + days);

      const count = await prisma.purchaseItem.count({
        where: {
          purchase: { tenantId, deletedAt: null },
          expiryDate: { not: null, lte: maxDate, gte: today },
          remainingQuantity: { gt: 0 },
          isDepleted: false,
        },
      });
      counts[`within${days}`] = count;
      totalBatches += count;
    }

    const expiredCount = await prisma.purchaseItem.count({
      where: {
        purchase: { tenantId, deletedAt: null },
        expiryDate: { not: null, lt: today },
        remainingQuantity: { gt: 0 },
        isDepleted: false,
      },
    });

    res.json({
      today: today.toISOString(),
      expiredCount,
      countsByWindow: counts,
      totalBatches,
      windows: EXPIRY_WINDOWS,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

const reportQuerySchema = z.object({
  days: z.string().optional().default('30'),
  categoryId: z.string().optional(),
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('50'),
});

router.get('/report', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasExpiry) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const query = reportQuerySchema.parse(req.query);
    const days = Math.min(365, Math.max(1, parseInt(query.days) || 30));
    const page = Math.max(1, parseInt(query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit) || 50));
    const skip = (page - 1) * limit;

    const maxDate = new Date();
    maxDate.setDate(maxDate.getDate() + days);

    const where = {
      purchase: {
        tenantId,
        deletedAt: null,
        ...(query.categoryId ? { items: { some: { product: { categoryId: query.categoryId } } } } : {}),
      },
      expiryDate: { not: null as any, lte: maxDate },
      remainingQuantity: { gt: 0 },
      isDepleted: false,
    };

    const [total, batches] = await Promise.all([
      prisma.purchaseItem.count({ where }),
      prisma.purchaseItem.findMany({
        where,
        include: {
          product: { select: { id: true, name: true, sku: true, category: { select: { name: true } } } },
          purchase: { select: { id: true, supplier: { select: { name: true } }, createdAt: true } },
        },
        orderBy: { expiryDate: 'asc' as any },
        skip,
        take: limit,
      }),
    ]);

    res.json({
      data: batches,
      meta: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Parámetros inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.patch('/alerts/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const schema = z.object({
      status: z.enum(['resolved', 'dismissed']),
    });
    const { status } = schema.parse(req.body);

    const alert = await prisma.expiryAlert.findFirst({
      where: { id: req.params.id, tenantId },
    });
    if (!alert) { res.status(404).json({ error: 'Alerta no encontrada' }); return; }

    await prisma.expiryAlert.update({
      where: { id: req.params.id },
      data: { status, resolvedAt: status === 'resolved' ? new Date() : undefined },
    });

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.post('/check', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const result = await generateExpiryAlerts(tenantId);
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/expiry/batches — Cargar lote con fecha de vencimiento directo (sin obligar a crear orden de compra)
const createBatchSchema = z.object({
  productId: z.string().cuid(),
  expiryDate: z.string().min(8),
  quantity: z.coerce.number().positive().default(1),
  lotNumber: z.string().trim().max(60).optional(),
  supplierId: z.string().cuid().optional().nullable(),
});

router.post('/batches', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const body = createBatchSchema.parse(req.body);

    const product = await prisma.product.findFirst({
      where: { id: body.productId, tenantId, deletedAt: null },
      select: { id: true, name: true, unit: true, costPrice: true, defaultSupplierId: true },
    });
    if (!product) {
      res.status(404).json({ error: 'Producto no encontrado' });
      return;
    }

    const parsedDate = new Date(`${body.expiryDate.slice(0, 10)}T12:00:00`);
    if (Number.isNaN(parsedDate.getTime())) {
      res.status(400).json({ error: 'Fecha de vencimiento inválida' });
      return;
    }

    let resolvedSupplierId = body.supplierId || product.defaultSupplierId || null;
    if (resolvedSupplierId) {
      const sup = await prisma.supplier.findFirst({ where: { id: resolvedSupplierId, tenantId, deletedAt: null }, select: { id: true } });
      if (!sup) resolvedSupplierId = null;
    }
    if (!resolvedSupplierId) {
      const existingSup = await prisma.supplier.findFirst({
        where: { tenantId, deletedAt: null },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      if (existingSup) {
        resolvedSupplierId = existingSup.id;
      } else {
        const createdSup = await prisma.supplier.create({
          data: { tenantId, name: 'Stock inicial / Directo' },
          select: { id: true },
        });
        resolvedSupplierId = createdSup.id;
      }
    }

    const unitCost = Number(product.costPrice ?? 0);
    const subtotal = Math.round(unitCost * body.quantity * 100) / 100;

    const purchase = await prisma.purchase.create({
      data: {
        tenantId,
        supplierId: resolvedSupplierId,
        userId,
        total: subtotal,
        notes: 'Lote cargado desde Control de Vencimientos',
        paymentStatus: 'PAID',
        paidAmount: subtotal,
        items: {
          create: {
            productId: product.id,
            quantity: body.quantity,
            remainingQuantity: body.quantity,
            unit: product.unit || 'u',
            unitCost,
            subtotal,
            lotNumber: body.lotNumber || null,
            expiryDate: parsedDate,
          },
        },
      },
      include: {
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true, category: { select: { name: true } } } },
          },
        },
        supplier: { select: { name: true } },
      },
    });

    res.status(201).json(purchase.items[0]);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos de lote inválidos', details: err.errors });
      return;
    }
    console.error('[POST /api/expiry/batches]', err);
    res.status(500).json({ error: 'No se pudo registrar el vencimiento' });
  }
});

export default router;
