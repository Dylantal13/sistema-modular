import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';

const DEFAULT_EMPLOYEE_MODULES = ['hasPOS', 'mod:inventory', 'hasMenu'];
const EMP_MODULES_CACHE_TTL_MS = 20_000;
const employeeModulesCache = new Map<string, { allowed: string[]; expiresAt: number }>();

export function invalidateEmployeeModulesCache(tenantId?: string): void {
  if (tenantId) {
    employeeModulesCache.delete(tenantId);
  } else {
    employeeModulesCache.clear();
  }
}

/**
 * Refuerzo backend de acceso por módulo para empleados (EMPLOYEE).
 * - ADMIN, FRANCHISE_ADMIN y SUPER_ADMIN siempre pasan.
 * - EMPLOYEE solo puede acceder si el módulo está habilitado en Tenant.employeeAllowedModules.
 * - Si moduleKey === '__ADMIN_ONLY__', se bloquea siempre para EMPLOYEE.
 */
export function requireEmployeeModule(moduleKey: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user;
      if (!user) {
        res.status(401).json({ error: 'No autenticado' });
        return;
      }
      if (user.isSuperAdmin || user.role === 'ADMIN' || user.role === 'FRANCHISE_ADMIN') {
        next();
        return;
      }

      if (moduleKey === '__ADMIN_ONLY__') {
        res.status(403).json({ error: 'Sección reservada para administradores' });
        return;
      }

      if (!user.tenantId) {
        res.status(403).json({ error: 'Comercio no identificado' });
        return;
      }

      const now = Date.now();
      let allowed: string[] | null = null;
      if (process.env.NODE_ENV !== 'test') {
        const cached = employeeModulesCache.get(user.tenantId);
        if (cached && cached.expiresAt > now) {
          allowed = cached.allowed;
        }
      }

      if (!allowed) {
        const tenant = await prisma.tenant.findUnique({
          where: { id: user.tenantId },
          select: { employeeAllowedModules: true },
        });
        allowed = tenant?.employeeAllowedModules ?? DEFAULT_EMPLOYEE_MODULES;
        if (process.env.NODE_ENV !== 'test') {
          employeeModulesCache.set(user.tenantId, { allowed, expiresAt: now + EMP_MODULES_CACHE_TTL_MS });
        }
      }

      if (!allowed.includes(moduleKey)) {
        res.status(403).json({ error: 'Tu cuenta de empleado no tiene habilitado este módulo' });
        return;
      }

      next();
    } catch (err) {
      console.error('[requireEmployeeModule]', err);
      res.status(500).json({ error: 'Error al verificar permisos del módulo' });
    }
  };
}
