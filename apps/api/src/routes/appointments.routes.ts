import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { sendWhatsAppMessage } from '../services/whatsapp.service';
import { ensureInventoryServicesSynced } from '../lib/service-sync';
import { resolveEffectiveSpecialHours } from '../lib/argentine-holidays';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasAppointments'));

// ── Services CRUD ──────────────────────────────────────────────────────

const serviceSchema = z.object({
  name: z.string().min(1),
  duration: z.number().int().min(5).default(30),
  price: z.number().min(0),
  color: z.string().default('#D4AF37'),
});

router.get('/services', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await ensureInventoryServicesSynced(tenantId).catch(() => {});
    const services = await prisma.service.findMany({
      where: { tenantId, isActive: true },
      orderBy: { name: 'asc' },
    });
    res.json(services);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

router.post('/services', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = serviceSchema.parse(req.body);
    const service = await prisma.service.create({ data: { tenantId, ...data } as any });
    res.status(201).json(service);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

router.put('/services/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = serviceSchema.partial().parse(req.body);
    await prisma.service.updateMany({ where: { id: req.params.id, tenantId }, data: data as any });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

router.delete('/services/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.service.updateMany({ where: { id: req.params.id, tenantId }, data: { isActive: false } as any });
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// ── Appointments CRUD ──────────────────────────────────────────────────

const appointmentSchema = z.object({
  clientId: z.string().optional().nullable(),
  serviceId: z.string().optional().nullable(),
  userId: z.string().optional().nullable(),
  date: z.string().datetime(),
  duration: z.number().int().min(5).max(480).optional().nullable(),
  status: z.enum(['pending', 'confirmed', 'cancelled', 'completed']).default('pending'),
  notes: z.string().optional().nullable(),
});

router.get('/appointments', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const from = req.query.from as string || new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
    const to = req.query.to as string || new Date(new Date().setDate(new Date().getDate() + 7)).toISOString();

    const appointments = await prisma.appointment.findMany({
      where: { tenantId, date: { gte: new Date(from), lte: new Date(to) } },
      include: {
        client: { select: { id: true, name: true, phone: true } },
        service: { select: { id: true, name: true, duration: true, color: true, price: true } },
        user: { select: { id: true, name: true } },
      },
      orderBy: { date: 'asc' },
    });

    res.json(appointments);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

const DAY_KEYS_AR = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

function parseHHMMToMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Valida que el turno a agendar respete feriados/fechas especiales y horarios de atención del comercio.
 */
async function validateAppointmentHours(
  tenantId: string,
  appointmentDate: Date,
  durationMin: number,
): Promise<string | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { businessHours: true, specialHours: true },
  });
  if (!tenant) return null;

  // Convertir fecha UTC a fecha y hora de Argentina (UTC-3)
  const arMs = appointmentDate.getTime() - 3 * 60 * 60 * 1000;
  const ar = new Date(arMs);
  const dateStr = `${ar.getUTCFullYear()}-${String(ar.getUTCMonth() + 1).padStart(2, '0')}-${String(ar.getUTCDate()).padStart(2, '0')}`;
  const startMin = ar.getUTCHours() * 60 + ar.getUTCMinutes();
  const endMin = startMin + durationMin;

  const specialList = resolveEffectiveSpecialHours(tenant.specialHours, ar.getUTCFullYear());
  const special = specialList.find((sp) => sp.date === dateStr);
  if (special) {
    if (special.closed || !Array.isArray(special.shifts) || special.shifts.length === 0) {
      return `El local figura cerrado ese día${special.label ? ` (${special.label})` : ''}. No se pueden agendar turnos.`;
    }
    const fitsSpecial = special.shifts.some(
      (s: any) => s?.open && s?.close && startMin >= parseHHMMToMin(s.open) && endMin <= parseHHMMToMin(s.close),
    );
    if (!fitsSpecial) {
      const label = special.shifts.map((s: any) => `${s.open}–${s.close}`).join(', ');
      return `Ese día tiene horario especial (${label}). Elegí un horario dentro de esa franja.`;
    }
    return null;
  }

  // Si tiene horarios semanales configurados, validar contra el día de semana
  const bh = tenant.businessHours as Record<string, any> | null;
  if (bh && typeof bh === 'object' && Object.keys(bh).length > 0) {
    const dk = DAY_KEYS_AR[ar.getUTCDay()];
    const dayCfg = bh[dk];
    if (dayCfg) {
      if (!dayCfg.enabled) {
        return 'El local figura cerrado ese día según tus Horarios de funcionamiento.';
      }
      const shifts: Array<{ open: string; close: string }> =
        Array.isArray(dayCfg.shifts) && dayCfg.shifts.length > 0
          ? dayCfg.shifts
          : dayCfg.open && dayCfg.close
            ? [{ open: dayCfg.open, close: dayCfg.close }]
            : [];
      if (shifts.length > 0) {
        const fits = shifts.some(
          (s) => startMin >= parseHHMMToMin(s.open) && endMin <= parseHHMMToMin(s.close),
        );
        if (!fits) {
          const label = shifts.map((s) => `${s.open}–${s.close}`).join(', ');
          return `El horario elegido está fuera del horario de atención (${label}).`;
        }
      }
    }
  }

  return null;
}

router.post('/appointments', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = appointmentSchema.parse(req.body);

    let service: { duration: number } | null = null;
    if (data.date) {
      const hoursError = await validateAppointmentHours(
        tenantId,
        new Date(data.date),
        data.duration ?? 30,
      );
      if (hoursError) {
        res.status(400).json({ error: hoursError });
        return;
      }
    }

    if (data.serviceId) {
      service = await prisma.service.findFirst({ where: { id: data.serviceId, tenantId }, select: { duration: true } });
      if (!service) { res.status(400).json({ error: 'Servicio no encontrado o no pertenece a este tenant' }); return; }
    }

    if (data.clientId) {
      const client = await prisma.client.findFirst({ where: { id: data.clientId, tenantId } });
      if (!client) { res.status(400).json({ error: 'Cliente no encontrado o no pertenece a este tenant' }); return; }
    }

    const resolvedDuration = data.duration ?? service?.duration ?? 30;
    const hoursError = await validateAppointmentHours(tenantId, new Date(data.date), resolvedDuration);
    if (hoursError) {
      res.status(400).json({ error: hoursError });
      return;
    }

    const appointment = await prisma.appointment.create({
      data: {
        tenantId,
        serviceId: data.serviceId || null,
        date: new Date(data.date),
        duration: resolvedDuration,
        status: data.status,
        clientId: data.clientId || null,
        userId: data.userId || null,
        notes: data.notes || null,
      } as any,
      include: { client: true, service: true, user: true },
    });
    res.status(201).json(appointment);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

router.put('/appointments/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = appointmentSchema.partial().parse(req.body);

    if (data.date) {
      const hoursError = await validateAppointmentHours(
        tenantId,
        new Date(data.date),
        data.duration ?? 30,
      );
      if (hoursError) {
        res.status(400).json({ error: hoursError });
        return;
      }
    }

    if (data.serviceId) {
      const service = await prisma.service.findFirst({ where: { id: data.serviceId, tenantId } });
      if (!service) { res.status(400).json({ error: 'Servicio no encontrado o no pertenece a este tenant' }); return; }
    }

    if (data.clientId) {
      const client = await prisma.client.findFirst({ where: { id: data.clientId, tenantId } });
      if (!client) { res.status(400).json({ error: 'Cliente no encontrado o no pertenece a este tenant' }); return; }
    }

    const updateData: any = {};
    if (data.serviceId !== undefined) updateData.serviceId = data.serviceId || null;
    if (data.userId !== undefined) updateData.userId = data.userId || null;
    if (data.clientId !== undefined) updateData.clientId = data.clientId || null;
    if (data.status) updateData.status = data.status;
    if (data.notes !== undefined) updateData.notes = data.notes || null;
    if (data.date) updateData.date = new Date(data.date);
    if (data.duration !== undefined) updateData.duration = data.duration;

    await prisma.appointment.updateMany({ where: { id: req.params.id, tenantId }, data: updateData as any });

    // Aviso automático por WhatsApp al cliente al cambiar el estado del turno (igual que Gastronomía)
    if (data.status && (data.status === 'confirmed' || data.status === 'completed' || data.status === 'cancelled')) {
      const updatedAppt = await prisma.appointment.findFirst({
        where: { id: req.params.id, tenantId },
        include: {
          tenant: { select: { id: true, name: true, address: true } },
          client: { select: { name: true, phone: true } },
          service: { select: { name: true } },
        },
      }).catch(() => null);

      const digits = (updatedAppt?.client?.phone ?? '').replace(/\D/g, '');
      if (updatedAppt && digits.length >= 8) {
        const dtStr = updatedAppt.date.toLocaleString('es-AR', {
          timeZone: 'America/Argentina/Buenos_Aires',
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        });
        let msg = '';
        if (data.status === 'confirmed') {
          msg =
            `✅ *¡Tu turno fue CONFIRMADO!* — ${updatedAppt.tenant.name}\n` +
            (updatedAppt.service?.name ? `✂️ *Servicio:* ${updatedAppt.service.name}\n` : '') +
            `🗓️ *Fecha y hora:* ${dtStr} hs` +
            (updatedAppt.tenant.address ? `\n📍 *Dirección:* ${updatedAppt.tenant.address}` : '');
        } else if (data.status === 'completed') {
          msg = `🎉 *¡Gracias por visitarnos!* — ${updatedAppt.tenant.name}\nTe esperamos pronto.`;
        } else if (data.status === 'cancelled') {
          msg = `❌ *Tu turno del ${dtStr} hs en ${updatedAppt.tenant.name} fue cancelado.*\nSi querés reprogramar, escribinos por este medio.`;
        }
        if (msg) {
          sendWhatsAppMessage(tenantId, digits, msg).catch(() => {});
        }
      }
    }

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

router.delete('/appointments/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.appointment.updateMany({
      where: { id: req.params.id, tenantId },
      data: { status: 'cancelled' } as any,
    });
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

export default router;
