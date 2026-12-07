import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';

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
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { document: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [clients, total] = await Promise.all([
      prisma.client.findMany({
        where, skip: (page - 1) * limit, take: limit,
        orderBy: { name: 'asc' },
        include: { creditAccount: { select: { id: true, limit: true, balance: true, isActive: true } } },
      }),
      prisma.client.count({ where }),
    ]);

    res.json({ clients, total, page, limit, totalPages: Math.ceil(total / limit) });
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
    const client = await prisma.client.create({
      data: { tenantId, ...data, email: data.email || null, phone: data.phone || null, document: data.document || null, address: data.address || null, notes: data.notes || null, tags: data.tags || null } as any,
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
    const client = await prisma.client.updateMany({
      where: { id: req.params.id, tenantId },
      data: data as any,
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

export default router;
