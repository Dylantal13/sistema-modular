import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { realtimeBus } from '../lib/realtime';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { normalizePhone, generateNextCustomerCodeTx, getTenantLoyaltyConfig } from '../services/loyalty.service';
import { deductProductStockTx } from '../lib/menu-stock';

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
  defaultPriceListId: z.string().optional().nullable(),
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

// POST /api/clients/bulk-assign-price-list — Asignar una lista de precios a todos los clientes activos sin lista asignada
router.post('/bulk-assign-price-list', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { priceListId } = z.object({ priceListId: z.string().min(1) }).parse(req.body);

    const list = await prisma.priceList.findFirst({
      where: { id: priceListId, tenantId },
      select: { id: true, name: true },
    });
    if (!list) {
      res.status(404).json({ error: 'Lista de precios no encontrada.' });
      return;
    }

    const result = await prisma.client.updateMany({
      where: { tenantId, isActive: true, deletedAt: null, defaultPriceListId: null },
      data: { defaultPriceListId: list.id },
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPDATE',
        entity: 'Client',
        entityId: tenantId,
        newValues: { bulkAssignPriceListId: list.id, priceListName: list.name, updated: result.count } as object,
      } as any,
    });

    res.json({ updated: result.count, priceListName: list.name });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Lista de precios inválida' }); return; }
    console.error('[POST /api/clients/bulk-assign-price-list]', err);
    res.status(500).json({ error: 'No se pudo asignar la lista de precios' });
  }
});

// GET /api/clients — listar clientes con búsqueda y paginación
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit as string) || 20));
    const search = (req.query.search as string) || '';
    const active = req.query.active as string;
    const routeId = typeof req.query.routeId === 'string' ? req.query.routeId.trim() : '';

    const where: any = { tenantId, isActive: true, deletedAt: null };
    if (active === 'inactive') { where.isActive = false; delete where.deletedAt; }
    const andFilters: any[] = [];
    if (routeId === 'UNASSIGNED') {
      const assignedStops = await prisma.deliveryRouteStop.findMany({
        where: { tenantId, clientId: { not: null }, route: { deletedAt: null } },
        select: { clientId: true },
        distinct: ['clientId'],
      });
      const assignedIds = assignedStops.map((s) => s.clientId).filter((id): id is string => Boolean(id));
      if (assignedIds.length > 0) {
        andFilters.push({ id: { notIn: assignedIds } });
      }
      andFilters.push({
        OR: [
          { tags: null },
          { NOT: { tags: { contains: 'Ruta:', mode: 'insensitive' } } },
        ],
      });
    } else if (routeId) {
      const [targetRoute, routeStopsForFilter] = await Promise.all([
        prisma.deliveryRoute.findFirst({
          where: { id: routeId, tenantId, deletedAt: null },
          select: { id: true, name: true },
        }),
        prisma.deliveryRouteStop.findMany({
          where: { tenantId, routeId, clientId: { not: null }, route: { deletedAt: null } },
          select: { clientId: true },
          distinct: ['clientId'],
        }),
      ]);
      const stopClientIds = routeStopsForFilter.map((s) => s.clientId).filter((id): id is string => Boolean(id));
      const routeOr: any[] = [];
      if (stopClientIds.length > 0) {
        routeOr.push({ id: { in: stopClientIds } });
      }
      if (targetRoute) {
        routeOr.push({ tags: { contains: `Ruta: ${targetRoute.name}`, mode: 'insensitive' } });
      }
      if (routeOr.length > 0) {
        andFilters.push({ OR: routeOr });
      } else {
        andFilters.push({ id: '__no_match__' });
      }
    }
    if (search) {
      const digits = search.replace(/\D/g, '');
      andFilters.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { document: { contains: search, mode: 'insensitive' } },
          { customerCode: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search, mode: 'insensitive' } },
          ...(digits.length >= 3 ? [{ phoneNormalized: { contains: digits } }] : []),
        ],
      });
    }
    if (andFilters.length > 0) where.AND = andFilters;

    const [clients, total, unassignedPriceListCount, loyaltyCfg] = await Promise.all([
      prisma.client.findMany({
        where, skip: (page - 1) * limit, take: limit,
        orderBy: { name: 'asc' },
        include: { creditAccount: { select: { id: true, limit: true, balance: true, isActive: true } } },
      }),
      prisma.client.count({ where }),
      prisma.client.count({
        where: { tenantId, isActive: true, deletedAt: null, defaultPriceListId: null },
      }),
      getTenantLoyaltyConfig(tenantId),
    ]);

    const clientIds = clients.map((c) => c.id);
    const [routeStops, activeRoutes] = await Promise.all([
      clientIds.length > 0
        ? prisma.deliveryRouteStop.findMany({
            where: {
              tenantId,
              clientId: { in: clientIds },
              route: { deletedAt: null },
            },
            select: {
              clientId: true,
              route: { select: { id: true, name: true } },
            },
          })
        : Promise.resolve([]),
      prisma.deliveryRoute.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, name: true },
      }),
    ]);

    const routesByClient = new Map<string, Array<{ id: string; name: string }>>();
    for (const rs of routeStops) {
      if (!rs.clientId || !rs.route) continue;
      const list = routesByClient.get(rs.clientId) ?? [];
      if (!list.some((r) => r.id === rs.route.id)) {
        list.push({ id: rs.route.id, name: rs.route.name });
      }
      routesByClient.set(rs.clientId, list);
    }

    const enrichedClients = clients.map((c) => {
      const list = [...(routesByClient.get(c.id) ?? [])];
      if (c.tags) {
        const lowerTags = c.tags.toLowerCase();
        for (const r of activeRoutes) {
          if (lowerTags.includes(`ruta: ${r.name.toLowerCase()}`) && !list.some((x) => x.id === r.id)) {
            list.push({ id: r.id, name: r.name });
          }
        }
      }
      return { ...c, routes: list };
    });

    const minRewardCost = loyaltyCfg.rewards.length > 0
      ? Math.min(...loyaltyCfg.rewards.map((r) => r.pointsCost))
      : null;

    res.json({
      clients: enrichedClients,
      total,
      unassignedPriceListCount,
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

// POST /api/clients/:id/direct-order — Crear Pedido a Depósito o Venta Directa desde la ficha del Cliente (sin entrar al POS)
router.post('/:id/direct-order', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const client = await prisma.client.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
    });
    if (!client) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }

    const parsed = z.object({
      mode: z.enum(['ORDER', 'SALE']).default('ORDER'),
      orderType: z.enum(['DELIVERY', 'TAKEAWAY']).optional(),
      paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT_ACCOUNT']).default('CASH'),
      paidAmount: z.number().min(0).optional(),
      routeId: z.string().cuid().optional().nullable(),
      notes: z.string().trim().max(400).optional().nullable(),
      items: z.array(z.object({
        productId: z.string().cuid(),
        quantity: z.number().positive(),
        unitPrice: z.number().nonnegative(),
        orderUnit: z.enum(['pz', 'kg']).optional(),
      })).min(1),
    }).parse(req.body);

    const uniqueProductIds = Array.from(new Set(parsed.items.map((i) => i.productId)));
    const [dbProducts, actor, existingClientStop, requestedRoute, tenantRow] = await Promise.all([
      prisma.product.findMany({
        where: { id: { in: uniqueProductIds }, tenantId, deletedAt: null },
        select: {
          id: true, name: true, unit: true, sellByWeight: true,
          sellByPieceVariableWeight: true, estimatedPieceWeight: true, storageLocation: true,
        },
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
      prisma.deliveryRouteStop.findFirst({
        where: { tenantId, clientId: client.id, route: { deletedAt: null } },
        select: { route: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      parsed.routeId
        ? prisma.deliveryRoute.findFirst({ where: { id: parsed.routeId, tenantId, deletedAt: null }, select: { id: true, name: true } })
        : Promise.resolve(null),
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { deliveryModes: true, deliveryConfig: true } }),
    ]);
    if (dbProducts.length !== uniqueProductIds.length) {
      res.status(400).json({ error: 'Uno o más productos no existen o fueron eliminados' });
      return;
    }
    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));
    for (const it of parsed.items) {
      const prod = prodMap.get(it.productId)!;
      if (!prod.sellByWeight && !prod.sellByPieceVariableWeight && !Number.isInteger(it.quantity)) {
        res.status(400).json({ error: `La cantidad de "${prod.name}" debe ser un número entero` });
        return;
      }
    }
    // Si el cliente ya tiene una ruta asignada, siempre respetarla para evitar duplicados o conflictos en BD
    const route = existingClientStop?.route ?? requestedRoute ?? null;
    const delCfg = (tenantRow?.deliveryConfig as { deliveryEnabled?: boolean } | null) ?? null;
    const deliveryEnabled =
      typeof delCfg?.deliveryEnabled === 'boolean'
        ? delCfg.deliveryEnabled
        : (Array.isArray(tenantRow?.deliveryModes) && tenantRow!.deliveryModes.includes('DELIVERY'));
    const resolvedOrderType: 'DELIVERY' | 'TAKEAWAY' =
      parsed.orderType === 'TAKEAWAY'
        ? 'TAKEAWAY'
        : parsed.orderType === 'DELIVERY'
          ? (deliveryEnabled || Boolean(route) ? 'DELIVERY' : 'TAKEAWAY')
          : (deliveryEnabled || Boolean(route) ? 'DELIVERY' : 'TAKEAWAY');

    let hasWeighable = false;
    const orderItemsJson = parsed.items.map((it) => {
      const prod = prodMap.get(it.productId);
      const isWeighable = Boolean(prod?.sellByWeight || prod?.sellByPieceVariableWeight);
      if (isWeighable) hasWeighable = true;
      const orderedByKg = Boolean(prod?.sellByPieceVariableWeight && it.orderUnit === 'kg');
      const estKg = orderedByKg
        ? it.quantity
        : prod?.sellByPieceVariableWeight && prod.estimatedPieceWeight
          ? Math.round(it.quantity * Number(prod.estimatedPieceWeight) * 1000) / 1000
          : prod?.sellByWeight
            ? it.quantity
            : null;
      const effectiveQty = prod?.sellByPieceVariableWeight && estKg ? estKg : it.quantity;
      const estPerPiece = prod?.estimatedPieceWeight ? Number(prod.estimatedPieceWeight) : 0;
      // Stock siempre en la unidad de inventario: para piezas pesables se descuenta en PIEZAS
      // (piezas exactas si se pidió en pz, o kg / pesoAproxPorPieza si se pidió en kg).
      const stockDeductionQty = prod?.sellByPieceVariableWeight
        ? (orderedByKg
            ? (estPerPiece > 0 ? Math.round((it.quantity / estPerPiece) * 1000) / 1000 : it.quantity)
            : it.quantity)
        : it.quantity;
      return {
        productId: it.productId,
        name: prod?.name ?? 'Producto',
        quantity: it.quantity,
        unit: orderedByKg ? 'kg' : (prod?.unit ?? 'u'),
        unitPrice: it.unitPrice,
        subtotal: Math.round(effectiveQty * it.unitPrice * 100) / 100,
        sellByWeight: Boolean(prod?.sellByWeight || orderedByKg),
        sellByPieceVariableWeight: Boolean(prod?.sellByPieceVariableWeight && !orderedByKg),
        pieceCount: prod?.sellByPieceVariableWeight && !orderedByKg ? Math.round(it.quantity) : null,
        estimatedWeight: estKg,
        actualWeight: null as number | null,
        stockDeductionQty,
        storageLocation: prod?.storageLocation ?? null,
      };
    });
    const total = Math.round(orderItemsJson.reduce((acc, it) => acc + it.subtotal, 0) * 100) / 100;
    if (!(total > 0)) {
      res.status(400).json({
        error: 'No se puede cargar un pedido con monto $0. Asigná un precio mayor a $0 a los productos antes de crear el pedido.',
      });
      return;
    }

    if (parsed.mode === 'ORDER') {
      const createdOrder = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order_num:${tenantId}`}))`;
        const lastOrder = await tx.menuOrder.findFirst({
          where: { tenantId },
          orderBy: { orderNumber: 'desc' },
          select: { orderNumber: true },
        });
        const nextNum = (lastOrder?.orderNumber ?? 0) + 1;

        // Descontar stock atómicamente respetando política de stock negativo por proveedor
        await deductProductStockTx(
          tx,
          tenantId,
          orderItemsJson.map((it) => ({ productId: it.productId, quantity: it.stockDeductionQty })),
        );

        const order = await tx.menuOrder.create({
          data: {
            tenantId,
            orderNumber: nextNum,
            orderType: resolvedOrderType,
            customerName: client.name,
            customerPhone: client.phone || null,
            deliveryAddress: resolvedOrderType === 'DELIVERY' ? (client.address || null) : null,
            clientId: client.id,
            routeId: route?.id ?? null,
            routeName: route?.name ?? null,
            weighingStatus: hasWeighable ? 'PENDING' : 'NONE',
            auditHistory: [{
              at: new Date().toISOString(),
              action: 'CREATED',
              actor: actor?.name ?? 'Operador',
              detail: `Pedido creado desde ficha de cliente${route ? ` (Ruta: ${route.name})` : ''}`,
            }],
            status: 'PENDING',
            items: orderItemsJson,
            total,
            stockDeducted: true,
            notes: parsed.notes || null,
          },
        });

        // Si el pedido pertenece a una ruta, crear la parada vinculada para que aparezca inmediatamente en Rutas
        if (route) {
          const maxSort = await tx.deliveryRouteStop.aggregate({
            where: { tenantId, routeId: route.id },
            _max: { sortOrder: true },
          });
          await tx.deliveryRouteStop.create({
            data: {
              tenantId,
              routeId: route.id,
              sortOrder: (maxSort._max.sortOrder ?? -1) + 1,
              stopType: 'DELIVERY',
              clientId: client.id,
              orderId: order.id,
              label: client.name,
              address: client.address || 'Sin dirección',
              phone: client.phone || null,
              amountToCollect: total,
              notes: parsed.notes || null,
              status: 'PENDING',
            },
          });
        }

        return order;
      });
      realtimeBus.publish(tenantId, 'kds:updated', { entityId: createdOrder.id });
      res.status(201).json({ mode: 'ORDER', order: { ...createdOrder, total: Number(createdOrder.total) } });
      return;
    }

    // mode === 'SALE' — Venta directa sin pasar por POS (con soporte de Cuenta Corriente / pago parcial)
    const saleResult = await prisma.$transaction(async (tx) => {
      const pmForSale = parsed.paymentMethod === 'CREDIT_ACCOUNT' ? 'CASH' : parsed.paymentMethod;
      const sale = await tx.sale.create({
        data: {
          tenantId,
          userId,
          clientId: client.id,
          recipientName: client.name,
          recipientDoc: client.document || null,
          paymentMethod: pmForSale,
          total,
          notes: parsed.notes ? `Venta directa cliente · ${parsed.notes}` : 'Venta directa desde Clientes',
          items: {
            create: orderItemsJson.map((it) => ({
              productId: it.productId,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              subtotal: it.subtotal,
            })),
          },
        },
        include: { items: true },
      });

      // Descontar stock respetando política por proveedor
      await deductProductStockTx(
        tx,
        tenantId,
        orderItemsJson.map((it) => ({ productId: it.productId, quantity: it.stockDeductionQty })),
      );

      // Si es Cuenta Corriente o pago parcial, imputar saldo pendiente a la Cuenta Corriente del cliente
      const paidNow = parsed.paymentMethod === 'CREDIT_ACCOUNT'
        ? Math.min(total, Math.max(0, parsed.paidAmount ?? 0))
        : total;
      const pendingCredit = Math.round((total - paidNow) * 100) / 100;

      if (pendingCredit > 0) {
        let ca = await tx.creditAccount.findFirst({ where: { tenantId, clientId: client.id } });
        if (!ca) {
          ca = await tx.creditAccount.create({
            data: { tenantId, clientId: client.id, limit: 0, balance: 0 } as any,
          });
        }
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`credit_acc:${ca.id}`}))`;
        await tx.creditAccount.update({ where: { id: ca.id }, data: { balance: { increment: pendingCredit } } as any });
        await tx.creditMovement.create({
          data: {
            creditAccountId: ca.id,
            type: 'CHARGE',
            amount: pendingCredit,
            description: `Venta directa #${sale.id.slice(-6).toUpperCase()}${paidNow > 0 ? ` (entregó $${Math.round(paidNow).toLocaleString('es-AR')})` : ''}`,
            saleId: sale.id,
          } as any,
        });
      }

      return { sale, pendingCredit, paidNow };
    });

    res.status(201).json({
      mode: 'SALE',
      sale: { ...saleResult.sale, total: Number(saleResult.sale.total) },
      pendingCredit: saleResult.pendingCredit,
      paidNow: saleResult.paidNow,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    if (err instanceof Error && err.name === 'StockValidationError') { res.status(422).json({ error: err.message }); return; }
    console.error('[POST /api/clients/:id/direct-order]', err);
    res.status(500).json({ error: 'No se pudo registrar la operación' });
  }
});

// POST /api/clients
router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = clientSchema.parse(req.body);
    if (data.defaultPriceListId) {
      const pl = await prisma.priceList.findFirst({ where: { id: data.defaultPriceListId, tenantId }, select: { id: true } });
      if (!pl) { res.status(400).json({ error: 'La lista de precios seleccionada no pertenece a este comercio' }); return; }
    }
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
          defaultPriceListId: data.defaultPriceListId || null,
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
    if (data.defaultPriceListId) {
      const pl = await prisma.priceList.findFirst({ where: { id: data.defaultPriceListId, tenantId }, select: { id: true } });
      if (!pl) { res.status(400).json({ error: 'La lista de precios seleccionada no pertenece a este comercio' }); return; }
    }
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

    const [creditAcc, openOrdersCount] = await Promise.all([
      prisma.creditAccount.findFirst({ where: { tenantId, clientId: existing.id }, select: { balance: true } }),
      prisma.menuOrder.count({
        where: {
          tenantId,
          clientId: existing.id,
          OR: [
            { status: { in: ['PENDING', 'PREPARING', 'READY'] } },
            { status: 'DELIVERED', saleId: null },
          ],
        },
      }),
    ]);
    if (creditAcc && Number(creditAcc.balance) > 0.01) {
      res.status(409).json({
        error: `No se puede eliminar al cliente porque tiene un saldo pendiente de $${Number(creditAcc.balance).toLocaleString('es-AR')} en Cuenta Corriente.`,
      });
      return;
    }
    if (openOrdersCount > 0) {
      res.status(409).json({
        error: `No se puede eliminar al cliente porque tiene ${openOrdersCount} pedido(s) activo(s) o pendiente(s) de cobro.`,
      });
      return;
    }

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

    const [creditAcc, openOrdersCount] = await Promise.all([
      prisma.creditAccount.findFirst({ where: { tenantId, clientId: existing.id }, select: { balance: true } }),
      prisma.menuOrder.count({
        where: {
          tenantId,
          clientId: existing.id,
          OR: [
            { status: { in: ['PENDING', 'PREPARING', 'READY'] } },
            { status: 'DELIVERED', saleId: null },
          ],
        },
      }),
    ]);
    if (creditAcc && Number(creditAcc.balance) > 0.01) {
      res.status(409).json({
        error: `No se puede eliminar al cliente porque tiene un saldo pendiente de $${Number(creditAcc.balance).toLocaleString('es-AR')} en Cuenta Corriente.`,
      });
      return;
    }
    if (openOrdersCount > 0) {
      res.status(409).json({
        error: `No se puede eliminar al cliente porque tiene ${openOrdersCount} pedido(s) activo(s) o pendiente(s) de cobro.`,
      });
      return;
    }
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
