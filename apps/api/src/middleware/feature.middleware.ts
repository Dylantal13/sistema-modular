import { Request, Response, NextFunction } from 'express';
import { validateFeatureAccess } from '../services/plan.service';

export function checkFeature(feature: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.user?.isSuperAdmin) {
        next();
        return;
      }
      const tenantId = req.user?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'No autenticado' });
        return;
      }

      const hasAccess = await validateFeatureAccess(tenantId, feature);
      if (!hasAccess) {
        res.status(403).json({ error: 'Módulo no disponible en tu plan' });
        return;
      }
      next();
    } catch (err) {
      console.error('[checkFeature]', err);
      res.status(503).json({ error: 'No se pudo verificar los permisos del plan' });
    }
  };
}
