import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const priceListSchema = z.object({
  name:              z.string().trim().min(1).max(60),
  type:              z.enum(['PERCENTAGE', 'FIXED']).optional().default('PERCENTAGE'),
  adjustmentPct:     z.number().min(-99).max(500).optional().default(0),
  baseSource:        z.enum(['PRICE', 'COST']).optional().default('PRICE'),
  autoPaymentMethod: z.enum(['CASH', 'TRANSFER', 'CARD']).nullable().optional(),
  publicVisibility:  z.enum(['INTERNAL', 'PRIMARY', 'SECONDARY']).optional().default('INTERNAL'),
  isDefault:         z.boolean().optional().default(false),
  isActive:          z.boolean().optional().default(true),
});

// GET /api/price-lists — Listar listas de precios activas del comercio
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const includeInactive = String(req.query.includeInactive ?? '') === 'true';
    const lists = await prisma.priceList.findMany({
      where: { tenantId, ...(includeInactive ? {} : { isActive: true }) },
      include: { _count: { select: { productPrices: true, clients: true } } },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    res.json(lists);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar listas de precios' });
  }
});

// POST /api/price-lists — Crear lista de precios
router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = priceListSchema.parse(req.body);

    const created = await prisma.$transaction(async (tx) => {
      if (data.isDefault) {
        await tx.priceList.updateMany({ where: { tenantId, isDefault: true }, data: { isDefault: false } });
      }
      if (data.publicVisibility === 'PRIMARY') {
        await tx.priceList.updateMany({
          where: { tenantId, publicVisibility: 'PRIMARY' },
          data: { publicVisibility: 'SECONDARY' },
        });
      }
      return tx.priceList.create({
        data: {
          tenantId,
          name: data.name,
          type: data.type,
          adjustmentPct: data.adjustmentPct,
          baseSource: data.baseSource,
          autoPaymentMethod: data.autoPaymentMethod ?? null,
          publicVisibility: data.publicVisibility,
          isDefault: data.isDefault,
          isActive: data.isActive,
        },
        include: { _count: { select: { productPrices: true, clients: true } } },
      });
    });

    res.status(201).json(created);
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    if (err?.code === 'P2002') {
      res.status(409).json({ error: 'Ya existe una lista de precios con ese nombre' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error al crear la lista de precios' });
  }
});

// PATCH /api/price-lists/web-default — Asociar o desasociar la Lista de Precios principal de la Tienda Online
router.patch('/web-default', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { priceListId } = z.object({
      priceListId: z.string().cuid().nullable(),
    }).parse(req.body);

    await prisma.$transaction(async (tx) => {
      await tx.priceList.updateMany({
        where: { tenantId, publicVisibility: 'PRIMARY' },
        data: { publicVisibility: 'INTERNAL' },
      });
      if (priceListId) {
        const exists = await tx.priceList.findFirst({ where: { id: priceListId, tenantId, isActive: true } });
        if (!exists) throw new Error('NOT_FOUND');
        await tx.priceList.update({
          where: { id: priceListId },
          data: { publicVisibility: 'PRIMARY' },
        });
      }
    });

    res.json({ ok: true, webPriceListId: priceListId });
  } catch (err: any) {
    if (err?.message === 'NOT_FOUND') { res.status(404).json({ error: 'Lista de precios no encontrada' }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[PATCH /api/price-lists/web-default]', err);
    res.status(500).json({ error: 'No se pudo actualizar la lista de precios de la Tienda Online' });
  }
});

// PATCH /api/price-lists/:id — Editar lista de precios
router.patch('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.priceList.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) {
      res.status(404).json({ error: 'Lista de precios no encontrada' });
      return;
    }
    const data = priceListSchema.partial().parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      if (data.isDefault) {
        await tx.priceList.updateMany({
          where: { tenantId, isDefault: true, id: { not: existing.id } },
          data: { isDefault: false },
        });
      }
      if (data.publicVisibility === 'PRIMARY') {
        await tx.priceList.updateMany({
          where: { tenantId, publicVisibility: 'PRIMARY', id: { not: existing.id } },
          data: { publicVisibility: 'SECONDARY' },
        });
      }
      return tx.priceList.update({
        where: { id: existing.id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.type !== undefined ? { type: data.type } : {}),
          ...(data.adjustmentPct !== undefined ? { adjustmentPct: data.adjustmentPct } : {}),
          ...(data.baseSource !== undefined ? { baseSource: data.baseSource } : {}),
          ...(data.autoPaymentMethod !== undefined ? { autoPaymentMethod: data.autoPaymentMethod } : {}),
          ...(data.publicVisibility !== undefined ? { publicVisibility: data.publicVisibility } : {}),
          ...(data.isDefault !== undefined ? { isDefault: data.isDefault } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
        include: { _count: { select: { productPrices: true, clients: true } } },
      });
    });

    res.json(updated);
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    if (err?.code === 'P2002') {
      res.status(409).json({ error: 'Ya existe una lista de precios con ese nombre' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar la lista de precios' });
  }
});

// PATCH /api/price-lists/:id/entry — Editar margen puntual o precio fijo de un producto en esta lista
router.patch('/:id/entry', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const pl = await prisma.priceList.findFirst({ where: { id: req.params.id, tenantId } });
    if (!pl) {
      res.status(404).json({ error: 'Lista de precios no encontrada' });
      return;
    }
    const body = z
      .object({
        productId: z.string().min(1),
        price: z.number().min(0).nullable().optional(),
        marginPct: z.number().min(-99).max(1000).nullable().optional(),
      })
      .parse(req.body);

    const product = await prisma.product.findFirst({ where: { id: body.productId, tenantId } });
    if (!product) {
      res.status(404).json({ error: 'Producto no encontrado' });
      return;
    }

    const hasMargin = body.marginPct !== undefined && body.marginPct !== null;
    const hasPrice = body.price !== undefined && body.price !== null && body.price > 0;

    if (!hasMargin && !hasPrice) {
      await prisma.productPrice.deleteMany({
        where: { priceListId: pl.id, productId: product.id },
      });
      res.json({ removed: true, productId: product.id });
      return;
    }

    const baseVal =
      pl.baseSource === 'COST' && Number(product.costPrice) > 0
        ? Number(product.costPrice)
        : Number(product.price);
    const computedPrice = hasPrice
      ? body.price!
      : Math.round(baseVal * (1 + (body.marginPct ?? 0) / 100) * 100) / 100;

    const entry = await prisma.productPrice.upsert({
      where: { productId_priceListId: { productId: product.id, priceListId: pl.id } },
      update: {
        price: computedPrice,
        marginPct: hasMargin ? body.marginPct! : null,
      },
      create: {
        tenantId,
        productId: product.id,
        priceListId: pl.id,
        price: computedPrice,
        marginPct: hasMargin ? body.marginPct! : null,
      },
    });
    res.json(entry);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    console.error('[PATCH /api/price-lists/:id/entry]', err);
    res.status(500).json({ error: 'Error al guardar precio puntual' });
  }
});

// DELETE /api/price-lists/:id — Eliminar lista de precios
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.priceList.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) {
      res.status(404).json({ error: 'Lista de precios no encontrada' });
      return;
    }
    await prisma.priceList.delete({ where: { id: existing.id } });
    res.json({ deleted: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar la lista de precios' });
  }
});

export default router;
