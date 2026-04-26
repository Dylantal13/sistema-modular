import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';

const METHOD_ACTION: Record<string, string> = {
  POST: 'CREATE',
  PUT: 'UPDATE',
  PATCH: 'UPDATE',
  DELETE: 'DELETE',
};

/** Infiere el nombre de la entidad desde el path de la ruta.
 *  /api/products/123 → "Product"
 *  /api/sales        → "Sale"
 */
const PATH_ENTITY: Record<string, string> = {
  products: 'Product',
  sales: 'Sale',
  users: 'User',
  categories: 'Category',
  subscriptions: 'Subscription',
  tenants: 'Tenant',
  auth: 'Auth',
};

function inferEntity(path: string): string {
  const segments = path.split('/').filter(Boolean);
  // path viene de Express como "/products/123", segments[0] = 'products'
  const key = segments[0] ?? 'unknown';
  return PATH_ENTITY[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

/**
 * Audit Middleware — registra en AuditLog cada petición
 * de modificación exitosa (POST, PUT, PATCH, DELETE).
 *
 * Debe aplicarse DESPUÉS de `authenticate` y `tenantGuard`.
 */
export function auditMiddleware(req: Request, res: Response, next: NextFunction): void {
  const action = METHOD_ACTION[req.method];

  // Solo aplica a mutaciones de usuarios autenticados
  if (!action || !req.user) {
    next();
    return;
  }

  const entity = inferEntity(req.path);
  const entityId = (req.params.id as string) ?? null;
  // Captura snapshot del body (sin campos sensibles)
  const { passwordHash, password, ...safeBody } = req.body ?? {};
  const requestSnapshot = req.method !== 'DELETE' ? safeBody : null;

  // Override res.json para capturar el ID del recurso creado en el response
  const originalJson = res.json.bind(res);
  res.json = function (body: unknown) {
    if (res.statusCode >= 200 && res.statusCode < 300 && req.user) {
      const responseId =
        entityId ??
        (body && typeof body === 'object' ? (body as Record<string, unknown>).id as string : null);

      prisma.auditLog
        .create({
          data: {
            tenantId: req.user.tenantId,
            userId: req.user.userId,
            action,
            entity,
            entityId: responseId ?? null,
            newValues: requestSnapshot,
            ipAddress: req.ip ?? null,
          },
        })
        .catch((err: unknown) => console.error('[AuditLog] Error al registrar:', err));
    }
    return originalJson(body);
  };

  next();
}
