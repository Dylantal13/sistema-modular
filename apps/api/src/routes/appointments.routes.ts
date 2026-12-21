import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { sendWhatsAppMessage } from '../services/whatsapp.service';
import { ensureInventoryServicesSynced } from '../lib/service-sync';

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

router.post('/appointments', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = appointmentSchema.parse(req.body);

    let service: { duration: number } | null = null;
    if (data.serviceId) {
      service = await prisma.service.findFirst({ where: { id: data.serviceId, tenantId }, select: { duration: true } });
      if (!service) { res.status(400).json({ error: 'Servicio no encontrado o no pertenece a este tenant' }); return; }
    }

    if (data.clientId) {
      const client = await prisma.client.findFirst({ where: { id: data.clientId, tenantId } });
      if (!client) { res.status(400).json({ error: 'Cliente no encontrado o no pertenece a este tenant' }); return; }
    }

    const appointment = await prisma.appointment.create({
      data: {
        tenantId,
        serviceId: data.serviceId || null,
        date: new Date(data.date),
        duration: data.duration ?? service?.duration ?? 30,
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
