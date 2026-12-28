import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { encryptSecret, decryptSecret } from '../lib/crypto';
import { validateAfipCredentials } from '../services/afip.service';
import { inspectAfipCertExpiry } from '../services/health-alerts.service';

const router = Router();
router.use(authenticate, tenantGuard, requireAdmin);

// ── Zod schema ────────────────────────────────────────────────────────────

const afipConfigSchema = z.object({
  cuit:        z.string().regex(/^\d{11}$/, 'CUIT debe tener 11 dígitos sin guiones'),
  puntoVenta:  z.number().int().min(1).max(9999),
  certContent: z.string().optional().default(''),
  keyContent:  z.string().optional().default(''),
  production:  z.boolean().optional().default(false),
});

// ── GET /api/afip/config — Obtener config actual (sin exponer keys completas) ─

router.get('/config', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const cfg = await prisma.afipConfig.findUnique({ where: { tenantId } });
    if (!cfg) { res.json({ configured: false }); return; }

    const hasCert = Boolean(cfg.certContent && cfg.certContent.trim().length >= 10);
    const hasKey = Boolean(cfg.keyContent && cfg.keyContent.trim().length >= 10);
    const certExpiry = hasCert ? inspectAfipCertExpiry(cfg.certContent) : { expiresAt: null, daysLeft: null };
    res.json({
      configured:    hasCert && hasKey,
      hasCert,
      hasKey,
      verified:      Boolean(cfg.isActive && cfg.verifiedAt),
      verifiedAt:    cfg.verifiedAt,
      cuit:          cfg.cuit,
      puntoVenta:    cfg.puntoVenta,
      production:    cfg.production,
      isActive:      cfg.isActive,
      updatedAt:     cfg.updatedAt,
      certPreview:   hasCert ? `${cfg.certContent.slice(0, 60)}…` : '',
      certExpiresAt: certExpiry.expiresAt,
      certDaysLeft:  certExpiry.daysLeft,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ── POST /api/afip/config — Guardar / actualizar configuración AFIP ────────

router.post('/config', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const parsed = afipConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const existing = await prisma.afipConfig.findUnique({ where: { tenantId } });
    const rawCert = parsed.data.certContent.trim();
    const rawKey = parsed.data.keyContent.trim();

    const nextCertEncrypted = rawCert.length >= 10
      ? encryptSecret(rawCert)
      : (existing?.certContent ?? '');
    const nextKeyEncrypted = rawKey.length >= 10
      ? encryptSecret(rawKey)
      : (existing?.keyContent ?? '');

    const hasCert = nextCertEncrypted.trim().length >= 10;
    const hasKey = nextKeyEncrypted.trim().length >= 10;
    const isComplete = hasCert && hasKey;

    const data = {
      cuit:        parsed.data.cuit,
      puntoVenta:  parsed.data.puntoVenta,
      certContent: nextCertEncrypted,
      keyContent:  nextKeyEncrypted,
      production:  parsed.data.production,
      isActive:    isComplete,
      verifiedAt:  null as Date | null,
    };

    const cfg = await prisma.afipConfig.upsert({
      where:  { tenantId },
      update: data,
      create: { tenantId, ...data },
    });

    await prisma.auditLog.create({
      data: {
        tenantId, userId,
        action:   'UPDATE',
        entity:   'AfipConfig',
        entityId: cfg.id,
        newValues: { cuit: cfg.cuit, puntoVenta: cfg.puntoVenta, production: cfg.production, isComplete },
        ipAddress: req.ip,
      },
    });

    res.json({
      ok: true,
      cuit: cfg.cuit,
      puntoVenta: cfg.puntoVenta,
      production: cfg.production,
      hasCert,
      hasKey,
      isComplete,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ── POST /api/afip/test — Probar conexión real contra ARCA/AFIP ──────────

router.post('/test', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const cfg = await prisma.afipConfig.findUnique({ where: { tenantId } });
    if (!cfg || !cfg.isActive) {
      res.status(400).json({ valid: false, error: 'Primero guardá tu CUIT, Punto de Venta, Certificado y Clave privada.' });
      return;
    }

    const result = await validateAfipCredentials({
      cuit:        cfg.cuit,
      puntoVenta:  cfg.puntoVenta,
      certContent: decryptSecret(cfg.certContent),
      keyContent:  decryptSecret(cfg.keyContent),
      production:  cfg.production,
    });

    let verifiedAt: Date | null = null;
    if (result.valid) {
      verifiedAt = new Date();
      await prisma.afipConfig.update({
        where: { tenantId },
        data:  { verifiedAt },
      });
    }

    res.status(result.valid ? 200 : 400).json({
      ...result,
      verified:    result.valid,
      verifiedAt,
      environment: cfg.production ? 'production' : 'homologacion',
      puntoVenta:  cfg.puntoVenta,
    });
  } catch (err: any) {
    console.error('[AFIP test error]', err);
    res.status(500).json({ valid: false, error: err?.message || 'Error al probar conexión con ARCA' });
  }
});

// ── DELETE /api/afip/config — Eliminar configuración AFIP ─────────────────

router.delete('/config', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.afipConfig.deleteMany({ where: { tenantId } });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
