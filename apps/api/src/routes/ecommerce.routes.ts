import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { encryptSecret } from '../lib/crypto';
import {
  buildMercadoLibreAuthUrl,
  buildTiendanubeAuthUrl,
  decodeChannelTokens,
  encodeChannelTokens,
  exchangeMercadoLibreCode,
  exchangeTiendanubeCode,
  getValidMercadoLibreToken,
  getWebBase,
  ingestMercadoLibreOrder,
  ingestTiendanubeOrder,
  isMercadoLibreOAuthReady,
  isTiendanubeOAuthReady,
  registerTiendanubeWebhooks,
  syncMercadoLibreCatalog,
  syncTiendanubeCatalog,
  verifyChannelOAuthState,
  verifyTiendanubeHmac,
} from '../services/ecommerce-channels.service';

const router = Router();

// ═════════════════════════════════════════════════════════════════════════════
// CALLBACKS OAUTH Y WEBHOOKS PÚBLICOS (sin sesión JWT de usuario)
// ═════════════════════════════════════════════════════════════════════════════

// GET /api/ecommerce/tn/callback — Callback OAuth Tiendanube
router.get('/tn/callback', async (req: Request, res: Response) => {
  const webBase = getWebBase();
  try {
    const code = String(req.query.code || '').trim();
    const state = String(req.query.state || '').trim();
    const verified = verifyChannelOAuthState(state, 'tiendanube');
    if (!code || !verified) {
      res.redirect(`${webBase}/ecommerce?channel_error=tn_state_invalid`);
      return;
    }

    const { accessToken, storeId } = await exchangeTiendanubeCode(code);
    const config = await prisma.ecommerceConfig.upsert({
      where: { tenantId_platform: { tenantId: verified.tenantId, platform: 'tiendanube' } },
      update: { apiKey: encodeChannelTokens({ accessToken }), storeId, isActive: true } as any,
      create: { tenantId: verified.tenantId, platform: 'tiendanube', apiKey: encodeChannelTokens({ accessToken }), storeId } as any,
    });

    await registerTiendanubeWebhooks(storeId, accessToken);
    await prisma.syncLog.create({
      data: {
        tenantId: verified.tenantId,
        configId: config.id,
        action: 'oauth_connected',
        status: 'success',
        details: `Tienda Tiendanube #${storeId} conectada (catálogo, pedidos y envíos).`,
      } as any,
    });

    res.redirect(`${webBase}/ecommerce?channel_connected=tiendanube`);
  } catch (err) {
    console.error('[Tiendanube OAuth Callback]', err);
    res.redirect(`${webBase}/ecommerce?channel_error=tn_oauth_failed`);
  }
});

// POST /api/ecommerce/tn/webhook — Webhooks de pedidos, envíos y privacidad (LGPD) de Tiendanube
router.post('/tn/webhook', async (req: Request, res: Response) => {
  try {
    const rawBuf = (req as Request & { rawBody?: Buffer }).rawBody;
    const rawBody = rawBuf ? rawBuf.toString('utf8') : JSON.stringify(req.body ?? {});
    const sig = req.headers['x-linkedstore-hmac-sha256'] as string | undefined;
    // Responder 200 a eventos obligatorios de privacidad LGPD
    const event = String(req.body?.event || '').toLowerCase();
    if (event === 'store/redact' || event === 'customers/redact' || event === 'customers/data_request') {
      res.status(200).json({ ok: true });
      return;
    }

    const isProd = process.env.NODE_ENV === 'production';
    if (!sig) {
      if (isProd || Boolean(process.env.TN_CLIENT_SECRET)) {
        res.status(401).json({ error: 'Firma HMAC requerida' });
        return;
      }
    } else if (!verifyTiendanubeHmac(rawBody, sig)) {
      res.status(401).json({ error: 'Firma HMAC inválida' });
      return;
    }

    const storeId = String(req.body?.store_id || '').trim();
    const resourceId = req.body?.id;
    res.status(200).json({ ok: true });

    if (!storeId || !resourceId) return;
    const config = await prisma.ecommerceConfig.findFirst({
      where: { platform: 'tiendanube', storeId, isActive: true },
    });
    if (!config) return;

    if (event === 'order/paid' || event === 'order/fulfilled') {
      const { accessToken } = decodeChannelTokens(config.apiKey);
      await ingestTiendanubeOrder(config.tenantId, storeId, accessToken, resourceId);
    }
  } catch (err) {
    console.error('[Tiendanube Webhook]', err);
    if (!res.headersSent) res.status(200).json({ ok: true });
  }
});

// GET /api/ecommerce/ml/callback — Callback OAuth Mercado Libre
router.get('/ml/callback', async (req: Request, res: Response) => {
  const webBase = getWebBase();
  try {
    const code = String(req.query.code || '').trim();
    const state = String(req.query.state || '').trim();
    const verified = verifyChannelOAuthState(state, 'mercadolibre');
    if (!code || !verified) {
      res.redirect(`${webBase}/ecommerce?channel_error=ml_state_invalid`);
      return;
    }

    const tokens = await exchangeMercadoLibreCode(code);
    const config = await prisma.ecommerceConfig.upsert({
      where: { tenantId_platform: { tenantId: verified.tenantId, platform: 'mercadolibre' } },
      update: { apiKey: encodeChannelTokens(tokens), storeId: tokens.userId, isActive: true } as any,
      create: { tenantId: verified.tenantId, platform: 'mercadolibre', apiKey: encodeChannelTokens(tokens), storeId: tokens.userId } as any,
    });

    await prisma.syncLog.create({
      data: {
        tenantId: verified.tenantId,
        configId: config.id,
        action: 'oauth_connected',
        status: 'success',
        details: `Cuenta Mercado Libre #${tokens.userId} conectada (publicaciones, ventas y Mercado Envíos).`,
      } as any,
    });

    res.redirect(`${webBase}/ecommerce?channel_connected=mercadolibre`);
  } catch (err) {
    console.error('[MercadoLibre OAuth Callback]', err);
    res.redirect(`${webBase}/ecommerce?channel_error=ml_oauth_failed`);
  }
});

// POST /api/ecommerce/ml/webhook — Notificaciones de Mercado Libre (orders_v2, shipments, items)
router.post('/ml/webhook', async (req: Request, res: Response) => {
  try {
    // Mercado Libre exige respuesta 200 rápida (<500ms)
    res.status(200).json({ ok: true });

    const topic = String(req.body?.topic || '').toLowerCase();
    const userId = String(req.body?.user_id || '').trim();
    const resource = String(req.body?.resource || '').trim();
    if (!userId || !resource) return;

    const config = await prisma.ecommerceConfig.findFirst({
      where: { platform: 'mercadolibre', storeId: userId, isActive: true },
    });
    if (!config) return;

    if (topic === 'orders_v2' || topic === 'orders') {
      const orderId = resource.replace(/^\/orders\//, '').replace(/\D/g, '');
      if (!orderId) return;
      const tokens = await getValidMercadoLibreToken(config.id, config.apiKey);
      await ingestMercadoLibreOrder(config.tenantId, orderId, tokens.accessToken);
    }
  } catch (err) {
    console.error('[MercadoLibre Webhook]', err);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// RUTAS AUTENTICADAS DEL COMERCIO
// ═════════════════════════════════════════════════════════════════════════════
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
    res.json({
      configs: configs.map(({ apiKey, ...rest }) => ({ ...rest, hasApiKey: Boolean(apiKey) })),
      oauthReady: {
        tiendanube: isTiendanubeOAuthReady(),
        mercadolibre: isMercadoLibreOAuthReady(),
      },
    });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/ecommerce/:platform/connect-link — Generar link OAuth 1-clic
router.post('/:platform/connect-link', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const platform = String(req.params.platform || '').toLowerCase();
    if (platform === 'tiendanube') {
      if (!isTiendanubeOAuthReady()) {
        res.status(503).json({ error: 'Tiendanube OAuth aún no está configurado en el servidor (TN_CLIENT_ID / TN_CLIENT_SECRET).' });
        return;
      }
      res.json({ url: buildTiendanubeAuthUrl(tenantId) });
      return;
    }
    if (platform === 'mercadolibre') {
      if (!isMercadoLibreOAuthReady()) {
        res.status(503).json({ error: 'Mercado Libre OAuth aún no está configurado en el servidor (ML_CLIENT_ID / ML_CLIENT_SECRET).' });
        return;
      }
      res.json({ url: buildMercadoLibreAuthUrl(tenantId) });
      return;
    }
    res.status(400).json({ error: 'Plataforma no soportada' });
  } catch (err) {
    console.error('[Ecommerce connect-link]', err);
    res.status(500).json({ error: 'No se pudo iniciar la vinculación' });
  }
});

// POST /api/ecommerce/configs (alta manual alternativa)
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

// POST /api/ecommerce/sync/:configId — Sincronización REAL bidireccional con Tiendanube o Mercado Libre
router.post('/sync/:configId', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const config = await prisma.ecommerceConfig.findFirst({ where: { id: req.params.configId, tenantId } });
    if (!config) { res.status(404).json({ error: 'Configuración no encontrada' }); return; }
    if (!config.storeId) { res.status(400).json({ error: 'Falta Store ID / User ID en la vinculación' }); return; }

    let result: { matched: number; updated: number; totalRemote: number };
    if (config.platform === 'tiendanube') {
      const { accessToken } = decodeChannelTokens(config.apiKey);
      result = await syncTiendanubeCatalog(tenantId, config.storeId, accessToken);
    } else if (config.platform === 'mercadolibre') {
      const tokens = await getValidMercadoLibreToken(config.id, config.apiKey);
      result = await syncMercadoLibreCatalog(tenantId, config.storeId, tokens.accessToken);
    } else {
      res.status(400).json({ error: 'Plataforma no soportada' });
      return;
    }

    await Promise.all([
      prisma.ecommerceConfig.update({ where: { id: config.id }, data: { lastSync: new Date() } as any }),
      prisma.syncLog.create({
        data: {
          tenantId,
          configId: config.id,
          action: 'catalog_sync',
          status: 'success',
          details: `Sincronización real (${config.platform}): ${result.updated}/${result.matched} ítems actualizados de ${result.totalRemote} publicados.`,
        } as any,
      }),
    ]);

    res.json({ ok: true, synced: result.updated, matched: result.matched, totalRemote: result.totalRemote, platform: config.platform });
  } catch (err: any) {
    console.error('[Ecommerce Sync POST]', err);
    res.status(502).json({ error: err?.message || 'Error al sincronizar con la plataforma externa' });
  }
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
