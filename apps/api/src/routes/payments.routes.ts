import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import {
  buildMpAuthorizeUrl,
  createMpDynamicQrOrder,
  decryptSecret,
  encryptSecret,
  ensureMpStoreAndPos,
  exchangeMpAuthorizationCode,
  fetchMpMerchantOrderById,
  fetchMpPaymentById,
  fetchMpUserInfo,
  getValidTenantMpCredentials,
  isMpOAuthConfigured,
  verifyMpWebhookSignature,
  verifyOAuthState,
} from '../lib/mercadopago';

const router = Router();

function getWebSettingsUrl(query: string): string {
  const base = (process.env.WEB_URL || 'https://pos.crmprisma.com.ar').replace(/\/$/, '');
  return `${base}/settings${query}`;
}

// ═════════════════════════════════════════════════════════════════════════════
// RUTAS PÚBLICAS DE MERCADO PAGO (OAuth Callback + Webhook) — antes de JWT
// ═════════════════════════════════════════════════════════════════════════════

// GET /api/payments/mp/oauth/callback — Callback OAuth de Mercado Pago
router.get('/mp/oauth/callback', async (req: Request, res: Response) => {
  try {
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const mpError = typeof req.query.error === 'string' ? req.query.error : '';

    if (mpError || !code || !state) {
      res.redirect(getWebSettingsUrl('?mp_error=cancelled'));
      return;
    }

    const verified = verifyOAuthState(state);
    if (!verified) {
      res.redirect(getWebSettingsUrl('?mp_error=invalid_state'));
      return;
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: verified.tenantId },
      select: { id: true, name: true, slug: true, address: true, mpStoreId: true, mpPosId: true },
    });
    if (!tenant) {
      res.redirect(getWebSettingsUrl('?mp_error=tenant_not_found'));
      return;
    }

    const tokenRes = await exchangeMpAuthorizationCode(code);
    const mpUserId = String(tokenRes.user_id);
    const userInfo = await fetchMpUserInfo(tokenRes.access_token).catch(() => ({ id: mpUserId, email: undefined, nickname: undefined }));

    // Crear automáticamente Sucursal (Store) y Caja (POS) si no existen
    const { externalStoreId, externalPosId } = await ensureMpStoreAndPos({
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
      tenantAddress: tenant.address,
      accessToken: tokenRes.access_token,
      mpUserId,
      existingExternalStoreId: tenant.mpStoreId,
      existingExternalPosId: tenant.mpPosId,
    });

    const expiresAt = tokenRes.expires_in
      ? new Date(Date.now() + tokenRes.expires_in * 1000)
      : new Date(Date.now() + 180 * 24 * 60 * 60 * 1000);

    const encToken = encryptSecret(tokenRes.access_token);
    const mpLabel = userInfo.email || userInfo.nickname || `MP #${mpUserId}`;

    await prisma.$transaction(async (tx) => {
      await tx.tenant.update({
        where: { id: tenant.id },
        data: {
          mpPointEnabled: true,
          mpUserId,
          mpAccessTokenEnc: encToken,
          ...(tokenRes.refresh_token ? { mpRefreshTokenEnc: encryptSecret(tokenRes.refresh_token) } : {}),
          mpTokenExpiresAt: expiresAt,
          mpConnectedAt: new Date(),
          mpAccountEmail: userInfo.email || userInfo.nickname || null,
          mpStoreId: externalStoreId,
          mpPosId: externalPosId,
        },
      });
      await tx.walletAccount.updateMany({
        where: { tenantId: tenant.id, provider: 'MERCADO_PAGO', isActive: true },
        data: { isActive: false },
      });
      const existingAcc = await tx.walletAccount.findFirst({
        where: { tenantId: tenant.id, provider: 'MERCADO_PAGO', accountIdentifier: mpLabel },
      });
      if (existingAcc) {
        await tx.walletAccount.update({
          where: { id: existingAcc.id },
          data: {
            isActive: true,
            status: 'CONNECTED',
            credentialsEnc: encToken,
            lastConnectedAt: new Date(),
          },
        });
      } else {
        await tx.walletAccount.create({
          data: {
            tenantId: tenant.id,
            provider: 'MERCADO_PAGO',
            label: mpLabel,
            isActive: true,
            status: 'CONNECTED',
            accountIdentifier: mpLabel,
            credentialsEnc: encToken,
            config: { posEnabled: true, onlineEnabled: true, pointEnabled: true },
            lastConnectedAt: new Date(),
          },
        });
      }
    });

    res.redirect(getWebSettingsUrl('?section=wallets&mp_connected=1'));
  } catch (err) {
    console.error('[MP OAuth callback]', err);
    res.redirect(getWebSettingsUrl('?section=wallets&mp_error=oauth_failed'));
  }
});

// POST /api/payments/webhook — Notificaciones IPN / Webhooks de Mercado Pago
router.post('/webhook', async (req: Request, res: Response) => {
  try {
    const topic = String(req.body?.type || req.body?.topic || req.query?.type || req.query?.topic || '').toLowerCase();
    const dataId = String(req.body?.data?.id || req.query?.['data.id'] || req.query?.id || '').trim();
    const collectorUserId = req.body?.user_id ? String(req.body.user_id) : '';

    if (!dataId) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }

    const sigValid = verifyMpWebhookSignature({
      xSignature: typeof req.headers['x-signature'] === 'string' ? req.headers['x-signature'] : undefined,
      xRequestId: typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'] : undefined,
      dataId,
    });
    if (!sigValid) {
      res.status(401).json({ error: 'Firma de webhook inválida' });
      return;
    }

    // Buscar el comercio dueño del cobro por mpUserId
    const tenant = collectorUserId
      ? await prisma.tenant.findFirst({
          where: { mpUserId: collectorUserId, mpAccessTokenEnc: { not: null } },
          select: { id: true, mpAccessTokenEnc: true },
        })
      : null;

    if (!tenant?.mpAccessTokenEnc) {
      res.status(200).json({ ok: true, ignored: 'tenant_not_found' });
      return;
    }

    const accessToken = decryptSecret(tenant.mpAccessTokenEnc);
    let externalRef: string | undefined;
    let approved = false;
    let mpPaymentId: string | undefined;
    let paidAmount: number | undefined;

    if (topic === 'payment') {
      const payment = await fetchMpPaymentById(dataId, accessToken);
      if (payment) {
        externalRef = payment.external_reference;
        approved = payment.status === 'approved';
        mpPaymentId = payment.id;
        paidAmount = typeof payment.transaction_amount === 'number' ? payment.transaction_amount : undefined;
      }
    } else if (topic === 'merchant_order') {
      const order = await fetchMpMerchantOrderById(dataId, accessToken);
      if (order) {
        externalRef = order.external_reference;
        const paidPayment = order.payments?.find((p) => p.status === 'approved');
        approved = Boolean(order.order_status === 'paid' || paidPayment);
        mpPaymentId = paidPayment ? String(paidPayment.id) : undefined;
        paidAmount = typeof (paidPayment as any)?.transaction_amount === 'number'
          ? (paidPayment as any).transaction_amount
          : undefined;
      }
    }

    if (approved && externalRef) {
      const existingTx = await prisma.paymentTransaction.findFirst({
        where: { tenantId: tenant.id, externalId: externalRef, status: 'pending' },
        select: { id: true, amount: true },
      });
      if (existingTx) {
        const expectedAmount = Number(existingTx.amount);
        if (paidAmount !== undefined && paidAmount + 0.01 < expectedAmount) {
          console.warn(`[MP Webhook] Monto pagado (${paidAmount}) menor al esperado (${expectedAmount}) para tx ${existingTx.id}`);
          res.status(200).json({ ok: true, ignored: 'amount_mismatch' });
          return;
        }
        await prisma.paymentTransaction.updateMany({
          where: { id: existingTx.id, tenantId: tenant.id, status: 'pending' },
          data: {
            status: 'approved',
            metadata: {
              mpTopic: topic,
              mpDataId: dataId,
              mpPaymentId: mpPaymentId || null,
              paidAmount: paidAmount ?? expectedAmount,
              approvedAt: new Date().toISOString(),
            } as any,
          } as any,
        });
      }
    }

    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[MP Webhook]', err);
    // Responder 200/500 controlado
    res.status(500).json({ error: 'Error procesando webhook de Mercado Pago' });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// RUTAS AUTENTICADAS POR COMERCIO (Multi-Tenant)
// ═════════════════════════════════════════════════════════════════════════════
router.use(authenticate, tenantGuard);

// GET /api/payments/mp/status — Estado de conexión OAuth de Mercado Pago del comercio
router.get('/mp/status', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        mpPointEnabled: true,
        mpUserId: true,
        mpAccessTokenEnc: true,
        mpConnectedAt: true,
        mpAccountEmail: true,
        mpStoreId: true,
        mpPosId: true,
      },
    });

    res.json({
      oauthConfigured: isMpOAuthConfigured(),
      connected: Boolean(tenant?.mpAccessTokenEnc && tenant?.mpUserId),
      mpPointEnabled: Boolean(tenant?.mpPointEnabled),
      mpUserId: tenant?.mpUserId || null,
      mpAccountEmail: tenant?.mpAccountEmail || null,
      mpConnectedAt: tenant?.mpConnectedAt || null,
      mpStoreId: tenant?.mpStoreId || null,
      mpPosId: tenant?.mpPosId || null,
    });
  } catch (err) {
    console.error('[MP status]', err);
    res.status(500).json({ error: 'Error consultando estado de Mercado Pago' });
  }
});

// GET /api/payments/mp/oauth/url — Genera URL para conectar cuenta de Mercado Pago en 1 clic
router.get('/mp/oauth/url', requireAdmin, async (req: Request, res: Response) => {
  try {
    if (!isMpOAuthConfigured()) {
      res.status(503).json({
        error: 'La integración OAuth de Mercado Pago aún no tiene MP_CLIENT_ID y MP_CLIENT_SECRET configurados en el servidor.',
      });
      return;
    }
    const { tenantId, userId } = req.user!;
    const url = buildMpAuthorizeUrl(tenantId!, userId);
    res.json({ url });
  } catch (err) {
    console.error('[MP oauth url]', err);
    res.status(500).json({ error: 'No se pudo generar el enlace de conexión con Mercado Pago' });
  }
});

// POST /api/payments/mp/disconnect — Desconecta la cuenta de Mercado Pago del comercio
router.post('/mp/disconnect', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        mpUserId: null,
        mpAccessTokenEnc: null,
        mpRefreshTokenEnc: null,
        mpTokenExpiresAt: null,
        mpConnectedAt: null,
        mpAccountEmail: null,
      },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[MP disconnect]', err);
    res.status(500).json({ error: 'No se pudo desconectar Mercado Pago' });
  }
});

// POST /api/payments/point-qr — Crear orden de cobro QR dinámico en mostrador (Real si OAuth conectado, Sandbox si no)
const pointQrSchema = z.object({
  amount: z.number().positive(),
  description: z.string().max(140).optional(),
  saleId: z.string().optional(),
});

router.post('/point-qr', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.subscription.findUnique({
      where: { tenantId },
      select: { plan: true, hasPaymentGateway: true },
    });
    const isProOrGateway = Boolean(sub?.hasPaymentGateway || String(sub?.plan ?? '').toUpperCase() === 'PRO');
    if (!isProOrGateway) {
      res.status(403).json({ error: 'El cobro con QR dinámico de Mercado Pago está disponible en el Plan Pro.' });
      return;
    }

    const body = pointQrSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, slug: true, address: true, mpPointEnabled: true, mpPosId: true, mpStoreId: true },
    });

    const externalId = `mp_qr_${Date.now()}_${Math.floor(Math.random() * 9000 + 1000)}`;
    const mpCreds = await getValidTenantMpCredentials(tenantId!);

    let qrPayload = '';
    let inStoreOrderId = '';
    let isSandbox = true;

    if (mpCreds) {
      // Producción / OAuth real: crea orden QR dinámico oficial en Mercado Pago
      try {
        const mpOrder = await createMpDynamicQrOrder({
          accessToken: mpCreds.accessToken,
          mpUserId: mpCreds.mpUserId,
          externalPosId: mpCreds.externalPosId,
          externalReference: externalId,
          title: `Venta ${tenant?.name || 'Prisma POS'}`,
          description: body.description || `Cobro en mostrador — ${tenant?.name || 'Prisma POS'}`,
          amount: body.amount,
        });
        qrPayload = mpOrder.qrData;
        inStoreOrderId = mpOrder.inStoreOrderId;
        isSandbox = false;
      } catch (firstErr) {
        // Si la caja aún no existía en Mercado Pago (ej: 404 POS not found), auto-reparar Store + POS y reintentar 1 vez
        const statusCode = (firstErr as { statusCode?: number })?.statusCode;
        if (tenant && (statusCode === 404 || statusCode === 400)) {
          const ensured = await ensureMpStoreAndPos({
            tenantId: tenant.id,
            tenantName: tenant.name,
            tenantSlug: tenant.slug,
            tenantAddress: tenant.address,
            accessToken: mpCreds.accessToken,
            mpUserId: mpCreds.mpUserId,
            existingExternalStoreId: mpCreds.externalStoreId,
            existingExternalPosId: mpCreds.externalPosId,
          });
          await prisma.tenant.update({
            where: { id: tenant.id },
            data: { mpStoreId: ensured.externalStoreId, mpPosId: ensured.externalPosId },
          });
          const retryOrder = await createMpDynamicQrOrder({
            accessToken: mpCreds.accessToken,
            mpUserId: mpCreds.mpUserId,
            externalPosId: ensured.externalPosId,
            externalReference: externalId,
            title: `Venta ${tenant.name || 'Prisma POS'}`,
            description: body.description || `Cobro en mostrador — ${tenant.name || 'Prisma POS'}`,
            amount: body.amount,
          });
          qrPayload = retryOrder.qrData;
          inStoreOrderId = retryOrder.inStoreOrderId;
          isSandbox = false;
        } else {
          throw firstErr;
        }
      }
    } else {
      // Modo prueba local si el comercio aún no vinculó su cuenta con OAuth
      qrPayload = `https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=${externalId}&amount=${body.amount.toFixed(2)}`;
      isSandbox = true;
    }

    const transaction = await prisma.paymentTransaction.create({
      data: {
        tenantId,
        amount: body.amount,
        gateway: 'mercadopago_point_qr',
        status: 'pending',
        externalId,
        saleId: body.saleId || null,
        metadata: {
          mode: isSandbox ? 'sandbox_qr' : 'mp_dynamic_qr',
          sandbox: isSandbox,
          posId: mpCreds?.externalPosId ?? tenant?.mpPosId ?? null,
          storeId: mpCreds?.externalStoreId ?? tenant?.mpStoreId ?? null,
          inStoreOrderId: inStoreOrderId || null,
          description: body.description ?? `Cobro ${tenant?.name ?? 'POS'}`,
          qrData: qrPayload,
        },
      } as any,
    });

    res.status(201).json({
      id: transaction.id,
      externalId: transaction.externalId,
      status: transaction.status,
      amount: Number(transaction.amount),
      qrData: qrPayload,
      sandbox: isSandbox,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Monto inválido' }); return; }
    console.error('[Payments point-qr]', err);
    const msg = err instanceof Error ? err.message : 'Error al generar cobro QR de Mercado Pago';
    res.status(500).json({ error: msg });
  }
});

// GET /api/payments/:id/status — Consultar estado de un cobro QR
router.get('/:id/status', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const tx = await prisma.paymentTransaction.findFirst({
      where: { id: req.params.id, tenantId },
      select: { id: true, status: true, amount: true, externalId: true, updatedAt: true },
    });
    if (!tx) { res.status(404).json({ error: 'Transacción no encontrada' }); return; }
    res.json(tx);
  } catch (err) {
    console.error('[Payments status]', err);
    res.status(500).json({ error: 'Error al consultar estado de cobro' });
  }
});

// POST /api/payments/:id/simulate-approve — Aprobación de prueba (solo admin y sandbox explícito)
router.post('/:id/simulate-approve', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.paymentTransaction.findFirst({
      where: { id: req.params.id, tenantId },
    });
    if (!existing) { res.status(404).json({ error: 'Transacción no encontrada' }); return; }
    const meta = (existing.metadata as Record<string, unknown> | null) || {};
    if (meta.sandbox !== true) {
      res.status(400).json({ error: 'No se puede simular aprobación en un cobro real de Mercado Pago.' });
      return;
    }
    const updated = await prisma.paymentTransaction.update({
      where: { id: existing.id },
      data: { status: 'approved' },
      select: { id: true, status: true, amount: true, externalId: true },
    });
    res.json(updated);
  } catch (err) {
    console.error('[Payments simulate-approve]', err);
    res.status(500).json({ error: 'Error al aprobar cobro de prueba' });
  }
});

router.use(checkFeature('hasPaymentGateway'));

// POST /api/payments/create-preference — crear preferencia de pago (MercadoPago mock)
const preferenceSchema = z.object({
  amount: z.number().positive(),
  description: z.string().optional(),
  saleId: z.string().optional(),
  creditAccountId: z.string().optional(),
});

router.post('/create-preference', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const body = preferenceSchema.parse(req.body);

    const transaction = await prisma.paymentTransaction.create({
      data: {
        tenantId,
        amount: body.amount,
        gateway: 'mercadopago',
        status: 'pending',
        externalId: `sim_${Date.now()}`,
        saleId: body.saleId || null,
        creditAccountId: body.creditAccountId || null,
        metadata: { simulated: true, sandbox: true, description: body.description },
      } as any,
    });

    res.json({
      transaction,
      paymentLink: `https://mercadopago.com.ar/simulado/${transaction.externalId}`,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/payments/transactions — historial de transacciones
router.get('/transactions', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = 20;

    const [transactions, total] = await Promise.all([
      prisma.paymentTransaction.findMany({
        where: { tenantId },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.paymentTransaction.count({ where: { tenantId } }),
    ]);

    res.json({ transactions, total, page, limit, totalPages: Math.ceil(total / limit) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/payments/saas/subscribe — Suscripción recurrente SaaS vía Mercado Pago Preapproval
const saasSubscribeSchema = z.object({
  planKey: z.enum(['MENU_ONLY', 'BASIC', 'PLUS', 'PRO', 'CUSTOM']),
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).optional().default('MONTHLY'),
  amount: z.number().positive(),
  planName: z.string().trim().min(1).max(80).optional(),
});

router.post('/saas/subscribe', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = saasSubscribeSchema.parse(req.body);
    const mpToken = (process.env.MP_SAAS_ACCESS_TOKEN || process.env.MP_ACCESS_TOKEN || '').trim();
    if (!mpToken) {
      res.status(503).json({
        error: 'El débito automático con Mercado Pago aún no está habilitado por la plataforma. Podés abonar por transferencia bancaria.',
      });
      return;
    }

    const [tenant, adminUser] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true, email: true } }),
      prisma.user.findFirst({ where: { tenantId, role: 'ADMIN', isActive: true }, select: { email: true } }),
    ]);
    const payerEmail = adminUser?.email || tenant?.email || '';
    const webUrl = (process.env.WEB_URL || 'https://pos.crmprisma.com.ar').replace(/\/+$/, '');
    const frequency = data.billingCycle === 'ANNUAL' ? 12 : 1;

    const mpRes = await fetch('https://api.mercadopago.com/preapproval', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mpToken}`,
      },
      body: JSON.stringify({
        reason: `Prisma POS · Plan ${data.planName || data.planKey} (${data.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensual'})`,
        external_reference: `saas:${tenantId}:${data.planKey}:${data.billingCycle}`,
        payer_email: payerEmail,
        auto_recurring: {
          frequency,
          frequency_type: 'months',
          transaction_amount: Math.round(data.amount * 100) / 100,
          currency_id: 'ARS',
        },
        back_url: `${webUrl}/settings?section=plan&mp_sub=ok`,
        status: 'pending',
      }),
      signal: AbortSignal.timeout(12000),
    });

    const mpJson = (await mpRes.json().catch(() => ({}))) as {
      id?: string;
      init_point?: string;
      sandbox_init_point?: string;
      message?: string;
    };
    if (!mpRes.ok || !mpJson.id) {
      res.status(502).json({ error: mpJson.message || 'Mercado Pago no pudo crear la suscripción recurrente' });
      return;
    }

    await prisma.subscription.updateMany({
      where: { tenantId },
      data: {
        mpPreapprovalId: mpJson.id,
        mpPreapprovalStatus: 'pending',
      },
    });

    res.json({
      ok: true,
      preapprovalId: mpJson.id,
      initPoint: mpJson.init_point || mpJson.sandbox_init_point,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de suscripción inválidos' }); return; }
    console.error('[SaaS Subscribe POST]', err);
    res.status(500).json({ error: 'No se pudo iniciar la suscripción automática' });
  }
});

export default router;
