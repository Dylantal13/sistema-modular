import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { findOrCreateClientByPhoneTx } from '../services/loyalty.service';
import { sendWhatsAppMessage } from '../services/whatsapp.service';
import { realtimeBus } from '../lib/realtime';
import { ensureInventoryServicesSynced } from '../lib/service-sync';
import type { BusinessHoursMap } from '../services/auto-cash-cron';

interface BookingConfigShape {
  slotIntervalMin?: number;
  maxConcurrentBookings?: number;
  includeServices?: boolean;
}

const router = Router();

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
type DayKey = (typeof DAY_KEYS)[number];

interface NormalizedShift {
  open: string;
  close: string;
}

interface SpecialDateEntry {
  date: string;
  label?: string;
  closed: boolean;
  shifts: NormalizedShift[];
}

function normalizeSpecialHours(raw: unknown): SpecialDateEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item: any) => item && typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date))
    .map((item: any) => ({
      date: String(item.date),
      label: typeof item.label === 'string' ? item.label.trim() : undefined,
      closed: Boolean(item.closed),
      shifts: Array.isArray(item.shifts)
        ? item.shifts
            .filter((s: any) => s?.open && s?.close)
            .map((s: any) => ({ open: String(s.open), close: String(s.close) }))
        : [],
    }));
}

function resolveDaySchedule(
  dateStr: string,
  normalizedHours: Record<DayKey, { enabled: boolean; shifts: NormalizedShift[] }>,
  specialHours: SpecialDateEntry[],
): { enabled: boolean; shifts: NormalizedShift[]; specialLabel?: string } {
  const override = specialHours.find((s) => s.date === dateStr);
  if (override) {
    if (override.closed || override.shifts.length === 0) {
      return { enabled: false, shifts: [], specialLabel: override.label };
    }
    return { enabled: true, shifts: override.shifts, specialLabel: override.label };
  }
  const dayKey = getDayKeyForArDate(dateStr);
  return normalizedHours[dayKey] ?? { enabled: false, shifts: [] };
}

const DEFAULT_FALLBACK_HOURS: Record<DayKey, { enabled: boolean; shifts: NormalizedShift[] }> = {
  sun: { enabled: false, shifts: [] },
  mon: { enabled: true, shifts: [{ open: '09:00', close: '20:00' }] },
  tue: { enabled: true, shifts: [{ open: '09:00', close: '20:00' }] },
  wed: { enabled: true, shifts: [{ open: '09:00', close: '20:00' }] },
  thu: { enabled: true, shifts: [{ open: '09:00', close: '20:00' }] },
  fri: { enabled: true, shifts: [{ open: '09:00', close: '20:00' }] },
  sat: { enabled: true, shifts: [{ open: '09:00', close: '14:00' }] },
};

function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatHHMM(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function normalizeBusinessHours(raw: BusinessHoursMap | null | undefined): Record<DayKey, { enabled: boolean; shifts: NormalizedShift[] }> {
  if (!raw || typeof raw !== 'object' || Object.keys(raw).length === 0) {
    return DEFAULT_FALLBACK_HOURS;
  }
  const out = {} as Record<DayKey, { enabled: boolean; shifts: NormalizedShift[] }>;
  for (const dk of DAY_KEYS) {
    const cfg = (raw as Record<string, any>)[dk];
    if (!cfg || !cfg.enabled) {
      out[dk] = { enabled: false, shifts: [] };
      continue;
    }
    const shifts: NormalizedShift[] =
      Array.isArray(cfg.shifts) && cfg.shifts.length > 0
        ? cfg.shifts
            .filter((s: any) => s?.open && s?.close)
            .map((s: any) => ({ open: String(s.open), close: String(s.close) }))
        : cfg.open && cfg.close
          ? [{ open: String(cfg.open), close: String(cfg.close) }]
          : [];
    out[dk] = { enabled: shifts.length > 0, shifts };
  }
  return out;
}

/** Convierte YYYY-MM-DD + HH:MM en hora Argentina (-03:00) a Date UTC */
function buildArDate(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00-03:00`);
}

function getDayKeyForArDate(dateStr: string): DayKey {
  const d = new Date(`${dateStr}T12:00:00-03:00`);
  return DAY_KEYS[d.getUTCDay()];
}

const bookingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas reservas desde esta conexión. Esperá unos minutos e intentá nuevamente.' },
});

// GET /api/public-booking/:slug — Datos públicos del negocio de servicios, catálogo y horarios
router.get('/:slug', async (req: Request, res: Response) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: req.params.slug },
      select: {
        id: true,
        name: true,
        slug: true,
        address: true,
        phone: true,
        logoUrl: true,
        isActive: true,
        businessProfile: true,
        menuBannerUrl: true,
        menuSubtitle: true,
        menuAccentColor: true,
        themeAccentColor: true,
        menuTheme: true,
        businessHours: true,
        specialHours: true,
        bookingConfig: true,
        disabledModules: true,
        orderNotifyWhatsappEnabled: true,
        orderNotifyWhatsappPhones: true,
      },
    });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Negocio no encontrado' });
      return;
    }

    await ensureInventoryServicesSynced(tenant.id).catch(() => {});

    const [services, professionals] = await Promise.all([
      prisma.service.findMany({
        where: { tenantId: tenant.id, isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, duration: true, price: true, color: true },
      }),
      prisma.user.findMany({
        where: { tenantId: tenant.id, isActive: true, deletedAt: null },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
    ]);

    const normalizedHours = normalizeBusinessHours(tenant.businessHours as BusinessHoursMap | null);
    const specialHours = normalizeSpecialHours(tenant.specialHours);
    const bCfg = (tenant.bookingConfig ?? {}) as BookingConfigShape;
    const whatsappNotifyReady = Boolean(
      tenant.orderNotifyWhatsappEnabled && (tenant.orderNotifyWhatsappPhones?.length ?? 0) > 0,
    );
    const hasOnlineStore = Boolean(
      tenant.businessProfile !== 'GASTRONOMY' &&
      !(tenant.disabledModules ?? []).includes('hasEcommerce') &&
      whatsappNotifyReady,
    );

    const { orderNotifyWhatsappEnabled: _waEn, orderNotifyWhatsappPhones: _waPh, ...publicTenant } = tenant;

    res.json({
      tenant: {
        ...publicTenant,
        businessHours: normalizedHours,
        specialHours,
        bookingConfig: {
          slotIntervalMin: bCfg.slotIntervalMin ?? 30,
          maxConcurrentBookings: bCfg.maxConcurrentBookings ?? 1,
          includeServices: Boolean(bCfg.includeServices),
        },
        hasOnlineStore,
      },
      services,
      professionals,
    });
  } catch (err) {
    console.error('[PublicBooking GET]', err);
    res.status(500).json({ error: 'Error al cargar la agenda de turnos' });
  }
});

// GET /api/public-booking/:slug/availability?date=YYYY-MM-DD&serviceId=...&userId=...
router.get('/:slug/availability', async (req: Request, res: Response) => {
  try {
    const dateStr = String(req.query.date || '').trim();
    const serviceId = String(req.query.serviceId || '').trim();
    const durationOverride = Number(req.query.duration || 0);
    const userId = String(req.query.userId || '').trim() || null;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      res.status(400).json({ error: 'Fecha inválida (formato YYYY-MM-DD)' });
      return;
    }

    const tenant = await prisma.tenant.findUnique({
      where: { slug: req.params.slug },
      select: { id: true, isActive: true, businessHours: true, specialHours: true, bookingConfig: true },
    });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Negocio no encontrado' });
      return;
    }

    const normalizedHours = normalizeBusinessHours(tenant.businessHours as BusinessHoursMap | null);
    const specialHours = normalizeSpecialHours(tenant.specialHours);
    const dayCfg = resolveDaySchedule(dateStr, normalizedHours, specialHours);

    if (!dayCfg || !dayCfg.enabled || dayCfg.shifts.length === 0) {
      res.json({ date: dateStr, closed: true, specialLabel: dayCfg.specialLabel ?? null, shifts: [], slots: [] });
      return;
    }

    let durationMin = durationOverride >= 10 && durationOverride <= 480 ? Math.round(durationOverride) : 30;
    if (!durationOverride && serviceId) {
      const svc = await prisma.service.findFirst({
        where: { id: serviceId, tenantId: tenant.id, isActive: true },
        select: { duration: true },
      });
      if (svc?.duration) durationMin = svc.duration;
    }

    const dayStart = buildArDate(dateStr, '00:00');
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    const [existingAppointments, staffCount] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          tenantId: tenant.id,
          status: { not: 'cancelled' },
          date: { gte: dayStart, lt: dayEnd },
          ...(userId ? { OR: [{ userId }, { userId: null }] } : {}),
        },
        select: {
          date: true,
          duration: true,
          userId: true,
          service: { select: { duration: true } },
        },
      }),
      prisma.user.count({
        where: { tenantId: tenant.id, isActive: true, deletedAt: null },
      }),
    ]);

    const bCfg = (tenant.bookingConfig ?? {}) as BookingConfigShape;
    const configuredMax = bCfg.maxConcurrentBookings && bCfg.maxConcurrentBookings >= 1 ? bCfg.maxConcurrentBookings : null;
    const capacity = userId ? 1 : (configuredMax ?? Math.max(1, staffCount));
    const stepMin =
      bCfg.slotIntervalMin && bCfg.slotIntervalMin >= 5 && bCfg.slotIntervalMin <= 180
        ? Math.round(bCfg.slotIntervalMin)
        : durationMin >= 30 && durationMin % 30 === 0
          ? 30
          : 15;
    const minAllowedStartMs = Date.now() + 20 * 60 * 1000; // 20 min de margen mínimo si es hoy

    const slots: Array<{ time: string; iso: string; available: boolean }> = [];
    const seen = new Set<string>();

    for (const shift of dayCfg.shifts) {
      const startMin = parseHHMM(shift.open);
      const endMin = parseHHMM(shift.close);
      if (endMin <= startMin) continue;

      for (let m = startMin; m + durationMin <= endMin; m += stepMin) {
        const hhmm = formatHHMM(m);
        if (seen.has(hhmm)) continue;
        seen.add(hhmm);

        const slotStart = buildArDate(dateStr, hhmm);
        const slotEndMs = slotStart.getTime() + durationMin * 60 * 1000;

        if (slotStart.getTime() < minAllowedStartMs) {
          continue;
        }

        let overlapping = 0;
        for (const appt of existingAppointments) {
          const apptStartMs = appt.date.getTime();
          const apptDur = appt.duration ?? appt.service?.duration ?? 30;
          const apptEndMs = apptStartMs + apptDur * 60 * 1000;
          if (slotStart.getTime() < apptEndMs && slotEndMs > apptStartMs) {
            overlapping++;
          }
        }

        slots.push({
          time: hhmm,
          iso: slotStart.toISOString(),
          available: overlapping < capacity,
        });
      }
    }

    res.json({
      date: dateStr,
      closed: false,
      shifts: dayCfg.shifts,
      durationMin,
      slots,
    });
  } catch (err) {
    console.error('[PublicBooking availability GET]', err);
    res.status(500).json({ error: 'Error al consultar disponibilidad' });
  }
});

const bookAppointmentSchema = z.object({
  serviceId: z.string().optional().nullable(),
  serviceIds: z.array(z.string().min(1)).max(10).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Horario inválido'),
  userId: z.string().optional().nullable(),
  customerName: z.string().trim().min(2, 'Ingresá tu nombre').max(80),
  customerPhone: z.string().trim().min(8, 'Ingresá tu WhatsApp válido').max(30),
  notes: z.string().trim().max(300).optional().nullable(),
});

// POST /api/public-booking/:slug/book — Reservar turno directo en /turnos
router.post('/:slug/book', bookingLimiter, async (req: Request, res: Response) => {
  try {
    const body = bookAppointmentSchema.parse(req.body);
    const requestedIds = Array.from(
      new Set([
        ...(body.serviceIds ?? []),
        ...(body.serviceId ? [body.serviceId] : []),
      ]),
    );

    const tenant = await prisma.tenant.findUnique({
      where: { slug: req.params.slug },
      select: {
        id: true,
        name: true,
        address: true,
        isActive: true,
        businessHours: true,
        specialHours: true,
        bookingConfig: true,
        orderNotifyWhatsappEnabled: true,
        orderNotifyWhatsappPhones: true,
      },
    });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Negocio no encontrado' });
      return;
    }

    const bCfgEarly = (tenant.bookingConfig ?? {}) as BookingConfigShape;
    const defaultSlotDuration = bCfgEarly.slotIntervalMin && bCfgEarly.slotIntervalMin >= 5 ? bCfgEarly.slotIntervalMin : 30;

    const selectedServices = requestedIds.length > 0
      ? await prisma.service.findMany({
          where: { id: { in: requestedIds }, tenantId: tenant.id, isActive: true },
          select: { id: true, name: true, duration: true, price: true },
        })
      : [];

    const primaryService = selectedServices[0] ?? null;
    const totalDuration = selectedServices.length > 0
      ? Math.min(480, selectedServices.reduce((s, x) => s + (x.duration || defaultSlotDuration), 0))
      : defaultSlotDuration;
    const totalPrice = selectedServices.reduce((s, x) => s + Number(x.price || 0), 0);
    const servicesLabel = selectedServices.length > 0
      ? selectedServices.map((s) => s.name).join(' + ')
      : 'Turno general';

    const normalizedHours = normalizeBusinessHours(tenant.businessHours as BusinessHoursMap | null);
    const specialHours = normalizeSpecialHours(tenant.specialHours);
    const dayCfg = resolveDaySchedule(body.date, normalizedHours, specialHours);
    const reqStartMin = parseHHMM(body.time);
    const reqEndMin = reqStartMin + totalDuration;
    const fitsShift = Boolean(
      dayCfg?.enabled &&
      dayCfg.shifts.some((s) => reqStartMin >= parseHHMM(s.open) && reqEndMin <= parseHHMM(s.close)),
    );
    if (!fitsShift) {
      res.status(400).json({ error: 'El horario elegido está fuera del horario de atención del negocio' });
      return;
    }

    const slotStart = buildArDate(body.date, body.time);
    const slotEndMs = slotStart.getTime() + totalDuration * 60 * 1000;
    if (slotStart.getTime() < Date.now() + 10 * 60 * 1000) {
      res.status(400).json({ error: 'Ese horario ya pasó. Elegí otro turno disponible.' });
      return;
    }

    const dayStart = buildArDate(body.date, '00:00');
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    const [existingAppointments, staffCount] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          tenantId: tenant.id,
          status: { not: 'cancelled' },
          date: { gte: dayStart, lt: dayEnd },
          ...(body.userId ? { OR: [{ userId: body.userId }, { userId: null }] } : {}),
        },
        select: { date: true, duration: true, service: { select: { duration: true } } },
      }),
      prisma.user.count({
        where: { tenantId: tenant.id, isActive: true, deletedAt: null },
      }),
    ]);

    const bCfgBook = (tenant.bookingConfig ?? {}) as BookingConfigShape;
    const configuredMaxBook = bCfgBook.maxConcurrentBookings && bCfgBook.maxConcurrentBookings >= 1 ? bCfgBook.maxConcurrentBookings : null;
    const capacity = body.userId ? 1 : (configuredMaxBook ?? Math.max(1, staffCount));
    let overlapping = 0;
    for (const appt of existingAppointments) {
      const aStart = appt.date.getTime();
      const aEnd = aStart + (appt.duration ?? appt.service?.duration ?? 30) * 60 * 1000;
      if (slotStart.getTime() < aEnd && slotEndMs > aStart) overlapping++;
    }
    if (overlapping >= capacity) {
      res.status(409).json({ error: 'Ese horario acaba de ser reservado. Por favor elegí otro horario.' });
      return;
    }

    const extraServicesNote =
      selectedServices.length > 1 ? `Servicios tentativos: ${servicesLabel}. ` : '';

    const created = await prisma.$transaction(async (tx) => {
      const client = await findOrCreateClientByPhoneTx(tx, tenant.id, {
        name: body.customerName,
        phone: body.customerPhone,
        source: 'QR_MENU',
      });

      return tx.appointment.create({
        data: {
          tenantId: tenant.id,
          serviceId: primaryService?.id ?? null,
          clientId: client?.id ?? null,
          userId: body.userId || null,
          date: slotStart,
          duration: totalDuration,
          status: 'pending',
          notes: `[Reserva Web] ${extraServicesNote}${body.notes ? body.notes : `${body.customerName} (${body.customerPhone})`}`.slice(0, 480),
        } as any,
        include: {
          service: { select: { id: true, name: true, duration: true, price: true } },
          user: { select: { id: true, name: true } },
          client: { select: { id: true, name: true, phone: true } },
        },
      });
    });

    realtimeBus.publish(tenant.id, 'kds:updated', { entityId: created.id });

    // 1) Aviso por WhatsApp al negocio (si tiene notificaciones activas)
    if (tenant.orderNotifyWhatsappEnabled && tenant.orderNotifyWhatsappPhones.length > 0) {
      const waMsg =
        `📅 *Nueva Reserva de Turno* — ${tenant.name}\n` +
        `👤 *Cliente:* ${body.customerName}\n` +
        `📱 *WhatsApp:* ${body.customerPhone}\n` +
        `✂️ *Servicio(s):* ${servicesLabel} (${totalDuration} min)\n` +
        `🗓️ *Fecha y hora:* ${body.date} a las ${body.time} hs` +
        (created.user?.name ? `\n🧑‍💼 *Profesional:* ${created.user.name}` : '') +
        (body.notes ? `\n📝 *Nota:* ${body.notes}` : '');
      Promise.allSettled(
        tenant.orderNotifyWhatsappPhones.map((phone) => sendWhatsAppMessage(tenant.id, phone, waMsg)),
      ).catch(() => {});
    }

    // 2) Confirmación automática por WhatsApp al cliente (mismo sistema que Gastronomía)
    const clientDigits = body.customerPhone.replace(/\D/g, '');
    if (clientDigits.length >= 8) {
      const clientMsg =
        `📅 *¡Recibimos tu solicitud de turno!* — ${tenant.name}\n` +
        `✂️ *Servicio(s):* ${servicesLabel} (${totalDuration} min)\n` +
        `🗓️ *Fecha y hora:* ${body.date} a las ${body.time} hs` +
        (created.user?.name ? `\n🧑‍💼 *Profesional:* ${created.user.name}` : '') +
        (tenant.address ? `\n📍 *Dirección:* ${tenant.address}` : '') +
        `\n\nTe avisamos por este medio apenas quede confirmado.`;
      sendWhatsAppMessage(tenant.id, clientDigits, clientMsg).catch(() => {});
    }

    res.status(201).json({
      id: created.id,
      date: body.date,
      time: body.time,
      status: created.status,
      service: {
        id: primaryService?.id ?? null,
        name: servicesLabel,
        duration: totalDuration,
        price: totalPrice,
      },
      services: selectedServices,
      professional: created.user?.name ?? null,
      customerName: body.customerName,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[PublicBooking book POST]', err);
    res.status(500).json({ error: 'Error al confirmar la reserva' });
  }
});

export default router;
