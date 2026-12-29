import { Router, Request, Response } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { PERMISSION_KEYS, PERMISSION_LABELS } from '../lib/permissions';

const router = Router();
router.use(authenticate, tenantGuard, requireAdmin);

const createSchema = z.object({
  name:        z.string().min(1).trim(),
  email:       z.string().email().toLowerCase(),
  password:    z.string().min(6),
  role:        z.enum(['ADMIN', 'EMPLOYEE']).default('EMPLOYEE'),
  pin:         z.string().length(4).regex(/^\d{4}$/).optional(),
  permissions: z.array(z.enum(PERMISSION_KEYS)).optional(),
});

const updateSchema = z.object({
  name:        z.string().min(1).trim().optional(),
  role:        z.enum(['ADMIN', 'EMPLOYEE']).optional(),
  isActive:    z.boolean().optional(),
  pin:         z.string().length(4).regex(/^\d{4}$/).nullable().optional(),
  permissions: z.array(z.enum(PERMISSION_KEYS)).optional(),
});

// GET /api/users/permissions-catalog — Catálogo de permisos granulares RBAC
router.get('/permissions-catalog', (_req: Request, res: Response) => {
  res.json(
    PERMISSION_KEYS.map((key) => ({
      key,
      label: PERMISSION_LABELS[key].label,
      desc: PERMISSION_LABELS[key].desc,
    })),
  );
});

// GET /api/users — List users for the tenant (identifying primary owner/admin)
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const users = await prisma.user.findMany({
      where: { tenantId, deletedAt: null },
      select: { id: true, name: true, email: true, role: true, isActive: true, permissions: true, uiMode: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const firstAdminId = users.find((u) => u.role === 'ADMIN')?.id ?? null;
    res.json(users.map((u) => ({ ...u, isOwner: u.id === firstAdminId })));
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/users — Create a new user in the tenant
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = createSchema.parse(req.body);

    // Verificar que el plan incluya administración de vendedores/personal y respetar maxUsers
    const [sub, currentUserCount] = await Promise.all([
      prisma.subscription.findUnique({
        where: { tenantId },
        select: { hasHR: true, hasFranchise: true, maxUsers: true, plan: true },
      }),
      prisma.user.count({ where: { tenantId, deletedAt: null } }),
    ]);
    if (sub && !sub.hasHR) {
      res.status(403).json({
        error: 'La administración de vendedores y empleados está disponible desde el Plan Plus (o agregando el módulo en Plan Personalizado).',
      });
      return;
    }
    const minPlanUsers =
      sub?.plan === 'PRO' || sub?.plan === 'ENTERPRISE' || sub?.hasFranchise
        ? 999
        : sub?.hasHR || sub?.plan === 'PLUS' || sub?.plan === 'CUSTOM'
          ? 6
          : 1;
    const effectiveMaxUsers = Math.max(sub?.maxUsers ?? 1, minPlanUsers);
    if (sub && currentUserCount >= effectiveMaxUsers) {
      res.status(403).json({
        error: `Alcanzaste el límite de ${effectiveMaxUsers} usuarios de tu plan actual. Actualizá tu plan para sumar más vendedores.`,
      });
      return;
    }

    const existingEmail = await prisma.user.findUnique({
      where: { tenantId_email: { tenantId, email: data.email } },
    });
    if (existingEmail) { res.status(409).json({ error: 'Ya existe un usuario con ese email en este comercio' }); return; }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const pinHash = data.pin ? await bcrypt.hash(data.pin, 10) : undefined;
    const user = await prisma.user.create({
      data: {
        tenantId,
        name:         data.name,
        email:        data.email,
        passwordHash,
        role:         data.role,
        ...(data.permissions ? { permissions: data.permissions } : {}),
        ...(pinHash ? { pin: pinHash } : {}),
      },
      select: { id: true, name: true, email: true, role: true, isActive: true, permissions: true, createdAt: true },
    });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'User', entityId: user.id, newValues: { name: user.name, email: user.email, role: user.role } },
    });
    res.status(201).json(user);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// PATCH /api/users/:id — Update name, role, active status or PIN
router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId: actorId } = req.user!;
    const existing = await prisma.user.findFirst({ where: { id: req.params.id, tenantId, deletedAt: null } });
    if (!existing) { res.status(404).json({ error: 'Usuario no encontrado' }); return; }
    const data = updateSchema.parse(req.body);
    const updateData: Record<string, unknown> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.role !== undefined) updateData.role = data.role;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.permissions !== undefined) updateData.permissions = data.permissions;
    if (data.pin !== undefined) {
      updateData.pin = data.pin ? await bcrypt.hash(data.pin, 10) : null;
    }
    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data: updateData,
      select: { id: true, name: true, email: true, role: true, isActive: true, permissions: true, createdAt: true },
    });
    await prisma.auditLog.create({
      data: { tenantId, userId: actorId, action: 'UPDATE', entity: 'User', entityId: updated.id, newValues: updateData as object },
    });
    res.json(updated);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// DELETE /api/users/:id — Soft delete with immediate credential revocation & history preservation
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.user.findFirst({ where: { id: req.params.id, tenantId, deletedAt: null } });
    if (!existing) { res.status(404).json({ error: 'Usuario no encontrado' }); return; }
    if (existing.id === userId) { res.status(400).json({ error: 'No podés eliminar tu propio usuario' }); return; }
    const firstAdmin = await prisma.user.findFirst({
      where: { tenantId, role: 'ADMIN', deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (firstAdmin && existing.id === firstAdmin.id) {
      res.status(400).json({ error: 'No se puede eliminar al titular/administrador principal del comercio' });
      return;
    }
    await prisma.user.update({
      where: { id: req.params.id },
      data: { deletedAt: new Date(), isActive: false, pin: null },
    });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'DELETE', entity: 'User', entityId: req.params.id, oldValues: { name: existing.name, email: existing.email } as object },
    });
    res.json({ message: 'Empleado eliminado y credenciales revocadas. El historial de operaciones quedó resguardado.' });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/users/:id/restore — Restaurar empleado (Undo)
router.post('/:id/restore', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.user.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Usuario no encontrado' }); return; }
    const restored = await prisma.user.update({
      where: { id: req.params.id },
      data: { deletedAt: null, isActive: true },
      select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
    });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'RESTORE', entity: 'User', entityId: restored.id },
    });
    res.json(restored);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
