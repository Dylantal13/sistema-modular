import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { requireEmployeeModule } from '../middleware/employee-module.middleware';
import { encryptSecret, decryptSecret } from '../lib/crypto';
import { realtimeBus } from '../lib/realtime';
import {
  type ShippingProviderConfig,
  testShippingProviderConnection,
  quoteLiveShipping,
  createLiveShipment,
} from '../services/shipping-provider.service';

const router = Router();

const shippingConfigSchema = z.object({
  provider: z.enum(['NONE', 'ZIPPIN', 'ENVIOPACK']),
  apiKey: z.string().trim().max(240).optional(),
  apiSecret: z.string().trim().max(240).optional(),
  accountId: z.string().trim().max(80).optional(),
  originId: z.string().trim().max(80).optional(),
  originPostalCode: z.string().trim().max(16).optional(),
  defaultWeightGrams: z.number().int().min(50).max(100000).optional(),
  defaultLengthCm: z.number().int().min(1).max(300).optional(),
  defaultWidthCm: z.number().int().min(1).max(300).optional(),
  defaultHeightCm: z.number().int().min(1).max(300).optional(),
});

function safeDecryptSecret(value?: string): string | undefined {
  if (!value) return undefined;
  const parts = value.split(':');
  if (parts.length === 3 && parts.every((p) => /^[0-9a-f]+$/i.test(p))) {
    try {
      return decryptSecret(value);
    } catch {
      return value;
    }
  }
  return value;
}

function resolveShippingConfig(raw: ShippingProviderConfig | null | undefined): ShippingProviderConfig | null {
  if (!raw) return null;
  return {
    ...raw,
    apiKey: safeDecryptSecret(raw.apiKey),
    apiSecret: safeDecryptSecret(raw.apiSecret),
  };
}

function sanitizeConfig(raw: ShippingProviderConfig | null | undefined) {
  return {
    provider: raw?.provider || 'NONE',
    accountId: raw?.accountId || '',
    originId: raw?.originId || '',
    originPostalCode: raw?.originPostalCode || '',
    defaultWeightGrams: raw?.defaultWeightGrams ?? 500,
    defaultLengthCm: raw?.defaultLengthCm ?? 20,
    defaultWidthCm: raw?.defaultWidthCm ?? 15,
    defaultHeightCm: raw?.defaultHeightCm ?? 10,
    hasApiKey: Boolean(raw?.apiKey),
    hasApiSecret: Boolean(raw?.apiSecret),
  };
}

// ── GET /api/shipping/public/:slug/quote — Cotización en vivo por Código Postal ──
router.get('/public/:slug/quote', async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const postalCode = String(req.query.postalCode || '').replace(/\D/g, '');
    const declaredValue = Number(req.query.declaredValue || 1000) || 1000;
    const weightGrams = req.query.weightGrams ? Number(req.query.weightGrams) : undefined;

    if (!slug || postalCode.length < 4) {
      res.json({ provider: 'NONE', quotes: [] });
      return;
    }

    const tenant = await prisma.tenant.findFirst({
      where: { slug, isActive: true },
      select: { shippingProviderConfig: true },
    });
    const cfg = resolveShippingConfig((tenant?.shippingProviderConfig ?? null) as unknown as ShippingProviderConfig | null);
    if (!cfg || cfg.provider === 'NONE') {
      res.json({ provider: 'NONE', quotes: [] });
      return;
    }

    const quotes = await quoteLiveShipping(cfg, { postalCode, declaredValue, weightGrams });
    res.json({ provider: cfg.provider, quotes });
  } catch (err) {
    console.error('[Shipping Quote GET]', err);
    res.json({ provider: 'NONE', quotes: [] });
  }
});

// ── GET /api/shipping/config — Configuración sanitizada del comercio ──
router.get('/config', authenticate, tenantGuard, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { shippingProviderConfig: true },
    });
    res.json(sanitizeConfig((tenant?.shippingProviderConfig ?? null) as unknown as ShippingProviderConfig | null));
  } catch (err) {
    console.error('[Shipping Config GET]', err);
    res.status(500).json({ error: 'Error al cargar la configuración de correos' });
  }
});

// ── PATCH /api/shipping/config — Guardar credenciales Zippin / Envíopack ──
router.patch('/config', authenticate, tenantGuard, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = shippingConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    const d = parsed.data;
    const existing = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { shippingProviderConfig: true },
    });
    const prev = ((existing?.shippingProviderConfig ?? {}) as unknown as Partial<ShippingProviderConfig>);

    const nextCfg: ShippingProviderConfig = {
      provider: d.provider,
      apiKey: d.apiKey ? encryptSecret(d.apiKey) : (prev.provider === d.provider ? prev.apiKey : undefined),
      apiSecret: d.apiSecret ? encryptSecret(d.apiSecret) : (prev.provider === d.provider ? prev.apiSecret : undefined),
      accountId: d.accountId ?? prev.accountId ?? '',
      originId: d.originId ?? prev.originId ?? '',
      originPostalCode: d.originPostalCode ?? prev.originPostalCode ?? '',
      defaultWeightGrams: d.defaultWeightGrams ?? prev.defaultWeightGrams ?? 500,
      defaultLengthCm: d.defaultLengthCm ?? prev.defaultLengthCm ?? 20,
      defaultWidthCm: d.defaultWidthCm ?? prev.defaultWidthCm ?? 15,
      defaultHeightCm: d.defaultHeightCm ?? prev.defaultHeightCm ?? 10,
    };

    await prisma.tenant.update({
      where: { id: tenantId },
      data: { shippingProviderConfig: nextCfg as any },
    });

    res.json({ ok: true, config: sanitizeConfig(nextCfg) });
  } catch (err) {
    console.error('[Shipping Config PATCH]', err);
    res.status(500).json({ error: 'Error al guardar la configuración de correos' });
  }
});

// ── POST /api/shipping/test — Probar credenciales contra Zippin / Envíopack ──
router.post('/test', authenticate, tenantGuard, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = shippingConfigSchema.safeParse(req.body);
    const existing = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { shippingProviderConfig: true },
    });
    const prev: Partial<ShippingProviderConfig> =
      resolveShippingConfig((existing?.shippingProviderConfig ?? null) as unknown as ShippingProviderConfig | null) ?? {};
    const d = parsed.success ? parsed.data : prev;

    const testCfg: ShippingProviderConfig = {
      provider: d.provider || 'NONE',
      apiKey: d.apiKey || prev.apiKey,
      apiSecret: d.apiSecret || prev.apiSecret,
      accountId: d.accountId ?? prev.accountId,
      originId: d.originId ?? prev.originId,
      originPostalCode: d.originPostalCode ?? prev.originPostalCode,
    };

    const result = await testShippingProviderConnection(testCfg);
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    console.error('[Shipping Test POST]', err);
    res.status(500).json({ ok: false, message: 'Error al probar la conexión' });
  }
});

// ── POST /api/shipping/orders/:id/create-shipment — Generar envío y etiqueta PDF ──
router.post('/orders/:id/create-shipment', authenticate, tenantGuard, requireEmployeeModule('mod:pedidos'), async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const [tenant, order] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { shippingProviderConfig: true } }),
      prisma.menuOrder.findFirst({ where: { id: req.params.id, tenantId } }),
    ]);

    if (!order) {
      res.status(404).json({ error: 'Pedido no encontrado' });
      return;
    }
    const cfg = resolveShippingConfig((tenant?.shippingProviderConfig ?? null) as unknown as ShippingProviderConfig | null);
    if (!cfg || cfg.provider === 'NONE') {
      res.status(400).json({ error: 'Conectá Zippin o Envíopack en Tienda Online → Envíos y Pagos.' });
      return;
    }

    // Extraer Código Postal de deliveryAddress (ej. "CP 1638") o del body opcional
    const cpFromBody = typeof req.body?.postalCode === 'string' ? req.body.postalCode.replace(/\D/g, '') : '';
    const cpMatch = (order.deliveryAddress || '').match(/CP\s*(\d{4,5})/i);
    const postalCode = cpFromBody || cpMatch?.[1] || '';

    const result = await createLiveShipment(cfg, {
      orderNumber: order.orderNumber,
      customerName: order.customerName || 'Cliente',
      customerPhone: order.customerPhone || '',
      deliveryAddress: order.deliveryAddress || '',
      postalCode,
      city: order.deliveryZone || '',
      declaredValue: Number(order.total || 0),
      carrierName: order.shippingCarrier,
      serviceName: order.shippingServiceName,
    });

    const updated = await prisma.menuOrder.update({
      where: { id: order.id },
      data: {
        shippingCarrier: result.carrier,
        trackingNumber: result.trackingNumber,
        shippingExternalId: result.externalId,
        shippingLabelUrl: result.labelUrl,
      },
    });
    realtimeBus.publish(tenantId, 'kds:updated', { entityId: updated.id });
    res.json({ ok: true, order: updated });
  } catch (err: any) {
    console.error('[Shipping Create Shipment POST]', err);
    res.status(400).json({ error: err?.message || 'No se pudo generar el envío' });
  }
});

export default router;
