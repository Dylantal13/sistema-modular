import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { realtimeBus } from '../lib/realtime';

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

const createRouteSchema = z.object({
  name:           z.string().trim().min(1).max(120),
  scheduledDate:  z.string().optional().nullable(),
  isTemplate:     z.boolean().optional().default(false),
  assignedUserId: z.string().optional().nullable(),
  assignedName:   z.string().trim().max(100).optional().nullable(),
  priceListId:    z.string().optional().nullable(),
  priceListName:  z.string().trim().max(80).optional().nullable(),
  originAddress:  z.string().trim().max(260).optional().nullable(),
  notes:          z.string().trim().max(500).optional().nullable(),
  stops:          z.array(stopInputSchema).optional().default([]),
});

const updateRouteSchema = z.object({
  name:           z.string().trim().min(1).max(120).optional(),
  scheduledDate:  z.string().optional().nullable(),
  isTemplate:     z.boolean().optional(),
  status:         z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  assignedUserId: z.string().optional().nullable(),
  assignedName:   z.string().trim().max(100).optional().nullable(),
  priceListId:    z.string().optional().nullable(),
  priceListName:  z.string().trim().max(80).optional().nullable(),
  originAddress:  z.string().trim().max(260).optional().nullable(),
  notes:          z.string().trim().max(500).optional().nullable(),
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
      total: number;
      items: Array<{ name: string; quantity: number; subtotal: number }>;
      saleId: string | null;
      document: { id: string; docType: string; invoiceNumber: number | null; cae: string | null } | null;
    }>();

    if (orderIds.length > 0) {
      const orders = await prisma.menuOrder.findMany({
        where: { id: { in: orderIds }, tenantId },
        select: { id: true, orderNumber: true, total: true, items: true, saleId: true },
      });
      const saleIds = orders.map((o) => o.saleId).filter(Boolean) as string[];
      const docsBySale = new Map<string, { id: string; docType: string; invoiceNumber: number | null; cae: string | null }>();
      if (saleIds.length > 0) {
        const docs = await prisma.saleDocument.findMany({
          where: { saleId: { in: saleIds }, tenantId },
          orderBy: { createdAt: 'desc' },
          select: { id: true, saleId: true, docType: true, invoiceNumber: true, cae: true },
        });
        for (const d of docs) {
          if (!docsBySale.has(d.saleId)) {
            docsBySale.set(d.saleId, { id: d.id, docType: d.docType, invoiceNumber: d.invoiceNumber, cae: d.cae });
          }
        }
      }
      for (const o of orders) {
        const rawItems = Array.isArray(o.items) ? (o.items as Array<{ name?: string; quantity?: number; subtotal?: number }>) : [];
        orderMetaMap.set(o.id, {
          orderNumber: o.orderNumber,
          total: Number(o.total),
          items: rawItems.map((it) => ({
            name: String(it.name ?? 'Producto'),
            quantity: Number(it.quantity ?? 1),
            subtotal: Number(it.subtotal ?? 0),
          })),
          saleId: o.saleId,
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
    const { tenantId } = req.user!;
    const data = createRouteSchema.parse(req.body);

    const route = await prisma.deliveryRoute.create({
      data: {
        tenantId,
        name: data.name,
        scheduledDate: data.scheduledDate ? new Date(`${data.scheduledDate}T12:00:00`) : null,
        isTemplate: data.isTemplate,
        assignedUserId: data.assignedUserId || null,
        assignedName: data.assignedName || null,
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
    const { tenantId } = req.user!;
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
    const { tenantId } = req.user!;
    const existing = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
    });
    if (!existing) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const data = updateRouteSchema.parse(req.body);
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
    const { tenantId } = req.user!;
    const route = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { stops: { select: { sortOrder: true } } },
    });
    if (!route) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }

    const payload = z.object({
      stops: z.array(stopInputSchema).min(1),
    }).parse(Array.isArray(req.body?.stops) ? req.body : { stops: [req.body] });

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

    // Sincronizar automáticamente dirección con la ficha del Cliente (funciona para Admin y Empleados/Choferes)
    if (
      addressChanged &&
      stop.clientId &&
      data.address &&
      data.address.trim().length >= 5 &&
      !/^sin direcci/i.test(data.address.trim())
    ) {
      await prisma.client.updateMany({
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

// DELETE /api/routes/:id/stops/:stopId
router.delete('/:id/stops/:stopId', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const stop = await prisma.deliveryRouteStop.findFirst({
      where: { id: req.params.stopId, routeId: req.params.id, tenantId },
    });
    if (!stop) { res.status(404).json({ error: 'Parada no encontrada' }); return; }
    await prisma.deliveryRouteStop.delete({ where: { id: stop.id } });
    res.json({ ok: true });
  } catch (err) {
    console.error('[DELETE /api/routes/:id/stops/:stopId]', err);
    res.status(500).json({ error: 'Error al quitar parada' });
  }
});

// PATCH /api/routes/:id/reorder — Reordenar paradas manualmente
router.patch('/:id/reorder', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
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
    const { tenantId } = req.user!;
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
    const { tenantId, userId } = req.user!;
    const stop = await prisma.deliveryRouteStop.findFirst({
      where: { id: req.params.stopId, routeId: req.params.id, tenantId },
    });
    if (!stop) { res.status(404).json({ error: 'Parada no encontrada' }); return; }

    const parsed = z.object({
      items: z.array(z.object({
        productId: z.string().cuid(),
        quantity: z.number().int().positive(),
        unitPrice: z.number().nonnegative(),
      })).min(1),
      notes: z.string().trim().max(400).optional(),
    }).parse(req.body);

    const productIds = parsed.items.map((i) => i.productId);
    const dbProducts = await prisma.product.findMany({
      where: { id: { in: productIds }, tenantId, deletedAt: null },
      select: { id: true, name: true },
    });
    const prodMap = new Map(dbProducts.map((p) => [p.id, p.name]));

    const orderItemsJson = parsed.items.map((it) => ({
      productId: it.productId,
      name: prodMap.get(it.productId) ?? 'Producto',
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      subtotal: Math.round(it.quantity * it.unitPrice * 100) / 100,
    }));
    const total = orderItemsJson.reduce((acc, it) => acc + it.subtotal, 0);

    const { order, updatedStop } = await prisma.$transaction(async (tx) => {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const lastOrder = await tx.menuOrder.findFirst({
        where: { tenantId, createdAt: { gte: startOfDay } },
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
          status: 'PENDING',
          items: orderItemsJson,
          total,
          notes: parsed.notes ? `Preventa en ruta · ${parsed.notes}` : 'Preventa tomada en ruta',
        },
        select: { id: true, orderNumber: true, total: true },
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

// DELETE /api/routes/:id — Soft delete
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.deliveryRoute.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
    });
    if (!existing) { res.status(404).json({ error: 'Ruta no encontrada' }); return; }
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
