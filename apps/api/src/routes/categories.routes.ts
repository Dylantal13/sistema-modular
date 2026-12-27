import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getApprovedNetworkTenantIds } from '../lib/franchise-network';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const categorySchema = z.object({ name: z.string().min(1).max(60).trim() });

// GET /api/categories — Lista de categorías del tenant con conteo de productos activos
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const forSale = String(req.query.forSale ?? '').toLowerCase() === 'true';
    const includeNetwork = String(req.query.includeNetwork ?? '').toLowerCase() === 'true';
    let scopes: string[] = ['INVENTORY'];
    if (forSale) {
      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { posCatalogSource: true, businessProfile: true },
      });
      const source =
        tenant?.businessProfile === 'GASTRONOMY'
          ? 'MENU'
          : (tenant?.posCatalogSource ?? 'INVENTORY');
      if (source === 'MENU') scopes = ['MENU'];
      else if (source === 'BOTH') scopes = ['MENU', 'INVENTORY'];
    }
    const { tenantIds: networkTenantIds } = includeNetwork
      ? await getApprovedNetworkTenantIds(tenantId)
      : { tenantIds: [tenantId] };
    const tenantFilter = networkTenantIds.length > 1 ? { in: networkTenantIds } : tenantId;
    const rawCategories = await prisma.category.findMany({
      where: { tenantId: tenantFilter, scope: { in: scopes } },
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: { products: { where: { isActive: true, tenantId: tenantFilter, isInternalSupply: false, deletedAt: null } } },
        },
      },
    });
    // Si incluye red, deduplicar por nombre priorizando las categorías propias del comercio
    const categories = networkTenantIds.length > 1
      ? (() => {
          const sorted = [...rawCategories].sort((a, b) =>
            a.tenantId === tenantId ? -1 : b.tenantId === tenantId ? 1 : a.name.localeCompare(b.name),
          );
          const seen = new Set<string>();
          return sorted.filter((c) => {
            const k = c.name.trim().toLowerCase();
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          }).sort((a, b) => a.name.localeCompare(b.name));
        })()
      : rawCategories;
    res.json(categories);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/categories
router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { name } = categorySchema.parse(req.body);
    const category = await prisma.category.create({ data: { tenantId, name, scope: 'INVENTORY' } });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'Category', entityId: category.id, newValues: category as object },
    });
    res.status(201).json(category);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Nombre inválido' }); return; }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// PATCH /api/categories/:id
router.patch('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.category.findFirst({ where: { id: req.params.id, tenantId, scope: 'INVENTORY' } });
    if (!existing) { res.status(404).json({ error: 'Categoría no encontrada' }); return; }
    const { name } = categorySchema.parse(req.body);
    const updated = await prisma.category.update({ where: { id: req.params.id }, data: { name } });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'UPDATE', entity: 'Category', entityId: updated.id, oldValues: existing as object, newValues: updated as object },
    });
    res.json(updated);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Nombre inválido' }); return; }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// DELETE /api/categories/:id — desasigna productos afectados y elimina la categoría
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const catId = req.params.id;
    const existing = await prisma.category.findFirst({
      where: { id: catId, tenantId, scope: 'INVENTORY' },
    });
    if (!existing) { res.status(404).json({ error: 'Categoría no encontrada' }); return; }
    const normName = existing.name.trim().toLowerCase();
    if (normName === 'promociones' || normName === 'recomendados') {
      res.status(400).json({ error: 'La categoría Promociones/Recomendados es del sistema y no se puede eliminar.' });
      return;
    }

    const affected = await prisma.product.findMany({
      where: {
        tenantId,
        OR: [{ categoryId: catId }, { extraCategoryIds: { has: catId } }],
      },
      select: { id: true, categoryId: true, extraCategoryIds: true },
    });

    const simpleIds: string[] = [];
    const complexUpdates = [];
    for (const p of affected) {
      const nextExtras = (p.extraCategoryIds ?? []).filter((id) => id !== catId);
      if (p.categoryId === catId && nextExtras.length === 0 && (p.extraCategoryIds ?? []).length === 0) {
        simpleIds.push(p.id);
      } else if (p.categoryId === catId) {
        const [promoted, ...restExtras] = nextExtras;
        complexUpdates.push(
          prisma.product.update({
            where: { id: p.id },
            data: { categoryId: promoted ?? null, extraCategoryIds: restExtras },
          }),
        );
      } else {
        complexUpdates.push(
          prisma.product.update({
            where: { id: p.id },
            data: { extraCategoryIds: nextExtras },
          }),
        );
      }
    }

    await prisma.$transaction([
      ...(simpleIds.length > 0
        ? [prisma.product.updateMany({ where: { id: { in: simpleIds } }, data: { categoryId: null } })]
        : []),
      ...complexUpdates,
      prisma.category.delete({ where: { id: catId } }),
    ]);

    prisma.auditLog.create({
      data: { tenantId, userId, action: 'DELETE', entity: 'Category', entityId: catId, oldValues: existing as object },
    }).catch(() => {});
    res.status(204).send();
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
