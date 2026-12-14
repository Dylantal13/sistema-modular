import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export interface JwtPayload {
  userId: string;
  tenantId?: string;
  role?: string;
  franchiseId?: string;
  isSuperAdmin?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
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

export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  const cookieToken = extractCookieValue(req.headers.cookie, 'sm_session');
  const token = bearerToken || cookieToken;

  if (!token) {
    res.status(401).json({ error: 'Token no proporcionado' });
    return;
  }

  try {
    const payload = jwt.verify(token, process.env.API_SECRET_KEY as string) as JwtPayload;
    req.user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado' });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'ADMIN' && req.user?.role !== 'FRANCHISE_ADMIN' && !req.user?.isSuperAdmin) {
    res.status(403).json({ error: 'Se requiere rol de administrador' });
    return;
  }
  next();
}

export function requireFranchiseAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'FRANCHISE_ADMIN' && req.user?.role !== 'ADMIN' && !req.user?.isSuperAdmin) {
    res.status(403).json({ error: 'Se requiere acceso corporativo o administrador' });
    return;
  }
  next();
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user?.isSuperAdmin) {
    res.status(403).json({ error: 'Se requiere rol de super administrador de plataforma' });
    return;
  }
  next();
}
