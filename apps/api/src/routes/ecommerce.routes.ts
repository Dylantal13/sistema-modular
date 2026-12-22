import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { encryptSecret } from '../lib/crypto';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasEcommerce'));

// GET /api/ecommerce/configs
router.get('/configs', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const configs = await prisma.ecommerceConfig.findMany({
      where: { tenantId },
      include: { syncLogs: { take: 5, orderBy: { createdAt: 'desc' } } },
    });
    res.json(configs.map(({ apiKey, ...rest }) => ({ ...rest, hasApiKey: Boolean(apiKey) })));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/ecommerce/configs
const configSchema = z.object({
  platform: z.enum(['tiendanube', 'mercadolibre']),
  apiKey: z.string().min(1),
  storeId: z.string().optional(),
});

router.post('/configs', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = configSchema.parse(req.body);

    const encryptedApiKey = encryptSecret(data.apiKey);
    const config = await prisma.ecommerceConfig.upsert({
      where: { tenantId_platform: { tenantId, platform: data.platform } },
      update: { apiKey: encryptedApiKey, storeId: data.storeId, isActive: true } as any,
      create: { tenantId, platform: data.platform, apiKey: encryptedApiKey, storeId: data.storeId } as any,
    });

    await prisma.syncLog.create({
      data: { tenantId, configId: config.id, action: 'config_created', status: 'success', details: 'Configuración guardada' } as any,
    });

    const { apiKey: _hidden, ...safeConfig } = config as any;
    res.status(201).json({ ...safeConfig, hasApiKey: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// DELETE /api/ecommerce/configs/:id
router.delete('/configs/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.ecommerceConfig.deleteMany({ where: { id: req.params.id, tenantId } });
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/ecommerce/sync — sincronizar catálogo (simulado)
router.post('/sync/:configId', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const config = await prisma.ecommerceConfig.findFirst({ where: { id: req.params.configId, tenantId } });
    if (!config) { res.status(404).json({ error: 'Configuración no encontrada' }); return; }

    const products = await prisma.product.findMany({ where: { tenantId, isActive: true } });

    await Promise.all([
      prisma.ecommerceConfig.update({ where: { id: config.id }, data: { lastSync: new Date() } as any }),
      prisma.syncLog.create({
        data: {
          tenantId, configId: config.id, action: 'catalog_sync', status: 'success',
          details: `Sincronizados ${products.length} productos (simulado). Plataforma: ${config.platform}`,
        } as any,
      }),
    ]);

    res.json({ synced: products.length, platform: config.platform });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// GET /api/ecommerce/sync-logs
router.get('/sync-logs', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const logs = await prisma.syncLog.findMany({
      where: { tenantId },
      take: 50,
      orderBy: { createdAt: 'desc' },
    });
    res.json(logs);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

export default router;
