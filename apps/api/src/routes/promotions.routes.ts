import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const promoSchema = z.object({
  name:          z.string().trim().min(2, 'Nombre requerido'),
  description:   z.string().trim().optional().nullable(),
  type:          z.enum(['PERCENTAGE', 'FIXED']).default('PERCENTAGE'),
  value:         z.number().positive('El valor debe ser mayor a 0'),
  scope:         z.enum(['ALL', 'CATEGORY', 'PRODUCTS']).default('ALL'),
  categoryId:    z.string().optional().nullable(),
  productIds:    z.array(z.string()).optional().default([]),
  paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']).optional().nullable(),
  minPurchase:   z.number().nonnegative().optional().nullable(),
  startsAt:      z.string().optional().nullable(),
  endsAt:        z.string().optional().nullable(),
  isActive:      z.boolean().optional().default(true),
});

// GET /api/promotions — Listar todas las promociones del comercio
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const promotions = await prisma.promotion.findMany({
      where: { tenantId },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    });
    res.json(promotions);
  } catch (err) {
    console.error('[Promotions GET]', err);
    res.status(500).json({ error: 'Error al cargar promociones' });
  }
});

// GET /api/promotions/active — Promociones activas y vigentes hoy (para el POS)
router.get('/active', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const now = new Date();
    const promotions = await prisma.promotion.findMany({
      where: {
        tenantId,
        isActive: true,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(promotions);
  } catch (err) {
    console.error('[Promotions active]', err);
    res.status(500).json({ error: 'Error al cargar promociones activas' });
  }
});

// POST /api/promotions — Crear promoción (solo Admin)
router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = promoSchema.parse(req.body);

    if (data.type === 'PERCENTAGE' && data.value > 100) {
      res.status(400).json({ error: 'El porcentaje no puede superar 100%' });
      return;
    }

    const promo = await prisma.promotion.create({
      data: {
        tenantId,
        name:          data.name,
        description:   data.description || null,
        type:          data.type,
        value:         data.value,
        scope:         data.scope,
        categoryId:    data.scope === 'CATEGORY' ? (data.categoryId || null) : null,
        productIds:    data.scope === 'PRODUCTS' ? data.productIds : [],
        paymentMethod: data.paymentMethod || null,
        minPurchase:   data.minPurchase ?? null,
        startsAt:      data.startsAt ? new Date(data.startsAt) : null,
        endsAt:        data.endsAt ? new Date(data.endsAt) : null,
        isActive:      data.isActive ?? true,
      },
    });

    await prisma.auditLog.create({
      data: {
        tenantId, userId,
        action: 'CREATE', entity: 'Promotion', entityId: promo.id,
        newValues: { name: promo.name, type: promo.type, value: Number(promo.value), scope: promo.scope },
        ipAddress: req.ip,
      },
    });

    res.status(201).json(promo);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[Promotions POST]', err);
    res.status(500).json({ error: 'Error al crear promoción' });
  }
});

// PATCH /api/promotions/:id — Actualizar o activar/pausar promoción
router.patch('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.promotion.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Promoción no encontrada' }); return; }

    const partial = promoSchema.partial().parse(req.body);
    const updated = await prisma.promotion.update({
      where: { id: existing.id },
      data: {
        ...(partial.name !== undefined && { name: partial.name }),
        ...(partial.description !== undefined && { description: partial.description || null }),
        ...(partial.type !== undefined && { type: partial.type }),
        ...(partial.value !== undefined && { value: partial.value }),
        ...(partial.scope !== undefined && { scope: partial.scope }),
        ...(partial.categoryId !== undefined && { categoryId: partial.categoryId || null }),
        ...(partial.productIds !== undefined && { productIds: partial.productIds }),
        ...(partial.paymentMethod !== undefined && { paymentMethod: partial.paymentMethod || null }),
        ...(partial.minPurchase !== undefined && { minPurchase: partial.minPurchase ?? null }),
        ...(partial.startsAt !== undefined && { startsAt: partial.startsAt ? new Date(partial.startsAt) : null }),
        ...(partial.endsAt !== undefined && { endsAt: partial.endsAt ? new Date(partial.endsAt) : null }),
        ...(partial.isActive !== undefined && { isActive: partial.isActive }),
      },
    });

    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[Promotions PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar promoción' });
  }
});

// DELETE /api/promotions/:id — Eliminar promoción
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.promotion.deleteMany({ where: { id: req.params.id, tenantId } });
    res.json({ ok: true });
  } catch (err) {
    console.error('[Promotions DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar promoción' });
  }
});

export default router;
