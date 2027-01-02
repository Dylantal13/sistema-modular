import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { realtimeBus } from '../lib/realtime';
import { restoreProductStockTx } from '../lib/menu-stock';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasRoutes'));

// ── Haversine + TSP (Nearest Neighbor + 2-opt) ───────────────────────────────
function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

async function geocodeAddressNominatim(address: string): Promise<{ lat: number; lng: number } | null> {
  const clean = address.trim();
  if (clean.length < 4) return null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ar&q=${encodeURIComponent(clean)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'PrismaPOS-Routes/1.0 (https://pos.crmprisma.com.ar)' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const arr = (await res.json()) as Array<{ lat?: string; lon?: string }>;
    if (Array.isArray(arr) && arr[0]?.lat && arr[0]?.lon) {
      const lat = parseFloat(arr[0].lat);
      const lng = parseFloat(arr[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
    }
    return null;
  } catch {
    return null;
  }
}

interface GeoStop {
  id: string;
  lat: number;
  lng: number;
}

function optimizeStopOrder(
  stops: GeoStop[],
  origin?: { lat: number; lng: number } | null,
): { orderedIds: string[]; totalKm: number } {
  if (stops.length <= 1) {
    const d =
      stops.length === 1 && origin
        ? haversineKm(origin.lat, origin.lng, stops[0].lat, stops[0].lng)
        : 0;
    return { orderedIds: stops.map((s) => s.id), totalKm: Math.round(d * 10) / 10 };
  }

  // 1) Nearest Neighbor starting from origin (or first stop)
  const remaining = [...stops];
  const tour: GeoStop[] = [];
  let curLat = origin ? origin.lat : remaining[0].lat;
  let curLng = origin ? origin.lng : remaining[0].lng;

  if (!origin) {
    tour.push(remaining.shift()!);
  }

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineKm(curLat, curLng, remaining[i].lat, remaining[i].lng);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const next = remaining.splice(bestIdx, 1)[0];
    tour.push(next);
    curLat = next.lat;
    curLng = next.lng;
  }

  // 2) 2-opt refinement (open path from origin)
  const pathDist = (arr: GeoStop[]) => {
    let total = 0;
    if (origin && arr.length > 0) {
      total += haversineKm(origin.lat, origin.lng, arr[0].lat, arr[0].lng);
    }
    for (let i = 0; i < arr.length - 1; i++) {
      total += haversineKm(arr[i].lat, arr[i].lng, arr[i + 1].lat, arr[i + 1].lng);
    }
    return total;
  };

  let improved = true;
  let passes = 0;
  while (improved && passes < 40) {
    improved = false;
    passes++;
    const currentBest = pathDist(tour);
    for (let i = 0; i < tour.length - 1; i++) {
      for (let j = i + 1; j < tour.length; j++) {
        const candidate = [
          ...tour.slice(0, i),
          ...tour.slice(i, j + 1).reverse(),
          ...tour.slice(j + 1),
        ];
        if (pathDist(candidate) + 0.01 < currentBest) {
          tour.splice(0, tour.length, ...candidate);
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
  }

  return {
    orderedIds: tour.map((s) => s.id),
    totalKm: Math.round(pathDist(tour) * 10) / 10,
  };
}

// ── Schemas ──────────────────────────────────────────────────────────────────
const stopInputSchema = z.object({
  stopType:        z.enum(['DELIVERY', 'VISIT']).default('DELIVERY'),
  clientId:        z.string().optional().nullable(),
  orderId:         z.string().optional().nullable(),
  priceListId:     z.string().optional().nullable(),
  priceListName:   z.string().trim().max(80).optional().nullable(),
  label:           z.string().trim().min(1).max(160),
  address:         z.string().trim().min(1).max(260),
  phone:           z.string().trim().max(40).optional().nullable(),
  amountToCollect: z.number().min(0).optional().nullable(),
  notes:           z.string().trim().max(400).optional().nullable(),
});

const depositUserItemSchema = z.object({
  id:   z.string().min(1),
  name: z.string().trim().min(1).max(100),
});

const createRouteSchema = z.object({
  name:             z.string().trim().min(1).max(120),
  scheduledDate:    z.string().optional().nullable(),
  isTemplate:       z.boolean().optional().default(false),
  assignedUserId:   z.string().optional().nullable(),
  assignedName:     z.string().trim().max(100).optional().nullable(),
  depositUserIds:   z.array(z.string().min(1)).optional().nullable(),
  depositUserNames: z.array(depositUserItemSchema).optional().nullable(),
  priceListId:      z.string().optional().nullable(),
  priceListName:    z.string().trim().max(80).optional().nullable(),
  originAddress:    z.string().trim().max(260).optional().nullable(),
  notes:            z.string().trim().max(500).optional().nullable(),
  stops:            z.array(stopInputSchema).optional().default([]),
});

const updateRouteSchema = z.object({
  name:             z.string().trim().min(1).max(120).optional(),
  scheduledDate:    z.string().optional().nullable(),
  isTemplate:       z.boolean().optional(),
  status:           z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  assignedUserId:   z.string().optional().nullable(),
  assignedName:     z.string().trim().max(100).optional().nullable(),
  depositUserIds:   z.array(z.string().min(1)).optional().nullable(),
  depositUserNames: z.array(depositUserItemSchema).optional().nullable(),
  priceListId:      z.string().optional().nullable(),
  priceListName:    z.string().trim().max(80).optional().nullable(),
  originAddress:    z.string().trim().max(260).optional().nullable(),
  notes:            z.string().trim().max(500).optional().nullable(),
});

const updateStopSchema = z.object({
  status:          z.enum(['PENDING', 'COMPLETED', 'SKIPPED', 'FAILED']).optional(),
  stopType:        z.enum(['DELIVERY', 'VISIT']).optional(),
  label:           z.string().trim().min(1).max(160).optional(),
  address:         z.string().trim().min(1).max(260).optional(),
  phone:           z.string().trim().max(40).optional().nullable(),
  priceListId:     z.string().optional().nullable(),
  priceListName:   z.string().trim().max(80).optional().nullable(),
  amountToCollect: z.number().min(0).optional().nullable(),
  notes:           z.string().trim().max(400).optional().nullable(),
});

const isAdminRole = (role?: string) => role === 'ADMIN' || role === 'FRANCHISE_ADMIN';

function getRouteUserRoles(
  route: { assignedUserId?: string | null; depositUserIds?: unknown },
  userId: string,
  role?: string,
) {
  const isAdmin = isAdminRole(role);
  const depositIds = Array.isArray(route.depositUserIds)
    ? (route.depositUserIds as unknown[]).map((x) => String(x))
    : [];
  const hasAnyAssignment = Boolean(route.assignedUserId) || depositIds.length > 0;
  const isDriver = route.assignedUserId === userId || (!isAdmin && !hasAnyAssignment);
  const isDeposit = depositIds.includes(userId) || (!isAdmin && !hasAnyAssignment);
  return { isAdmin, isDriver, isDeposit };
}

// GET /api/routes/deposit-batches — Listar hojas de depósito activas, historial y pedidos nuevos sin hoja
router.get('/deposit-batches', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const isAdmin = isAdminRole(role);

    const [routes, batches, unassignedOrders] = await Promise.all([
      prisma.deliveryRoute.findMany({
        where: { tenantId, deletedAt: null },
        select: {
          id: true,
          name: true,
          assignedUserId: true,
          assignedName: true,
          depositUserIds: true,
          depositUserNames: true,
          stops: { select: { orderId: true } },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.depositBatch.findMany({
        where: {
          tenantId,
          status: isAdmin
            ? { in: ['OPEN', 'DISPATCHED', 'CLOSED', 'CANCELLED'] }
            : { in: ['OPEN', 'DISPATCHED'] },
        },
        include: {
          route: {
            select: {
              id: true,
              name: true,
              assignedUserId: true,
              assignedName: true,
              depositUserIds: true,
              depositUserNames: true,
              deletedAt: true,
            },
          },
          orders: {
            select: {
              id: true,
              orderNumber: true,
              customerName: true,
              status: true,
              saleId: true,
              driverCollectionReport: true,
            },
            orderBy: { orderNumber: 'asc' },
          },
        },
        orderBy: [{ batchNumber: 'desc' }],
        take: 100,
      }),
      prisma.menuOrder.findMany({
        where: {
          tenantId,
          depositBatchId: null,
          status: { in: ['PENDING', 'PREPARING', 'READY'] },
        },
        select: {
          id: true,
          orderNumber: true,
          routeId: true,
          customerName: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    // Mapear pedidos sin hoja a su ruta (por order.routeId o por parada vinculada)
    const routeByOrderId = new Map<string, string>();
    for (const r of routes) {
      for (const s of r.stops) {
        if (s.orderId && !routeByOrderId.has(s.orderId)) {
          routeByOrderId.set(s.orderId, r.id);
        }
      }
    }

    const unassignedMap = new Map<string, { routeId: string; routeName: string; pendingCount: number; orderNumbers: number[] }>();
    const routeNameById = new Map(routes.map((r) => [r.id, r.name]));
    for (const o of unassignedOrders) {
      const rId = o.routeId || routeByOrderId.get(o.id);
      if (!rId || !routeNameById.has(rId)) continue;
      const cur = unassignedMap.get(rId) ?? {
        routeId: rId,
        routeName: routeNameById.get(rId)!,
        pendingCount: 0,
        orderNumbers: [],
      };
      cur.pendingCount += 1;
      cur.orderNumbers.push(o.orderNumber);
      unassignedMap.set(rId, cur);
    }

    const formattedBatches = batches
      .filter((b) => {
        if (!b.route || b.route.deletedAt) return false;
        if (b.orders.length === 0) return false;
        if (b.status === 'CLOSED' || b.status === 'CANCELLED') return isAdmin;
        const hasActiveOrders = b.orders.some((o) => o.status !== 'CANCELLED');
        return hasActiveOrders || isAdmin;
      })
      .map((b) => {
        const myRoles = getRouteUserRoles(b.route, userId, role);
        const activeOrders = b.orders.filter((o) => o.status !== 'CANCELLED');
        const cancelledCount = b.orders.length - activeOrders.length;
        const effectiveStatus =
          b.status === 'CANCELLED'
            ? 'CANCELLED'
            : (b.status === 'OPEN' || b.status === 'DISPATCHED') && activeOrders.length === 0
              ? 'CANCELLED'
              : (b.status as 'OPEN' | 'DISPATCHED' | 'CLOSED');
        const reportedCount = activeOrders.filter((o) => Boolean(o.driverCollectionReport)).length;
        const deliveredCount = activeOrders.filter((o) => o.status === 'DELIVERED').length;
        const paidCount = activeOrders.filter((o) => Boolean(o.saleId)).length;
        return {
          id: b.id,
          batchNumber: b.batchNumber,
          routeId: b.routeId,
          routeName: b.route.name,
          assignedUserId: b.route.assignedUserId,
          assignedName: b.route.assignedName,
          depositUserNames: Array.isArray(b.route.depositUserNames) ? b.route.depositUserNames : [],
          status: effectiveStatus as 'OPEN' | 'DISPATCHED' | 'CLOSED' | 'CANCELLED',
          orderCount: effectiveStatus === 'CANCELLED' ? b.orders.length : activeOrders.length,
          cancelledCount,
          orderSummaries: b.orders.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            customerName: o.customerName || 'Cliente',
            status: o.status,
          })),
          reportedCount,
          deliveredCount,
          paidCount,
          createdAt: b.createdAt,
          createdByName: b.createdByName,
          confirmedAt: b.confirmedAt,
          confirmedByName: b.confirmedByName,
          closedAt: b.closedAt,
          closedByName: b.closedByName,
          hasCompletedSheet: Boolean(b.completedSheetUrl),
          completedSheetName: b.completedSheetName,
          completedSheetMime: b.completedSheetMime,
          completedSheetUploadedBy: b.completedSheetUploadedBy,
          completedSheetUploadedAt: b.completedSheetUploadedAt,
          myRoles,
        };
      })
      .filter((b) => {
        if (b.myRoles.isAdmin) return true;
        if (b.status === 'OPEN') return b.myRoles.isDeposit;
        if (b.status === 'DISPATCHED') return b.myRoles.isDriver;
        return false;
      });

    res.json({
      batches: formattedBatches,
      unassignedByRoute: isAdmin ? Array.from(unassignedMap.values()) : [],
    });
  } catch (err) {
    console.error('[GET /api/routes/deposit-batches]', err);
    res.status(500).json({ error: 'Error al cargar hojas de depósito' });
  }
});

// POST /api/routes/deposit-batches/:batchId/close — Admin cierra manualmente una hoja y la pasa al Historial
router.post('/deposit-batches/:batchId/close', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo el administrador puede cerrar hojas de depósito.' });
      return;
    }
    const batch = await prisma.depositBatch.findFirst({
      where: { id: req.params.batchId, tenantId },
    });
    if (!batch) { res.status(404).json({ error: 'Hoja de depósito no encontrada.' }); return; }
    const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const updated = await prisma.depositBatch.update({
      where: { id: batch.id },
      data: {
        status: 'CLOSED',
        closedAt: new Date(),
        closedByName: actor?.name ?? 'Administrador',
      },
    });
    realtimeBus.publish(tenantId, 'kds:updated', { entityId: batch.routeId, actorId: userId });
    res.json({ ok: true, batch: updated });
  } catch (err) {
    console.error('[POST /api/routes/deposit-batches/:batchId/close]', err);
    res.status(500).json({ error: 'No se pudo cerrar la hoja' });
  }
});

// DELETE /api/routes/deposit-batches/:batchId/cancel — Admin cancela la hoja y sus pedidos (soft-cancel: preserva números y deja trazabilidad en Historial, reponiendo stock)
router.delete('/deposit-batches/:batchId/cancel', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo el administrador puede cancelar hojas de ruta.' });
      return;
    }
    const batch = await prisma.depositBatch.findFirst({
      where: { id: req.params.batchId, tenantId },
      include: {
        orders: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            saleId: true,
            stockDeducted: true,
            items: true,
            auditHistory: true,
          },
        },
      },
    });
    if (!batch) { res.status(404).json({ error: 'Hoja de depósito no encontrada.' }); return; }
    if (batch.status === 'CANCELLED') {
      res.status(400).json({ error: 'Esta hoja ya se encuentra cancelada.' });
      return;
    }

    const paidOrders = batch.orders.filter((o) => Boolean(o.saleId) && o.status !== 'CANCELLED');
    if (paidOrders.length > 0) {
      const nums = paidOrders.map((o) => `#${o.orderNumber}`).join(', ');
      res.status(400).json({
        error: `No podés cancelar esta hoja porque tiene pedidos ya cobrados (${nums}).`,
      });
      return;
    }

    const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const actorName = actor?.name ?? 'Administrador';
    const now = new Date();
    const cancelReason = `Hoja #${batch.batchNumber} cancelada`;
    const orderIds = batch.orders.map((o) => o.id);

    await prisma.$transaction(async (tx) => {
      for (const o of batch.orders) {
        if (o.status === 'CANCELLED') continue;
        if (o.stockDeducted && !o.saleId) {
          const rawItems = Array.isArray(o.items)
            ? (o.items as Array<{ productId?: string; quantity?: number; pieceCount?: number | null; stockDeductionQty?: number | null }>)
            : [];
          const toRestore = rawItems
            .filter((it) => typeof it.productId === 'string' && it.productId.length > 0)
            .map((it) => ({
              productId: String(it.productId),
              quantity: Number(it.stockDeductionQty ?? it.pieceCount ?? it.quantity ?? 0),
            }))
            .filter((it) => it.quantity > 0);
          if (toRestore.length > 0) {
            await restoreProductStockTx(tx, tenantId, toRestore);
          }
        }
        const prevHistory = Array.isArray(o.auditHistory)
          ? (o.auditHistory as Array<Record<string, unknown>>)
          : [];
        const nextHistory = [
          ...prevHistory,
          {
            at: now.toISOString(),
            action: 'CANCELLED',
            actor: actorName,
            detail: cancelReason,
          },
        ];
        await tx.menuOrder.update({
          where: { id: o.id },
          data: {
            status: 'CANCELLED',
            cancelledAt: now,
            cancelledByName: actorName,
            cancelReason,
            stockDeducted: false,
            auditHistory: nextHistory as any,
          },
        });
      }

      if (orderIds.length > 0) {
        await tx.deliveryRouteStop.deleteMany({
          where: { tenantId, orderId: { in: orderIds } },
        });
      }

      await tx.depositBatch.update({
        where: { id: batch.id },
        data: {
          status: 'CANCELLED',
          closedAt: now,
          closedByName: actorName,
        },
      });
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: batch.routeId, actorId: userId });
    realtimeBus.publish(tenantId, 'menu:updated', { entityId: batch.routeId, actorId: userId });
    res.json({ ok: true, cancelledOrders: orderIds.length });
  } catch (err) {
    console.error('[DELETE /api/routes/deposit-batches/:batchId/cancel]', err);
    res.status(500).json({ error: 'No se pudo cancelar la hoja de ruta' });
  }
});

// GET /api/routes/deposit-batches/:batchId/completed-sheet — Descargar/ver la hoja de ruta completada adjunta
router.get('/deposit-batches/:batchId/completed-sheet', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const batch = await prisma.depositBatch.findFirst({
      where: { id: req.params.batchId, tenantId },
      include: { route: { select: { assignedUserId: true, depositUserIds: true } } },
    });
    if (!batch) { res.status(404).json({ error: 'Hoja no encontrada.' }); return; }
    const roles = getRouteUserRoles(batch.route, userId, role);
    if (!roles.isAdmin && !roles.isDriver) {
      res.status(403).json({ error: 'No tenés permiso para ver este archivo.' });
      return;
    }
    if (!batch.completedSheetUrl) {
      res.status(404).json({ error: 'Esta hoja no tiene archivo adjunto.' });
      return;
    }
    res.json({
      url: batch.completedSheetUrl,
      name: batch.completedSheetName,
      mime: batch.completedSheetMime,
      uploadedBy: batch.completedSheetUploadedBy,
      uploadedAt: batch.completedSheetUploadedAt,
    });
  } catch (err) {
    console.error('[GET /api/routes/deposit-batches/:batchId/completed-sheet]', err);
    res.status(500).json({ error: 'Error al obtener la hoja adjunta' });
  }
});

// POST /api/routes/deposit-batches/:batchId/completed-sheet — Subir foto/PDF opcional de la hoja de ruta completada a mano
router.post('/deposit-batches/:batchId/completed-sheet', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const parsed = z.object({
      dataUrl: z.string().min(20).max(8_500_000),
      fileName: z.string().trim().min(1).max(180),
      mimeType: z.string().trim().min(3).max(80),
    }).parse(req.body);

    const batch = await prisma.depositBatch.findFirst({
      where: { id: req.params.batchId, tenantId },
      include: { route: { select: { assignedUserId: true, depositUserIds: true } } },
    });
    if (!batch) { res.status(404).json({ error: 'Hoja de depósito no encontrada.' }); return; }
    const roles = getRouteUserRoles(batch.route, userId, role);
    if (!roles.isAdmin && !roles.isDriver) {
      res.status(403).json({ error: 'Solo el repartidor asignado o el administrador pueden subir la hoja completada.' });
      return;
    }
    const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const now = new Date();
    await prisma.depositBatch.update({
      where: { id: batch.id },
      data: {
        completedSheetUrl: parsed.dataUrl,
        completedSheetName: parsed.fileName,
        completedSheetMime: parsed.mimeType,
        completedSheetUploadedBy: actor?.name ?? 'Operador',
        completedSheetUploadedAt: now,
      },
    });
    realtimeBus.publish(tenantId, 'kds:updated', { entityId: batch.routeId, actorId: userId });
    res.json({
      ok: true,
      completedSheetName: parsed.fileName,
      completedSheetMime: parsed.mimeType,
      completedSheetUploadedBy: actor?.name ?? 'Operador',
      completedSheetUploadedAt: now.toISOString(),
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Archivo inválido o demasiado grande (máx. 6 MB).' }); return; }
    console.error('[POST /api/routes/deposit-batches/:batchId/completed-sheet]', err);
    res.status(500).json({ error: 'No se pudo subir la hoja completada' });
  }
});

// DELETE /api/routes/deposit-batches/:batchId/completed-sheet — Quitar hoja adjunta
router.delete('/deposit-batches/:batchId/completed-sheet', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const batch = await prisma.depositBatch.findFirst({
      where: { id: req.params.batchId, tenantId },
      include: { route: { select: { assignedUserId: true, depositUserIds: true } } },
    });
    if (!batch) { res.status(404).json({ error: 'Hoja no encontrada.' }); return; }
    const roles = getRouteUserRoles(batch.route, userId, role);
    if (!roles.isAdmin && !roles.isDriver) {
      res.status(403).json({ error: 'Sin permiso para eliminar este archivo.' });
      return;
    }
    await prisma.depositBatch.update({
      where: { id: batch.id },
      data: {
        completedSheetUrl: null,
        completedSheetName: null,
        completedSheetMime: null,
        completedSheetUploadedBy: null,
        completedSheetUploadedAt: null,
      },
    });
    realtimeBus.publish(tenantId, 'kds:updated', { entityId: batch.routeId, actorId: userId });
    res.json({ ok: true });
  } catch (err) {
    console.error('[DELETE /api/routes/deposit-batches/:batchId/completed-sheet]', err);
    res.status(500).json({ error: 'No se pudo quitar la hoja adjunta' });
  }
});

// PATCH /api/routes/deposit-batches/:batchId/orders/:orderId/driver-report — Repartidor informa cobranza (no definitivo)
router.patch('/deposit-batches/:batchId/orders/:orderId/driver-report', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const parsed = z.object({
      mode: z.enum(['FULL', 'PARTIAL', 'CREDIT_ACCOUNT', 'UNCOLLECTED']),
      method: z.enum(['CASH', 'TRANSFER', 'CARD', 'OTHER']).optional().nullable(),
      amount: z.number().min(0).optional().nullable(),
      notes: z.string().trim().max(300).optional().nullable(),
    }).parse(req.body);

    const batch = await prisma.depositBatch.findFirst({
      where: { id: req.params.batchId, tenantId },
      include: { route: { select: { id: true, name: true, assignedUserId: true, depositUserIds: true } } },
    });
    if (!batch) { res.status(404).json({ error: 'Hoja no encontrada.' }); return; }
    if (batch.status === 'CLOSED' || batch.status === 'CANCELLED') {
      res.status(409).json({ error: 'Esta hoja ya está cerrada o cancelada y no admite cambios.' });
      return;
    }
    const roles = getRouteUserRoles(batch.route, userId, role);
    if (!roles.isAdmin && !roles.isDriver) {
      res.status(403).json({ error: 'Solo el repartidor asignado o el administrador pueden informar cobranza.' });
      return;
    }

    const order = await prisma.menuOrder.findFirst({
      where: { id: req.params.orderId, tenantId, depositBatchId: batch.id },
    });
    if (!order) { res.status(404).json({ error: 'Pedido no encontrado en esta hoja.' }); return; }
    if (order.status === 'CANCELLED') {
      res.status(409).json({ error: 'No se puede informar cobranza de un pedido cancelado.' });
      return;
    }
    if (order.saleId) {
      res.status(409).json({ error: 'Este pedido ya fue cobrado definitivamente.' });
      return;
    }
    if (parsed.mode === 'PARTIAL') {
      const amt = Number(parsed.amount ?? 0);
      const orderTotal = Number(order.total);
      if (!(amt > 0) || (orderTotal > 0 && amt >= orderTotal)) {
        res.status(400).json({ error: `El monto del pago parcial debe ser mayor a $0 y menor al total ($${orderTotal}).` });
        return;
      }
    }

    const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const nowIso = new Date().toISOString();
    const report = {
      mode: parsed.mode,
      method: parsed.mode === 'FULL' || parsed.mode === 'PARTIAL' ? (parsed.method ?? 'CASH') : null,
      amount: parsed.mode === 'PARTIAL' ? (parsed.amount ?? 0) : parsed.mode === 'FULL' ? Number(order.total) : 0,
      notes: parsed.notes || null,
      reportedById: userId,
      reportedByName: actor?.name ?? 'Repartidor',
      reportedAt: nowIso,
    };

    const modeLabels: Record<string, string> = {
      FULL: 'Pago completo',
      PARTIAL: 'Pago parcial',
      CREDIT_ACCOUNT: 'Cuenta corriente',
      UNCOLLECTED: 'Sin cobrar / No entregado',
    };
    const prevHistory = Array.isArray(order.auditHistory) ? (order.auditHistory as Array<Record<string, any>>) : [];
    const nextHistory = [
      ...prevHistory,
      {
        at: nowIso,
        action: 'DRIVER_COLLECTION_REPORT',
        actor: report.reportedByName,
        detail: `Repartidor informó: ${modeLabels[parsed.mode]}${report.method ? ` (${report.method})` : ''}${parsed.mode === 'PARTIAL' && report.amount ? ` $${report.amount}` : ''}${report.notes ? ` · ${report.notes}` : ''}`,
      },
    ];

    await prisma.menuOrder.update({
      where: { id: order.id },
      data: {
        driverCollectionReport: report as any,
        auditHistory: nextHistory as any,
      },
    });
    realtimeBus.publish(tenantId, 'kds:updated', { entityId: order.id, actorId: userId });
    res.json({ ok: true, driverCollectionReport: report });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de cobranza inválidos.' }); return; }
    console.error('[PATCH /driver-report]', err);
    res.status(500).json({ error: 'No se pudo guardar el informe de cobranza' });
  }
});

// GET /api/routes — Listar rutas del comercio (enriqueciendo pedidos/comprobantes vinculados)
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const routes = await prisma.deliveryRoute.findMany({
      where: { tenantId, deletedAt: null },
      include: {
        stops: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: [{ isTemplate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });

    const orderIds = Array.from(
      new Set(routes.flatMap((r) => r.stops.map((s) => s.orderId).filter(Boolean) as string[])),
    );
    const orderMetaMap = new Map<string, {
      orderNumber: number;
      status: string;
      createdAt: string;
      total: number;
      items: Array<{ name: string; quantity: number; subtotal: number; actualWeightKg?: number | null; unit?: string | null }>;
      saleId: string | null;
      paymentMethod: string | null;
      payments: Array<{ method: string; amount: number }>;
      document: { id: string; docType: string; invoiceNumber: number | null; cae: string | null } | null;
    }>();

    if (orderIds.length > 0) {
      const orders = await prisma.menuOrder.findMany({
        where: { id: { in: orderIds }, tenantId },
        select: { id: true, orderNumber: true, status: true, createdAt: true, total: true, items: true, saleId: true },
      });
      const saleIds = orders.map((o) => o.saleId).filter(Boolean) as string[];
      const docsBySale = new Map<string, { id: string; docType: string; invoiceNumber: number | null; cae: string | null }>();
      const saleInfoBySale = new Map<string, { paymentMethod: string; payments: Array<{ method: string; amount: number }> }>();
      if (saleIds.length > 0) {
        const [docs, salesRows] = await Promise.all([
          prisma.saleDocument.findMany({
            where: { saleId: { in: saleIds }, tenantId },
            orderBy: { createdAt: 'desc' },
            select: { id: true, saleId: true, docType: true, invoiceNumber: true, cae: true },
          }),
          prisma.sale.findMany({
            where: { id: { in: saleIds }, tenantId, deletedAt: null },
            select: {
              id: true,
              paymentMethod: true,
              total: true,
              payments: { select: { method: true, amount: true } },
            },
          }),
        ]);
        for (const d of docs) {
          if (!docsBySale.has(d.saleId)) {
            docsBySale.set(d.saleId, { id: d.id, docType: d.docType, invoiceNumber: d.invoiceNumber, cae: d.cae });
          }
        }
        for (const sr of salesRows) {
          const pays = sr.payments.length > 0
            ? sr.payments.map((p) => ({ method: p.method, amount: Number(p.amount) }))
            : [{ method: sr.paymentMethod, amount: Number(sr.total) }];
          saleInfoBySale.set(sr.id, { paymentMethod: sr.paymentMethod, payments: pays });
        }
      }
      for (const o of orders) {
        const rawItems = Array.isArray(o.items)
          ? (o.items as Array<{ name?: string; quantity?: number; subtotal?: number; actualWeightKg?: number | null; unit?: string | null }>)
          : [];
        const sInfo = o.saleId ? saleInfoBySale.get(o.saleId) : undefined;
        orderMetaMap.set(o.id, {
          orderNumber: o.orderNumber,
          status: o.status,
          createdAt: o.createdAt.toISOString(),
          total: Number(o.total),
          items: rawItems.map((it) => ({
            name: String(it.name ?? 'Producto'),
            quantity: Number(it.quantity ?? 1),
            subtotal: Number(it.subtotal ?? 0),
            actualWeightKg: it.actualWeightKg != null ? Number(it.actualWeightKg) : null,
            unit: it.unit ?? null,
          })),
          saleId: o.saleId,
          paymentMethod: sInfo?.paymentMethod ?? null,
          payments: sInfo?.payments ?? [],
          document: o.saleId ? (docsBySale.get(o.saleId) ?? null) : null,
        });
      }
    }

    const enriched = routes.map((r) => ({
      ...r,
      stops: r.stops.map((s) => ({
        ...s,
        orderMeta: s.orderId ? (orderMetaMap.get(s.orderId) ?? null) : null,
      })),
    }));

    res.json(enriched);
  } catch (err) {
    console.error('[GET /api/routes]', err);
    res.status(500).json({ error: 'Error al cargar las rutas' });
  }
});

// GET /api/routes/pending-orders — Pedidos pendientes de entrega para importar a una ruta
router.get('/pending-orders', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const orders = await prisma.menuOrder.findMany({
      where: {
        tenantId,
        status: { in: ['PENDING', 'PREPARING', 'READY'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 80,
      select: {
        id: true,
        orderNumber: true,
        orderType: true,
        status: true,
        customerName: true,
        customerPhone: true,
        deliveryAddress: true,
        deliveryNotes: true,
        total: true,
        saleId: true,
        createdAt: true,
      },
    });
    res.json(orders);
  } catch (err) {
    console.error('[GET /api/routes/pending-orders]', err);
    res.status(500).json({ error: 'Error al cargar pedidos pendientes' });
  }
});

// POST /api/routes — Crear nueva ruta (o plantilla)
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo los administradores pueden crear rutas.' });
      return;
    }
    const data = createRouteSchema.parse(req.body);

    // Validar FKs multi-tenant (repartidor, depósito y lista de precios)
    if (data.assignedUserId) {
      const u = await prisma.user.findFirst({ where: { id: data.assignedUserId, tenantId, deletedAt: null }, select: { id: true } });
      if (!u) { res.status(400).json({ error: 'El repartidor seleccionado no pertenece a este comercio.' }); return; }
    }
    if (data.depositUserIds && data.depositUserIds.length > 0) {
      const uniq = Array.from(new Set(data.depositUserIds));
      const cnt = await prisma.user.count({ where: { id: { in: uniq }, tenantId, deletedAt: null } });
      if (cnt !== uniq.length) { res.status(400).json({ error: 'Uno o más empleados de depósito no pertenecen a este comercio.' }); return; }
    }
    if (data.priceListId) {
      const pl = await prisma.priceList.findFirst({ where: { id: data.priceListId, tenantId }, select: { id: true } });
      if (!pl) { res.status(400).json({ error: 'La lista de precios seleccionada no pertenece a este comercio.' }); return; }
    }

    const route = await prisma.deliveryRoute.create({
      data: {
        tenantId,
        name: data.name,
        scheduledDate: data.scheduledDate ? new Date(`${data.scheduledDate}T12:00:00`) : null,
        isTemplate: data.isTemplate,
        assignedUserId: data.assignedUserId || null,
        assignedName: data.assignedName || null,
        depositUserIds: data.depositUserIds && data.depositUserIds.length > 0 ? (data.depositUserIds as any) : undefined,
        depositUserNames: data.depositUserNames && data.depositUserNames.length > 0 ? (data.depositUserNames as any) : undefined,
        priceListId: data.priceListId || null,
        priceListName: data.priceListName || null,
        originAddress: data.originAddress || null,
        notes: data.notes || null,
        stops: {
          create: data.stops.map((s, idx) => ({
            tenantId,
            sortOrder: idx,
            stopType: s.stopType,
            clientId: s.clientId || null,
            orderId: s.orderId || null,
            priceListId: s.priceListId || data.priceListId || null,
            priceListName: s.priceListName || data.priceListName || null,
            label: s.label,
            address: s.address,
            phone: s.phone || null,
            amountToCollect: s.amountToCollect ?? null,
            notes: s.notes || null,
          })),
        },
      },
      include: { stops: { orderBy: { sortOrder: 'asc' } } },
    });

    res.status(201).json(route);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos de ruta inválidos', details: err.errors });
      return;
    }
    console.error('[POST /api/routes]', err);
    res.status(500).json({ error: 'Error al crear la ruta' });
  }
});

// POST /api/routes/:id/clone — Clonar plantilla o ruta anterior para hoy
router.post('/:id/clone', async (req: Request, res: Response) => {
  try {
    const { tenantId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo los administradores pueden clonar rutas.' });
      return;
    }
    const source = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { stops: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!source) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const todayStr = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
    const cloned = await prisma.deliveryRoute.create({
      data: {
        tenantId,
        name: `${source.name.replace(/\s*\(\d{2}\/\d{2}\)$/, '')} (${todayStr})`,
        scheduledDate: new Date(),
        isTemplate: false,
        status: 'PLANNED',
        assignedUserId: source.assignedUserId,
        assignedName: source.assignedName,
        priceListId: source.priceListId,
        priceListName: source.priceListName,
        originAddress: source.originAddress,
        originLat: source.originLat,
        originLng: source.originLng,
        notes: source.notes,
        stops: {
          create: source.stops.map((s, idx) => ({
            tenantId,
            sortOrder: idx,
            stopType: s.stopType,
            status: 'PENDING',
            clientId: s.clientId,
            orderId: null,
            priceListId: s.priceListId,
            priceListName: s.priceListName,
            label: s.label,
            address: s.address,
            phone: s.phone,
            lat: s.lat,
            lng: s.lng,
            amountToCollect: null,
            notes: s.notes,
          })),
        },
      },
      include: { stops: { orderBy: { sortOrder: 'asc' } } },
    });

    res.status(201).json(cloned);
  } catch (err) {
    console.error('[POST /api/routes/:id/clone]', err);
    res.status(500).json({ error: 'Error al duplicar la ruta' });
  }
});

// PATCH /api/routes/:id — Actualizar datos o estado de la ruta
router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo los administradores pueden editar rutas.' });
      return;
    }
    const existing = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
    });
    if (!existing) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const data = updateRouteSchema.parse(req.body);
    if (data.assignedUserId) {
      const u = await prisma.user.findFirst({ where: { id: data.assignedUserId, tenantId, deletedAt: null }, select: { id: true } });
      if (!u) { res.status(400).json({ error: 'El repartidor seleccionado no pertenece a este comercio.' }); return; }
    }
    if (data.depositUserIds && data.depositUserIds.length > 0) {
      const uniq = Array.from(new Set(data.depositUserIds));
      const cnt = await prisma.user.count({ where: { id: { in: uniq }, tenantId, deletedAt: null } });
      if (cnt !== uniq.length) { res.status(400).json({ error: 'Uno o más empleados de depósito no pertenecen a este comercio.' }); return; }
    }
    if (data.priceListId) {
      const pl = await prisma.priceList.findFirst({ where: { id: data.priceListId, tenantId }, select: { id: true } });
      if (!pl) { res.status(400).json({ error: 'La lista de precios seleccionada no pertenece a este comercio.' }); return; }
    }
    const updated = await prisma.deliveryRoute.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.scheduledDate !== undefined
          ? { scheduledDate: data.scheduledDate ? new Date(`${data.scheduledDate}T12:00:00`) : null }
          : {}),
        ...(data.isTemplate !== undefined ? { isTemplate: data.isTemplate } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.assignedUserId !== undefined ? { assignedUserId: data.assignedUserId } : {}),
        ...(data.assignedName !== undefined ? { assignedName: data.assignedName } : {}),
        ...(data.depositUserIds !== undefined ? { depositUserIds: (data.depositUserIds ?? []) as any } : {}),
        ...(data.depositUserNames !== undefined ? { depositUserNames: (data.depositUserNames ?? []) as any } : {}),
        ...(data.priceListId !== undefined ? { priceListId: data.priceListId } : {}),
        ...(data.priceListName !== undefined ? { priceListName: data.priceListName } : {}),
        ...(data.originAddress !== undefined
          ? {
              originAddress: data.originAddress,
              ...(data.originAddress !== existing.originAddress ? { originLat: null, originLng: null } : {}),
            }
          : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
      },
      include: { stops: { orderBy: { sortOrder: 'asc' } } },
    });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[PATCH /api/routes/:id]', err);
    res.status(500).json({ error: 'Error al actualizar la ruta' });
  }
});

// POST /api/routes/:id/stops — Agregar una o varias paradas a la ruta
router.post('/:id/stops', async (req: Request, res: Response) => {
  try {
    const { tenantId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo los administradores pueden agregar paradas.' });
      return;
    }
    const route = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { stops: { select: { sortOrder: true } } },
    });
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const payload = z.object({
      stops: z.array(stopInputSchema).min(1),
    }).parse(Array.isArray(req.body?.stops) ? req.body : { stops: [req.body] });

    // Validar aislamiento multi-tenant de referencias externas (clientId, orderId, priceListId)
    const reqClientIds = Array.from(new Set(payload.stops.map((s) => s.clientId).filter((id): id is string => Boolean(id))));
    const reqOrderIds = Array.from(new Set(payload.stops.map((s) => s.orderId).filter((id): id is string => Boolean(id))));
    const reqPriceListIds = Array.from(new Set(payload.stops.map((s) => s.priceListId).filter((id): id is string => Boolean(id))));
    const [validClients, validOrders, validPriceLists] = await Promise.all([
      reqClientIds.length > 0
        ? prisma.client.findMany({ where: { tenantId, id: { in: reqClientIds } }, select: { id: true } })
        : Promise.resolve([]),
      reqOrderIds.length > 0
        ? prisma.menuOrder.findMany({ where: { tenantId, id: { in: reqOrderIds } }, select: { id: true } })
        : Promise.resolve([]),
      reqPriceListIds.length > 0
        ? prisma.priceList.findMany({ where: { tenantId, id: { in: reqPriceListIds } }, select: { id: true } })
        : Promise.resolve([]),
    ]);
    const validClientSet = new Set(validClients.map((c) => c.id));
    const validOrderSet = new Set(validOrders.map((o) => o.id));
    const validPriceListSet = new Set(validPriceLists.map((p) => p.id));
    for (const s of payload.stops) {
      if (s.clientId && !validClientSet.has(s.clientId)) {
        res.status(400).json({ error: 'Uno de los clientes seleccionados no pertenece a este comercio.' });
        return;
      }
      if (s.orderId && !validOrderSet.has(s.orderId)) {
        res.status(400).json({ error: 'Uno de los pedidos seleccionados no pertenece a este comercio.' });
        return;
      }
      if (s.priceListId && !validPriceListSet.has(s.priceListId)) {
        res.status(400).json({ error: 'Una de las listas de precios seleccionadas no pertenece a este comercio.' });
        return;
      }
    }

    const maxOrder = route.stops.reduce((m, s) => Math.max(m, s.sortOrder), -1);

    await prisma.deliveryRouteStop.createMany({
      data: payload.stops.map((s, idx) => ({
        routeId: route.id,
        tenantId,
        sortOrder: maxOrder + 1 + idx,
        stopType: s.stopType,
        clientId: s.clientId || null,
        orderId: s.orderId || null,
        priceListId: s.priceListId || route.priceListId || null,
        priceListName: s.priceListName || route.priceListName || null,
        label: s.label,
        address: s.address,
        phone: s.phone || null,
        amountToCollect: s.amountToCollect ?? null,
        notes: s.notes || null,
      })),
    });

    const updated = await prisma.deliveryRoute.findUnique({
      where: { id: route.id },
      include: { stops: { orderBy: { sortOrder: 'asc' } } },
    });
    res.status(201).json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de parada inválidos' }); return; }
    console.error('[POST /api/routes/:id/stops]', err);
    res.status(500).json({ error: 'Error al agregar parada' });
  }
});

// PATCH /api/routes/:id/stops/:stopId — Actualizar parada (y sincronizar Pedido si se marca Entregado)
router.patch('/:id/stops/:stopId', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const stop = await prisma.deliveryRouteStop.findFirst({
      where: { id: req.params.stopId, routeId: req.params.id, tenantId },
    });
    if (!stop) { res.status(404).json({ error: 'Parada no encontrada' }); return; }

    const data = updateStopSchema.parse(req.body);
    const addressChanged = data.address !== undefined && data.address !== stop.address;

    const updatedStop = await prisma.deliveryRouteStop.update({
      where: { id: stop.id },
      data: {
        ...(data.status !== undefined
          ? {
              status: data.status,
              completedAt: data.status === 'COMPLETED' ? new Date() : null,
            }
          : {}),
        ...(data.stopType !== undefined ? { stopType: data.stopType } : {}),
        ...(data.label !== undefined ? { label: data.label } : {}),
        ...(data.address !== undefined ? { address: data.address } : {}),
        ...(addressChanged ? { lat: null, lng: null } : {}),
        ...(data.phone !== undefined ? { phone: data.phone } : {}),
        ...(data.priceListId !== undefined ? { priceListId: data.priceListId } : {}),
        ...(data.priceListName !== undefined ? { priceListName: data.priceListName } : {}),
        ...(data.amountToCollect !== undefined ? { amountToCollect: data.amountToCollect } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
      },
    });

    // Sincronizar en paralelo dirección con Cliente (fire-and-forget) y estado del Pedido si aplica
    if (
      addressChanged &&
      stop.clientId &&
      data.address &&
      data.address.trim().length >= 5 &&
      !/^sin direcci/i.test(data.address.trim())
    ) {
      void prisma.client.updateMany({
        where: { id: stop.clientId, tenantId },
        data: { address: data.address.trim() },
      }).catch(() => {});
    }

    // Sincronizar automáticamente con Pedidos si la parada estaba vinculada a un MenuOrder
    if (data.status === 'COMPLETED' && stop.orderId) {
      await prisma.menuOrder.updateMany({
        where: { id: stop.orderId, tenantId, status: { not: 'CANCELLED' } },
        data: { status: 'DELIVERED' },
      });
      realtimeBus.publish(tenantId, 'kds:updated', { entityId: stop.orderId, actorId: userId });
    }

    res.json(updatedStop);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[PATCH /api/routes/:id/stops/:stopId]', err);
    res.status(500).json({ error: 'Error al actualizar parada' });
  }
});

// DELETE /api/routes/:id/stops/:stopId (1 sola query atómica sin roundtrip extra)
router.delete('/:id/stops/:stopId', async (req: Request, res: Response) => {
  try {
    const { tenantId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo los administradores pueden quitar paradas.' });
      return;
    }
    const deleted = await prisma.deliveryRouteStop.deleteMany({
      where: { id: req.params.stopId, routeId: req.params.id, tenantId },
    });
    if (deleted.count === 0) { res.status(404).json({ error: 'Parada no encontrada' }); return; }
    res.json({ ok: true });
  } catch (err) {
    console.error('[DELETE /api/routes/:id/stops/:stopId]', err);
    res.status(500).json({ error: 'Error al quitar parada' });
  }
});

// PATCH /api/routes/:id/reorder — Reordenar paradas manualmente
router.patch('/:id/reorder', async (req: Request, res: Response) => {
  try {
    const { tenantId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo los administradores pueden reordenar paradas.' });
      return;
    }
    const route = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
    });
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const { stopIds } = z.object({ stopIds: z.array(z.string()).min(1) }).parse(req.body);
    await prisma.$transaction(
      stopIds.map((stopId, idx) =>
        prisma.deliveryRouteStop.updateMany({
          where: { id: stopId, routeId: route.id, tenantId },
          data: { sortOrder: idx },
        }),
      ),
    );
    const updated = await prisma.deliveryRoute.findUnique({
      where: { id: route.id },
      include: { stops: { orderBy: { sortOrder: 'asc' } } },
    });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Orden inválido' }); return; }
    console.error('[PATCH /api/routes/:id/reorder]', err);
    res.status(500).json({ error: 'Error al reordenar paradas' });
  }
});

// POST /api/routes/:id/optimize — Geocodificar con Nominatim (gratis) y optimizar recorrido más corto
router.post('/:id/optimize', async (req: Request, res: Response) => {
  try {
    const { tenantId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo los administradores pueden optimizar rutas.' });
      return;
    }
    const route = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { stops: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }
    if (route.stops.length < 2) {
      res.json({ route, optimizedCount: route.stops.length, unresolvedCount: 0, estimatedKm: 0 });
      return;
    }

    // Validar que todas las paradas tengan dirección real antes de optimizar
    const missingAddressStops = route.stops.filter(
      (s) => !s.address || s.address.trim().length < 5 || /^sin direcci/i.test(s.address.trim()),
    );
    if (missingAddressStops.length > 0) {
      res.status(400).json({
        error: `Cargá la dirección de: ${missingAddressStops.map((s) => s.label).join(', ')} antes de optimizar la ruta.`,
        missingStopIds: missingAddressStops.map((s) => s.id),
      });
      return;
    }

    const body = z.object({
      originLat: z.number().optional(),
      originLng: z.number().optional(),
      originAddress: z.string().trim().max(260).optional(),
    }).parse(req.body ?? {});

    // 1) Resolver origen (GPS del dispositivo → dirección de origen de la ruta → dirección del comercio)
    let origin: { lat: number; lng: number } | null = null;
    if (typeof body.originLat === 'number' && typeof body.originLng === 'number') {
      origin = { lat: body.originLat, lng: body.originLng };
    } else if (route.originLat != null && route.originLng != null) {
      origin = { lat: route.originLat, lng: route.originLng };
    } else {
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { address: true } });
      const addrToGeo = body.originAddress || route.originAddress || tenant?.address || '';
      if (addrToGeo) {
        origin = await geocodeAddressNominatim(addrToGeo);
        if (origin) {
          await prisma.deliveryRoute.update({
            where: { id: route.id },
            data: { originAddress: addrToGeo, originLat: origin.lat, originLng: origin.lng },
          });
        }
      }
    }

    // 2) Geocodificar solo las paradas que todavía no tienen lat/lng cacheadas
    const resolved: GeoStop[] = [];
    const unresolvedIds: string[] = [];

    for (const stop of route.stops) {
      if (stop.lat != null && stop.lng != null) {
        resolved.push({ id: stop.id, lat: stop.lat, lng: stop.lng });
      } else {
        const coords = await geocodeAddressNominatim(stop.address);
        if (coords) {
          await prisma.deliveryRouteStop.update({
            where: { id: stop.id },
            data: { lat: coords.lat, lng: coords.lng },
          });
          resolved.push({ id: stop.id, lat: coords.lat, lng: coords.lng });
        } else {
          unresolvedIds.push(stop.id);
        }
      }
    }

    const { orderedIds, totalKm } = optimizeStopOrder(resolved, origin);
    const finalOrder = [...orderedIds, ...unresolvedIds];

    await prisma.$transaction(
      finalOrder.map((stopId, idx) =>
        prisma.deliveryRouteStop.updateMany({
          where: { id: stopId, routeId: route.id, tenantId },
          data: { sortOrder: idx },
        }),
      ),
    );

    const updated = await prisma.deliveryRoute.findUnique({
      where: { id: route.id },
      include: { stops: { orderBy: { sortOrder: 'asc' } } },
    });

    res.json({
      route: updated,
      optimizedCount: resolved.length,
      unresolvedCount: unresolvedIds.length,
      estimatedKm: totalKm,
    });
  } catch (err) {
    console.error('[POST /api/routes/:id/optimize]', err);
    res.status(500).json({ error: 'No se pudo optimizar la ruta' });
  }
});

// POST /api/routes/:id/stops/:stopId/presale — Tomar pedido de preventa directo desde la parada
router.post('/:id/stops/:stopId/presale', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo los administradores pueden cargar preventas en ruta.' });
      return;
    }
    const stop = await prisma.deliveryRouteStop.findFirst({
      where: { id: req.params.stopId, routeId: req.params.id, tenantId },
      include: { route: { select: { id: true, name: true } } },
    });
    if (!stop) { res.status(404).json({ error: 'Parada no encontrada' }); return; }

    const parsed = z.object({
      items: z.array(z.object({
        productId: z.string().cuid(),
        quantity: z.number().positive(),
        unitPrice: z.number().nonnegative(),
      })).min(1),
      notes: z.string().trim().max(400).optional(),
    }).parse(req.body);

    const uniqueProductIds = Array.from(new Set(parsed.items.map((i) => i.productId)));
    const [dbProducts, actor] = await Promise.all([
      prisma.product.findMany({
        where: { id: { in: uniqueProductIds }, tenantId, deletedAt: null },
        select: {
          id: true,
          name: true,
          unit: true,
          sellByWeight: true,
          sellByPieceVariableWeight: true,
          estimatedPieceWeight: true,
          storageLocation: true,
        },
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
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

    let hasWeighable = false;
    const orderItemsJson = parsed.items.map((it) => {
      const prod = prodMap.get(it.productId);
      const isWeighable = Boolean(prod?.sellByWeight || prod?.sellByPieceVariableWeight);
      if (isWeighable) hasWeighable = true;
      const estPieceKg = prod?.sellByPieceVariableWeight && prod.estimatedPieceWeight
        ? Number(prod.estimatedPieceWeight)
        : null;
      const estimatedWeight = prod?.sellByPieceVariableWeight && estPieceKg
        ? Math.round(it.quantity * estPieceKg * 1000) / 1000
        : prod?.sellByWeight
          ? it.quantity
          : null;
      const effectiveQtyForPrice = prod?.sellByPieceVariableWeight && estimatedWeight
        ? estimatedWeight
        : it.quantity;
      return {
        productId: it.productId,
        name: prod?.name ?? 'Producto',
        quantity: it.quantity,
        unit: prod?.unit ?? 'u',
        unitPrice: it.unitPrice,
        subtotal: Math.round(effectiveQtyForPrice * it.unitPrice * 100) / 100,
        sellByWeight: Boolean(prod?.sellByWeight),
        sellByPieceVariableWeight: Boolean(prod?.sellByPieceVariableWeight),
        pieceCount: prod?.sellByPieceVariableWeight ? Math.round(it.quantity) : null,
        estimatedWeight,
        actualWeight: null as number | null,
        storageLocation: prod?.storageLocation ?? null,
      };
    });
    const total = Math.round(orderItemsJson.reduce((acc, it) => acc + it.subtotal, 0) * 100) / 100;
    if (!(total > 0)) {
      res.status(400).json({ error: 'No se puede registrar una preventa con importe $0.' });
      return;
    }

    const { order, updatedStop } = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order_num:${tenantId}`}))`;
      const lastOrder = await tx.menuOrder.findFirst({
        where: { tenantId },
        orderBy: { orderNumber: 'desc' },
        select: { orderNumber: true },
      });
      const nextNum = (lastOrder?.orderNumber ?? 0) + 1;

      const createdOrder = await tx.menuOrder.create({
        data: {
          tenantId,
          orderNumber: nextNum,
          orderType: 'DELIVERY',
          customerName: stop.label,
          customerPhone: stop.phone || null,
          deliveryAddress: /^sin direcci/i.test(stop.address.trim()) ? null : stop.address,
          clientId: stop.clientId || null,
          routeId: stop.route.id,
          routeName: stop.route.name,
          weighingStatus: hasWeighable ? 'PENDING' : 'NONE',
          auditHistory: [
            {
              at: new Date().toISOString(),
              action: 'CREATED',
              actor: actor?.name ?? 'Operador',
              detail: `Preventa tomada en ruta "${stop.route.name}"`,
            },
          ],
          status: 'PENDING',
          items: orderItemsJson,
          total,
          notes: parsed.notes ? `Preventa en ruta · ${parsed.notes}` : 'Preventa tomada en ruta',
        },
        select: { id: true, orderNumber: true, total: true, weighingStatus: true },
      });

      const presaleSummary = `Pedido #${String(createdOrder.orderNumber).padStart(3, '0')} ($${Math.round(total).toLocaleString('es-AR')})`;
      const nextNotes = stop.notes ? `${stop.notes} · ${presaleSummary}` : presaleSummary;

      const nextStop = await tx.deliveryRouteStop.update({
        where: { id: stop.id },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          orderId: createdOrder.id,
          amountToCollect: total,
          notes: nextNotes,
        },
      });

      return { order: createdOrder, updatedStop: nextStop };
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: order.id, actorId: userId });
    res.status(201).json({ order, stop: updatedStop });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de preventa inválidos' }); return; }
    console.error('[POST /api/routes/:id/stops/:stopId/presale]', err);
    res.status(500).json({ error: 'No se pudo registrar el pedido de preventa' });
  }
});

// GET /api/routes/:id/load-sheet — Hoja de Carga (solo pesables + completa), Hoja de Ruta y deuda por cliente
// POST /api/routes/:id/deposit-batches — Admin genera una nueva Hoja de Depósito numerada con los pedidos en cola de la ruta
router.post('/:id/deposit-batches', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo el administrador puede generar hojas de depósito.' });
      return;
    }
    const route = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { stops: { select: { orderId: true } } },
    });
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada.' }); return; }

    const stopOrderIds = route.stops.map((s) => s.orderId).filter((id): id is string => Boolean(id));
    const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });

    const txRes = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`deposit_batch:${tenantId}`}))`;
      const pendingOrders = await tx.menuOrder.findMany({
        where: {
          tenantId,
          depositBatchId: null,
          status: { in: ['PENDING', 'PREPARING', 'READY'] },
          OR: [
            { routeId: route.id },
            ...(stopOrderIds.length > 0 ? [{ id: { in: stopOrderIds } }] : []),
          ],
        },
        orderBy: { createdAt: 'asc' },
      });
      if (pendingOrders.length === 0) return null;

      const agg = await tx.depositBatch.aggregate({
        where: { tenantId },
        _max: { batchNumber: true },
      });
      const nextNum = (agg._max.batchNumber ?? 0) + 1;
      const created = await tx.depositBatch.create({
        data: {
          tenantId,
          routeId: route.id,
          batchNumber: nextNum,
          status: 'OPEN',
          createdByName: actor?.name ?? 'Administrador',
        },
      });
      await tx.menuOrder.updateMany({
        where: { id: { in: pendingOrders.map((o) => o.id) }, tenantId, depositBatchId: null },
        data: {
          depositBatchId: created.id,
          routeId: route.id,
          routeName: route.name,
        },
      });
      return { batch: created, orderCount: pendingOrders.length };
    });

    if (!txRes) {
      res.status(400).json({ error: 'No hay pedidos nuevos sin hoja en esta ruta.' });
      return;
    }

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: route.id, actorId: userId });
    res.status(201).json({
      id: txRes.batch.id,
      batchNumber: txRes.batch.batchNumber,
      routeId: route.id,
      routeName: route.name,
      status: txRes.batch.status,
      orderCount: txRes.orderCount,
    });
  } catch (err) {
    console.error('[POST /api/routes/:id/deposit-batches]', err);
    res.status(500).json({ error: 'No se pudo generar la hoja de depósito' });
  }
});

router.get('/:id/load-sheet', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const route = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { stops: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const myRoles = getRouteUserRoles(route, userId, role);
    const batchIdRaw = typeof req.query.batchId === 'string' && req.query.batchId.trim() ? req.query.batchId.trim() : undefined;
    const activeBatch = batchIdRaw
      ? await prisma.depositBatch.findFirst({
          where: { id: batchIdRaw, tenantId, routeId: route.id },
        })
      : null;

    const fromRaw = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
    const toRaw = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;
    const createdAtFilter: { gte?: Date; lte?: Date } = {};
    if (fromRaw) {
      const dFrom = new Date(fromRaw.length === 10 ? `${fromRaw}T00:00:00.000-03:00` : fromRaw);
      if (!isNaN(dFrom.getTime())) createdAtFilter.gte = dFrom;
    }
    if (toRaw) {
      const dTo = new Date(toRaw.length === 10 ? `${toRaw}T23:59:59.999-03:00` : toRaw);
      if (!isNaN(dTo.getTime())) createdAtFilter.lte = dTo;
    }

    const stopOrderIds = route.stops.map((s) => s.orderId).filter((id): id is string => Boolean(id));
    const allBatchOrders = await prisma.menuOrder.findMany({
      where: activeBatch
        ? {
            tenantId,
            depositBatchId: activeBatch.id,
          }
        : {
            tenantId,
            ...(createdAtFilter.gte || createdAtFilter.lte ? { createdAt: createdAtFilter } : {}),
            OR: [
              { routeId: route.id },
              ...(stopOrderIds.length > 0 ? [{ id: { in: stopOrderIds } }] : []),
            ],
          },
      orderBy: { createdAt: 'asc' },
    });
    const orders = allBatchOrders.filter((o) => o.status !== 'CANCELLED');
    const cancelledRawOrders = allBatchOrders.filter((o) => o.status === 'CANCELLED');

    // Enriquecer productos con ubicación y configuración de peso
    const allProdIds = new Set<string>();
    for (const o of allBatchOrders) {
      const items = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
      for (const it of items) {
        if (typeof it.productId === 'string') allProdIds.add(it.productId);
      }
    }
    const dbProducts = allProdIds.size > 0
      ? await prisma.product.findMany({
          where: { tenantId, id: { in: Array.from(allProdIds) } },
          select: {
            id: true,
            name: true,
            unit: true,
            sellByWeight: true,
            sellByPieceVariableWeight: true,
            estimatedPieceWeight: true,
            stockWeightKg: true,
            maxWeightMarginGrams: true,
            storageLocation: true,
          },
        })
      : [];
    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

    // Deuda actual + tickets impagos de todos los clientes de la ruta
    const clientIds = Array.from(
      new Set([
        ...route.stops.map((s) => s.clientId).filter((id): id is string => Boolean(id)),
        ...orders.map((o) => o.clientId).filter((id): id is string => Boolean(id)),
      ]),
    );
    const creditAccounts = clientIds.length > 0
      ? await prisma.creditAccount.findMany({
          where: { tenantId, clientId: { in: clientIds } },
          include: {
            movements: {
              orderBy: { createdAt: 'desc' },
              take: 25,
            },
          },
        })
      : [];
    const creditByClient = new Map(
      creditAccounts.map((ca) => [
        ca.clientId,
        {
          creditAccountId: ca.id,
          balance: Number(ca.balance),
          creditLimit: ca.limit != null ? Number(ca.limit) : null,
          lastActivityAt: ca.updatedAt,
          recentMovements: ca.movements.map((m) => ({
            id: m.id,
            type: m.type,
            amount: Number(m.amount),
            description: m.description,
            saleId: m.saleId,
            createdAt: m.createdAt,
          })),
        },
      ]),
    );

    type SummaryRow = {
      productId: string;
      name: string;
      unit: string;
      storageLocation: string;
      isWeighable: boolean;
      sellByPieceVariableWeight: boolean;
      totalQty: number;
      totalEstimatedWeight: number;
      totalActualWeight: number;
      weighedCount: number;
      orderCount: number;
    };
    const fullMap = new Map<string, SummaryRow>();
    const weighableMap = new Map<string, SummaryRow>();
    const nonWeighableMap = new Map<string, SummaryRow>();

    const extractSheetConfirmations = (history: unknown) => {
      const list = Array.isArray(history) ? (history as Array<Record<string, any>>) : [];
      let weighablesConfirmedAt: string | null = null;
      let weighablesConfirmedBy: string | null = null;
      let nonWeighablesConfirmedAt: string | null = null;
      let nonWeighablesConfirmedBy: string | null = null;
      for (const entry of list) {
        if (entry?.action === 'SHEET_CONFIRMED_WEIGHABLES' || entry?.action === 'CONFIRMED') {
          weighablesConfirmedAt = typeof entry.at === 'string' ? entry.at : weighablesConfirmedAt;
          weighablesConfirmedBy = typeof entry.actor === 'string' ? entry.actor : weighablesConfirmedBy;
        }
        if (entry?.action === 'SHEET_CONFIRMED_NON_WEIGHABLES' || entry?.action === 'CONFIRMED') {
          nonWeighablesConfirmedAt = typeof entry.at === 'string' ? entry.at : nonWeighablesConfirmedAt;
          nonWeighablesConfirmedBy = typeof entry.actor === 'string' ? entry.actor : nonWeighablesConfirmedBy;
        }
      }
      return {
        weighablesConfirmedAt,
        weighablesConfirmedBy,
        nonWeighablesConfirmedAt,
        nonWeighablesConfirmedBy,
      };
    };

    const enrichedOrders = orders.map((o) => {
      const rawItems = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
      const items = rawItems.map((it, idx) => {
        const prod = typeof it.productId === 'string' ? prodMap.get(it.productId) : undefined;
        const isWeighable = Boolean(it.sellByWeight || it.sellByPieceVariableWeight || prod?.sellByWeight || prod?.sellByPieceVariableWeight);
        const isPieceVar = Boolean(it.sellByPieceVariableWeight || prod?.sellByPieceVariableWeight);
        const loc = (it.storageLocation || prod?.storageLocation || 'General') as string;
        const qty = Number(it.quantity ?? 0);
        const estWeight = it.estimatedWeight != null
          ? Number(it.estimatedWeight)
          : isPieceVar && prod?.estimatedPieceWeight
            ? Math.round(qty * Number(prod.estimatedPieceWeight) * 1000) / 1000
            : isWeighable
              ? qty
              : null;
        const actWeight = it.actualWeight != null ? Number(it.actualWeight) : null;

        const key = `${it.productId ?? it.name}::${loc}`;
        const bump = (map: Map<string, SummaryRow>) => {
          const prev = map.get(key) ?? {
            productId: String(it.productId ?? ''),
            name: String(it.name ?? prod?.name ?? 'Producto'),
            unit: String(it.unit ?? prod?.unit ?? 'u'),
            storageLocation: loc,
            isWeighable,
            sellByPieceVariableWeight: isPieceVar,
            totalQty: 0,
            totalEstimatedWeight: 0,
            totalActualWeight: 0,
            weighedCount: 0,
            orderCount: 0,
          };
          prev.totalQty += qty;
          if (estWeight != null) prev.totalEstimatedWeight += estWeight;
          if (actWeight != null) {
            prev.totalActualWeight += actWeight;
            prev.weighedCount += 1;
          }
          prev.orderCount += 1;
          map.set(key, prev);
        };
        bump(fullMap);
        if (isWeighable) bump(weighableMap);
        else bump(nonWeighableMap);

        return {
          index: idx,
          productId: it.productId ?? null,
          name: String(it.name ?? prod?.name ?? 'Producto'),
          quantity: qty,
          unit: String(it.unit ?? prod?.unit ?? 'u'),
          unitPrice: Number(it.unitPrice ?? 0),
          subtotal: Number(it.subtotal ?? 0),
          isWeighable,
          sellByPieceVariableWeight: isPieceVar,
          pieceCount: it.pieceCount != null ? Number(it.pieceCount) : (isPieceVar ? Math.round(qty) : null),
          estimatedWeight: estWeight,
          actualWeight: actWeight,
          avgPurchasePieceWeight: prod?.estimatedPieceWeight != null ? Number(prod.estimatedPieceWeight) : null,
          stockWeightKg: prod?.stockWeightKg != null ? Number(prod.stockWeightKg) : null,
          maxWeightMarginGrams: prod?.maxWeightMarginGrams ?? null,
          storageLocation: loc,
          weighingNotes: typeof it.weighingNotes === 'string' ? it.weighingNotes : null,
          weighedByName: typeof it.weighedByName === 'string' ? it.weighedByName : (actWeight != null ? o.weighedByName ?? null : null),
          weighedAt: typeof it.weighedAt === 'string' ? it.weighedAt : (actWeight != null && o.weighedAt ? o.weighedAt.toISOString() : null),
          prepared: Boolean(it.prepared),
          preparedByName: typeof it.preparedByName === 'string' ? it.preparedByName : null,
          preparedAt: typeof it.preparedAt === 'string' ? it.preparedAt : null,
        };
      });

      const weighableItems = items.filter((it) => it.isWeighable);
      const nonWeighableItems = items.filter((it) => !it.isWeighable);
      const hasWeighables = weighableItems.length > 0;
      const hasNonWeighables = nonWeighableItems.length > 0;
      const weighablesFilled = !hasWeighables || weighableItems.every((it) => it.actualWeight != null && it.actualWeight > 0);
      const nonWeighablesFilled = !hasNonWeighables || nonWeighableItems.every((it) => it.prepared);
      const sheetConf = extractSheetConfirmations(o.auditHistory);
      const weighablesConfirmed = !hasWeighables || Boolean(sheetConf.weighablesConfirmedAt);
      const nonWeighablesConfirmed = !hasNonWeighables || Boolean(sheetConf.nonWeighablesConfirmedAt);
      const weighablesComplete = weighablesFilled && weighablesConfirmed;
      const nonWeighablesComplete = nonWeighablesFilled && nonWeighablesConfirmed;
      const isReadyForRouteSheet = items.length > 0 && weighablesComplete && nonWeighablesComplete;

      return {
        id: o.id,
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        deliveryAddress: o.deliveryAddress,
        clientId: o.clientId,
        status: o.status,
        weighingStatus: o.weighingStatus,
        weighedAt: o.weighedAt,
        weighedByName: o.weighedByName,
        confirmedAt: o.confirmedAt,
        confirmedByName: o.confirmedByName,
        weighablesConfirmedAt: sheetConf.weighablesConfirmedAt,
        weighablesConfirmedBy: sheetConf.weighablesConfirmedBy,
        nonWeighablesConfirmedAt: sheetConf.nonWeighablesConfirmedAt,
        nonWeighablesConfirmedBy: sheetConf.nonWeighablesConfirmedBy,
        auditHistory: Array.isArray(o.auditHistory) ? o.auditHistory : [],
        notes: o.notes,
        total: Number(o.total),
        createdAt: o.createdAt,
        items,
        hasWeighables,
        hasNonWeighables,
        weighablesFilled,
        nonWeighablesFilled,
        weighablesConfirmed,
        nonWeighablesConfirmed,
        weighablesComplete,
        nonWeighablesComplete,
        isReadyForRouteSheet,
        depositBatchId: o.depositBatchId ?? null,
        driverCollectionReport: o.driverCollectionReport ?? null,
        clientCredit: o.clientId ? (creditByClient.get(o.clientId) ?? null) : null,
      };
    });

    const cancelledOrders = cancelledRawOrders.map((o) => {
      const rawItems = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
      const items = rawItems.map((it, idx) => {
        const prod = typeof it.productId === 'string' ? prodMap.get(it.productId) : undefined;
        const isWeighable = Boolean(it.sellByWeight || it.sellByPieceVariableWeight || prod?.sellByWeight || prod?.sellByPieceVariableWeight);
        const isPieceVar = Boolean(it.sellByPieceVariableWeight || prod?.sellByPieceVariableWeight);
        const loc = (it.storageLocation || prod?.storageLocation || 'General') as string;
        const qty = Number(it.quantity ?? 0);
        const actWeight = it.actualWeight != null ? Number(it.actualWeight) : null;
        return {
          index: idx,
          productId: it.productId ?? null,
          name: String(it.name ?? prod?.name ?? 'Producto'),
          quantity: qty,
          unit: String(it.unit ?? prod?.unit ?? 'u'),
          unitPrice: Number(it.unitPrice ?? 0),
          subtotal: Number(it.subtotal ?? 0),
          isWeighable,
          sellByPieceVariableWeight: isPieceVar,
          pieceCount: it.pieceCount != null ? Number(it.pieceCount) : (isPieceVar ? Math.round(qty) : null),
          estimatedWeight: it.estimatedWeight != null ? Number(it.estimatedWeight) : null,
          actualWeight: actWeight,
          maxWeightMarginGrams: prod?.maxWeightMarginGrams ?? null,
          storageLocation: loc,
          weighingNotes: typeof it.weighingNotes === 'string' ? it.weighingNotes : null,
          weighedByName: typeof it.weighedByName === 'string' ? it.weighedByName : null,
          weighedAt: typeof it.weighedAt === 'string' ? it.weighedAt : null,
          prepared: Boolean(it.prepared),
          preparedByName: typeof it.preparedByName === 'string' ? it.preparedByName : null,
          preparedAt: typeof it.preparedAt === 'string' ? it.preparedAt : null,
        };
      });
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        deliveryAddress: o.deliveryAddress,
        clientId: o.clientId,
        status: o.status,
        weighingStatus: o.weighingStatus,
        weighedAt: o.weighedAt,
        weighedByName: o.weighedByName,
        confirmedAt: o.confirmedAt,
        confirmedByName: o.confirmedByName,
        cancelledAt: o.cancelledAt,
        cancelledByName: o.cancelledByName,
        cancelReason: o.cancelReason,
        auditHistory: Array.isArray(o.auditHistory) ? o.auditHistory : [],
        notes: o.notes,
        total: Number(o.total),
        createdAt: o.createdAt,
        items,
        hasWeighables: items.some((i) => i.isWeighable),
        hasNonWeighables: items.some((i) => !i.isWeighable),
        depositBatchId: o.depositBatchId ?? null,
        driverCollectionReport: o.driverCollectionReport ?? null,
        clientCredit: o.clientId ? (creditByClient.get(o.clientId) ?? null) : null,
      };
    });

    const sortByLocation = (a: SummaryRow, b: SummaryRow) =>
      a.storageLocation.localeCompare(b.storageLocation, 'es') || a.name.localeCompare(b.name, 'es');

    res.json({
      route: {
        ...route,
        stops: route.stops.map((s) => ({
          ...s,
          amountToCollect: s.amountToCollect != null ? Number(s.amountToCollect) : null,
          clientCredit: s.clientId ? (creditByClient.get(s.clientId) ?? null) : null,
        })),
      },
      batch: activeBatch
        ? {
            id: activeBatch.id,
            batchNumber: activeBatch.batchNumber,
            status: activeBatch.status,
            createdAt: activeBatch.createdAt,
            createdByName: activeBatch.createdByName,
            confirmedAt: activeBatch.confirmedAt,
            confirmedByName: activeBatch.confirmedByName,
            closedAt: activeBatch.closedAt,
            closedByName: activeBatch.closedByName,
            hasCompletedSheet: Boolean(activeBatch.completedSheetUrl),
            completedSheetName: activeBatch.completedSheetName,
            completedSheetMime: activeBatch.completedSheetMime,
            completedSheetUploadedBy: activeBatch.completedSheetUploadedBy,
            completedSheetUploadedAt: activeBatch.completedSheetUploadedAt,
          }
        : null,
      myRoles,
      orders: enrichedOrders,
      cancelledOrders,
      weighableSummary: Array.from(weighableMap.values()).sort(sortByLocation),
      nonWeighableSummary: Array.from(nonWeighableMap.values()).sort(sortByLocation),
      fullSummary: Array.from(fullMap.values()).sort(sortByLocation),
    });
  } catch (err) {
    console.error('[GET /api/routes/:id/load-sheet]', err);
    res.status(500).json({ error: 'Error al generar la hoja de carga' });
  }
});

// PATCH /api/routes/:id/orders/:orderId/weigh — Cargar pesos reales en depósito y recalcular total en vivo
router.patch('/:id/orders/:orderId/weigh', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const parsed = z.object({
      items: z.array(z.object({
        index: z.number().int().min(0),
        actualWeight: z.number().positive().max(100000),
        notes: z.string().trim().max(160).optional().nullable(),
      })).min(1),
    }).parse(req.body);

    const [route, order, actor] = await Promise.all([
      prisma.deliveryRoute.findFirst({
        where: { id: req.params.id, tenantId, deletedAt: null },
        select: { id: true, assignedUserId: true, depositUserIds: true },
      }),
      prisma.menuOrder.findFirst({ where: { id: req.params.orderId, tenantId } }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    ]);
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }
    const rolesW = getRouteUserRoles(route, userId, role);
    if (!rolesW.isAdmin && !rolesW.isDeposit) {
      res.status(403).json({ error: 'Solo los empleados de depósito asignados o el administrador pueden cargar pesos.' });
      return;
    }
    if (!order) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }
    if (order.status === 'CANCELLED' || order.status === 'DELIVERED' || order.saleId) {
      res.status(409).json({ error: 'No se pueden cargar pesos en un pedido cancelado, entregado o ya cobrado.' });
      return;
    }
    if (order.depositBatchId) {
      const b = await prisma.depositBatch.findFirst({ where: { id: order.depositBatchId, tenantId }, select: { status: true } });
      if (b && b.status !== 'OPEN') {
        res.status(409).json({ error: 'La Hoja de Depósito de este pedido ya fue cerrada o cancelada.' });
        return;
      }
    }

    const existingHistoryW = Array.isArray(order.auditHistory) ? (order.auditHistory as Array<Record<string, any>>) : [];
    const weighSheetLocked = existingHistoryW.some(
      (h) => h?.action === 'SHEET_CONFIRMED_WEIGHABLES' || h?.action === 'CONFIRMED',
    );
    if (weighSheetLocked) {
      res.status(409).json({ error: 'La Hoja de Pesables de este pedido ya fue confirmada y cerrada.' });
      return;
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const actorName = actor?.name ?? 'Depósito';

    const rawItems = Array.isArray(order.items) ? [...(order.items as Array<Record<string, any>>)] : [];
    const weightMap = new Map(parsed.items.map((w) => [w.index, w]));
    const weightDeltasByProduct = new Map<string, number>();
    const updatedItems = rawItems.map((it, idx) => {
      const w = weightMap.get(idx);
      if (!w) return it;
      const unitPrice = Number(it.unitPrice ?? 0);
      const prevWeight = it.actualWeight != null && Number(it.actualWeight) > 0 ? Number(it.actualWeight) : 0;
      const nextWeight = Math.round(w.actualWeight * 1000) / 1000;
      const delta = Math.round((nextWeight - prevWeight) * 1000) / 1000;
      if (typeof it.productId === 'string' && it.productId && delta !== 0) {
        weightDeltasByProduct.set(
          it.productId,
          Math.round(((weightDeltasByProduct.get(it.productId) ?? 0) + delta) * 1000) / 1000,
        );
      }
      const nextSubtotal = Math.round(unitPrice * nextWeight * 100) / 100;
      return {
        ...it,
        actualWeight: nextWeight,
        subtotal: nextSubtotal,
        weighedByName: actorName,
        weighedById: userId,
        weighedAt: nowIso,
        ...(w.notes !== undefined ? { weighingNotes: w.notes || null } : {}),
      };
    });

    const nextTotal = Math.round(
      updatedItems.reduce((acc, it) => acc + Number(it.subtotal ?? 0), 0) * 100,
    ) / 100;

    const prevHistory = Array.isArray(order.auditHistory) ? (order.auditHistory as Array<Record<string, any>>) : [];
    const nextHistory = [
      ...prevHistory,
      {
        at: nowIso,
        action: 'WEIGHED',
        actor: actorName,
        detail: `Pesos reales cargados (${parsed.items.length} ítem/s) · Total actualizado: $${Math.round(nextTotal).toLocaleString('es-AR')}`,
      },
    ];

    const updatedOrder = await prisma.$transaction(async (tx) => {
      const o = await tx.menuOrder.update({
        where: { id: order.id },
        data: {
          items: updatedItems as any,
          total: nextTotal,
          weighingStatus: 'WEIGHED',
          weighedAt: now,
          weighedByName: actorName,
          ...(order.status === 'PENDING' ? { status: 'PREPARING' } : {}),
          auditHistory: nextHistory as any,
        },
      });
      await tx.deliveryRouteStop.updateMany({
        where: { tenantId, routeId: req.params.id, orderId: order.id },
        data: { amountToCollect: nextTotal },
      });
      // Si el producto lleva control de stock en kg (cargado en Compras), descontar los kg pesados
      for (const [prodId, deltaKg] of weightDeltasByProduct.entries()) {
        const p = await tx.product.findFirst({
          where: { id: prodId, tenantId },
          select: { id: true, stockWeightKg: true },
        });
        if (p && p.stockWeightKg != null) {
          const nextKg = Math.max(0, Math.round((Number(p.stockWeightKg) - deltaKg) * 1000) / 1000);
          await tx.product.update({
            where: { id: p.id },
            data: { stockWeightKg: nextKg },
          });
        }
      }
      return o;
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: order.id, actorId: userId });
    res.json({ order: { ...updatedOrder, total: Number(updatedOrder.total) } });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Pesos inválidos' }); return; }
    console.error('[PATCH /api/routes/:id/orders/:orderId/weigh]', err);
    res.status(500).json({ error: 'No se pudieron guardar los pesos reales' });
  }
});

// PATCH /api/routes/:id/orders/:orderId/prepare-items — Marcar ítems no pesables como preparados con trazabilidad por empleado
router.patch('/:id/orders/:orderId/prepare-items', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const parsed = z.object({
      items: z.array(z.object({
        index: z.number().int().min(0),
        prepared: z.boolean(),
      })).min(1),
    }).parse(req.body);

    const [route, order, actor] = await Promise.all([
      prisma.deliveryRoute.findFirst({
        where: { id: req.params.id, tenantId, deletedAt: null },
        select: { id: true, assignedUserId: true, depositUserIds: true },
      }),
      prisma.menuOrder.findFirst({ where: { id: req.params.orderId, tenantId } }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    ]);
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }
    const rolesP = getRouteUserRoles(route, userId, role);
    if (!rolesP.isAdmin && !rolesP.isDeposit) {
      res.status(403).json({ error: 'Solo los empleados de depósito asignados o el administrador pueden marcar ítems preparados.' });
      return;
    }
    if (!order) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }
    if (order.status === 'CANCELLED' || order.status === 'DELIVERED' || order.saleId) {
      res.status(409).json({ error: 'No se pueden modificar ítems en un pedido cancelado, entregado o ya cobrado.' });
      return;
    }
    if (order.depositBatchId) {
      const b = await prisma.depositBatch.findFirst({ where: { id: order.depositBatchId, tenantId }, select: { status: true } });
      if (b && b.status !== 'OPEN') {
        res.status(409).json({ error: 'La Hoja de Depósito de este pedido ya fue cerrada o cancelada.' });
        return;
      }
    }

    const existingHistoryP = Array.isArray(order.auditHistory) ? (order.auditHistory as Array<Record<string, any>>) : [];
    const nonWeighSheetLocked = existingHistoryP.some(
      (h) => h?.action === 'SHEET_CONFIRMED_NON_WEIGHABLES' || h?.action === 'CONFIRMED',
    );
    if (nonWeighSheetLocked) {
      res.status(409).json({ error: 'La Hoja de No Pesables de este pedido ya fue confirmada y cerrada.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const actorName = actor?.name ?? 'Depósito';
    const rawItems = Array.isArray(order.items) ? [...(order.items as Array<Record<string, any>>)] : [];
    const prepMap = new Map(parsed.items.map((p) => [p.index, p.prepared]));
    const changedLabels: string[] = [];

    const updatedItems = rawItems.map((it, idx) => {
      if (!prepMap.has(idx)) return it;
      const prepared = Boolean(prepMap.get(idx));
      changedLabels.push(`${prepared ? '✓' : '✗'} ${String(it.name ?? 'Producto')}`);
      return {
        ...it,
        prepared,
        preparedByName: prepared ? actorName : null,
        preparedById: prepared ? userId : null,
        preparedAt: prepared ? nowIso : null,
      };
    });

    const prevHistory = Array.isArray(order.auditHistory) ? (order.auditHistory as Array<Record<string, any>>) : [];
    const nextHistory = [
      ...prevHistory,
      {
        at: nowIso,
        action: 'PREPARED_ITEMS',
        actor: actorName,
        detail: `No pesables actualizados: ${changedLabels.join(', ')}`,
      },
    ];

    const updatedOrder = await prisma.menuOrder.update({
      where: { id: order.id },
      data: {
        items: updatedItems as any,
        ...(order.status === 'PENDING' ? { status: 'PREPARING' } : {}),
        auditHistory: nextHistory as any,
      },
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: order.id, actorId: userId });
    res.json({ order: { ...updatedOrder, total: Number(updatedOrder.total) } });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[PATCH /api/routes/:id/orders/:orderId/prepare-items]', err);
    res.status(500).json({ error: 'No se pudo actualizar el estado de preparación' });
  }
});

// POST /api/routes/:id/confirm-sheet — Solo Admin confirma Hoja de Pesables o No Pesables; al confirmar ambas se desbloquea Hoja de Ruta y pasa a READY
router.post('/:id/confirm-sheet', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (role !== 'ADMIN' && role !== 'FRANCHISE_ADMIN') {
      res.status(403).json({ error: 'Solo el administrador puede confirmar las hojas de depósito' });
      return;
    }

    const parsed = z.object({
      sheetType: z.enum(['WEIGHABLES', 'NON_WEIGHABLES']),
      orderIds: z.array(z.string().min(1)).min(1),
    }).parse(req.body);

    const route = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const [orders, actor] = await Promise.all([
      prisma.menuOrder.findMany({
        where: {
          tenantId,
          id: { in: parsed.orderIds },
          status: { not: 'CANCELLED' },
        },
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    ]);

    if (orders.length === 0) {
      res.status(404).json({ error: 'No se encontraron pedidos válidos para confirmar' });
      return;
    }

    // Enriquecer productos para saber con exactitud qué ítems son pesables vs no pesables
    const allProdIds = new Set<string>();
    for (const o of orders) {
      const items = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
      for (const it of items) {
        if (typeof it.productId === 'string') allProdIds.add(it.productId);
      }
    }
    const dbProds = allProdIds.size > 0
      ? await prisma.product.findMany({
          where: { tenantId, id: { in: Array.from(allProdIds) } },
          select: { id: true, sellByWeight: true, sellByPieceVariableWeight: true },
        })
      : [];
    const prodMap = new Map(dbProds.map((p) => [p.id, p]));

    const now = new Date();
    const nowIso = now.toISOString();
    const actorName = actor?.name ?? 'Administrador';
    const actionKey = parsed.sheetType === 'WEIGHABLES' ? 'SHEET_CONFIRMED_WEIGHABLES' : 'SHEET_CONFIRMED_NON_WEIGHABLES';
    const sheetLabel = parsed.sheetType === 'WEIGHABLES' ? 'Hoja de Pesables' : 'Hoja de No Pesables';

    // Validar que todos los ítems de la hoja a confirmar estén completos
    for (const o of orders) {
      const rawItems = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
      const weighItems = rawItems.filter((it) => {
        const prod = typeof it.productId === 'string' ? prodMap.get(it.productId) : undefined;
        return Boolean(it.sellByWeight || it.sellByPieceVariableWeight || prod?.sellByWeight || prod?.sellByPieceVariableWeight);
      });
      const nonWeighItems = rawItems.filter((it) => {
        const prod = typeof it.productId === 'string' ? prodMap.get(it.productId) : undefined;
        return !Boolean(it.sellByWeight || it.sellByPieceVariableWeight || prod?.sellByWeight || prod?.sellByPieceVariableWeight);
      });

      if (parsed.sheetType === 'WEIGHABLES') {
        const missing = weighItems.filter((it) => !(Number(it.actualWeight) > 0));
        if (missing.length > 0) {
          res.status(400).json({
            error: `Falta cargar el peso real de ${missing.length} producto(s) en el Pedido #${String(o.orderNumber).padStart(3, '0')} antes de confirmar.`,
          });
          return;
        }
      } else {
        const missing = nonWeighItems.filter((it) => !Boolean(it.prepared));
        if (missing.length > 0) {
          res.status(400).json({
            error: `Falta marcar ${missing.length} producto(s) no pesable(s) en el Pedido #${String(o.orderNumber).padStart(3, '0')} antes de confirmar.`,
          });
          return;
        }
      }
    }

    let closedCount = 0;
    await prisma.$transaction(
      orders.map((o) => {
        const rawItems = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
        const hasWeigh = rawItems.some((it) => {
          const prod = typeof it.productId === 'string' ? prodMap.get(it.productId) : undefined;
          return Boolean(it.sellByWeight || it.sellByPieceVariableWeight || prod?.sellByWeight || prod?.sellByPieceVariableWeight);
        });
        const hasNonWeigh = rawItems.some((it) => {
          const prod = typeof it.productId === 'string' ? prodMap.get(it.productId) : undefined;
          return !Boolean(it.sellByWeight || it.sellByPieceVariableWeight || prod?.sellByWeight || prod?.sellByPieceVariableWeight);
        });

        const prevHistory = Array.isArray(o.auditHistory) ? (o.auditHistory as Array<Record<string, any>>) : [];
        const alreadyHasAction = prevHistory.some((h) => h?.action === actionKey || h?.action === 'CONFIRMED');
        const nextHistory = alreadyHasAction
          ? prevHistory
          : [
              ...prevHistory,
              {
                at: nowIso,
                action: actionKey,
                actor: actorName,
                detail: `${sheetLabel} confirmada y cerrada en ruta "${route.name}"`,
              },
            ];

        const weighConfirmedNow = !hasWeigh || nextHistory.some((h) => h?.action === 'SHEET_CONFIRMED_WEIGHABLES' || h?.action === 'CONFIRMED');
        const nonWeighConfirmedNow = !hasNonWeigh || nextHistory.some((h) => h?.action === 'SHEET_CONFIRMED_NON_WEIGHABLES' || h?.action === 'CONFIRMED');
        const bothConfirmed = weighConfirmedNow && nonWeighConfirmedNow;
        if (bothConfirmed) closedCount++;

        const nextStatus =
          o.status === 'DELIVERED' || o.status === 'CANCELLED'
            ? o.status
            : bothConfirmed
              ? 'READY'
              : o.status === 'PENDING'
                ? 'PREPARING'
                : o.status;

        return prisma.menuOrder.update({
          where: { id: o.id },
          data: {
            status: nextStatus,
            ...(bothConfirmed
              ? {
                  weighingStatus: 'CONFIRMED',
                  confirmedAt: o.confirmedAt ?? now,
                  confirmedByName: o.confirmedByName ?? actorName,
                }
              : {}),
            auditHistory: nextHistory as any,
          },
        });
      }),
    );

    // Si los pedidos confirmados pertenecen a un DepositBatch y todos los pedidos de ese lote ya quedaron confirmados, pasarlo a DISPATCHED
    const affectedBatchIds = Array.from(
      new Set(orders.map((o) => o.depositBatchId).filter((id): id is string => Boolean(id))),
    );
    for (const bId of affectedBatchIds) {
      const batchOrders = await prisma.menuOrder.findMany({
        where: { tenantId, depositBatchId: bId, status: { not: 'CANCELLED' } },
        select: { weighingStatus: true },
      });
      if (batchOrders.length > 0 && batchOrders.every((bo) => bo.weighingStatus === 'CONFIRMED')) {
        await prisma.depositBatch.updateMany({
          where: { id: bId, tenantId, status: 'OPEN' },
          data: {
            status: 'DISPATCHED',
            confirmedAt: now,
            confirmedByName: actorName,
          },
        });
      }
    }

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: route.id, actorId: userId });
    res.json({
      confirmedCount: orders.length,
      closedCount,
      sheetType: parsed.sheetType,
      confirmedBy: actorName,
      confirmedAt: nowIso,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[POST /api/routes/:id/confirm-sheet]', err);
    res.status(500).json({ error: 'No se pudo confirmar la hoja de depósito' });
  }
});

// POST /api/routes/:id/confirm-load — Admin confirma los pesos y habilita Hoja de Ruta definitiva y proformas
router.post('/:id/confirm-load', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (role !== 'ADMIN' && role !== 'FRANCHISE_ADMIN') {
      res.status(403).json({ error: 'Solo administradores pueden confirmar la carga de la ruta' });
      return;
    }
    const route = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { stops: { select: { orderId: true } } },
    });
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const batchIdFilter = typeof req.body?.batchId === 'string' && req.body.batchId.trim()
      ? req.body.batchId.trim()
      : null;

    const stopOrderIds = route.stops.map((s) => s.orderId).filter((id): id is string => Boolean(id));
    const [orders, actor] = await Promise.all([
      prisma.menuOrder.findMany({
        where: {
          tenantId,
          status: { notIn: ['CANCELLED', 'DELIVERED'] },
          ...(batchIdFilter
            ? { depositBatchId: batchIdFilter }
            : {
                OR: [
                  { routeId: route.id },
                  ...(stopOrderIds.length > 0 ? [{ id: { in: stopOrderIds } }] : []),
                ],
              }),
        },
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    ]);

    if (orders.length === 0) {
      res.status(400).json({ error: 'No hay pedidos activos para confirmar en esta carga.' });
      return;
    }

    // Validar que todos los ítems pesables tengan peso real y los no pesables estén preparados
    const allPIds = new Set<string>();
    for (const o of orders) {
      const items = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
      for (const it of items) if (typeof it.productId === 'string') allPIds.add(it.productId);
    }
    const dbProdsLoad = allPIds.size > 0
      ? await prisma.product.findMany({
          where: { tenantId, id: { in: Array.from(allPIds) } },
          select: { id: true, sellByWeight: true, sellByPieceVariableWeight: true },
        })
      : [];
    const prodMapLoad = new Map(dbProdsLoad.map((p) => [p.id, p]));
    for (const o of orders) {
      const items = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
      for (const it of items) {
        const prod = typeof it.productId === 'string' ? prodMapLoad.get(it.productId) : undefined;
        const isWeigh = Boolean(it.sellByWeight || it.sellByPieceVariableWeight || prod?.sellByWeight || prod?.sellByPieceVariableWeight);
        if (isWeigh && !(Number(it.actualWeight) > 0)) {
          res.status(400).json({
            error: `Falta cargar el peso real de "${it.name ?? 'un producto'}" en el Pedido #${String(o.orderNumber).padStart(3, '0')}.`,
          });
          return;
        }
        if (!isWeigh && !Boolean(it.prepared)) {
          res.status(400).json({
            error: `Falta marcar como preparado "${it.name ?? 'un producto'}" en el Pedido #${String(o.orderNumber).padStart(3, '0')}.`,
          });
          return;
        }
      }
    }

    const now = new Date();
    const actorName = actor?.name ?? 'Administrador';
    await prisma.$transaction(
      orders.map((o) => {
        const prevHistory = Array.isArray(o.auditHistory) ? (o.auditHistory as Array<Record<string, any>>) : [];
        return prisma.menuOrder.update({
          where: { id: o.id },
          data: {
            weighingStatus: 'CONFIRMED',
            confirmedAt: now,
            confirmedByName: actorName,
            auditHistory: [
              ...prevHistory,
              {
                at: now.toISOString(),
                action: 'CONFIRMED',
                actor: actorName,
                detail: `Carga confirmada para salida en ruta "${route.name}"`,
              },
            ] as any,
          },
        });
      }),
    );

    // Si los pedidos confirmados pertenecen a un DepositBatch y todos los pedidos de ese lote ya quedaron confirmados, pasarlo a DISPATCHED
    const affectedBatchIds = Array.from(
      new Set(orders.map((o) => o.depositBatchId).filter((id): id is string => Boolean(id))),
    );
    for (const bId of affectedBatchIds) {
      const batchOrders = await prisma.menuOrder.findMany({
        where: { tenantId, depositBatchId: bId, status: { not: 'CANCELLED' } },
        select: { weighingStatus: true },
      });
      if (batchOrders.length > 0 && batchOrders.every((bo) => bo.weighingStatus === 'CONFIRMED')) {
        await prisma.depositBatch.updateMany({
          where: { id: bId, tenantId, status: 'OPEN' },
          data: {
            status: 'DISPATCHED',
            confirmedAt: now,
            confirmedByName: actorName,
          },
        });
      }
    }

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: route.id, actorId: userId });
    res.json({ ok: true, confirmedCount: orders.length });
  } catch (err) {
    console.error('[POST /api/routes/:id/confirm-load]', err);
    res.status(500).json({ error: 'No se pudo confirmar la carga' });
  }
});

// DELETE /api/routes/:id — Soft delete
// POST /api/routes/:id/stops/:stopId/collect — Cobrar y entregar parada directo desde Hojas de Ruta (ADMIN y EMPLOYEE)
const collectStopSchema = z.object({
  payments: z.array(z.object({
    method: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT_ACCOUNT']),
    amount: z.number().positive('El monto debe ser mayor a 0'),
    reference: z.string().trim().max(120).optional().nullable(),
  })).min(1, 'Seleccioná al menos un medio de pago').max(4),
  notes: z.string().trim().max(300).optional().nullable(),
});

router.post('/:id/stops/:stopId/collect', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (role !== 'ADMIN' && role !== 'FRANCHISE_ADMIN') {
      res.status(403).json({ error: 'Solo el administrador puede registrar cobros en rutas' });
      return;
    }
    const parsed = collectStopSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos de cobro inválidos' });
      return;
    }
    const { payments, notes } = parsed.data;

    const [tenant, stop] = await Promise.all([
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { disabledPaymentMethods: true },
      }),
      prisma.deliveryRouteStop.findFirst({
        where: { id: req.params.stopId, routeId: req.params.id, tenantId },
      }),
    ]);

    if (!stop) {
      res.status(404).json({ error: 'Parada no encontrada' });
      return;
    }

    if (stop.status === 'COMPLETED') {
      res.status(409).json({ error: 'Esta parada ya fue cobrada y completada anteriormente.' });
      return;
    }

    const disabledSet = new Set(tenant?.disabledPaymentMethods ?? []);
    const METHOD_LABELS: Record<string, string> = {
      CASH: 'Efectivo',
      CARD: 'Tarjeta',
      TRANSFER: 'Transferencia',
      CREDIT_ACCOUNT: 'Cuenta Corriente',
    };
    for (const p of payments) {
      if (disabledSet.has(p.method)) {
        res.status(400).json({
          error: `El medio de pago "${METHOD_LABELS[p.method] ?? p.method}" está deshabilitado en Configuración.`,
        });
        return;
      }
    }

    const linkedOrder = stop.orderId
      ? await prisma.menuOrder.findFirst({
          where: { id: stop.orderId, tenantId },
        })
      : null;

    if (linkedOrder?.saleId) {
      res.status(409).json({ error: 'Este pedido ya fue cobrado anteriormente.' });
      return;
    }

    const expectedTotal = Math.round(
      Number(linkedOrder ? linkedOrder.total : (stop.amountToCollect ?? 0)) * 100,
    ) / 100;
    if (expectedTotal <= 0) {
      res.status(400).json({ error: 'Esta parada no tiene un monto pendiente para cobrar.' });
      return;
    }

    const paidTotal = Math.round(payments.reduce((acc, p) => acc + Number(p.amount), 0) * 100) / 100;
    if (Math.abs(paidTotal - expectedTotal) > 0.05) {
      res.status(400).json({
        error: `La suma de los pagos ($${paidTotal.toFixed(2)}) debe coincidir con el total a cobrar ($${expectedTotal.toFixed(2)}).`,
      });
      return;
    }

    const resolvedClientId = linkedOrder?.clientId ?? stop.clientId ?? null;
    const primaryMethod = payments.length === 1 ? payments[0].method : 'MIXED';
    const salePaymentMethod: 'CASH' | 'CARD' | 'TRANSFER' =
      payments.length === 1 && (payments[0].method === 'CASH' || payments[0].method === 'CARD' || payments[0].method === 'TRANSFER')
        ? payments[0].method
        : 'CASH';

    const openRegister = await prisma.cashRegister.findFirst({
      where: { tenantId, status: 'OPEN' },
      orderBy: { openedAt: 'desc' },
      select: { id: true },
    });

    const result = await prisma.$transaction(async (tx) => {
      // Reclamo atómico de la parada (impide doble cobro por doble tap / concurrencia)
      const claimedStop = await tx.deliveryRouteStop.updateMany({
        where: { id: stop.id, tenantId, status: { not: 'COMPLETED' } },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
      if (claimedStop.count === 0) {
        throw new Error('STOP_ALREADY_COMPLETED');
      }

      for (const pay of payments) {
        if (pay.method === 'CREDIT_ACCOUNT') {
          if (!resolvedClientId) {
            throw new Error('CREDIT_NO_CLIENT');
          }
          const creditAcc = await tx.creditAccount.findFirst({
            where: { tenantId, clientId: resolvedClientId },
          });
          if (!creditAcc) {
            throw new Error('CREDIT_NOT_ENABLED');
          }
          const nextBal = Math.round((Number(creditAcc.balance) + Number(pay.amount)) * 100) / 100;
          if (Number(creditAcc.limit) > 0 && nextBal > Number(creditAcc.limit)) {
            throw new Error(`CREDIT_LIMIT:${nextBal.toFixed(2)}:${Number(creditAcc.limit).toFixed(2)}`);
          }
        }
      }

      const rawItems = Array.isArray(linkedOrder?.items)
        ? (linkedOrder!.items as Array<{ productId?: string; name?: string; quantity?: number; unitPrice?: number; subtotal?: number }>)
        : [];
      const validProductIds = rawItems.map((i) => i.productId).filter((id): id is string => Boolean(id));
      const existingProducts = validProductIds.length > 0
        ? await tx.product.findMany({
            where: { tenantId, id: { in: validProductIds } },
            select: { id: true, name: true },
          })
        : [];
      const existingProdSet = new Set(existingProducts.map((p) => p.id));

      const createdSale = await tx.sale.create({
        data: {
          tenantId,
          userId,
          clientId: resolvedClientId,
          cashRegisterId: openRegister?.id ?? null,
          paymentMethod: salePaymentMethod,
          discount: 0,
          total: expectedTotal,
          notes: [
            `Cobro en ruta · ${stop.label}`,
            linkedOrder ? `Pedido #${linkedOrder.orderNumber}` : null,
            notes?.trim() || null,
          ].filter(Boolean).join(' · '),
          items: {
            create: rawItems
              .filter((it) => it.productId && existingProdSet.has(it.productId))
              .map((it) => ({
                productId: it.productId!,
                quantity: Math.max(1, Number(it.quantity ?? 1)),
                unitPrice: Number(it.unitPrice ?? 0),
                subtotal: Number(it.subtotal ?? 0),
              })),
          },
        },
      });

      for (const pay of payments) {
        if (pay.method === 'CREDIT_ACCOUNT' && resolvedClientId) {
          const creditAcc = await tx.creditAccount.findFirst({
            where: { tenantId, clientId: resolvedClientId },
          });
          if (creditAcc) {
            const limitNum = Number(creditAcc.limit);
            if (limitNum > 0) {
              const incRes = await tx.creditAccount.updateMany({
                where: { id: creditAcc.id, tenantId, balance: { lte: limitNum - Number(pay.amount) } },
                data: { balance: { increment: pay.amount } },
              });
              if (incRes.count === 0) {
                throw new Error(`CREDIT_LIMIT:${(Number(creditAcc.balance) + Number(pay.amount)).toFixed(2)}:${limitNum.toFixed(2)}`);
              }
            } else {
              await tx.creditAccount.update({
                where: { id: creditAcc.id },
                data: { balance: { increment: pay.amount } },
              });
            }
            await tx.creditMovement.create({
              data: {
                creditAccountId: creditAcc.id,
                type: 'CHARGE',
                amount: pay.amount,
                saleId: createdSale.id,
                description: `Cobro en ruta · ${stop.label}`,
              } as any,
            });
          }
        }

        await tx.salePayment.create({
          data: {
            tenantId,
            saleId: createdSale.id,
            method: pay.method,
            amount: pay.amount,
            reference: pay.reference || null,
          },
        });
      }

      if (linkedOrder) {
        const claimedOrder = await tx.menuOrder.updateMany({
          where: { id: linkedOrder.id, tenantId, saleId: null },
          data: { saleId: createdSale.id, status: 'DELIVERED' },
        });
        if (claimedOrder.count === 0) {
          throw new Error('ORDER_ALREADY_COLLECTED');
        }
      }

      const updatedStop = await tx.deliveryRouteStop.findUnique({
        where: { id: stop.id },
      });

      return { createdSale, updatedStop };
    });

    if (linkedOrder) {
      realtimeBus.publish(tenantId, 'kds:updated', { entityId: linkedOrder.id, actorId: userId });
    }
    realtimeBus.publish(tenantId, 'sale:created', { entityId: result.createdSale.id, actorId: userId });

    res.status(201).json({
      ok: true,
      saleId: result.createdSale.id,
      total: expectedTotal,
      paymentMethod: primaryMethod,
      payments,
      stop: result.updatedStop,
    });
  } catch (err: any) {
    if (err?.message === 'STOP_ALREADY_COMPLETED' || err?.message === 'ORDER_ALREADY_COLLECTED') {
      res.status(409).json({ error: 'Esta parada o pedido ya fue cobrado anteriormente.' });
      return;
    }
    if (err?.message === 'CREDIT_NO_CLIENT') {
      res.status(400).json({ error: 'Esta parada no tiene un cliente vinculado para cobrar con Cuenta Corriente.' });
      return;
    }
    if (err?.message === 'CREDIT_NOT_ENABLED') {
      res.status(400).json({ error: 'El cliente no tiene una Cuenta Corriente habilitada.' });
      return;
    }
    if (typeof err?.message === 'string' && err.message.startsWith('CREDIT_LIMIT:')) {
      const [, bal, lim] = err.message.split(':');
      res.status(400).json({ error: `El saldo ($${bal}) supera el límite de Cuenta Corriente ($${lim}).` });
      return;
    }
    console.error('[POST /api/routes/:id/stops/:stopId/collect]', err);
    res.status(500).json({ error: 'Error al registrar el cobro en ruta' });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, role } = req.user!;
    if (!isAdminRole(role)) {
      res.status(403).json({ error: 'Solo los administradores pueden eliminar rutas.' });
      return;
    }
    const existing = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
    });
    if (!existing) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const activeBatches = await prisma.depositBatch.count({
      where: { tenantId, routeId: existing.id, status: { in: ['OPEN', 'DISPATCHED'] } },
    });
    if (activeBatches > 0) {
      res.status(409).json({
        error: `No se puede eliminar la ruta porque tiene ${activeBatches} hoja(s) de depósito activa(s). Cerralas o cancelalas primero.`,
      });
      return;
    }

    await prisma.deliveryRoute.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[DELETE /api/routes/:id]', err);
    res.status(500).json({ error: 'Error al eliminar la ruta' });
  }
});

export default router;
