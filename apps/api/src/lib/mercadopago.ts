import crypto from 'node:crypto';
import { prisma } from './prisma';

const MP_API_BASE = 'https://api.mercadopago.com';
const MP_AUTH_BASE = 'https://auth.mercadopago.com.ar';

function getEncryptionKey(): Buffer {
  const secret = process.env.API_SECRET_KEY || '';
  if (!secret || secret.length < 16) {
    throw new Error('API_SECRET_KEY no configurada para cifrar credenciales de Mercado Pago');
  }
  return crypto.createHash('sha256').update(`mp-oauth:${secret}`).digest();
}

export function encryptSecret(plainText: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Formato de credencial cifrada inválido');
  }
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function isMpOAuthConfigured(): boolean {
  return Boolean(process.env.MP_CLIENT_ID?.trim() && process.env.MP_CLIENT_SECRET?.trim());
}

export function getMpRedirectUri(): string {
  if (process.env.MP_REDIRECT_URI?.trim()) {
    return process.env.MP_REDIRECT_URI.trim();
  }
  const apiUrl = (process.env.API_PUBLIC_URL || 'https://api-pos.crmprisma.com.ar').replace(/\/$/, '');
  return `${apiUrl}/api/payments/mp/oauth/callback`;
}

export function getMpWebhookUrl(): string {
  if (process.env.MP_WEBHOOK_URL?.trim()) {
    return process.env.MP_WEBHOOK_URL.trim();
  }
  const apiUrl = (process.env.API_PUBLIC_URL || 'https://api-pos.crmprisma.com.ar').replace(/\/$/, '');
  return `${apiUrl}/api/payments/webhook`;
}

export function signOAuthState(payload: { tenantId: string; userId: string }): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + 15 * 60 * 1000 }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getEncryptionKey())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifyOAuthState(state: string): { tenantId: string; userId: string } | null {
  try {
    const [body, sig] = state.split('.');
    if (!body || !sig) return null;
    const expected = crypto
      .createHmac('sha256', getEncryptionKey())
      .update(body)
      .digest('base64url');
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      tenantId?: string;
      userId?: string;
      exp?: number;
    };
    if (!parsed.tenantId || !parsed.userId || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return { tenantId: parsed.tenantId, userId: parsed.userId };
  } catch {
    return null;
  }
}

export function buildMpAuthorizeUrl(tenantId: string, userId: string): string {
  const clientId = process.env.MP_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error('MP_CLIENT_ID no está configurado en el servidor');
  }
  const state = signOAuthState({ tenantId, userId });
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    platform_id: 'mp',
    state,
    redirect_uri: getMpRedirectUri(),
  });
  return `${MP_AUTH_BASE}/authorization?${params.toString()}`;
}

export interface MpOAuthTokenResponse {
  access_token: string;
  refresh_token?: string;
  user_id: number | string;
  expires_in?: number;
  public_key?: string;
  live_mode?: boolean;
}

export async function exchangeMpAuthorizationCode(code: string): Promise<MpOAuthTokenResponse> {
  const clientId = process.env.MP_CLIENT_ID?.trim();
  const clientSecret = process.env.MP_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('MP_CLIENT_ID y MP_CLIENT_SECRET no están configurados');
  }

  const res = await fetch(`${MP_API_BASE}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: getMpRedirectUri(),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as MpOAuthTokenResponse & {
    message?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.message || `Error OAuth Mercado Pago (${res.status})`);
  }
  return data;
}

async function refreshMpToken(refreshToken: string): Promise<MpOAuthTokenResponse> {
  const clientId = process.env.MP_CLIENT_ID?.trim();
  const clientSecret = process.env.MP_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('MP_CLIENT_ID y MP_CLIENT_SECRET no están configurados');
  }

  const res = await fetch(`${MP_API_BASE}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as MpOAuthTokenResponse & {
    message?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.message || `Error renovando token MP (${res.status})`);
  }
  return data;
}

export async function fetchMpUserInfo(accessToken: string): Promise<{ id: string; email?: string; nickname?: string }> {
  const res = await fetch(`${MP_API_BASE}/users/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return { id: '' };
  const data = (await res.json().catch(() => ({}))) as { id?: number | string; email?: string; nickname?: string };
  return {
    id: data.id ? String(data.id) : '',
    email: data.email,
    nickname: data.nickname,
  };
}

function sanitizeExternalId(raw: string, prefix: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 24);
  return `${prefix}${clean || '01'}`;
}

/**
 * Crea automáticamente la Sucursal (Store) y la Caja (POS) en Mercado Pago si el comercio no las tiene.
 * Así el comerciante nunca tiene que entrar a Mercado Pago Developers ni copiar IDs manualmente.
 */
export async function ensureMpStoreAndPos(params: {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  tenantAddress?: string | null;
  accessToken: string;
  mpUserId: string;
  existingExternalStoreId?: string | null;
  existingExternalPosId?: string | null;
}): Promise<{ externalStoreId: string; externalPosId: string }> {
  const externalStoreId =
    params.existingExternalStoreId?.trim() || sanitizeExternalId(params.tenantSlug, 'SUC');
  const externalPosId =
    params.existingExternalPosId?.trim() || sanitizeExternalId(params.tenantSlug, 'POS');

  const headers = {
    Authorization: `Bearer ${params.accessToken}`,
    'Content-Type': 'application/json',
  };

  // 1. Buscar o crear Store (Sucursal)
  let numericStoreId: string | number | null = null;
  let resolvedExternalStoreId: string | null = null;

  const searchStoreRes = await fetch(
    `${MP_API_BASE}/users/${encodeURIComponent(params.mpUserId)}/stores/search?external_id=${encodeURIComponent(externalStoreId)}`,
    { headers },
  );
  if (searchStoreRes.ok) {
    const searchData = (await searchStoreRes.json().catch(() => ({}))) as {
      results?: Array<{ id: string | number; external_id?: string }>;
    };
    if (searchData.results && searchData.results.length > 0) {
      numericStoreId = searchData.results[0].id;
      resolvedExternalStoreId = searchData.results[0].external_id || externalStoreId;
    }
  }

  // Si no encontramos por external_id, probar si el vendedor ya tiene alguna sucursal existente en MP
  if (!numericStoreId) {
    const anyStoreRes = await fetch(
      `${MP_API_BASE}/users/${encodeURIComponent(params.mpUserId)}/stores/search`,
      { headers },
    );
    if (anyStoreRes.ok) {
      const anyData = (await anyStoreRes.json().catch(() => ({}))) as {
        results?: Array<{ id: string | number; external_id?: string }>;
      };
      if (anyData.results && anyData.results.length > 0) {
        numericStoreId = anyData.results[0].id;
        resolvedExternalStoreId = anyData.results[0].external_id || null;
      }
    }
  }

  let storeCreateError = '';
  if (!numericStoreId) {
    const createStoreRes = await fetch(
      `${MP_API_BASE}/users/${encodeURIComponent(params.mpUserId)}/stores`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: params.tenantName.slice(0, 48) || 'Sucursal Principal',
          external_id: externalStoreId,
          location: {
            street_number: '100',
            street_name: (params.tenantAddress || 'Av. Corrientes').slice(0, 60),
            city_name: 'Capital Federal',
            state_name: 'Capital Federal',
            latitude: -34.6037,
            longitude: -58.3816,
            reference: 'Local Prisma POS',
          },
        }),
      },
    );
    const storeBody = (await createStoreRes.json().catch(() => ({}))) as {
      id?: string | number;
      message?: string;
      causes?: Array<{ code?: string; description?: string }>;
    };
    if (createStoreRes.ok && storeBody.id) {
      numericStoreId = storeBody.id;
      resolvedExternalStoreId = externalStoreId;
    } else {
      storeCreateError = `Store (${createStoreRes.status}): ${storeBody.message || JSON.stringify(storeBody)}`;
      console.error('[MP ensureStoreAndPos] Error creando Store:', storeCreateError);
    }
  }

  // 2. Buscar o crear POS (Caja)
  let resolvedExternalPosId = externalPosId;
  const searchPosRes = await fetch(
    `${MP_API_BASE}/pos?external_id=${encodeURIComponent(externalPosId)}`,
    { headers },
  );
  let posExists = false;
  if (searchPosRes.ok) {
    const posData = (await searchPosRes.json().catch(() => ({}))) as {
      results?: Array<{ id: number; external_id?: string; external_store_id?: string }>;
    };
    if (posData.results && posData.results.length > 0) {
      posExists = true;
      if (posData.results[0].external_store_id) {
        resolvedExternalStoreId = posData.results[0].external_store_id;
      }
    }
  }

  if (!posExists) {
    // Solo enviar store_id / external_store_id si la sucursal existe realmente en MP
    const createPosBody: Record<string, unknown> = {
      name: `Caja ${params.tenantName}`.slice(0, 45),
      fixed_amount: true,
      category: 621102,
      external_id: resolvedExternalPosId,
      ...(numericStoreId ? { store_id: Number(numericStoreId) } : {}),
      ...(numericStoreId && resolvedExternalStoreId ? { external_store_id: resolvedExternalStoreId } : {}),
    };

    const createPosRes = await fetch(`${MP_API_BASE}/pos`, {
      method: 'POST',
      headers,
      body: JSON.stringify(createPosBody),
    });

    if (createPosRes.ok) {
      posExists = true;
    } else {
      const posErrJson = (await createPosRes.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
        causes?: Array<{ code?: string; description?: string }>;
      };
      const posCause = Array.isArray(posErrJson.causes) && posErrJson.causes.length > 0
        ? ` (${posErrJson.causes.map((c) => c.description || c.code).filter(Boolean).join(', ')})`
        : '';
      const posErrMsg = `Caja MP (${createPosRes.status}): ${posErrJson.message || posErrJson.error || 'No se pudo crear la caja'}${posCause}`;
      console.error('[MP ensureStoreAndPos] Error creando POS:', posErrMsg);

      // Fallback: si ya existe alguna caja con external_id en la cuenta del vendedor, usarla
      const allPosRes = await fetch(`${MP_API_BASE}/pos`, { headers });
      if (allPosRes.ok) {
        const allPosData = (await allPosRes.json().catch(() => ({}))) as {
          results?: Array<{ id: number; external_id?: string; external_store_id?: string }>;
        };
        const withExt = allPosData.results?.find((p) => Boolean(p.external_id));
        if (withExt?.external_id) {
          resolvedExternalPosId = withExt.external_id;
          if (withExt.external_store_id) resolvedExternalStoreId = withExt.external_store_id;
          posExists = true;
        }
      }

      // Si no pudimos crear ni reutilizar ninguna caja, informar la causa real en vez de fallar luego con 404
      if (!posExists) {
        throw new Error(storeCreateError ? `${posErrMsg} | ${storeCreateError}` : posErrMsg);
      }
    }
  }

  return {
    externalStoreId: resolvedExternalStoreId || externalStoreId,
    externalPosId: resolvedExternalPosId,
  };
}

/** Obtiene un Access Token vigente del comercio (renovándolo automáticamente si vence en < 24h) */
export async function getValidTenantMpCredentials(tenantId: string): Promise<{
  accessToken: string;
  mpUserId: string;
  externalPosId: string;
  externalStoreId: string;
} | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      slug: true,
      address: true,
      mpUserId: true,
      mpAccessTokenEnc: true,
      mpRefreshTokenEnc: true,
      mpTokenExpiresAt: true,
      mpStoreId: true,
      mpPosId: true,
    },
  });

  if (!tenant?.mpAccessTokenEnc || !tenant.mpUserId) {
    return null;
  }

  let accessToken = decryptSecret(tenant.mpAccessTokenEnc);
  const expiresAt = tenant.mpTokenExpiresAt?.getTime() ?? 0;
  const shouldRefresh = expiresAt > 0 && expiresAt - Date.now() < 24 * 60 * 60 * 1000;

  if (shouldRefresh && tenant.mpRefreshTokenEnc && isMpOAuthConfigured()) {
    try {
      const refreshed = await refreshMpToken(decryptSecret(tenant.mpRefreshTokenEnc));
      accessToken = refreshed.access_token;
      const nextExpiry = refreshed.expires_in
        ? new Date(Date.now() + refreshed.expires_in * 1000)
        : new Date(Date.now() + 180 * 24 * 60 * 60 * 1000);

      await prisma.tenant.update({
        where: { id: tenantId },
        data: {
          mpAccessTokenEnc: encryptSecret(refreshed.access_token),
          ...(refreshed.refresh_token ? { mpRefreshTokenEnc: encryptSecret(refreshed.refresh_token) } : {}),
          mpTokenExpiresAt: nextExpiry,
        },
      });
    } catch (err) {
      console.error('[MP] Error renovando refresh_token:', err);
    }
  }

  let externalStoreId = tenant.mpStoreId || '';
  let externalPosId = tenant.mpPosId || '';

  if (!externalPosId) {
    const ensured = await ensureMpStoreAndPos({
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
      tenantAddress: tenant.address,
      accessToken,
      mpUserId: tenant.mpUserId,
      existingExternalStoreId: tenant.mpStoreId,
      existingExternalPosId: tenant.mpPosId,
    });
    externalStoreId = ensured.externalStoreId;
    externalPosId = ensured.externalPosId;
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { mpStoreId: externalStoreId, mpPosId: externalPosId },
    });
  }

  return {
    accessToken,
    mpUserId: tenant.mpUserId,
    externalPosId,
    externalStoreId,
  };
}

/** Genera un QR dinámico real en Mercado Pago (modelo dinámico: devuelve `qr_data` oficial interoperable) */
export async function createMpDynamicQrOrder(params: {
  accessToken: string;
  mpUserId: string;
  externalPosId: string;
  externalReference: string;
  title: string;
  description: string;
  amount: number;
}): Promise<{ qrData: string; inStoreOrderId: string }> {
  const roundedAmount = Math.round(params.amount * 100) / 100;
  const endpoint = `${MP_API_BASE}/instore/orders/qr/seller/collectors/${encodeURIComponent(params.mpUserId)}/pos/${encodeURIComponent(params.externalPosId)}/qrs`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      external_reference: params.externalReference,
      title: params.title.slice(0, 60),
      description: params.description.slice(0, 120),
      notification_url: getMpWebhookUrl(),
      total_amount: roundedAmount,
      items: [
        {
          sku_number: 'POS-SALE',
          category: 'marketplace',
          title: params.title.slice(0, 60),
          description: params.description.slice(0, 120),
          unit_price: roundedAmount,
          quantity: 1,
          unit_measure: 'unit',
          total_amount: roundedAmount,
        },
      ],
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    qr_data?: string;
    in_store_order_id?: string;
    message?: string;
    error?: string;
    causes?: Array<{ code?: string; description?: string }>;
  };

  if (!res.ok || !data.qr_data) {
    const causeText = Array.isArray(data.causes) && data.causes.length > 0
      ? ` (${data.causes.map((c) => c.description || c.code).filter(Boolean).join(', ')})`
      : '';
    const err = new Error(
      `Mercado Pago (${res.status}): ${data.message || data.error || 'Error creando QR dinámico'}${causeText}`,
    ) as Error & { statusCode?: number };
    err.statusCode = res.status;
    throw err;
  }

  return {
    qrData: data.qr_data,
    inStoreOrderId: data.in_store_order_id || '',
  };
}

/** Valida firma HMAC de webhook de Mercado Pago cuando MP_WEBHOOK_SECRET está configurado */
export function verifyMpWebhookSignature(params: {
  xSignature?: string;
  xRequestId?: string;
  dataId?: string;
}): boolean {
  const secret = process.env.MP_WEBHOOK_SECRET?.trim();
  if (!secret) {
    // En producción fail-closed: exige MP_WEBHOOK_SECRET para aceptar webhooks
    if (process.env.NODE_ENV === 'production') {
      console.error('[MP Webhook] MP_WEBHOOK_SECRET no configurado en producción — rechazando webhook.');
      return false;
    }
    return true;
  }
  if (!params.xSignature || !params.dataId) return false;

  const parts = Object.fromEntries(
    params.xSignature.split(',').map((kv) => {
      const [k, v] = kv.split('=');
      return [k?.trim(), v?.trim()];
    }),
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;

  const manifest = `id:${params.dataId};request-id:${params.xRequestId || ''};ts:${ts};`;
  const computed = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  if (computed.length !== v1.length) return false;
  return crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(v1));
}

export async function fetchMpPaymentById(paymentId: string, accessToken: string): Promise<{
  id: string;
  status: string;
  external_reference?: string;
  transaction_amount?: number;
} | null> {
  const res = await fetch(`${MP_API_BASE}/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    id?: number | string;
    status?: string;
    external_reference?: string;
    transaction_amount?: number;
  } | null;
  if (!data?.id) return null;
  return {
    id: String(data.id),
    status: String(data.status || ''),
    external_reference: data.external_reference,
    transaction_amount: data.transaction_amount,
  };
}

export async function fetchMpMerchantOrderById(orderId: string, accessToken: string): Promise<{
  id: string;
  status: string;
  order_status?: string;
  external_reference?: string;
  payments?: Array<{ id: number | string; status: string }>;
} | null> {
  const res = await fetch(`${MP_API_BASE}/merchant_orders/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    id?: number | string;
    status?: string;
    order_status?: string;
    external_reference?: string;
    payments?: Array<{ id: number | string; status: string }>;
  } | null;
  if (!data?.id) return null;
  return {
    id: String(data.id),
    status: String(data.status || ''),
    order_status: data.order_status,
    external_reference: data.external_reference,
    payments: data.payments,
  };
}
