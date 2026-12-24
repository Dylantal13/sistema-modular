import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { requirePermission } from '../lib/permissions';
import { realtimeBus } from '../lib/realtime';
import { deductProductStockTx, restoreProductStockTx, StockValidationError } from '../lib/menu-stock';

const router = Router();
router.use(authenticate, tenantGuard, checkFeature('hasTables'));

// ── GET /api/tables/board — Mapa completo de salones, mesas y sesiones activas ──
router.get('/board', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    let zones = await prisma.floorZone.findMany({
      where: { tenantId, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });

    // Si es la primera vez que entra, creamos "Salón Principal" con 6 mesas listas para usar
    if (zones.length === 0) {
      const defaultZone = await prisma.floorZone.create({
        data: { tenantId, name: 'Salón Principal', sortOrder: 0 },
      });
      await prisma.restaurantTable.createMany({
        data: [
          { tenantId, zoneId: defaultZone.id, number: '1', capacity: 4, shape: 'SQUARE', posX: 40,  posY: 40,  width: 104, height: 104 },
          { tenantId, zoneId: defaultZone.id, number: '2', capacity: 4, shape: 'SQUARE', posX: 180, posY: 40,  width: 104, height: 104 },
          { tenantId, zoneId: defaultZone.id, number: '3', capacity: 4, shape: 'ROUND',  posX: 320, posY: 40,  width: 104, height: 104 },
          { tenantId, zoneId: defaultZone.id, number: '4', capacity: 6, shape: 'RECT',   posX: 40,  posY: 185, width: 150, height: 100 },
          { tenantId, zoneId: defaultZone.id, number: '5', capacity: 6, shape: 'RECT',   posX: 230, posY: 185, width: 150, height: 100 },
          { tenantId, zoneId: defaultZone.id, number: '6', capacity: 2, shape: 'ROUND',  posX: 420, posY: 185, width: 92,  height: 92  },
        ],
      });
      zones = [defaultZone];
    }

    const [tables, waiters] = await Promise.all([
      prisma.restaurantTable.findMany({
        where: { tenantId, isActive: true },
        include: {
          sessions: {
            where: { status: { in: ['OPEN', 'WAITING_BILL'] } },
            orderBy: { openedAt: 'desc' },
            take: 1,
            include: {
              waiter: { select: { id: true, name: true } },
              items: {
                where: { kdsStatus: { not: 'VOIDED' } },
                orderBy: [{ courseBatch: 'asc' }, { createdAt: 'asc' }],
              },
              sales: { select: { id: true, total: true, paymentMethod: true, createdAt: true } },
            },
          },
        },
        orderBy: { number: 'asc' },
      }),
      prisma.user.findMany({
        where: { tenantId, isActive: true, deletedAt: null },
        select: { id: true, name: true, role: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    const enrichedTables = tables.map((t) => {
      const activeSession = t.sessions[0] ?? null;
      let totalAmount = 0;
      let paidAmount = 0;
      let draftCount = 0;
      let sentCount = 0;
      if (activeSession) {
        for (const it of activeSession.items) {
          const lineTotal = Number(it.unitPrice) * it.quantity;
          totalAmount += lineTotal;
          if (it.isPaid) paidAmount += lineTotal;
          if (it.kdsStatus === 'DRAFT') draftCount += it.quantity;
          else sentCount += it.quantity;
        }
        const directPaid = activeSession.sales.reduce((s, v) => s + Number(v.total), 0);
        if (directPaid > paidAmount) paidAmount = directPaid;
      }
      return {
        ...t,
        sessions: undefined,
        activeSession: activeSession
          ? {
              ...activeSession,
              totalAmount,
              paidAmount,
              remainingAmount: Math.max(0, totalAmount - paidAmount),
              draftCount,
              sentCount,
            }
          : null,
      };
    });

    res.json({ zones, tables: enrichedTables, waiters });
  } catch (err) {
    console.error('[Tables board GET]', err);
    res.status(500).json({ error: 'Error al cargar mapa de mesas' });
  }
});

// ── ZONAS / SECTORES ────────────────────────────────────────────────────────

router.post('/zones', requirePermission('manage_tables'), async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { name } = z.object({ name: z.string().trim().min(1).max(40) }).parse(req.body);
    const count = await prisma.floorZone.count({ where: { tenantId } });
    const zone = await prisma.floorZone.create({
      data: { tenantId, name, sortOrder: count },
    });
    realtimeBus.publish(tenantId, 'table:updated', { entityId: zone.id });
    res.status(201).json(zone);
  } catch (err: any) {
    if (err?.code === 'P2002') { res.status(409).json({ error: 'Ya existe un sector con ese nombre' }); return; }
    res.status(400).json({ error: 'No se pudo crear el sector' });
  }
});

router.delete('/zones/:id', requirePermission('manage_tables'), async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const occupied = await prisma.restaurantTable.count({
      where: { tenantId, zoneId: req.params.id, status: { in: ['OCCUPIED', 'WAITING_BILL'] } },
    });
    if (occupied > 0) {
      res.status(409).json({ error: 'Cerrá todas las mesas ocupadas de este sector antes de eliminarlo' });
      return;
    }
    await prisma.floorZone.updateMany({
      where: { id: req.params.id, tenantId },
      data: { isActive: false },
    });
    realtimeBus.publish(tenantId, 'table:updated', { entityId: req.params.id });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar sector' });
  }
});

// ── CRUD MESAS (crear, mover, redimensionar, reservar) ──────────────────────

router.post('/', requirePermission('manage_tables'), async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = z.object({
      zoneId: z.string().min(1),
      number: z.string().trim().min(1).max(15),
      label: z.string().trim().max(40).optional().nullable(),
      capacity: z.number().int().min(1).max(30).default(4),
      shape: z.enum(['SQUARE', 'ROUND', 'RECT']).default('SQUARE'),
      posX: z.number().int().min(0).max(2000).default(40),
      posY: z.number().int().min(0).max(2000).default(40),
      width: z.number().int().min(64).max(320).default(104),
      height: z.number().int().min(64).max(320).default(104),
    }).parse(req.body);

    const table = await prisma.restaurantTable.create({
      data: {
        tenantId,
        zoneId: data.zoneId,
        number: data.number,
        label: data.label ?? null,
        capacity: data.capacity,
        shape: data.shape,
        posX: data.posX,
        posY: data.posY,
        width: data.width,
        height: data.height,
      },
    });
    realtimeBus.publish(tenantId, 'table:updated', { entityId: table.id });
    res.status(201).json(table);
  } catch (err: any) {
    if (err?.code === 'P2002') { res.status(409).json({ error: 'Ya existe una mesa con ese número' }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de mesa inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error al crear mesa' });
  }
});

router.patch('/:id', requirePermission('manage_tables'), async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = z.object({
      zoneId: z.string().optional(),
      number: z.string().trim().min(1).max(15).optional(),
      label: z.string().trim().max(40).nullable().optional(),
      capacity: z.number().int().min(1).max(30).optional(),
      shape: z.enum(['SQUARE', 'ROUND', 'RECT']).optional(),
      posX: z.number().int().min(0).max(2000).optional(),
      posY: z.number().int().min(0).max(2000).optional(),
      width: z.number().int().min(64).max(320).optional(),
      height: z.number().int().min(64).max(320).optional(),
      status: z.enum(['FREE', 'OCCUPIED', 'WAITING_BILL', 'RESERVED']).optional(),
      reservedFor: z.string().trim().max(80).nullable().optional(),
      reservedAt: z.string().datetime().nullable().optional(),
      version: z.number().int().optional(),
    }).parse(req.body);

    const existing = await prisma.restaurantTable.findFirst({ where: { id: req.params.id, tenantId, isActive: true } });
    if (!existing) { res.status(404).json({ error: 'Mesa no encontrada' }); return; }

    if (data.version !== undefined && existing.version !== data.version) {
      res.status(409).json({ error: 'La mesa fue modificada desde otro dispositivo. Actualizando...', current: existing });
      return;
    }

    const updated = await prisma.restaurantTable.update({
      where: { id: existing.id },
      data: {
        ...(data.zoneId !== undefined ? { zoneId: data.zoneId } : {}),
        ...(data.number !== undefined ? { number: data.number } : {}),
        ...(data.label !== undefined ? { label: data.label } : {}),
        ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
        ...(data.shape !== undefined ? { shape: data.shape } : {}),
        ...(data.posX !== undefined ? { posX: data.posX } : {}),
        ...(data.posY !== undefined ? { posY: data.posY } : {}),
        ...(data.width !== undefined ? { width: data.width } : {}),
        ...(data.height !== undefined ? { height: data.height } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.reservedFor !== undefined ? { reservedFor: data.reservedFor } : {}),
        ...(data.reservedAt !== undefined ? { reservedAt: data.reservedAt ? new Date(data.reservedAt) : null } : {}),
        version: { increment: 1 },
      },
    });
    realtimeBus.publish(tenantId, 'table:updated', { entityId: updated.id });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar mesa' });
  }
});

router.delete('/:id', requirePermission('manage_tables'), async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const table = await prisma.restaurantTable.findFirst({ where: { id: req.params.id, tenantId } });
    if (!table) { res.status(404).json({ error: 'Mesa no encontrada' }); return; }
    if (table.status === 'OCCUPIED' || table.status === 'WAITING_BILL') {
      res.status(409).json({ error: 'No se puede eliminar una mesa ocupada' });
      return;
    }
    await prisma.restaurantTable.update({ where: { id: table.id }, data: { isActive: false } });
    realtimeBus.publish(tenantId, 'table:updated', { entityId: table.id });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar mesa' });
  }
});

// ── OPERACIÓN DE MESA Y COMANDAS ────────────────────────────────────────────

// POST /api/tables/:id/open — Abrir mesa (transacción segura ante concurrencia)
router.post('/:id/open', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { guestsCount, waiterId, notes } = z.object({
      guestsCount: z.number().int().min(1).max(40).default(2),
      waiterId: z.string().optional(),
      notes: z.string().max(300).optional(),
    }).parse(req.body ?? {});

    const session = await prisma.$transaction(async (tx) => {
      const table = await tx.restaurantTable.findFirst({
        where: { id: req.params.id, tenantId, isActive: true },
      });
      if (!table) throw Object.assign(new Error('Mesa no encontrada'), { status: 404 });

      const existing = await tx.tableSession.findFirst({
        where: { tableId: table.id, status: { in: ['OPEN', 'WAITING_BILL'] } },
      });
      if (existing) throw Object.assign(new Error('La mesa ya tiene una sesión abierta'), { status: 409 });

      const created = await tx.tableSession.create({
        data: {
          tenantId,
          tableId: table.id,
          waiterId: waiterId || userId,
          guestsCount,
          notes: notes || null,
          status: 'OPEN',
        },
        include: { waiter: { select: { id: true, name: true } }, items: true },
      });

      await tx.restaurantTable.update({
        where: { id: table.id },
        data: { status: 'OCCUPIED', reservedFor: null, reservedAt: null, version: { increment: 1 } },
      });

      return created;
    });

    realtimeBus.publish(tenantId, 'table:updated', { entityId: req.params.id, actorId: userId });
    res.status(201).json(session);
  } catch (err: any) {
    if (err?.status) { res.status(err.status).json({ error: err.message }); return; }
    console.error('[Table open POST]', err);
    res.status(500).json({ error: 'Error al abrir mesa' });
  }
});

// POST /api/tables/sessions/:sessionId/items — Agregar productos a la comanda (DRAFT)
router.post('/sessions/:sessionId/items', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { items } = z.object({
      items: z.array(z.object({
        productId: z.string().optional(),
        name: z.string().min(1).max(120).optional(),
        unitPrice: z.number().nonnegative().optional(),
        quantity: z.number().int().min(1).max(99).default(1),
        notes: z.string().max(200).optional().nullable(),
      })).min(1),
    }).parse(req.body);

    const session = await prisma.tableSession.findFirst({
      where: { id: req.params.sessionId, tenantId, status: { in: ['OPEN', 'WAITING_BILL'] } },
      include: { items: { select: { courseBatch: true, kdsStatus: true } } },
    });
    if (!session) { res.status(404).json({ error: 'Sesión de mesa no encontrada o cerrada' }); return; }

    // Determinar próximo número de marcha (si ya hubo ítems enviados, la nueva marcha es max + 1)
    const maxSentBatch = session.items
      .filter((i) => i.kdsStatus !== 'DRAFT' && i.kdsStatus !== 'VOIDED')
      .reduce((m, i) => Math.max(m, i.courseBatch), 0);
    const nextBatch = maxSentBatch + 1;

    const productIds = items.map((i) => i.productId).filter((id): id is string => Boolean(id));
    const products = productIds.length > 0
      ? await prisma.product.findMany({ where: { id: { in: productIds }, tenantId, deletedAt: null } })
      : [];

    const toCreate = items.map((it) => {
      const prod = it.productId ? products.find((p) => p.id === it.productId) : null;
      return {
        sessionId: session.id,
        productId: prod?.id ?? null,
        name: it.name || prod?.name || 'Ítem',
        unitPrice: it.unitPrice !== undefined ? it.unitPrice : Number(prod?.price ?? 0),
        quantity: it.quantity,
        notes: it.notes || null,
        courseBatch: nextBatch,
        kdsStatus: 'DRAFT',
        createdById: userId,
      };
    });

    await prisma.$transaction([
      prisma.tableOrderItem.createMany({ data: toCreate }),
      prisma.tableSession.update({
        where: { id: session.id },
        data: { version: { increment: 1 } },
      }),
    ]);

    realtimeBus.publish(tenantId, 'session:updated', { entityId: session.id, actorId: userId });
    res.status(201).json({ ok: true, added: toCreate.length, courseBatch: nextBatch });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Ítems inválidos' }); return; }
    console.error('[Table items POST]', err);
    res.status(500).json({ error: 'Error al agregar productos' });
  }
});

// PATCH /api/tables/sessions/:sessionId/items/:itemId — Editar cantidad / notas / anular ítem
router.patch('/sessions/:sessionId/items/:itemId', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role, isSuperAdmin } = req.user!;
    const data = z.object({
      quantity: z.number().int().min(1).max(99).optional(),
      notes: z.string().max(200).nullable().optional(),
      voidItem: z.boolean().optional(),
    }).parse(req.body);

    const item = await prisma.tableOrderItem.findFirst({
      where: { id: req.params.itemId, sessionId: req.params.sessionId, session: { tenantId } },
    });
    if (!item) { res.status(404).json({ error: 'Ítem no encontrado' }); return; }

    // Si ya fue enviado a cocina y se intenta anular, verificar permiso RBAC void_item
    if (data.voidItem && item.kdsStatus !== 'DRAFT' && role !== 'ADMIN' && role !== 'FRANCHISE_ADMIN' && !isSuperAdmin) {
      const u = await prisma.user.findUnique({ where: { id: userId }, select: { permissions: true } });
      if (!u?.permissions.includes('void_item')) {
        res.status(403).json({ error: 'Sin permiso para anular ítems ya enviados a cocina' });
        return;
      }
    }

    if (data.voidItem) {
      await prisma.$transaction(async (tx) => {
        await tx.tableOrderItem.update({
          where: { id: item.id },
          data: { kdsStatus: 'VOIDED', stockDeducted: false },
        });
        if (item.stockDeducted && item.productId) {
          await restoreProductStockTx(tx, tenantId, [{ productId: item.productId, quantity: item.quantity }]);
        }
      });
      if (item.stockDeducted) {
        realtimeBus.publish(tenantId, 'menu:updated', { entityId: req.params.sessionId, actorId: userId });
      }
    } else {
      await prisma.tableOrderItem.update({
        where: { id: item.id },
        data: {
          ...(data.quantity !== undefined ? { quantity: data.quantity } : {}),
          ...(data.notes !== undefined ? { notes: data.notes } : {}),
        },
      });
    }

    realtimeBus.publish(tenantId, 'session:updated', { entityId: req.params.sessionId, actorId: userId });
    res.json({ ok: true });
  } catch (err) {
    console.error('[Table item PATCH]', err);
    res.status(500).json({ error: 'Error al modificar ítem' });
  }
});

// POST /api/tables/sessions/:sessionId/send-kds — Enviar SOLO ítems nuevos (DRAFT) al Monitor KDS
router.post('/sessions/:sessionId/send-kds', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const session = await prisma.tableSession.findFirst({
      where: { id: req.params.sessionId, tenantId, status: { in: ['OPEN', 'WAITING_BILL'] } },
      include: {
        table: { select: { id: true, number: true, label: true } },
        waiter: { select: { name: true } },
        items: { where: { kdsStatus: 'DRAFT' } },
      },
    });
    if (!session) { res.status(404).json({ error: 'Sesión no encontrada' }); return; }
    if (session.items.length === 0) {
      res.status(400).json({ error: 'No hay ítems nuevos pendientes de enviar a cocina' });
      return;
    }

    const batchNum = session.items[0].courseBatch;
    const batchTotal = session.items.reduce((s, it) => s + Number(it.unitPrice) * it.quantity, 0);

    const menuOrder = await prisma.$transaction(async (tx) => {
      // Descontar atómicamente stock de ítems que aún no descontaron (evita sobreventa entre mesas)
      const itemsToDeduct = session.items
        .filter((it) => !it.stockDeducted && it.productId)
        .map((it) => ({ productId: it.productId!, quantity: it.quantity }));
      if (itemsToDeduct.length > 0) {
        await deductProductStockTx(tx, tenantId, itemsToDeduct);
      }

      const lastOrder = await tx.menuOrder.findFirst({
        where: { tenantId },
        orderBy: { orderNumber: 'desc' },
        select: { orderNumber: true },
      });
      const orderNumber = (lastOrder?.orderNumber ?? 0) + 1;

      const createdOrder = await tx.menuOrder.create({
        data: {
          tenantId,
          orderNumber,
          tableNumber: session.table.number,
          tableId: session.table.id,
          tableSessionId: session.id,
          customerName: session.waiter?.name ? `Mozo: ${session.waiter.name} · Marcha #${batchNum}` : `Marcha #${batchNum}`,
          orderType: 'TABLE',
          status: 'PENDING',
          total: batchTotal,
          notes: session.notes,
          stockDeducted: true,
          items: session.items.map((it) => ({
            productId: it.productId || it.id,
            name: it.name,
            quantity: it.quantity,
            unitPrice: Number(it.unitPrice),
            subtotal: Number(it.unitPrice) * it.quantity,
            ...(it.notes ? { notes: it.notes } : {}),
          })),
        },
      });

      await tx.tableOrderItem.updateMany({
        where: { id: { in: session.items.map((i) => i.id) } },
        data: { kdsStatus: 'SENT', menuOrderId: createdOrder.id, stockDeducted: true, sentAt: new Date() },
      });

      return createdOrder;
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: menuOrder.id, actorId: userId });
    realtimeBus.publish(tenantId, 'session:updated', { entityId: session.id, actorId: userId });
    realtimeBus.publish(tenantId, 'menu:updated', { entityId: menuOrder.id, actorId: userId });
    res.status(201).json({ menuOrder, sentItems: session.items.length, batchNumber: batchNum });
  } catch (err) {
    if (err instanceof StockValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    console.error('[Table send-kds POST]', err);
    res.status(500).json({ error: 'Error al enviar marcha al KDS' });
  }
});

// POST /api/tables/sessions/:sessionId/request-bill — Marcar mesa "Esperando cuenta"
router.post('/sessions/:sessionId/request-bill', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const session = await prisma.tableSession.findFirst({
      where: { id: req.params.sessionId, tenantId, status: { in: ['OPEN', 'WAITING_BILL'] } },
    });
    if (!session) { res.status(404).json({ error: 'Sesión no encontrada' }); return; }

    const nextStatus = session.status === 'WAITING_BILL' ? 'OPEN' : 'WAITING_BILL';
    const nextTableStatus = nextStatus === 'WAITING_BILL' ? 'WAITING_BILL' : 'OCCUPIED';

    await prisma.$transaction([
      prisma.tableSession.update({ where: { id: session.id }, data: { status: nextStatus, version: { increment: 1 } } }),
      prisma.restaurantTable.update({ where: { id: session.tableId }, data: { status: nextTableStatus, version: { increment: 1 } } }),
    ]);

    realtimeBus.publish(tenantId, 'table:updated', { entityId: session.tableId, actorId: userId });
    res.json({ status: nextStatus });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cambiar estado de cuenta' });
  }
});

// POST /api/tables/sessions/:sessionId/transfer — Transferir a otro mozo y/o mover a otra mesa libre
router.post('/sessions/:sessionId/transfer', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { waiterId, targetTableId } = z.object({
      waiterId: z.string().optional(),
      targetTableId: z.string().optional(),
    }).parse(req.body);

    const session = await prisma.tableSession.findFirst({
      where: { id: req.params.sessionId, tenantId, status: { in: ['OPEN', 'WAITING_BILL'] } },
    });
    if (!session) { res.status(404).json({ error: 'Sesión no encontrada' }); return; }

    await prisma.$transaction(async (tx) => {
      const updateData: Record<string, unknown> = { version: { increment: 1 } };
      if (waiterId) updateData.waiterId = waiterId;

      if (targetTableId && targetTableId !== session.tableId) {
        const target = await tx.restaurantTable.findFirst({
          where: { id: targetTableId, tenantId, isActive: true, status: 'FREE' },
        });
        if (!target) throw Object.assign(new Error('La mesa destino no está libre'), { status: 409 });

        await tx.restaurantTable.update({
          where: { id: session.tableId },
          data: { status: 'FREE', version: { increment: 1 } },
        });
        await tx.restaurantTable.update({
          where: { id: target.id },
          data: { status: session.status === 'WAITING_BILL' ? 'WAITING_BILL' : 'OCCUPIED', version: { increment: 1 } },
        });
        updateData.tableId = target.id;
      }

      await tx.tableSession.update({ where: { id: session.id }, data: updateData });
    });

    realtimeBus.publish(tenantId, 'table:updated', { entityId: session.id, actorId: userId });
    res.json({ ok: true });
  } catch (err: any) {
    if (err?.status) { res.status(err.status).json({ error: err.message }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error al transferir mesa' });
  }
});

// POST /api/tables/sessions/:sessionId/merge — Unir o separar mesas secundarias
router.post('/sessions/:sessionId/merge', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { secondaryTableId, action } = z.object({
      secondaryTableId: z.string().min(1),
      action: z.enum(['MERGE', 'UNMERGE']).default('MERGE'),
    }).parse(req.body);

    const session = await prisma.tableSession.findFirst({
      where: { id: req.params.sessionId, tenantId, status: { in: ['OPEN', 'WAITING_BILL'] } },
    });
    if (!session) { res.status(404).json({ error: 'Sesión no encontrada' }); return; }
    if (secondaryTableId === session.tableId) {
      res.status(400).json({ error: 'No podés unir una mesa consigo misma' });
      return;
    }

    await prisma.$transaction(async (tx) => {
      if (action === 'MERGE') {
        const secTable = await tx.restaurantTable.findFirst({
          where: { id: secondaryTableId, tenantId, isActive: true },
        });
        if (!secTable) throw Object.assign(new Error('Mesa secundaria no encontrada'), { status: 404 });

        // Si la mesa secundaria tenía una sesión abierta, movemos sus ítems a la principal y cerramos la secundaria
        const secSession = await tx.tableSession.findFirst({
          where: { tableId: secTable.id, status: { in: ['OPEN', 'WAITING_BILL'] } },
        });
        if (secSession) {
          await tx.tableOrderItem.updateMany({
            where: { sessionId: secSession.id },
            data: { sessionId: session.id },
          });
          await tx.tableSession.update({
            where: { id: secSession.id },
            data: { status: 'CLOSED', closedAt: new Date(), notes: `Unida a sesión ${session.id}` },
          });
        }

        const merged = Array.from(new Set([...session.mergedTableIds, secTable.id]));
        await tx.tableSession.update({
          where: { id: session.id },
          data: { mergedTableIds: merged, version: { increment: 1 } },
        });
        await tx.restaurantTable.update({
          where: { id: secTable.id },
          data: { status: 'OCCUPIED', version: { increment: 1 } },
        });
      } else {
        const merged = session.mergedTableIds.filter((id) => id !== secondaryTableId);
        await tx.tableSession.update({
          where: { id: session.id },
          data: { mergedTableIds: merged, version: { increment: 1 } },
        });
        await tx.restaurantTable.update({
          where: { id: secondaryTableId },
          data: { status: 'FREE', version: { increment: 1 } },
        });
      }
    });

    realtimeBus.publish(tenantId, 'table:updated', { entityId: session.id, actorId: userId });
    res.json({ ok: true });
  } catch (err: any) {
    if (err?.status) { res.status(err.status).json({ error: err.message }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error al unir/separar mesas' });
  }
});

// POST /api/tables/sessions/:sessionId/checkout — Cobrar mesa (total, mixto, cuotas, dividido o por ítems) conectado a POS + Caja
router.post('/sessions/:sessionId/checkout', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const tablePaymentLineSchema = z.object({
      method: z.enum(['CASH', 'DEBIT', 'CREDIT', 'CARD', 'TRANSFER', 'QR', 'CREDIT_ACCOUNT', 'VOUCHER']),
      amount: z.number().positive(),
      installments: z.number().int().min(1).max(24).optional().default(1),
      surchargePct: z.number().min(-100).max(500).optional().default(0),
      surchargeAmount: z.number().optional().default(0),
      walletProvider: z.string().max(40).optional().nullable(),
      reference: z.string().max(120).optional().nullable(),
      cardLast4: z.string().max(4).optional().nullable(),
    });
    const body = z.object({
      paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']).default('CASH'),
      cashRegisterId: z.string().optional().nullable(),
      clientId: z.string().optional().nullable(),
      discount: z.number().min(0).default(0),
      tipAmount: z.number().min(0).default(0),
      payments: z.array(tablePaymentLineSchema).max(12).optional(),
      itemIds: z.array(z.string()).optional(),
      customAmount: z.number().positive().optional(),
      closeSession: z.boolean().default(true),
      notes: z.string().max(300).optional(),
    }).parse(req.body);

    const session = await prisma.tableSession.findFirst({
      where: { id: req.params.sessionId, tenantId, status: { in: ['OPEN', 'WAITING_BILL'] } },
      include: {
        table: { select: { id: true, number: true } },
        items: { where: { kdsStatus: { not: 'VOIDED' }, isPaid: false } },
        sales: { select: { total: true } },
      },
    });
    if (!session) { res.status(404).json({ error: 'Sesión de mesa no encontrada o ya cerrada' }); return; }

    const targetItems = body.itemIds && body.itemIds.length > 0
      ? session.items.filter((i) => body.itemIds!.includes(i.id))
      : session.items;

    const totalUnpaid = session.items.reduce((s, i) => s + Number(i.unitPrice) * i.quantity, 0);
    const itemsTotal = targetItems.reduce((s, i) => s + Number(i.unitPrice) * i.quantity, 0);
    const baseAmountToCharge = Math.max(0, (body.customAmount ?? itemsTotal) - body.discount);

    const hasPayments = Boolean(body.payments && body.payments.length > 0);
    const surchargeTotal = hasPayments
      ? body.payments!.reduce((acc, p) => acc + Number(p.surchargeAmount ?? 0), 0)
      : 0;
    const amountToCharge = Math.max(0, Math.round((baseAmountToCharge + surchargeTotal) * 100) / 100);

    if (hasPayments) {
      const paidSum = Math.round(body.payments!.reduce((acc, p) => acc + Number(p.amount), 0) * 100) / 100;
      if (Math.abs(paidSum - amountToCharge) > 2) {
        res.status(400).json({
          error: `La suma de los pagos ($${paidSum.toFixed(2)}) no coincide con el total a cobrar ($${amountToCharge.toFixed(2)})`,
        });
        return;
      }
    }

    const primaryPaymentMethod: 'CASH' | 'CARD' | 'TRANSFER' = (() => {
      if (!hasPayments) return body.paymentMethod;
      const first = body.payments![0].method;
      if (first === 'CASH') return 'CASH';
      if (first === 'TRANSFER' || first === 'QR') return 'TRANSFER';
      return 'CARD';
    })();

    // Resolver caja activa
    let resolvedCashRegisterId: string | null = null;
    if (body.cashRegisterId) {
      const reg = await prisma.cashRegister.findFirst({ where: { id: body.cashRegisterId, tenantId, status: 'OPEN' }, select: { id: true } });
      if (reg) resolvedCashRegisterId = reg.id;
    } else {
      const firstOpen = await prisma.cashRegister.findFirst({ where: { tenantId, status: 'OPEN' }, select: { id: true }, orderBy: { openedAt: 'asc' } });
      if (firstOpen) resolvedCashRegisterId = firstOpen.id;
    }

    const result = await prisma.$transaction(async (tx) => {
      // Construir SaleItems solo para ítems con productId real en DB
      const saleItemsData = targetItems
        .filter((it) => Boolean(it.productId))
        .map((it) => ({
          productId: it.productId!,
          quantity: it.quantity,
          unitPrice: Number(it.unitPrice),
          subtotal: Number(it.unitPrice) * it.quantity,
        }));

      const sale = await tx.sale.create({
        data: {
          tenantId,
          userId,
          clientId: body.clientId || null,
          paymentMethod: primaryPaymentMethod,
          isMixedPayment: hasPayments && body.payments!.length > 1,
          tipAmount: body.tipAmount ?? 0,
          discount: body.discount,
          total: amountToCharge,
          cashRegisterId: resolvedCashRegisterId,
          tableSessionId: session.id,
          notes: body.notes || `Mesa ${session.table.number}${body.itemIds?.length ? ' (Cuenta dividida)' : ''}`,
          ...(saleItemsData.length > 0 ? { items: { create: saleItemsData } } : {}),
        },
      });

      // Registrar desglose de pagos mixtos / divididos / cuotas / cuenta corriente
      if (hasPayments) {
        for (const pay of body.payments!) {
          if (pay.method === 'CREDIT_ACCOUNT') {
            if (!body.clientId) {
              throw Object.assign(new Error('Seleccioná un cliente para cobrar con Cuenta Corriente'), { status: 400 });
            }
            const creditAcc = await tx.creditAccount.findFirst({
              where: { tenantId, clientId: body.clientId },
            });
            if (!creditAcc) {
              throw Object.assign(new Error('El cliente seleccionado no tiene Cuenta Corriente habilitada'), { status: 400 });
            }
            const nextBal = Math.round((Number(creditAcc.balance) + Number(pay.amount)) * 100) / 100;
            if (Number(creditAcc.limit) > 0 && nextBal > Number(creditAcc.limit)) {
              throw Object.assign(
                new Error(`El saldo ($${nextBal.toFixed(2)}) supera el límite de Cuenta Corriente ($${Number(creditAcc.limit).toFixed(2)})`),
                { status: 400 },
              );
            }
            await tx.creditAccount.update({
              where: { id: creditAcc.id },
              data: { balance: nextBal },
            });
            await tx.creditMovement.create({
              data: {
                creditAccountId: creditAcc.id,
                type: 'CHARGE',
                amount: pay.amount,
                saleId: sale.id,
                description: `Mesa ${session.table.number} · Venta #${sale.id.slice(-6).toUpperCase()}`,
              } as any,
            });
          }

          await tx.salePayment.create({
            data: {
              tenantId,
              saleId: sale.id,
              method: pay.method,
              amount: pay.amount,
              installments: pay.installments ?? 1,
              surchargePct: pay.surchargePct ?? 0,
              surchargeAmount: pay.surchargeAmount ?? 0,
              walletProvider: pay.walletProvider || null,
              reference: pay.reference || null,
            },
          });
        }
      }

      // Descontar stock solo para ítems que aún NO descontaron al enviarse a cocina (ej. cargados sin marcha previa)
      const undeductedItems = targetItems
        .filter((it) => !it.stockDeducted && it.productId)
        .map((it) => ({ productId: it.productId!, quantity: it.quantity }));
      if (undeductedItems.length > 0) {
        await deductProductStockTx(tx, tenantId, undeductedItems, { allowNegativeForOffline: true });
      }

      // Marcar ítems cobrados si fue pago por ítems o cierre total
      if (body.itemIds && body.itemIds.length > 0) {
        await tx.tableOrderItem.updateMany({
          where: { id: { in: targetItems.map((i) => i.id) } },
          data: { isPaid: true },
        });
      } else if (body.closeSession || amountToCharge + body.discount >= totalUnpaid - 0.01) {
        await tx.tableOrderItem.updateMany({
          where: { sessionId: session.id, kdsStatus: { not: 'VOIDED' } },
          data: { isPaid: true },
        });
      }

      // Verificar si quedan ítems impagos o saldo pendiente
      const remainingUnpaidCount = await tx.tableOrderItem.count({
        where: { sessionId: session.id, kdsStatus: { not: 'VOIDED' }, isPaid: false },
      });
      const shouldClose = body.closeSession && (remainingUnpaidCount === 0 || !body.itemIds?.length);

      if (shouldClose) {
        await tx.tableSession.update({
          where: { id: session.id },
          data: { status: 'CLOSED', closedAt: new Date(), version: { increment: 1 } },
        });
        const tablesToFree = [session.tableId, ...session.mergedTableIds];
        await tx.restaurantTable.updateMany({
          where: { id: { in: tablesToFree }, tenantId },
          data: { status: 'FREE', version: { increment: 1 } },
        });
        await tx.menuOrder.updateMany({
          where: { tableSessionId: session.id, status: { in: ['PENDING', 'PREPARING', 'READY'] } },
          data: { status: 'DELIVERED', saleId: sale.id },
        });
      }

      return { sale, closed: shouldClose };
    });

    realtimeBus.publish(tenantId, 'table:updated', { entityId: session.tableId, actorId: userId });
    realtimeBus.publish(tenantId, 'sale:created', { entityId: result.sale.id, actorId: userId });
    if (resolvedCashRegisterId) {
      realtimeBus.publish(tenantId, 'cash:updated', { entityId: resolvedCashRegisterId, actorId: userId });
    }

    res.status(201).json(result);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de cobro inválidos' }); return; }
    console.error('[Table checkout POST]', err);
    res.status(500).json({ error: 'Error al cobrar mesa' });
  }
});

export default router;
