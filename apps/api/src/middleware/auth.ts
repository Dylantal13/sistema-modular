import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';

export interface JwtPayload {
  userId: string;
  tenantId: string;
  homeTenantId?: string;
  role?: string;
  franchiseId?: string;
  isSuperAdmin?: boolean;
  isDemo?: boolean;
  iat?: number;
  exp?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

// Caché corta (15s) para validar estado activo de usuario/tenant sin saturar DB
// y permitir revocación inmediata vía invalidateAuthCache().
interface ActiveCacheEntry {
  active: boolean;
  expiresAt: number;
  revokedBefore?: number;
}
const AUTH_CACHE_TTL_MS = 15_000;
const userActiveCache = new Map<string, ActiveCacheEntry>();
const tenantActiveCache = new Map<string, ActiveCacheEntry>();
const superAdminCache = new Map<string, ActiveCacheEntry>();

export function invalidateAuthCache(opts?: { userId?: string; tenantId?: string; markRevokedNow?: boolean }): void {
  if (!opts) {
    userActiveCache.clear();
    tenantActiveCache.clear();
    superAdminCache.clear();
    return;
  }
  if (opts.userId) {
    if (opts.markRevokedNow) {
      userActiveCache.set(opts.userId, {
        active: true,
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        revokedBefore: Math.floor(Date.now() / 1000),
      });
    } else {
      userActiveCache.delete(opts.userId);
    }
    superAdminCache.delete(opts.userId);
  }
  if (opts.tenantId) {
    tenantActiveCache.delete(opts.tenantId);
  }
}

async function isUserAndTenantActive(payload: JwtPayload): Promise<boolean> {
  const now = Date.now();
  if (payload.isSuperAdmin) {
    const cached = superAdminCache.get(payload.userId);
    if (cached && cached.expiresAt > now) return cached.active;
    const admin = await prisma.platformAdmin.findUnique({
      where: { id: payload.userId },
      select: { id: true },
    });
    const active = Boolean(admin);
    superAdminCache.set(payload.userId, { active, expiresAt: now + AUTH_CACHE_TTL_MS });
    return active;
  }

  const cachedUser = userActiveCache.get(payload.userId);
  if (cachedUser?.revokedBefore && payload.iat && payload.iat < cachedUser.revokedBefore) {
    return false;
  }

  let userActive: boolean;
  let userRevokedBefore = cachedUser?.revokedBefore;
  if (cachedUser && cachedUser.expiresAt > now && !cachedUser.revokedBefore) {
    userActive = cachedUser.active;
  } else {
    const userTenantId = payload.homeTenantId ?? payload.tenantId;
    const user = await prisma.user.findFirst({
      where: { id: payload.userId, deletedAt: null, ...(userTenantId ? { tenantId: userTenantId } : {}) },
      select: { isActive: true, tokenRevokedBefore: true },
    });
    userActive = Boolean(user?.isActive);
    const dbRevokedSec = user?.tokenRevokedBefore
      ? Math.floor(user.tokenRevokedBefore.getTime() / 1000)
      : undefined;
    userRevokedBefore =
      dbRevokedSec && cachedUser?.revokedBefore
        ? Math.max(dbRevokedSec, cachedUser.revokedBefore)
        : (dbRevokedSec ?? cachedUser?.revokedBefore);
    userActiveCache.set(payload.userId, {
      active: userActive,
      expiresAt: now + AUTH_CACHE_TTL_MS,
      revokedBefore: userRevokedBefore,
    });
  }
  if (!userActive) return false;
  if (userRevokedBefore && payload.iat && payload.iat < userRevokedBefore) {
    return false;
  }

  if (payload.tenantId) {
    const cachedTenant = tenantActiveCache.get(payload.tenantId);
    if (cachedTenant && cachedTenant.expiresAt > now) {
      return cachedTenant.active;
    }
    const tenant = await prisma.tenant.findUnique({
      where: { id: payload.tenantId },
      select: { isActive: true },
    });
    const tenantActive = Boolean(tenant?.isActive);
    tenantActiveCache.set(payload.tenantId, { active: tenantActive, expiresAt: now + AUTH_CACHE_TTL_MS });
    return tenantActive;
  }

  return true;
}

export function extractCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  const isPlatformPath = req.originalUrl.startsWith('/api/platform') || req.originalUrl.startsWith('/api/admin');
  const cookieToken = isPlatformPath
    ? (extractCookieValue(req.headers.cookie, 'sm_platform_session') || extractCookieValue(req.headers.cookie, 'sm_session'))
    : extractCookieValue(req.headers.cookie, 'sm_session');
  const token = bearerToken || cookieToken;

  if (!token) {
    res.status(401).json({ error: 'Token no proporcionado' });
    return;
  }

  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, process.env.API_SECRET_KEY as string, {
      algorithms: ['HS256'],
    }) as JwtPayload;
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado' });
    return;
  }

  try {
    const active = await isUserAndTenantActive(payload);
    if (!active) {
      res.status(401).json({ error: 'Sesión revocada o cuenta desactivada' });
      return;
    }
  } catch (err) {
    console.error('[authenticate active check]', err);
    res.status(503).json({ error: 'No se pudo validar la sesión. Reintentá en unos segundos.' });
    return;
  }

  req.user = payload;

  // Protección estricta EXCLUSIVA para sesiones Demo (isDemo === true en JWT):
  // Los usuarios reales jamás entran en esta rama. Permite probar acciones en pantalla
  // sin modificar jamás la base de datos compartida de las cuentas demo.
  if (
    payload.isDemo === true &&
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    req.method !== 'OPTIONS' &&
    !req.originalUrl.startsWith('/api/auth/logout')
  ) {
    const bodyObj = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    res.status(200).json({
      ...bodyObj,
      id: (req.params as Record<string, string> | undefined)?.id || `demo-${Date.now()}`,
      ok: true,
      demoSimulated: true,
    });
    return;
  }

  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'ADMIN' && req.user?.role !== 'FRANCHISE_ADMIN' && !req.user?.isSuperAdmin) {
    res.status(403).json({ error: 'Se requiere rol de administrador' });
    return;
  }
  next();
}

export async function requireFranchiseAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.user?.isSuperAdmin || req.user?.role === 'FRANCHISE_ADMIN') {
    next();
    return;
  }
  if (req.user?.role === 'ADMIN' && (req.user?.homeTenantId || req.user?.tenantId)) {
    try {
      const originTenantId = req.user.homeTenantId ?? req.user.tenantId!;
      const tenant = await prisma.tenant.findUnique({
        where: { id: originTenantId },
        select: { isHeadquarters: true, franchiseId: true },
      });
      // Permitir a cualquier ADMIN del comercio entrar a las rutas de franquicia:
      // cada endpoint sensible de Casa Matriz (/policies, /sync-catalog, /switch-branch,
      // /royalties, /transfers, /invite-code/regenerate) valida `tenant.isHeadquarters` explícitamente.
      // Así las sucursales vinculadas (Plan Plus/Basic) pueden ver su estado en /overview y desvincularse.
      if (tenant) {
        next();
        return;
      }
    } catch (err) {
      console.error('[requireFranchiseAdmin]', err);
      res.status(503).json({ error: 'Error al verificar permisos de franquicia' });
      return;
    }
  }
  res.status(403).json({ error: 'Se requiere acceso corporativo (Casa Matriz) o administrador de franquicia' });
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user?.isSuperAdmin) {
    res.status(403).json({ error: 'Se requiere rol de super administrador de plataforma' });
    return;
  }
  next();
}
