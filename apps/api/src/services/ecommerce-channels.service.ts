import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { encryptSecret, decryptSecret } from '../lib/crypto';
import { realtimeBus } from '../lib/realtime';

export type ExternalChannelPlatform = 'tiendanube' | 'mercadolibre';

interface StoredChannelTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  userId?: string;
}

function getStateSecret(): string {
  return process.env.API_SECRET_KEY || 'dev-only-insecure-secret-key-min-32-chars!!';
}

export function getApiPublicBase(): string {
  return (process.env.API_PUBLIC_URL || 'https://api-pos.crmprisma.com.ar').replace(/\/+$/, '');
}

export function getWebBase(): string {
  return (process.env.WEB_URL || 'https://pos.crmprisma.com.ar').replace(/\/+$/, '');
}

export function signChannelOAuthState(tenantId: string, platform: ExternalChannelPlatform): string {
  const payload = Buffer.from(
    JSON.stringify({ tenantId, platform, ts: Date.now() }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getStateSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyChannelOAuthState(
  state: string,
  expectedPlatform: ExternalChannelPlatform,
): { tenantId: string } | null {
  const parts = String(state || '').split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getStateSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      tenantId?: string;
      platform?: string;
      ts?: number;
    };
    if (!parsed.tenantId || parsed.platform !== expectedPlatform) return null;
    if (!parsed.ts || Date.now() - parsed.ts > 20 * 60 * 1000) return null;
    return { tenantId: parsed.tenantId };
  } catch {
    return null;
  }
}

export function encodeChannelTokens(tokens: StoredChannelTokens): string {
  return encryptSecret(JSON.stringify(tokens));
}

export function decodeChannelTokens(rawEncrypted: string): StoredChannelTokens {
  const decrypted = decryptSecret(rawEncrypted);
  try {
    const parsed = JSON.parse(decrypted) as Partial<StoredChannelTokens>;
    if (parsed && typeof parsed.accessToken === 'string') {
      return {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        expiresAt: parsed.expiresAt,
        userId: parsed.userId,
      };
    }
  } catch {
    // Retrocompatibilidad: apiKey guardada como string plano cifrado
  }
  return { accessToken: decrypted };
}

// ═════════════════════════════════════════════════════════════════════════════
// TIENDANUBE — OAuth, Webhooks (pedidos + envíos + privacidad) y Sync real
// ═════════════════════════════════════════════════════════════════════════════

export function isTiendanubeOAuthReady(): boolean {
  return Boolean(process.env.TN_CLIENT_ID?.trim() && process.env.TN_CLIENT_SECRET?.trim());
}

export function buildTiendanubeAuthUrl(tenantId: string): string {
  const clientId = (process.env.TN_CLIENT_ID || '').trim();
  const state = signChannelOAuthState(tenantId, 'tiendanube');
  return `https://www.tiendanube.com/apps/${encodeURIComponent(clientId)}/authorize?state=${encodeURIComponent(state)}`;
}

export async function exchangeTiendanubeCode(code: string): Promise<{ accessToken: string; storeId: string }> {
  const res = await fetch('https://www.tiendanube.com/apps/authorize/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: (process.env.TN_CLIENT_ID || '').trim(),
      client_secret: (process.env.TN_CLIENT_SECRET || '').trim(),
      grant_type: 'authorization_code',
      code,
    }),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    user_id?: string | number;
    error_description?: string;
  };
  if (!res.ok || !data.access_token || !data.user_id) {
    throw new Error(data.error_description || 'Tiendanube rechazó el intercambio de token OAuth');
  }
  return { accessToken: data.access_token, storeId: String(data.user_id) };
}

export async function registerTiendanubeWebhooks(storeId: string, accessToken: string): Promise<void> {
  const url = `${getApiPublicBase()}/api/ecommerce/tn/webhook`;
  const events = ['order/paid', 'order/fulfilled', 'order/cancelled', 'product/updated'];
  for (const event of events) {
    await fetch(`https://api.tiendanube.com/v1/${encodeURIComponent(storeId)}/webhooks`, {
      method: 'POST',
      headers: {
        Authentication: `bearer ${accessToken}`,
        'User-Agent': 'Prisma POS (consultas@helmdevs.com.ar)',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ event, url }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => {});
  }
}

export function verifyTiendanubeHmac(rawBody: string, headerSig: string | undefined): boolean {
  const secret = (process.env.TN_CLIENT_SECRET || '').trim();
  if (!secret) return process.env.NODE_ENV !== 'production';
  if (!headerSig) return false;
  const computed = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(computed);
  const b = Buffer.from(headerSig.trim());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function syncTiendanubeCatalog(
  tenantId: string,
  storeId: string,
  accessToken: string,
): Promise<{ matched: number; updated: number; totalRemote: number }> {
  const headers = {
    Authentication: `bearer ${accessToken}`,
    'User-Agent': 'Prisma POS (consultas@helmdevs.com.ar)',
    'Content-Type': 'application/json',
  };
  const res = await fetch(`https://api.tiendanube.com/v1/${encodeURIComponent(storeId)}/products?per_page=200`, {
    headers,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`Tiendanube devolvió HTTP ${res.status} al leer productos`);
  }
  const remoteProducts = (await res.json()) as Array<{
    id: number;
    name?: { es?: string };
    variants?: Array<{ id: number; sku?: string | null; price?: string; stock?: number | null }>;
  }>;

  const localProducts = await prisma.product.findMany({
    where: { tenantId, isActive: true, deletedAt: null },
    include: { variants: { where: { isActive: true } } },
  });

  const bySku = new Map<string, { price: number; stock: number }>();
  const byName = new Map<string, { price: number; stock: number }>();
  for (const p of localProducts) {
    if (p.sku) bySku.set(p.sku.trim().toUpperCase(), { price: Number(p.price), stock: Number(p.stock) });
    byName.set(p.name.trim().toLowerCase(), { price: Number(p.price), stock: Number(p.stock) });
    for (const v of p.variants) {
      if (v.sku) bySku.set(v.sku.trim().toUpperCase(), { price: Number(v.price ?? p.price), stock: v.stock });
    }
  }

  let matched = 0;
  let updated = 0;
  for (const rp of remoteProducts) {
    const rName = (rp.name?.es || '').trim().toLowerCase();
    for (const rv of rp.variants ?? []) {
      const skuKey = (rv.sku || '').trim().toUpperCase();
      const local = (skuKey ? bySku.get(skuKey) : undefined) ?? (rName ? byName.get(rName) : undefined);
      if (!local) continue;
      matched++;
      const putRes = await fetch(
        `https://api.tiendanube.com/v1/${encodeURIComponent(storeId)}/products/${rp.id}/variants/${rv.id}`,
        {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            price: local.price.toFixed(2),
            stock: Math.max(0, local.stock),
          }),
          signal: AbortSignal.timeout(10000),
        },
      );
      if (putRes.ok) updated++;
    }
  }

  return { matched, updated, totalRemote: remoteProducts.length };
}

export async function ingestTiendanubeOrder(
  tenantId: string,
  storeId: string,
  accessToken: string,
  remoteOrderId: string | number,
): Promise<void> {
  const res = await fetch(
    `https://api.tiendanube.com/v1/${encodeURIComponent(storeId)}/orders/${encodeURIComponent(String(remoteOrderId))}`,
    {
      headers: {
        Authentication: `bearer ${accessToken}`,
        'User-Agent': 'Prisma POS (consultas@helmdevs.com.ar)',
      },
      signal: AbortSignal.timeout(12000),
    },
  );
  if (!res.ok) return;
  const order = (await res.json()) as {
    id: number;
    number?: number;
    total?: string;
    shipping_option?: string;
    shipping_tracking_number?: string;
    shipping_pickup_type?: string;
    shipping_address?: { address?: string; number?: string; city?: string; province?: string; zipcode?: string };
    customer?: { name?: string; phone?: string };
    products?: Array<{ name?: string; quantity?: number; price?: string; sku?: string }>;
  };

  const marker = `[Tiendanube #${order.number ?? order.id}]`;
  const existing = await prisma.menuOrder.findFirst({
    where: { tenantId, notes: { contains: marker } },
    select: { id: true },
  });

  const addr = order.shipping_address;
  const addressStr = addr
    ? [addr.address, addr.number, addr.city, addr.province, addr.zipcode ? `CP ${addr.zipcode}` : '']
        .filter(Boolean)
        .join(', ')
    : null;
  const isPickup = order.shipping_pickup_type === 'pickup';

  if (existing) {
    if (order.shipping_tracking_number || order.shipping_option) {
      await prisma.menuOrder.update({
        where: { id: existing.id },
        data: {
          ...(order.shipping_option ? { shippingCarrier: order.shipping_option } : {}),
          ...(order.shipping_tracking_number ? { trackingNumber: order.shipping_tracking_number } : {}),
        },
      });
      realtimeBus.publish(tenantId, 'kds:updated', { entityId: existing.id });
    }
    return;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const last = await prisma.menuOrder.findFirst({
    where: { tenantId, createdAt: { gte: today } },
    orderBy: { orderNumber: 'desc' },
    select: { orderNumber: true },
  });
  const orderNumber = (last?.orderNumber ?? 0) + 1;

  const created = await prisma.menuOrder.create({
    data: {
      tenantId,
      orderNumber,
      orderType: isPickup ? 'TAKEAWAY' : 'DELIVERY',
      customerName: order.customer?.name || 'Cliente Tiendanube',
      customerPhone: order.customer?.phone || null,
      deliveryAddress: addressStr,
      shippingCarrier: order.shipping_option || null,
      trackingNumber: order.shipping_tracking_number || null,
      status: 'PENDING',
      items: (order.products ?? []).map((p) => ({
        name: p.name || 'Producto',
        quantity: Number(p.quantity || 1),
        unitPrice: Number(p.price || 0),
        subtotal: Math.round(Number(p.quantity || 1) * Number(p.price || 0) * 100) / 100,
      })),
      total: Number(order.total || 0),
      notes: marker,
    },
  });

  realtimeBus.publish(tenantId, 'kds:updated', { entityId: created.id });
}

// ═════════════════════════════════════════════════════════════════════════════
// MERCADO LIBRE — OAuth + Refresh + Webhooks (orders_v2 + Mercado Envíos) + Sync
// ═════════════════════════════════════════════════════════════════════════════

export function isMercadoLibreOAuthReady(): boolean {
  return Boolean(process.env.ML_CLIENT_ID?.trim() && process.env.ML_CLIENT_SECRET?.trim());
}

export function buildMercadoLibreAuthUrl(tenantId: string): string {
  const clientId = (process.env.ML_CLIENT_ID || '').trim();
  const redirectUri = `${getApiPublicBase()}/api/ecommerce/ml/callback`;
  const state = signChannelOAuthState(tenantId, 'mercadolibre');
  return (
    `https://auth.mercadolibre.com.ar/authorization?response_type=code` +
    `&client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${encodeURIComponent(state)}`
  );
}

export async function exchangeMercadoLibreCode(code: string): Promise<StoredChannelTokens & { userId: string }> {
  const redirectUri = `${getApiPublicBase()}/api/ecommerce/ml/callback`;
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: (process.env.ML_CLIENT_ID || '').trim(),
    client_secret: (process.env.ML_CLIENT_SECRET || '').trim(),
    code,
    redirect_uri: redirectUri,
  });
  const res = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user_id?: string | number;
    message?: string;
  };
  if (!res.ok || !data.access_token || !data.user_id) {
    throw new Error(data.message || 'Mercado Libre rechazó el intercambio de token OAuth');
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (Number(data.expires_in || 21600) - 300) * 1000,
    userId: String(data.user_id),
  };
}

export async function getValidMercadoLibreToken(configId: string, rawEncrypted: string): Promise<StoredChannelTokens> {
  const tokens = decodeChannelTokens(rawEncrypted);
  if (!tokens.refreshToken || !tokens.expiresAt || Date.now() < tokens.expiresAt) {
    return tokens;
  }
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: (process.env.ML_CLIENT_ID || '').trim(),
    client_secret: (process.env.ML_CLIENT_SECRET || '').trim(),
    refresh_token: tokens.refreshToken,
  });
  const res = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (res.ok && data.access_token) {
    const refreshed: StoredChannelTokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || tokens.refreshToken,
      expiresAt: Date.now() + (Number(data.expires_in || 21600) - 300) * 1000,
      userId: tokens.userId,
    };
    await prisma.ecommerceConfig.update({
      where: { id: configId },
      data: { apiKey: encodeChannelTokens(refreshed) },
    });
    return refreshed;
  }
  return tokens;
}

export async function syncMercadoLibreCatalog(
  tenantId: string,
  userId: string,
  accessToken: string,
): Promise<{ matched: number; updated: number; totalRemote: number }> {
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  const searchRes = await fetch(
    `https://api.mercadolibre.com/users/${encodeURIComponent(userId)}/items/search?status=active&limit=100`,
    { headers, signal: AbortSignal.timeout(12000) },
  );
  if (!searchRes.ok) {
    throw new Error(`Mercado Libre devolvió HTTP ${searchRes.status} al listar publicaciones`);
  }
  const searchData = (await searchRes.json()) as { results?: string[] };
  const itemIds = (searchData.results ?? []).slice(0, 60);
  if (itemIds.length === 0) return { matched: 0, updated: 0, totalRemote: 0 };

  const localProducts = await prisma.product.findMany({
    where: { tenantId, isActive: true, deletedAt: null },
  });
  const bySku = new Map<string, { price: number; stock: number }>();
  const byName = new Map<string, { price: number; stock: number }>();
  for (const p of localProducts) {
    if (p.sku) bySku.set(p.sku.trim().toUpperCase(), { price: Number(p.price), stock: Number(p.stock) });
    byName.set(p.name.trim().toLowerCase(), { price: Number(p.price), stock: Number(p.stock) });
  }

  let matched = 0;
  let updated = 0;
  // Consultar en bloques de 20 (límite API multi-get de ML)
  for (let i = 0; i < itemIds.length; i += 20) {
    const chunk = itemIds.slice(i, i + 20);
    const itemsRes = await fetch(
      `https://api.mercadolibre.com/items?ids=${chunk.join(',')}&attributes=id,title,seller_custom_field,price,available_quantity`,
      { headers, signal: AbortSignal.timeout(12000) },
    );
    if (!itemsRes.ok) continue;
    const rows = (await itemsRes.json()) as Array<{
      code: number;
      body?: { id: string; title?: string; seller_custom_field?: string | null };
    }>;

    for (const r of rows) {
      if (r.code !== 200 || !r.body) continue;
      const skuKey = (r.body.seller_custom_field || '').trim().toUpperCase();
      const titleKey = (r.body.title || '').trim().toLowerCase();
      const local = (skuKey ? bySku.get(skuKey) : undefined) ?? (titleKey ? byName.get(titleKey) : undefined);
      if (!local) continue;
      matched++;
      const putRes = await fetch(`https://api.mercadolibre.com/items/${encodeURIComponent(r.body.id)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          price: Math.round(local.price * 100) / 100,
          available_quantity: Math.max(0, local.stock),
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (putRes.ok) updated++;
    }
  }

  return { matched, updated, totalRemote: itemIds.length };
}

export async function ingestMercadoLibreOrder(
  tenantId: string,
  orderId: string,
  accessToken: string,
): Promise<void> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const res = await fetch(`https://api.mercadolibre.com/orders/${encodeURIComponent(orderId)}`, {
    headers,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return;
  const order = (await res.json()) as {
    id: number;
    total_amount?: number;
    buyer?: { first_name?: string; last_name?: string; nickname?: string; phone?: { area_code?: string; number?: string } };
    shipping?: { id?: number };
    order_items?: Array<{ item?: { title?: string }; quantity?: number; unit_price?: number }>;
  };

  // Consultar Mercado Envíos si la orden tiene shipment asociado
  let shippingCarrier: string | null = 'Mercado Envíos';
  let trackingNumber: string | null = null;
  let deliveryAddress: string | null = null;
  let isPickup = false;

  if (order.shipping?.id) {
    const shipRes = await fetch(`https://api.mercadolibre.com/shipments/${order.shipping.id}`, {
      headers,
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (shipRes?.ok) {
      const ship = (await shipRes.json()) as {
        tracking_number?: string;
        logistic_type?: string;
        mode?: string;
        receiver_address?: { address_line?: string; city?: { name?: string }; state?: { name?: string }; zip_code?: string };
      };
      trackingNumber = ship.tracking_number || null;
      if (ship.logistic_type) {
        const mapType: Record<string, string> = {
          self_service: 'Mercado Envíos Flex',
          fulfillment: 'Mercado Envíos Full',
          cross_docking: 'Mercado Envíos Colecta',
          drop_off: 'Mercado Envíos Despacho',
        };
        shippingCarrier = mapType[ship.logistic_type] || `Mercado Envíos (${ship.logistic_type})`;
      }
      if (ship.receiver_address) {
        deliveryAddress = [
          ship.receiver_address.address_line,
          ship.receiver_address.city?.name,
          ship.receiver_address.state?.name,
          ship.receiver_address.zip_code ? `CP ${ship.receiver_address.zip_code}` : '',
        ]
          .filter(Boolean)
          .join(', ');
      }
    }
  } else {
    isPickup = true;
    shippingCarrier = null;
  }

  const marker = `[Mercado Libre #${order.id}]`;
  const existing = await prisma.menuOrder.findFirst({
    where: { tenantId, notes: { contains: marker } },
    select: { id: true },
  });
  if (existing) {
    if (trackingNumber || shippingCarrier) {
      await prisma.menuOrder.update({
        where: { id: existing.id },
        data: {
          ...(shippingCarrier ? { shippingCarrier } : {}),
          ...(trackingNumber ? { trackingNumber } : {}),
        },
      });
      realtimeBus.publish(tenantId, 'kds:updated', { entityId: existing.id });
    }
    return;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const last = await prisma.menuOrder.findFirst({
    where: { tenantId, createdAt: { gte: today } },
    orderBy: { orderNumber: 'desc' },
    select: { orderNumber: true },
  });
  const orderNumber = (last?.orderNumber ?? 0) + 1;

  const buyerName =
    [order.buyer?.first_name, order.buyer?.last_name].filter(Boolean).join(' ').trim() ||
    order.buyer?.nickname ||
    'Cliente Mercado Libre';
  const buyerPhone = order.buyer?.phone?.number
    ? `${order.buyer.phone.area_code || ''}${order.buyer.phone.number}`
    : null;

  const created = await prisma.menuOrder.create({
    data: {
      tenantId,
      orderNumber,
      orderType: isPickup ? 'TAKEAWAY' : 'DELIVERY',
      customerName: buyerName,
      customerPhone: buyerPhone,
      deliveryAddress,
      shippingCarrier,
      trackingNumber,
      status: 'PENDING',
      items: (order.order_items ?? []).map((it) => ({
        name: it.item?.title || 'Producto',
        quantity: Number(it.quantity || 1),
        unitPrice: Number(it.unit_price || 0),
        subtotal: Math.round(Number(it.quantity || 1) * Number(it.unit_price || 0) * 100) / 100,
      })),
      total: Number(order.total_amount || 0),
      notes: marker,
    },
  });

  realtimeBus.publish(tenantId, 'kds:updated', { entityId: created.id });
}
