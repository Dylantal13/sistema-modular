import { Request, Response, NextFunction } from 'express';
import { syncAndGetTenantBillingStatus } from '../lib/billing-status';

/**
 * Rutas permitidas incluso cuando la cuenta está bloqueada por falta de pago
 * (para que el usuario pueda consultar su estado y subir su comprobante de pago).
 */
const BLOCKED_ALLOWED_PATHS = [
  '/api/auth/me',
  '/api/auth/upgrade-plan',
  '/api/auth/submit-payment-proof',
  '/api/auth/transfer-proofs',
  '/api/plans/billing-config',
  '/api/franchise/switch-branch',
];

/**
 * Tenant Guard — garantiza aislamiento multitenant y bloquea automáticamente
 * peticiones directas cuando la cuenta superó el período de gracia de 3 días
 * o fue bloqueada por rechazo de comprobante.
 *
 * Debe aplicarse DESPUÉS de `authenticate`.
 * Los super admins de plataforma (isSuperAdmin) están exentos.
 */
export async function tenantGuard(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'No autenticado' });
    return;
  }

  // Los super admins pueden acceder a todos los tenants
  if (req.user.isSuperAdmin) {
    next();
    return;
  }

  if (!req.user.tenantId) {
    res.status(401).json({ error: 'Token sin tenant asociado' });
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

  // Verificar vencimiento y bloqueo automático en backend (impide bypass desde consola)
  const fullPath = req.originalUrl.split('?')[0];
  const isAllowedWhileBlocked = BLOCKED_ALLOWED_PATHS.some((p) => fullPath.startsWith(p));

  if (req.user.tenantId && !isAllowedWhileBlocked) {
    try {
      const billingStatus = await syncAndGetTenantBillingStatus(req.user.tenantId);
      if (billingStatus.isBlocked) {
        res.status(402).json({
          error: 'Cuenta suspendida por falta de pago. Regularizá tu suscripción para continuar.',
          code: 'ACCOUNT_BLOCKED',
          billingStatus,
        });
        return;
      }
    } catch (err) {
      console.error('[tenantGuard billing check]', err);
      res.status(503).json({ error: 'No se pudo verificar el estado de suscripción. Reintentá en unos segundos.' });
      return;
    }
  }

  next();
}
