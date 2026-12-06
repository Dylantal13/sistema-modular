import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  tenantSlug: z.string().min(1),
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de login. Intenta de nuevo en 15 minutos.' },
});

const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes de recuperación. Intenta en 15 minutos.' },
});

// POST /api/auth/login
router.post('/login', loginLimiter, async (req: Request, res: Response) => {
  try {
    const { email, password, tenantSlug } = loginSchema.parse(req.body);

    const tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug },
      select: { id: true, name: true, slug: true, isActive: true, address: true, phone: true, disabledModules: true },
    });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Comercio no encontrado' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { tenantId_email: { tenantId: tenant.id, email } },
    });
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Credenciales inválidas' });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Credenciales inválidas' });
      return;
    }

    const token = jwt.sign(
      { userId: user.id, tenantId: tenant.id, role: user.role },
      process.env.API_SECRET_KEY as string,
      { expiresIn: '8h' },
    );

    await prisma.auditLog.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        action: 'LOGIN',
        entity: 'User',
        entityId: user.id,
        ipAddress: req.ip,
      },
    });

    const subscription = await prisma.subscription.findUnique({
      where: { tenantId: tenant.id },
      select: { plan: true, hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true, hasSuppliers: true, hasExpenses: true, hasQuotes: true, hasReturns: true, hasCRM: true, hasCreditAccount: true, hasFinancialReports: true, hasAutoPurchases: true, hasNotifications: true, hasBarcodeScanner: true, hasPaymentGateway: true, hasEcommerce: true, hasAppointments: true, hasMobileApp: true, hasLiveDashboard: true, hasWhatsapp: true, hasExpiry: true, hasMenu: true, isActive: true, planId: true },
    });
    const planData = subscription?.planId
      ? await prisma.plan.findUnique({ where: { id: subscription.planId }, select: { id: true, name: true } })
      : null;

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, address: tenant.address, phone: tenant.phone, disabledModules: tenant.disabledModules },
      subscription: { ...subscription, planName: planData?.name || null },
    });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/auth/pin-login — Acceso rápido con PIN (solo POS / empleados)
router.post('/pin-login', loginLimiter, async (req: Request, res: Response) => {
  try {
    const { pin, tenantSlug } = z.object({
      pin:        z.string().length(4).regex(/^\d{4}$/),
      tenantSlug: z.string().min(1),
    }).parse(req.body);

    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Comercio no encontrado' }); return;
    }

    // Buscamos todos los usuarios activos del tenant que tengan PIN
    const users = await prisma.user.findMany({
      where: { tenantId: tenant.id, isActive: true, pin: { not: null } },
    });

    let matched: typeof users[0] | null = null;
    for (const u of users) {
      if (u.pin && await bcrypt.compare(pin, u.pin)) { matched = u; break; }
    }

    if (!matched) { res.status(401).json({ error: 'PIN incorrecto' }); return; }

    const token = jwt.sign(
      { userId: matched.id, tenantId: tenant.id, role: matched.role },
      process.env.API_SECRET_KEY as string,
      { expiresIn: '8h' },
    );

    const subscription = await prisma.subscription.findUnique({
      where: { tenantId: tenant.id },
      select: { plan: true, hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true, hasSuppliers: true, hasExpenses: true, hasQuotes: true, hasReturns: true, hasCRM: true, hasCreditAccount: true, hasFinancialReports: true, hasAutoPurchases: true, hasNotifications: true, hasBarcodeScanner: true, hasPaymentGateway: true, hasEcommerce: true, hasAppointments: true, hasMobileApp: true, hasLiveDashboard: true, hasWhatsapp: true, hasExpiry: true, hasMenu: true, isActive: true, planId: true },
    });
    const planData2 = subscription?.planId
      ? await prisma.plan.findUnique({ where: { id: subscription.planId }, select: { id: true, name: true } })
      : null;

    res.json({
      token,
      user:   { id: matched.id, name: matched.name, email: matched.email, role: matched.role },
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, address: tenant.address, phone: tenant.phone, disabledModules: tenant.disabledModules },
      subscription: { ...subscription, planName: planData2?.name || null },
    });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/auth/change-password — Cambia contraseña del usuario autenticado
router.post('/change-password', authenticate, async (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = req.user!;
    const { currentPassword, newPassword } = z.object({
      currentPassword: z.string().min(1),
      newPassword:     z.string().min(6),
    }).parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) { res.status(404).json({ error: 'Usuario no encontrado' }); return; }

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) { res.status(401).json({ error: 'Contraseña actual incorrecta' }); return; }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'UPDATE', entity: 'User', entityId: userId, newValues: { passwordChanged: true } },
    });
    res.json({ message: 'Contraseña actualizada' });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/auth/me — Devuelve el usuario y suscripción actuales desde el token
router.get('/me', authenticate, async (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = req.user!;

    const [user, tenant, subscription] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true, role: true, isActive: true },
      }),
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, name: true, slug: true, isActive: true, address: true, phone: true, disabledModules: true },
      }),
      prisma.subscription.findUnique({
        where: { tenantId },
        select: { plan: true, hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true, hasSuppliers: true, hasExpenses: true, hasQuotes: true, hasReturns: true, hasCRM: true, hasCreditAccount: true, hasFinancialReports: true, hasAutoPurchases: true, hasNotifications: true, hasBarcodeScanner: true, hasPaymentGateway: true, hasEcommerce: true, hasAppointments: true, hasMobileApp: true, hasLiveDashboard: true, hasWhatsapp: true, hasExpiry: true, hasMenu: true, isActive: true, planId: true },
      }),
    ]);

    if (!user || !tenant) {
      res.status(404).json({ error: 'Usuario o comercio no encontrado' });
      return;
    }
    if (!user.isActive || !tenant.isActive) {
      res.status(401).json({ error: 'Cuenta desactivada' });
      return;
    }

    res.json({ user, tenant, subscription });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// PATCH /api/auth/tenant — Editar datos del comercio y módulos activos del negocio (ADMIN)
const updateTenantSelfSchema = z.object({
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(120).optional(),
  slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/, 'El slug solo puede contener minúsculas, números y guiones').optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  disabledModules: z.array(z.string()).optional(),
});

router.patch('/tenant', authenticate, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const parsed = updateTenantSelfSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const d = parsed.data;
    if (d.slug) {
      const existing = await prisma.tenant.findFirst({
        where: { slug: d.slug, id: { not: tenantId } },
        select: { id: true },
      });
      if (existing) {
        res.status(409).json({ error: `El slug "${d.slug}" ya está en uso por otro comercio` });
        return;
      }
    }

    const updated = await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.slug !== undefined ? { slug: d.slug } : {}),
        ...(d.phone !== undefined ? { phone: d.phone || null } : {}),
        ...(d.address !== undefined ? { address: d.address || null } : {}),
        ...(d.disabledModules !== undefined ? { disabledModules: d.disabledModules } : {}),
      },
      select: { id: true, name: true, slug: true, address: true, phone: true, disabledModules: true },
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPDATE',
        entity: 'Tenant',
        entityId: tenantId,
        newValues: d as object,
        ipAddress: req.ip,
      },
    });

    res.json({ tenant: updated });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el comercio' });
  }
});

// ── POST /api/auth/forgot-password ─────────────────────────────────────────
const forgotSchema = z.object({
  email:      z.string().email(),
  tenantSlug: z.string().min(1),
});

router.post('/forgot-password', forgotLimiter, async (req: Request, res: Response) => {
  try {
    const { email, tenantSlug } = forgotSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
    if (!tenant) { res.json({ ok: true }); return; } // no revelar si el tenant existe

    const user = await prisma.user.findUnique({
      where: { tenantId_email: { tenantId: tenant.id, email } },
    });

    if (user && user.isActive) {
      const rawToken = randomUUID();
      const expiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hora
      const hashedToken = await bcrypt.hash(rawToken, 10);

      await prisma.user.update({
        where: { id: user.id },
        data:  { resetToken: hashedToken, resetTokenExpiry: expiry },
      });

      const resetUrl = `${process.env.WEB_URL ?? 'http://localhost:3001'}/reset-password?token=${rawToken}&slug=${tenantSlug}`;
      const { sendPasswordResetEmail } = await import('../services/email.service');
      await sendPasswordResetEmail(email, resetUrl, tenant.name);

      if (process.env.NODE_ENV !== 'production') {
        res.json({ ok: true, _dev_token: rawToken, _dev_url: resetUrl }); return;
      }
    }
    // Siempre responder ok para no revelar si el email existe
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// ── POST /api/auth/reset-password ────────────────────────────────────────
const resetSchema = z.object({
  token:       z.string().uuid(),
  tenantSlug:  z.string().min(1),
  newPassword: z.string().min(8),
});

router.post('/reset-password', async (req: Request, res: Response) => {
  try {
    const { token, tenantSlug, newPassword } = resetSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
    if (!tenant) { res.status(400).json({ error: 'Token inválido o expirado' }); return; }

    const usersWithTokens = await prisma.user.findMany({
      where: {
        tenantId:          tenant.id,
        resetTokenExpiry:  { gt: new Date() },
        resetToken:        { not: null },
        isActive:          true,
        deletedAt:         null,
      },
    });

    let matchedUser: typeof usersWithTokens[0] | null = null;
    for (const u of usersWithTokens) {
      if (u.resetToken && await bcrypt.compare(token, u.resetToken)) {
        matchedUser = u;
        break;
      }
    }

    if (!matchedUser) { res.status(400).json({ error: 'Token inválido o expirado' }); return; }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: matchedUser.id },
      data:  { passwordHash, resetToken: null, resetTokenExpiry: null },
    });

    await prisma.auditLog.create({
      data: {
        tenantId: tenant.id,
        userId: matchedUser.id,
        action: 'UPDATE',
        entity: 'User',
        entityId: matchedUser.id,
        newValues: { passwordReset: true },
      },
    });

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
