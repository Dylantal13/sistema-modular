import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasSuppliers'));

const supplierSchema = z.object({
  name:    z.string().min(1).trim(),
  cuit:    z.string().trim().max(20).optional(),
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

    const [suppliers, lastPurchases, yearAgg, unpaidPurchases] = await Promise.all([
      prisma.supplier.findMany({ where: { tenantId, isActive: true, deletedAt: null }, orderBy: { name: 'asc' } }),
      // Last purchase per supplier (distinct on supplierId, ordered by date desc)
      prisma.purchase.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        distinct: ['supplierId'],
        select: { supplierId: true, total: true, createdAt: true, id: true },
      }),
      // Year-to-date totals per supplier
      prisma.purchase.groupBy({
        by: ['supplierId'],
        where: { tenantId, deletedAt: null, createdAt: { gte: yearStart } },
        _sum: { total: true },
        _count: { id: true },
      }),
      // Compras con saldo pendiente para cuenta corriente
      prisma.purchase.findMany({
        where: { tenantId, deletedAt: null, paymentStatus: { in: ['UNPAID', 'PARTIAL'] } },
        select: { supplierId: true, total: true, paidAmount: true },
      }),
    ]);

    const lastMap  = new Map(lastPurchases.map((p) => [p.supplierId, p]));
    const yearMap  = new Map(yearAgg.map((a) => [a.supplierId, a]));
    const owedMap  = new Map<string, number>();
    for (const up of unpaidPurchases) {
      const rem = Math.max(0, Number(up.total) - Number(up.paidAmount || 0));
      owedMap.set(up.supplierId, (owedMap.get(up.supplierId) ?? 0) + rem);
    }

    const enriched = suppliers.map((s) => {
      const last = lastMap.get(s.id);
      const year = yearMap.get(s.id);
      return {
        ...s,
        balanceOwed: Math.round((owedMap.get(s.id) ?? 0) * 100) / 100,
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

// GET /api/suppliers/:id/account — Extracto de cuenta corriente del proveedor
router.get('/:id/account', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const supplier = await prisma.supplier.findFirst({ where: { id: req.params.id, tenantId } });
    if (!supplier) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }

    const [purchases, payments] = await Promise.all([
      prisma.purchase.findMany({
        where: { tenantId, supplierId: supplier.id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          total: true,
          paidAmount: true,
          paymentStatus: true,
          invoiceNumber: true,
          invoiceType: true,
          dueDate: true,
          notes: true,
          createdAt: true,
        },
      }),
      prisma.supplierPayment.findMany({
        where: { tenantId, supplierId: supplier.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    const totalPurchased = purchases.reduce((a, p) => a + Number(p.total), 0);
    const totalPaid = purchases.reduce((a, p) => a + Number(p.paidAmount || 0), 0);
    const balanceOwed = Math.max(0, Math.round((totalPurchased - totalPaid) * 100) / 100);

    res.json({
      supplier,
      summary: { totalPurchased, totalPaid, balanceOwed },
      purchases,
      payments,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar cuenta corriente del proveedor' });
  }
});

// POST /api/suppliers/import — Importación masiva desde Excel/CSV con detección de duplicados
router.post('/import', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const rowSchema = z.object({
      name:    z.string().trim().min(1).max(120),
      cuit:    z.string().trim().max(20).optional(),
      contact: z.string().trim().max(120).optional(),
      email:   z.string().trim().max(120).optional(),
      phone:   z.string().trim().max(40).optional(),
      address: z.string().trim().max(240).optional(),
      notes:   z.string().trim().max(400).optional(),
    });
    const { rows, duplicateMode } = z.object({
      rows: z.array(rowSchema).min(1).max(500),
      duplicateMode: z.enum(['skip', 'update']).optional().default('skip'),
    }).parse(req.body);

    const existing = await prisma.supplier.findMany({
      where: { tenantId, deletedAt: null },
      select: { id: true, name: true, cuit: true },
    });
    const byName = new Map(existing.map((s) => [s.name.trim().toLowerCase(), s.id]));
    const byCuit = new Map(
      existing.filter((s) => s.cuit).map((s) => [s.cuit!.replace(/\D/g, ''), s.id]),
    );

    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const r of rows) {
      const cleanCuit = r.cuit ? r.cuit.replace(/\D/g, '') : '';
      const matchedId =
        (cleanCuit.length >= 10 ? byCuit.get(cleanCuit) : undefined) ??
        byName.get(r.name.toLowerCase());

      if (matchedId) {
        if (duplicateMode === 'update') {
          await prisma.supplier.update({
            where: { id: matchedId },
            data: {
              name: r.name,
              ...(r.cuit ? { cuit: r.cuit } : {}),
              ...(r.contact ? { contact: r.contact } : {}),
              ...(r.email ? { email: r.email } : {}),
              ...(r.phone ? { phone: r.phone } : {}),
              ...(r.address ? { address: r.address } : {}),
              ...(r.notes ? { notes: r.notes } : {}),
              isActive: true,
            },
          });
          updated++;
        } else {
          skipped++;
        }
        continue;
      }

      const createdSup = await prisma.supplier.create({
        data: {
          tenantId,
          name: r.name,
          cuit: r.cuit || null,
          contact: r.contact || null,
          email: r.email || null,
          phone: r.phone || null,
          address: r.address || null,
          notes: r.notes || null,
        },
      });
      byName.set(r.name.toLowerCase(), createdSup.id);
      if (cleanCuit.length >= 10) byCuit.set(cleanCuit, createdSup.id);
      created++;
    }

    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'Supplier', entityId: tenantId, newValues: { bulk_import: true, created, updated, skipped } as object },
    });
    res.json({ created, updated, skipped });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error('[Suppliers import]', err);
    res.status(500).json({ error: 'Error al importar proveedores' });
  }
});

// POST /api/suppliers/:id/payments — Registrar pago parcial o total a proveedor
router.post('/:id/payments', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const supplier = await prisma.supplier.findFirst({ where: { id: req.params.id, tenantId } });
    if (!supplier) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }

    const schema = z.object({
      amount:         z.number().positive(),
      purchaseId:     z.string().cuid().optional().nullable(),
      method:         z.enum(['CASH', 'TRANSFER', 'CARD', 'CHECK']).optional().default('TRANSFER'),
      checkNumber:    z.string().trim().max(40).optional(),
      checkDueDate:   z.string().optional(),
      notes:          z.string().max(300).optional(),
      deductFromCash: z.boolean().optional().default(false),
    });
    const data = schema.parse(req.body);

    const payment = await prisma.$transaction(async (tx) => {
      let cashMovementId: string | null = null;
      if (data.deductFromCash && data.method === 'CASH') {
        const openCash = await tx.cashRegister.findFirst({
          where: { tenantId, status: 'OPEN' },
          orderBy: { openedAt: 'desc' },
        });
        if (openCash) {
          const mov = await tx.cashMovement.create({
            data: {
              cashRegisterId: openCash.id,
              type: 'OUT',
              amount: data.amount,
              description: `Pago a proveedor ${supplier.name}${data.notes ? ` · ${data.notes}` : ''}`,
            },
          });
          cashMovementId = mov.id;
        }
      }

      // Validar pertenencia de purchaseId al tenant y proveedor (evita IDOR cross-tenant)
      if (data.purchaseId) {
        const linkedPurchase = await tx.purchase.findFirst({
          where: { id: data.purchaseId, tenantId, supplierId: supplier.id, deletedAt: null },
          select: { id: true },
        });
        if (!linkedPurchase) {
          throw new Error('La compra indicada no pertenece a este proveedor/comercio');
        }
      }

      const created = await tx.supplierPayment.create({
        data: {
          tenantId,
          supplierId: supplier.id,
          purchaseId: data.purchaseId || null,
          userId,
          amount: data.amount,
          method: data.method,
          checkNumber: data.checkNumber || null,
          checkDueDate: data.checkDueDate ? new Date(data.checkDueDate) : null,
          notes: data.notes || null,
          cashMovementId,
        },
      });

      // Imputar pago a la compra indicada o por FIFO con optimistic concurrency (evita lost-update)
      let remainingToApply = data.amount;
      const targetPurchases = data.purchaseId
        ? await tx.purchase.findMany({ where: { id: data.purchaseId, tenantId, supplierId: supplier.id, deletedAt: null } })
        : await tx.purchase.findMany({
            where: { tenantId, supplierId: supplier.id, deletedAt: null, paymentStatus: { in: ['UNPAID', 'PARTIAL'] } },
            orderBy: { createdAt: 'asc' },
          });

      for (const pur of targetPurchases) {
        if (remainingToApply <= 0.005) break;
        const owed = Math.max(0, Number(pur.total) - Number(pur.paidAmount || 0));
        if (owed <= 0) continue;
        const apply = Math.min(owed, remainingToApply);
        const nextPaid = Math.round((Number(pur.paidAmount || 0) + apply) * 100) / 100;
        const nextStatus = nextPaid >= Number(pur.total) - 0.01 ? 'PAID' : 'PARTIAL';
        const upd = await tx.purchase.updateMany({
          where: { id: pur.id, tenantId, paidAmount: pur.paidAmount },
          data: { paidAmount: nextPaid, paymentStatus: nextStatus },
        });
        if (upd.count === 0) {
          throw new Error('El saldo de la compra fue modificado concurrentemente. Reintentá el pago.');
        }
        remainingToApply = Math.max(0, Math.round((remainingToApply - apply) * 100) / 100);
      }

      return created;
    });

    res.status(201).json(payment);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago' });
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
