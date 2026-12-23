import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { normalizePhone, generateNextCustomerCodeTx, getTenantLoyaltyConfig } from '../services/loyalty.service';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasCRM'));

const clientSchema = z.object({
  name: z.string().min(1),
  email: z.string().email().optional().nullable(),
  phone: z.string().optional().nullable(),
  document: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  tags: z.string().optional().nullable(),
});

// POST /api/clients/import — Importación masiva desde Excel/CSV con detección de duplicados
router.post('/import', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const rowSchema = z.object({
      name:     z.string().trim().min(1).max(120),
      phone:    z.string().trim().max(40).optional(),
      document: z.string().trim().max(30).optional(),
      email:    z.string().trim().max(120).optional(),
      address:  z.string().trim().max(240).optional(),
      notes:    z.string().trim().max(400).optional(),
    });
    const { rows, duplicateMode } = z.object({
      rows: z.array(rowSchema).min(1).max(500),
      duplicateMode: z.enum(['skip', 'update']).optional().default('skip'),
    }).parse(req.body);

    const existing = await prisma.client.findMany({
      where: { tenantId, deletedAt: null },
      select: { id: true, phoneNormalized: true, document: true, name: true },
    });
    const byPhone = new Map(existing.filter((c) => c.phoneNormalized).map((c) => [c.phoneNormalized!, c.id]));
    const byDoc = new Map(existing.filter((c) => c.document).map((c) => [c.document!.replace(/\D/g, ''), c.id]));

    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const r of rows) {
      const pNorm = r.phone ? normalizePhone(r.phone) : null;
      const cleanDoc = r.document ? r.document.replace(/\D/g, '') : '';
      const matchedId =
        (pNorm ? byPhone.get(pNorm) : undefined) ??
        (cleanDoc.length >= 6 ? byDoc.get(cleanDoc) : undefined);

      if (matchedId) {
        if (duplicateMode === 'update') {
          await prisma.client.update({
            where: { id: matchedId },
            data: {
              name: r.name,
              ...(r.phone ? { phone: r.phone, phoneNormalized: pNorm } : {}),
              ...(r.document ? { document: r.document } : {}),
              ...(r.email ? { email: r.email } : {}),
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

      const customerCode = await generateNextCustomerCodeTx(prisma, tenantId);
      const createdCli = await prisma.client.create({
        data: {
          tenantId,
          customerCode,
          name: r.name,
          phone: r.phone || null,
          phoneNormalized: pNorm,
          document: r.document || null,
          email: r.email || null,
          address: r.address || null,
          notes: r.notes || null,
          source: 'MANUAL',
        },
      });
      if (pNorm) byPhone.set(pNorm, createdCli.id);
      if (cleanDoc.length >= 6) byDoc.set(cleanDoc, createdCli.id);
      created++;
    }

    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'Client', entityId: tenantId, newValues: { bulk_import: true, created, updated, skipped } as object },
    });
    res.json({ created, updated, skipped });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error('[Clients import]', err);
    res.status(500).json({ error: 'Error al importar clientes' });
  }
});

// GET /api/clients — listar clientes con búsqueda y paginación
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(50, parseInt(req.query.limit as string) || 20);
    const search = (req.query.search as string) || '';
    const active = req.query.active as string;

    const where: any = { tenantId, isActive: true, deletedAt: null };
    if (active === 'inactive') { where.isActive = false; delete where.deletedAt; }
    if (search) {
      const digits = search.replace(/\D/g, '');
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { document: { contains: search, mode: 'insensitive' } },
        { customerCode: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ phoneNormalized: { contains: digits } }] : []),
      ];
    }

    const [clients, total, loyaltyCfg] = await Promise.all([
      prisma.client.findMany({
        where, skip: (page - 1) * limit, take: limit,
        orderBy: { name: 'asc' },
        include: { creditAccount: { select: { id: true, limit: true, balance: true, isActive: true } } },
      }),
      prisma.client.count({ where }),
      getTenantLoyaltyConfig(tenantId),
    ]);

    const minRewardCost = loyaltyCfg.rewards.length > 0
      ? Math.min(...loyaltyCfg.rewards.map((r) => r.pointsCost))
      : null;

    res.json({
      clients,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      loyalty: {
        isEnabled: loyaltyCfg.program.isEnabled,
        pointsLabel: loyaltyCfg.program.pointsLabel,
        minRewardCost,
      },
    });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// GET /api/clients/:id — detalle de cliente con historial
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const client = await prisma.client.findFirst({
      where: { id: req.params.id, tenantId },
      include: {
        creditAccount: {
          include: {
            movements: { take: 20, orderBy: { createdAt: 'desc' } },
          },
        },
        payments: { take: 10, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!client) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }

    // Buscar ventas donde el docType tiene el nombre del cliente (básico)
    const recentSales = await prisma.sale.findMany({
      where: { tenantId, recipientName: client.name },
      take: 10,
      orderBy: { createdAt: 'desc' },
      select: { id: true, total: true, paymentMethod: true, createdAt: true },
    });

    const quotes = await prisma.quote.findMany({
      where: { tenantId, clientName: client.name },
      take: 10,
      orderBy: { createdAt: 'desc' },
      select: { id: true, total: true, status: true, createdAt: true },
    });

    res.json({ ...client, recentSales, quotes });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/clients
router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = clientSchema.parse(req.body);
    const phoneNorm = normalizePhone(data.phone);
    const client = await prisma.$transaction(async (tx) => {
      const customerCode = await generateNextCustomerCodeTx(tx, tenantId);
      return tx.client.create({
        data: {
          tenantId,
          customerCode,
          ...data,
          email: data.email || null,
          phone: data.phone || null,
          phoneNormalized: phoneNorm,
          document: data.document || null,
          address: data.address || null,
          notes: data.notes || null,
          tags: data.tags || null,
          source: 'MANUAL',
        } as any,
      });
    });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'Client', entityId: client.id, newValues: data as object } as any,
    });
    res.status(201).json(client);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/clients/:id
router.put('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = clientSchema.partial().parse(req.body);
    const updatePayload: Record<string, unknown> = { ...data };
    if (data.phone !== undefined) {
      updatePayload.phoneNormalized = normalizePhone(data.phone);
    }
    const client = await prisma.client.updateMany({
      where: { id: req.params.id, tenantId },
      data: updatePayload as any,
    });
    if (client.count === 0) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'UPDATE', entity: 'Client', entityId: req.params.id, newValues: data as object } as any,
    });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// DELETE /api/clients/:id — Baja lógica con validación de integridad y resguardo de historial
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.client.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }

    const [salesCount, appointmentsCount, subscriptionsCount, paymentsCount] = await Promise.all([
      prisma.sale.count({ where: { tenantId, recipientName: existing.name } }),
      prisma.appointment.count({ where: { tenantId, clientId: existing.id } }),
      prisma.clientSubscription.count({ where: { tenantId, clientId: existing.id } }),
      prisma.payment.count({ where: { tenantId, clientId: existing.id } }),
    ]);

    const historyTotal = salesCount + appointmentsCount + subscriptionsCount + paymentsCount;
    await prisma.client.update({
      where: { id: existing.id },
      data: { isActive: false, deletedAt: new Date() },
    });
    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'DELETE',
        entity: 'Client',
        entityId: existing.id,
        oldValues: { name: existing.name, historyTotal } as object,
        ipAddress: req.ip,
      } as any,
    });
    res.json({
      ok: true,
      softDeleted: true,
      hasHistory: historyTotal > 0,
      history: { salesCount, appointmentsCount, subscriptionsCount, paymentsCount },
      message: historyTotal > 0
        ? 'Cliente dado de baja lógica. Su historial de ventas, turnos y abonos quedó resguardado.'
        : 'Cliente eliminado correctamente.',
    });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/clients/:id/restore — Restaurar cliente (Undo)
router.post('/:id/restore', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.client.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }
    const restored = await prisma.client.update({
      where: { id: existing.id },
      data: { isActive: true, deletedAt: null },
    });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'RESTORE', entity: 'Client', entityId: restored.id } as any,
    });
    res.json(restored);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// ── Ficha técnica / historial de notas del cliente (Clínica, Estética, Rutina, Fórmula) ──
const clientNoteSchema = z.object({
  category: z.enum(['GENERAL', 'TECHNICAL', 'CLINICAL', 'ROUTINE', 'FORMULA']).optional().default('GENERAL'),
  title:    z.string().trim().min(1).max(120),
  content:  z.string().trim().min(1).max(4000),
  attachmentUrl: z.string().max(1_500_000).optional().nullable(),
});

router.get('/:id/notes', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const client = await prisma.client.findFirst({ where: { id: req.params.id, tenantId, deletedAt: null }, select: { id: true } });
    if (!client) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }

    const notes = await prisma.clientNote.findMany({
      where: { tenantId, clientId: client.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ notes });
  } catch (err) {
    console.error('[ClientNotes GET]', err);
    res.status(500).json({ error: 'Error al cargar ficha del cliente' });
  }
});

router.post('/:id/notes', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const client = await prisma.client.findFirst({ where: { id: req.params.id, tenantId, deletedAt: null }, select: { id: true } });
    if (!client) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }

    const data = clientNoteSchema.parse(req.body);
    const created = await prisma.clientNote.create({
      data: {
        tenantId,
        clientId: client.id,
        userId,
        category: data.category,
        title: data.title,
        content: data.content,
        attachmentUrl: data.attachmentUrl || null,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' }); return; }
    console.error('[ClientNotes POST]', err);
    res.status(500).json({ error: 'Error al guardar nota en la ficha' });
  }
});

router.delete('/:id/notes/:noteId', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const deleted = await prisma.clientNote.deleteMany({
      where: { id: req.params.noteId, clientId: req.params.id, tenantId },
    });
    if (deleted.count === 0) { res.status(404).json({ error: 'Nota no encontrada' }); return; }
    res.json({ ok: true });
  } catch (err) {
    console.error('[ClientNotes DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar nota' });
  }
});

export default router;
