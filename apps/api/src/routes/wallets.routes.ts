import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { encryptSecret } from '../lib/crypto';
import { buildMpAuthorizeUrl, isMpOAuthConfigured } from '../lib/mercadopago';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

export const WALLET_PROVIDERS = [
  {
    key: 'MERCADO_PAGO',
    name: 'Mercado Pago',
    subtitle: 'QR dinámico, Point, tarjetas de crédito/débito y cobro online',
    supportsOAuth: true,
    envClientId: 'MP_CLIENT_ID',
    envRedirect: 'MP_REDIRECT_URI',
    buildOAuthUrl: (clientId: string, redirectUri: string, state: string) =>
      `https://auth.mercadopago.com.ar/authorization?client_id=${encodeURIComponent(clientId)}&response_type=code&platform_id=mp&state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
  },
  {
    key: 'NAVE_MODO',
    name: 'Nave / MODO',
    subtitle: 'Billeteras bancarias, QR interoperable y tarjetas con promos bancarias',
    supportsOAuth: true,
    envClientId: 'NAVE_MODO_CLIENT_ID',
    envRedirect: 'NAVE_MODO_REDIRECT_URI',
    buildOAuthUrl: (clientId: string, redirectUri: string, state: string) =>
      `${process.env.NAVE_MODO_AUTH_URL || 'https://auth.navenegocios.ar/oauth/authorize'}?client_id=${encodeURIComponent(clientId)}&response_type=code&state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
  },
  {
    key: 'UALA_BIS',
    name: 'Ualá Bis',
    subtitle: 'Links de pago, QR y tarjetas con acreditación rápida',
    supportsOAuth: true,
    envClientId: 'UALA_BIS_CLIENT_ID',
    envRedirect: 'UALA_BIS_REDIRECT_URI',
    buildOAuthUrl: (clientId: string, redirectUri: string, state: string) =>
      `${process.env.UALA_BIS_AUTH_URL || 'https://auth.ualabis.com.ar/oauth/authorize'}?client_id=${encodeURIComponent(clientId)}&response_type=code&state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
  },
  {
    key: 'GETNET',
    name: 'Getnet',
    subtitle: 'Cobros online y presenciales Santander con tarjetas y cuotas',
    supportsOAuth: true,
    envClientId: 'GETNET_CLIENT_ID',
    envRedirect: 'GETNET_REDIRECT_URI',
    buildOAuthUrl: (clientId: string, redirectUri: string, state: string) =>
      `${process.env.GETNET_AUTH_URL || 'https://auth.globalgetnet.com.ar/oauth/authorize'}?client_id=${encodeURIComponent(clientId)}&response_type=code&state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
  },
  {
    key: 'PAYWAY',
    name: 'Payway',
    subtitle: 'Tarjetas de crédito, cuotas y terminales Prisma / Payway',
    supportsOAuth: true,
    envClientId: 'PAYWAY_CLIENT_ID',
    envRedirect: 'PAYWAY_REDIRECT_URI',
    buildOAuthUrl: (clientId: string, redirectUri: string, state: string) =>
      `${process.env.PAYWAY_AUTH_URL || 'https://mi.payway.com.ar/oauth/authorize'}?client_id=${encodeURIComponent(clientId)}&response_type=code&state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
  },
  {
    key: 'BANK_TRANSFER',
    name: 'Transferencia Bancaria',
    subtitle: 'Alias / CBU / CVU directo sin comisión para mostrar en cobros y Tienda',
    supportsOAuth: false,
    envClientId: '',
    envRedirect: '',
    buildOAuthUrl: () => '',
  },
] as const;

const PROVIDER_KEYS = WALLET_PROVIDERS.map((p) => p.key) as [string, ...string[]];

/**
 * Sincroniza flags heredados de Tenant cuando cambia la cuenta activa de Mercado Pago
 * para mantener compatibilidad total con POS, Carta QR y Tienda Online.
 */
async function syncLegacyMercadoPagoFlags(tenantId: string) {
  const activeMp = await prisma.walletAccount.findFirst({
    where: { tenantId, provider: 'MERCADO_PAGO', isActive: true },
  });
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { deliveryConfig: true },
  });
  const cfg = (activeMp?.config ?? {}) as { posEnabled?: boolean; onlineEnabled?: boolean; pointEnabled?: boolean };
  const prevDelivery = (tenant?.deliveryConfig ?? {}) as Record<string, unknown>;

  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      ...(activeMp?.credentialsEnc ? { mpAccessTokenEnc: activeMp.credentialsEnc } : {}),
      mpPointEnabled: Boolean(activeMp && (cfg.posEnabled !== false || cfg.pointEnabled)),
      deliveryConfig: {
        ...prevDelivery,
        allowMpOnline: Boolean(activeMp && cfg.onlineEnabled !== false),
      } as any,
    },
  });
}

// GET /api/wallets — Catálogo de proveedores + cuentas cargadas del comercio
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    let accounts = await prisma.walletAccount.findMany({
      where: { tenantId },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });

    // Migración transparente: si el comercio ya tenía MP conectado antes del módulo Billeteras, lo mostramos
    const hasMp = accounts.some((a) => a.provider === 'MERCADO_PAGO');
    if (!hasMp) {
      const legacy = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { mpAccessTokenEnc: true, mpPointEnabled: true, deliveryConfig: true },
      });
      if (legacy?.mpAccessTokenEnc) {
        const dCfg = (legacy.deliveryConfig ?? {}) as { allowMpOnline?: boolean };
        const created = await prisma.walletAccount.create({
          data: {
            tenantId,
            provider: 'MERCADO_PAGO',
            label: 'Cuenta principal',
            isActive: true,
            status: 'CONNECTED',
            accountIdentifier: 'Conectada previamente',
            credentialsEnc: legacy.mpAccessTokenEnc,
            config: {
              posEnabled: Boolean(legacy.mpPointEnabled),
              onlineEnabled: Boolean(dCfg.allowMpOnline),
              pointEnabled: Boolean(legacy.mpPointEnabled),
            },
            lastConnectedAt: new Date(),
          },
        });
        accounts = [created, ...accounts];
      }
    }

    const safeAccounts = accounts.map(({ credentialsEnc, ...rest }) => ({
      ...rest,
      hasCredentials: Boolean(credentialsEnc),
    }));

    const providers = WALLET_PROVIDERS.map((p) => ({
      key: p.key,
      name: p.name,
      subtitle: p.subtitle,
      supportsOAuth: p.supportsOAuth,
      oauthReady: Boolean(p.supportsOAuth && p.envClientId && process.env[p.envClientId]),
    }));

    res.json({ providers, accounts: safeAccounts });
  } catch (err) {
    console.error('[Wallets GET]', err);
    res.status(500).json({ error: 'Error al cargar las billeteras' });
  }
});

const createWalletSchema = z.object({
  provider:          z.enum(PROVIDER_KEYS),
  label:             z.string().trim().min(1).max(60),
  accountIdentifier: z.string().trim().max(120).optional(),
  accessToken:       z.string().trim().max(2000).optional(),
  activateNow:       z.boolean().optional().default(true),
  config:            z.object({
    posEnabled:    z.boolean().optional().default(true),
    onlineEnabled: z.boolean().optional().default(true),
    pointEnabled:  z.boolean().optional().default(false),
    alias:         z.string().trim().max(80).optional(),
    cbu:           z.string().trim().max(40).optional(),
    holderName:    z.string().trim().max(100).optional(),
  }).optional(),
});

// POST /api/wallets — Agregar nueva cuenta a una billetera (permite varias por proveedor; 1 activa)
router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = createWalletSchema.parse(req.body);
    const hasToken = Boolean(data.accessToken && data.accessToken.length > 0);
    const isBank = data.provider === 'BANK_TRANSFER';

    const created = await prisma.$transaction(async (tx) => {
      if (data.activateNow) {
        await tx.walletAccount.updateMany({
          where: { tenantId, provider: data.provider, isActive: true },
          data: { isActive: false },
        });
      }
      return tx.walletAccount.create({
        data: {
          tenantId,
          provider: data.provider,
          label: data.label,
          isActive: data.activateNow,
          status: hasToken || isBank ? 'CONNECTED' : 'PENDING',
          accountIdentifier: data.accountIdentifier || data.config?.alias || null,
          credentialsEnc: hasToken ? encryptSecret(data.accessToken!) : null,
          config: (data.config ?? { posEnabled: true, onlineEnabled: true, pointEnabled: false }) as any,
          lastConnectedAt: hasToken || isBank ? new Date() : null,
        },
      });
    });

    if (data.provider === 'MERCADO_PAGO') {
      await syncLegacyMercadoPagoFlags(tenantId).catch(() => {});
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'WalletAccount',
        entityId: created.id,
        newValues: { provider: created.provider, label: created.label, isActive: created.isActive } as object,
      },
    });

    const { credentialsEnc: _c, ...safe } = created;
    res.status(201).json({ ...safe, hasCredentials: Boolean(_c) });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error('[Wallets POST]', err);
    res.status(500).json({ error: 'Error al guardar la billetera' });
  }
});

// PATCH /api/wallets/:id — Editar etiqueta, canales habilitados o credenciales
router.patch('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.walletAccount.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Billetera no encontrada' }); return; }

    const data = createWalletSchema.partial().parse(req.body);
    const hasNewToken = Boolean(data.accessToken && data.accessToken.length > 0);
    const prevCfg = (existing.config ?? {}) as Record<string, unknown>;

    const updated = await prisma.walletAccount.update({
      where: { id: existing.id },
      data: {
        ...(data.label !== undefined ? { label: data.label } : {}),
        ...(data.accountIdentifier !== undefined ? { accountIdentifier: data.accountIdentifier } : {}),
        ...(hasNewToken ? { credentialsEnc: encryptSecret(data.accessToken!), status: 'CONNECTED', lastConnectedAt: new Date() } : {}),
        ...(data.config !== undefined ? { config: { ...prevCfg, ...data.config } as any } : {}),
      },
    });

    if (existing.provider === 'MERCADO_PAGO') {
      await syncLegacyMercadoPagoFlags(tenantId).catch(() => {});
    }

    const { credentialsEnc: _c, ...safe } = updated;
    res.json({ ...safe, hasCredentials: Boolean(_c) });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[Wallets PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar la billetera' });
  }
});

// PATCH /api/wallets/:id/activate — Activar esta cuenta (desactiva cualquier otra del mismo proveedor)
router.patch('/:id/activate', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.walletAccount.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Billetera no encontrada' }); return; }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.walletAccount.updateMany({
        where: { tenantId, provider: existing.provider, isActive: true },
        data: { isActive: false },
      });
      return tx.walletAccount.update({
        where: { id: existing.id },
        data: { isActive: true },
      });
    });

    if (existing.provider === 'MERCADO_PAGO') {
      await syncLegacyMercadoPagoFlags(tenantId).catch(() => {});
    }

    const { credentialsEnc: _c, ...safe } = updated;
    res.json({ ...safe, hasCredentials: Boolean(_c) });
  } catch (err) {
    console.error('[Wallets activate]', err);
    res.status(500).json({ error: 'Error al activar la billetera' });
  }
});

// PATCH /api/wallets/:id/deactivate — Pausar/desactivar la cuenta
router.patch('/:id/deactivate', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.walletAccount.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Billetera no encontrada' }); return; }

    const updated = await prisma.walletAccount.update({
      where: { id: existing.id },
      data: { isActive: false },
    });

    if (existing.provider === 'MERCADO_PAGO') {
      await syncLegacyMercadoPagoFlags(tenantId).catch(() => {});
    }

    const { credentialsEnc: _c, ...safe } = updated;
    res.json({ ...safe, hasCredentials: Boolean(_c) });
  } catch (err) {
    console.error('[Wallets deactivate]', err);
    res.status(500).json({ error: 'Error al desactivar la billetera' });
  }
});

// POST /api/wallets/:provider/connect-link — Generar link de inicio de sesión OAuth para la billetera
router.post('/:provider/connect-link', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const providerKey = String(req.params.provider || '').toUpperCase();
    const meta = WALLET_PROVIDERS.find((p) => p.key === providerKey);
    if (!meta || !meta.supportsOAuth) {
      res.status(400).json({ error: 'Esta billetera no requiere inicio de sesión externo' });
      return;
    }

    // Mercado Pago usa el flujo OAuth firmado (HMAC) y callback ya implementado en /api/payments/mp/oauth/callback
    if (providerKey === 'MERCADO_PAGO') {
      if (!isMpOAuthConfigured()) {
        res.json({
          ready: false,
          provider: meta.key,
          message: 'Faltan configurar MP_CLIENT_ID y MP_CLIENT_SECRET en el servidor. Mientras tanto podés cargar una cuenta manual.',
        });
        return;
      }
      const url = buildMpAuthorizeUrl(tenantId, userId);
      res.json({ ready: true, provider: meta.key, url });
      return;
    }

    const clientId = process.env[meta.envClientId]?.trim() || '';
    const redirectUri =
      process.env[meta.envRedirect]?.trim() ||
      `${(process.env.WEB_URL || 'https://pos.crmprisma.com.ar').replace(/\/$/, '')}/settings?section=wallets&oauth=${providerKey}`;

    if (!clientId) {
      res.json({
        ready: false,
        provider: meta.key,
        message: `La vinculación automática con ${meta.name} se habilitará apenas cargues ${meta.envClientId} en el servidor. Mientras tanto podés pre-cargar una cuenta manualmente.`,
      });
      return;
    }

    const payloadB64 = Buffer.from(JSON.stringify({ tenantId, provider: meta.key, ts: Date.now() })).toString('base64url');
    const cryptoMod = await import('crypto');
    const sig = cryptoMod
      .createHmac('sha256', process.env.API_SECRET_KEY as string)
      .update(payloadB64)
      .digest('base64url');
    const state = `${payloadB64}.${sig}`;
    const url = meta.buildOAuthUrl(clientId, redirectUri, state);
    res.json({ ready: true, provider: meta.key, url });
  } catch (err) {
    console.error('[Wallets connect-link]', err);
    res.status(500).json({ error: 'Error al generar el enlace de conexión' });
  }
});

// DELETE /api/wallets/:id — Eliminar cuenta
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.walletAccount.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Billetera no encontrada' }); return; }

    await prisma.walletAccount.delete({ where: { id: existing.id } });
    if (existing.provider === 'MERCADO_PAGO') {
      await syncLegacyMercadoPagoFlags(tenantId).catch(() => {});
    }
    res.json({ deleted: true });
  } catch (err) {
    console.error('[Wallets DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar la billetera' });
  }
});

export default router;
