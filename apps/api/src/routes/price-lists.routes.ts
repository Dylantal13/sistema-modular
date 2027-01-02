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
      !product.sellByPieceVariableWeight && pl.baseSource === 'COST' && Number(product.costPrice) > 0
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

const importRowsSchema = z.object({
  defaultUnitMode: z.enum(['piece_kg', 'kg', 'u']).default('piece_kg'),
  rows: z.array(z.object({
    name: z.string().trim().min(1).max(160),
    price: z.coerce.number().min(0),
    cost: z.coerce.number().min(0).optional().nullable(),
    unit: z.string().trim().max(40).optional().nullable(),
    category: z.string().trim().max(80).optional().nullable(),
    sku: z.string().trim().max(60).optional().nullable(),
  })).min(1).max(1500),
});

function resolveImportUnit(rawUnit: string | null | undefined, defaultMode: 'piece_kg' | 'kg' | 'u') {
  const norm = (rawUnit ?? '').trim().toLowerCase();
  if (norm) {
    if (/(pieza|horma|pza|u\/kg|pieza\/kg|dual)/i.test(norm)) {
      return { unit: 'kg', sellByWeight: true, sellByPieceVariableWeight: true, priceDisplayUnit: 'kg' };
    }
    if (/^(kg|kilo|kilos|kilogramo|kilogramos)$/i.test(norm)) {
      return { unit: 'kg', sellByWeight: true, sellByPieceVariableWeight: false, priceDisplayUnit: 'kg' };
    }
    if (/^(u|un|uni|unidad|unidades|ud)$/i.test(norm)) {
      return { unit: 'u', sellByWeight: false, sellByPieceVariableWeight: false, priceDisplayUnit: null };
    }
  }
  if (defaultMode === 'piece_kg') {
    return { unit: 'kg', sellByWeight: true, sellByPieceVariableWeight: true, priceDisplayUnit: 'kg' };
  }
  if (defaultMode === 'kg') {
    return { unit: 'kg', sellByWeight: true, sellByPieceVariableWeight: false, priceDisplayUnit: 'kg' };
  }
  return { unit: 'u', sellByWeight: false, sellByPieceVariableWeight: false, priceDisplayUnit: null };
}

// POST /api/price-lists/:id/import — Importar filas de Excel/CSV: crea/vincula en Inventario y guarda precio en esta lista
router.post('/:id/import', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const pl = await prisma.priceList.findFirst({ where: { id: req.params.id, tenantId } });
    if (!pl) {
      res.status(404).json({ error: 'Lista de precios no encontrada' });
      return;
    }

    const body = importRowsSchema.parse(req.body);

    const [existingProducts, existingCategories] = await Promise.all([
      prisma.product.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, name: true, sku: true, costPrice: true, price: true },
      }),
      prisma.category.findMany({
        where: { tenantId },
        select: { id: true, name: true },
      }),
    ]);

    const bySku = new Map<string, (typeof existingProducts)[number]>();
    const byName = new Map<string, (typeof existingProducts)[number]>();
    for (const p of existingProducts) {
      if (p.sku) bySku.set(p.sku.trim().toLowerCase(), p);
      byName.set(p.name.trim().toLowerCase(), p);
    }

    const catByName = new Map<string, string>();
    for (const c of existingCategories) {
      catByName.set(c.name.trim().toLowerCase(), c.id);
    }

    let defaultCategoryId = existingCategories[0]?.id ?? null;
    if (!defaultCategoryId) {
      const createdDefaultCat = await prisma.category.create({
        data: { tenantId, name: 'General' },
        select: { id: true },
      });
      defaultCategoryId = createdDefaultCat.id;
      catByName.set('general', defaultCategoryId);
    }

    let createdCount = 0;
    let updatedCount = 0;

    for (const row of body.rows) {
      const skuKey = row.sku ? row.sku.trim().toLowerCase() : '';
      const nameKey = row.name.trim().toLowerCase();
      let matched = (skuKey ? bySku.get(skuKey) : undefined) ?? byName.get(nameKey);

      let productId: string;
      if (matched) {
        productId = matched.id;
        if (row.cost != null && row.cost > 0) {
          await prisma.product.update({
            where: { id: productId },
            data: { costPrice: row.cost },
          });
        }
        updatedCount += 1;
      } else {
        let catId = defaultCategoryId;
        if (row.category && row.category.trim()) {
          const ck = row.category.trim().toLowerCase();
          const foundCat = catByName.get(ck);
          if (foundCat) {
            catId = foundCat;
          } else {
            const newCat = await prisma.category.create({
              data: { tenantId, name: row.category.trim() },
              select: { id: true },
            });
            catId = newCat.id;
            catByName.set(ck, catId);
          }
        }

        const unitCfg = resolveImportUnit(row.unit, body.defaultUnitMode);
        const created = await prisma.product.create({
          data: {
            tenantId,
            categoryId: catId,
            name: row.name.trim(),
            sku: row.sku?.trim() || null,
            price: row.price,
            costPrice: row.cost != null && row.cost > 0 ? row.cost : 0,
            stock: 0,
            minStock: 0,
            unit: unitCfg.unit,
            sellByWeight: unitCfg.sellByWeight,
            sellByPieceVariableWeight: unitCfg.sellByPieceVariableWeight,
            priceDisplayUnit: unitCfg.priceDisplayUnit,
            isActive: true,
          },
          select: { id: true, name: true, sku: true, costPrice: true, price: true },
        });
        productId = created.id;
        byName.set(nameKey, created);
        if (skuKey) bySku.set(skuKey, created);
        createdCount += 1;
      }

      if (row.price > 0) {
        await prisma.productPrice.upsert({
          where: { productId_priceListId: { productId, priceListId: pl.id } },
          update: { price: row.price, marginPct: null },
          create: {
            tenantId,
            productId,
            priceListId: pl.id,
            price: row.price,
            marginPct: null,
          },
        });
      }
    }

    res.json({
      ok: true,
      createdCount,
      updatedCount,
      totalProcessed: createdCount + updatedCount,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Formato de filas inválido', details: err.errors });
      return;
    }
    console.error('[POST /api/price-lists/:id/import]', err);
    res.status(500).json({ error: 'No se pudo importar la lista de precios' });
  }
});

// DELETE /api/price-lists/:id — Eliminar lista de precios limpiando referencias huérfanas
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.priceList.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) {
      res.status(404).json({ error: 'Lista de precios no encontrada' });
      return;
    }
    const cleaned = await prisma.$transaction(async (tx) => {
      const [clientsCleared, routesCleared, stopsCleared] = await Promise.all([
        tx.client.updateMany({
          where: { tenantId, defaultPriceListId: existing.id },
          data: { defaultPriceListId: null },
        }),
        tx.deliveryRoute.updateMany({
          where: { tenantId, priceListId: existing.id },
          data: { priceListId: null, priceListName: null },
        }),
        tx.deliveryRouteStop.updateMany({
          where: { tenantId, priceListId: existing.id },
          data: { priceListId: null, priceListName: null },
        }),
      ]);
      await tx.priceList.delete({ where: { id: existing.id } });
      return {
        clientsCleared: clientsCleared.count,
        routesCleared: routesCleared.count,
        stopsCleared: stopsCleared.count,
      };
    });
    res.json({ deleted: true, ...cleaned });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar la lista de precios' });
  }
});

export default router;
