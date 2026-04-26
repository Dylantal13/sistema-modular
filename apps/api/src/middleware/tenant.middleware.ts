import { Request, Response, NextFunction } from 'express';

/**
 * Tenant Guard — garantiza que cada petición autenticada
 * solo acceda a datos de su propio tenant_id (multitenancy).
 *
 * Debe aplicarse DESPUÉS de `authenticate`.
 */
export function tenantGuard(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'No autenticado' });
    return;
  }

  // Si el body incluye un tenantId explícito, debe coincidir con el del JWT
  if (req.body?.tenantId && req.body.tenantId !== req.user.tenantId) {
    res.status(403).json({ error: 'Acceso denegado: tenant incorrecto' });
    return;
  }

  // Si los query params incluyen tenantId, también debe coincidir
  if (req.query?.tenantId && req.query.tenantId !== req.user.tenantId) {
    res.status(403).json({ error: 'Acceso denegado: tenant incorrecto en query' });
    return;
  }

  next();
}
