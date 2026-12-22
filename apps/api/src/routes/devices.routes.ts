import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { realtimeBus } from '../lib/realtime';

const router = Router();
router.use(authenticate, tenantGuard);

// GET /api/devices — Lista los dispositivos vinculados al comercio
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const devices = await prisma.tenantDevice.findMany({
      where: { tenantId },
      orderBy: [{ lastSeenAt: 'desc' }, { createdAt: 'desc' }],
    });
    res.json(devices);
  } catch (err) {
    console.error('[GET /api/devices]', err);
    res.status(500).json({ error: 'Error al obtener dispositivos vinculados' });
  }
});

// POST /api/devices — Registrar (o actualizar) un dispositivo (Admin o Empleado)
const registerDeviceSchema = z.object({
  deviceKey: z.string().trim().min(6).max(120),
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(60),
  platform: z.string().trim().max(60).optional().nullable(),
  browser: z.string().trim().max(60).optional().nullable(),
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const parsed = registerDeviceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const { deviceKey, name, platform, browser } = parsed.data;

    const actor = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, role: true },
    });

    const existing = await prisma.tenantDevice.findUnique({
      where: { tenantId_deviceKey: { tenantId, deviceKey } },
    });

    const device = existing
      ? await prisma.tenantDevice.update({
          where: { id: existing.id },
          data: {
            name,
            platform: platform ?? existing.platform,
            browser: browser ?? existing.browser,
            lastSeenAt: new Date(),
          },
        })
      : await prisma.tenantDevice.create({
          data: {
            tenantId,
            deviceKey,
            name,
            platform: platform ?? null,
            browser: browser ?? null,
            createdById: userId,
            createdByName: actor?.name ?? 'Usuario',
            createdByRole: actor?.role ?? role,
            lastSeenAt: new Date(),
          },
        });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: existing ? 'UPDATE' : 'CREATE',
        entity: 'TenantDevice',
        entityId: device.id,
        newValues: { name, platform, browser },
      },
    }).catch(() => {});

    realtimeBus.publish(tenantId, 'tenant:updated', { actorId: userId });
    res.status(existing ? 200 : 201).json(device);
  } catch (err) {
    console.error('[POST /api/devices]', err);
    res.status(500).json({ error: 'Error al registrar el dispositivo' });
  }
});

// PATCH /api/devices/:id — Renombrar o reconectar un dispositivo existente
const updateDeviceSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  reconnectDeviceKey: z.string().trim().min(6).max(120).optional(),
  platform: z.string().trim().max(60).optional().nullable(),
  browser: z.string().trim().max(60).optional().nullable(),
});

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    const parsed = updateDeviceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const existing = await prisma.tenantDevice.findFirst({
      where: { id: req.params.id, tenantId },
    });
    if (!existing) {
      res.status(404).json({ error: 'Dispositivo no encontrado' });
      return;
    }

    const { name, reconnectDeviceKey, platform, browser } = parsed.data;

    // Renombrar solo permitido para Admin o creador del dispositivo
    if (name !== undefined && role !== 'ADMIN' && existing.createdById !== userId) {
      res.status(403).json({ error: 'Solo un administrador o quien registró el equipo puede renombrarlo' });
      return;
    }

    // Si reconecta este navegador con este dispositivo, liberar cualquier otro registro que tuviera el mismo deviceKey
    if (reconnectDeviceKey && reconnectDeviceKey !== existing.deviceKey) {
      const collision = await prisma.tenantDevice.findUnique({
        where: { tenantId_deviceKey: { tenantId, deviceKey: reconnectDeviceKey } },
      });
      if (collision && collision.id !== existing.id) {
        await prisma.tenantDevice.update({
          where: { id: collision.id },
          data: { deviceKey: `replaced-${collision.id}-${Date.now()}` },
        });
      }
    }

    const updated = await prisma.tenantDevice.update({
      where: { id: existing.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(reconnectDeviceKey ? { deviceKey: reconnectDeviceKey } : {}),
        ...(platform !== undefined ? { platform } : {}),
        ...(browser !== undefined ? { browser } : {}),
        lastSeenAt: new Date(),
      },
    });

    realtimeBus.publish(tenantId, 'tenant:updated', { actorId: userId });
    res.json(updated);
  } catch (err) {
    console.error('[PATCH /api/devices/:id]', err);
    res.status(500).json({ error: 'Error al actualizar el dispositivo' });
  }
});

// DELETE /api/devices/:id — Desvincular/eliminar dispositivo (solo ADMIN)
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.tenantDevice.findFirst({
      where: { id: req.params.id, tenantId },
    });
    if (!existing) {
      res.status(404).json({ error: 'Dispositivo no encontrado' });
      return;
    }

    await prisma.tenantDevice.delete({ where: { id: existing.id } });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'DELETE',
        entity: 'TenantDevice',
        entityId: existing.id,
        oldValues: { name: existing.name, createdByName: existing.createdByName },
      },
    }).catch(() => {});

    realtimeBus.publish(tenantId, 'tenant:updated', { actorId: userId });
    res.json({ ok: true, id: existing.id });
  } catch (err) {
    console.error('[DELETE /api/devices/:id]', err);
    res.status(500).json({ error: 'Error al desvincular el dispositivo' });
  }
});

export default router;
