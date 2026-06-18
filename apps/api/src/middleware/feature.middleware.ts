import { Request, Response, NextFunction } from 'express';
import { validateFeatureAccess } from '../services/plan.service';

export function checkFeature(feature: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tenantId = req.user?.tenantId || req.body?.tenantId;
      if (!tenantId) { next(); return; }

      const hasAccess = await validateFeatureAccess(tenantId, feature);
      if (!hasAccess) {
        res.status(403).json({ error: 'Módulo no disponible en tu plan' });
        return;
      }
      next();
    } catch { next(); }
  };
}
