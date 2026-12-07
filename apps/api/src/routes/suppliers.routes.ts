import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const supplierSchema = z.object({
  name:    z.string().min(1).trim(),
  contact: z.string().optional(),
  email:   z.string().email().optional().or(z.literal('')),
  phone:   z.string().optional(),
  address: z.string().optional(),
  notes:   z.string().optional(),
});

// GET /api/suppliers
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const yearStart = new Date(new Date().getFullYear(), 0, 1);

    const [suppliers, lastPurchases, yearAgg] = await Promise.all([
      prisma.supplier.findMany({ where: { tenantId, isActive: true, deletedAt: null }, orderBy: { name: 'asc' } }),
      // Last purchase per supplier (distinct on supplierId, ordered by date desc)
      prisma.purchase.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        distinct: ['supplierId'],
        select: { supplierId: true, total: true, createdAt: true, id: true },
      }),
      // Year-to-date totals per supplier
      prisma.purchase.groupBy({
        by: ['supplierId'],
        where: { tenantId, createdAt: { gte: yearStart } },
        _sum: { total: true },
        _count: { id: true },
      }),
    ]);

    const lastMap  = new Map(lastPurchases.map((p) => [p.supplierId, p]));
    const yearMap  = new Map(yearAgg.map((a) => [a.supplierId, a]));

    const enriched = suppliers.map((s) => {
      const last = lastMap.get(s.id);
      const year = yearMap.get(s.id);
      return {
        ...s,
        lastPurchase: last ? { id: last.id, total: Number(last.total), createdAt: last.createdAt } : null,
        yearPurchases: { total: Number(year?._sum.total ?? 0), count: year?._count.id ?? 0 },
      };
    });

    res.json(enriched);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/suppliers/:id/purchase-history — Compras agrupadas por año
router.get('/:id/purchase-history', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const supplier = await prisma.supplier.findFirst({ where: { id: req.params.id, tenantId } });
    if (!supplier) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }

    const purchases = await prisma.purchase.findMany({
      where: { supplierId: supplier.id, tenantId },
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { name: true } }, items: { include: { product: { select: { name: true } } } } },
    });

    // Group by year
    const byYear: Record<number, { total: number; count: number; purchases: typeof purchases }> = {};
    for (const p of purchases) {
      const year = new Date(p.createdAt).getFullYear();
      if (!byYear[year]) byYear[year] = { total: 0, count: 0, purchases: [] };
      byYear[year].total += Number(p.total);
      byYear[year].count += 1;
      byYear[year].purchases.push(p);
    }

    const history = Object.entries(byYear)
      .sort(([a], [b]) => Number(b) - Number(a))
      .map(([year, data]) => ({ year: Number(year), ...data }));

    res.json({ supplier, history });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/suppliers
router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = supplierSchema.parse(req.body);
    const supplier = await prisma.supplier.create({
      data: { tenantId, ...data, email: data.email || undefined } as any,
    });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'Supplier', entityId: supplier.id, newValues: supplier as object },
    });
    res.status(201).json(supplier);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// PATCH /api/suppliers/:id
router.patch('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.supplier.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }
    const data = supplierSchema.partial().parse(req.body);
    const updated = await prisma.supplier.update({ where: { id: req.params.id, tenantId }, data });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'UPDATE', entity: 'Supplier', entityId: updated.id, newValues: data as object },
    });
    res.json(updated);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// DELETE /api/suppliers/:id — Eliminar proveedor con validación de integridad
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.supplier.findFirst({ where: { id: req.params.id, tenantId, deletedAt: null } });
    if (!existing) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }

    const purchaseCount = await prisma.purchase.count({ where: { supplierId: existing.id, tenantId } });
    // Siempre aplicamos baja lógica para resguardar historial y permitir deshacer (Undo)
    await prisma.supplier.update({
      where: { id: existing.id },
      data: { isActive: false, deletedAt: new Date() },
    });
    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'DELETE',
        entity: 'Supplier',
        entityId: existing.id,
        oldValues: { name: existing.name, purchaseCount } as object,
      },
    });
    res.json({
      deleted: true,
      softDeleted: true,
      hasPurchases: purchaseCount > 0,
      purchaseCount,
      message: purchaseCount > 0
        ? `Proveedor dado de baja lógica (se resguardaron ${purchaseCount} compra${purchaseCount === 1 ? '' : 's'} asociada${purchaseCount === 1 ? '' : 's'})`
        : 'Proveedor eliminado',
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/suppliers/:id/restore — Restaurar proveedor (Undo)
router.post('/:id/restore', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.supplier.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }
    const restored = await prisma.supplier.update({
      where: { id: existing.id },
      data: { isActive: true, deletedAt: null },
    });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'RESTORE', entity: 'Supplier', entityId: restored.id },
    });
    res.json(restored);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
