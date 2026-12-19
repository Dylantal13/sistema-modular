import { prisma } from './prisma';
import { realtimeBus } from './realtime';

export type UsdRateMode = 'BLUE_VENTA' | 'OFICIAL_VENTA' | 'MEP_VENTA' | 'MANUAL';
export type SupportedCurrency = 'ARS' | 'USD' | 'EUR';

interface CachedQuote {
  value: number;
  fetchedAt: number;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutos en RAM
const quoteCache = new Map<string, CachedQuote>();

async function fetchJsonWithTimeout(url: string, timeoutMs = 4000): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Obtiene la cotización venta de USD según el modo (por defecto Dólar Blue Venta) desde dolarapi.com.
 */
export async function fetchLiveUsdRate(mode: UsdRateMode, force = false): Promise<number | null> {
  if (mode === 'MANUAL') return null;
  const cacheKey = `usd:${mode}`;
  const cached = quoteCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.value;
  }

  const endpoint =
    mode === 'OFICIAL_VENTA'
      ? 'https://dolarapi.com/v1/dolares/oficial'
      : mode === 'MEP_VENTA'
        ? 'https://dolarapi.com/v1/dolares/bolsa'
        : 'https://dolarapi.com/v1/dolares/blue';

  const data = await fetchJsonWithTimeout(endpoint);
  const venta = Number(data?.venta);
  if (Number.isFinite(venta) && venta > 0) {
    quoteCache.set(cacheKey, { value: venta, fetchedAt: Date.now() });
    return venta;
  }
  return cached?.value ?? null;
}

/**
 * Obtiene la cotización venta de EUR en ARS coherente con el modo elegido:
 * - En `BLUE_VENTA` / `MEP_VENTA`: Euro Blue Venta vía Bluelytics (`blue_euro.value_sell`),
 *   con fallback por paridad real `(eurOficial / usdOficial) * usdRate`.
 * - En `OFICIAL_VENTA`: Euro Oficial Venta vía dolarapi.com.
 */
export async function fetchLiveEurRate(
  mode: UsdRateMode = 'BLUE_VENTA',
  force = false,
  liveUsdRate?: number | null,
): Promise<number | null> {
  if (mode === 'MANUAL') return null;
  const cacheKey = `eur:${mode}`;
  const cached = quoteCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.value;
  }

  if (mode !== 'OFICIAL_VENTA') {
    const blueData = await fetchJsonWithTimeout('https://api.bluelytics.com.ar/v2/latest');
    const blueEurSell = Number(blueData?.blue_euro?.value_sell);
    if (Number.isFinite(blueEurSell) && blueEurSell > 0) {
      quoteCache.set(cacheKey, { value: blueEurSell, fetchedAt: Date.now() });
      return blueEurSell;
    }
    // Fallback por paridad real EUR/USD si Bluelytics no responde
    const [eurOf, usdOf] = await Promise.all([
      fetchJsonWithTimeout('https://dolarapi.com/v1/cotizaciones/eur'),
      fetchJsonWithTimeout('https://dolarapi.com/v1/dolares/oficial'),
    ]);
    const eurOfVenta = Number(eurOf?.venta);
    const usdOfVenta = Number(usdOf?.venta);
    if (liveUsdRate && liveUsdRate > 0 && eurOfVenta > 0 && usdOfVenta > 0) {
      const derivedBlueEur = Math.round((eurOfVenta / usdOfVenta) * liveUsdRate * 100) / 100;
      quoteCache.set(cacheKey, { value: derivedBlueEur, fetchedAt: Date.now() });
      return derivedBlueEur;
    }
  }

  const data = await fetchJsonWithTimeout('https://dolarapi.com/v1/cotizaciones/eur');
  const venta = Number(data?.venta);
  if (Number.isFinite(venta) && venta > 0) {
    quoteCache.set(cacheKey, { value: venta, fetchedAt: Date.now() });
    return venta;
  }
  return cached?.value ?? null;
}

export function applyArsRounding(rawArs: number, roundTo: number): number {
  const clamped = Math.max(0, rawArs);
  if (roundTo > 0) {
    return Math.round(clamped / roundTo) * roundTo;
  }
  return Math.round(clamped * 100) / 100;
}

export function convertForeignToArs(
  foreignPrice: number,
  currency: SupportedCurrency,
  usdRate: number | null,
  eurRate: number | null,
  roundTo = 100,
): number | null {
  if (currency === 'ARS') return foreignPrice;
  const rate = currency === 'USD' ? usdRate : eurRate;
  if (!rate || rate <= 0) return null;
  return applyArsRounding(foreignPrice * rate, roundTo);
}

/**
 * Resuelve las cotizaciones vigentes de un tenant (sincronizando desde dolarapi.com si hace falta o si se fuerza)
 * y recalcula `Product.price` en ARS para todos los artículos cargados en USD/EUR.
 */
export async function syncTenantCurrencyRates(
  tenantId: string,
  options: { forceFetch?: boolean; recalculateProducts?: boolean } = {},
): Promise<{
  usdRate: number | null;
  eurRate: number | null;
  updatedProducts: number;
  updatedAt: Date | null;
}> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      usdRateMode: true,
      usdRateValue: true,
      eurRateValue: true,
      currencyRoundTo: true,
      currencyRateUpdatedAt: true,
    },
  });
  if (!tenant) {
    return { usdRate: null, eurRate: null, updatedProducts: 0, updatedAt: null };
  }

  const mode = (tenant.usdRateMode || 'BLUE_VENTA') as UsdRateMode;
  let usdRate = tenant.usdRateValue ? Number(tenant.usdRateValue) : null;
  let eurRate = tenant.eurRateValue ? Number(tenant.eurRateValue) : null;
  let updatedAt = tenant.currencyRateUpdatedAt ?? null;

  const isStale = !updatedAt || Date.now() - updatedAt.getTime() > CACHE_TTL_MS;

  if (mode !== 'MANUAL' && (options.forceFetch || isStale || !usdRate)) {
    const liveUsd = await fetchLiveUsdRate(mode, Boolean(options.forceFetch));
    const liveEur = await fetchLiveEurRate(mode, Boolean(options.forceFetch), liveUsd ?? usdRate);
    let changed = false;
    if (liveUsd && liveUsd > 0) {
      usdRate = liveUsd;
      changed = true;
    }
    if (liveEur && liveEur > 0) {
      eurRate = liveEur;
      changed = true;
    }
    if (changed) {
      updatedAt = new Date();
      await prisma.tenant.update({
        where: { id: tenantId },
        data: {
          ...(usdRate ? { usdRateValue: usdRate } : {}),
          ...(eurRate ? { eurRateValue: eurRate } : {}),
          currencyRateUpdatedAt: updatedAt,
        },
      });
    }
  }

  let updatedProducts = 0;
  if (options.recalculateProducts) {
    const foreignProducts = await prisma.product.findMany({
      where: {
        tenantId,
        deletedAt: null,
        currency: { in: ['USD', 'EUR'] },
        foreignPrice: { not: null },
      },
      select: { id: true, currency: true, foreignPrice: true, price: true },
    });

    const roundTo = tenant.currencyRoundTo ?? 100;
    const updates = foreignProducts
      .map((p) => {
        const nextArs = convertForeignToArs(
          Number(p.foreignPrice),
          p.currency as SupportedCurrency,
          usdRate,
          eurRate,
          roundTo,
        );
        if (nextArs === null || Math.abs(nextArs - Number(p.price)) < 0.01) return null;
        return prisma.product.update({
          where: { id: p.id },
          data: { price: nextArs },
        });
      })
      .filter((op): op is ReturnType<typeof prisma.product.update> => Boolean(op));

    if (updates.length > 0) {
      await prisma.$transaction(updates);
      updatedProducts = updates.length;
      realtimeBus.publish(tenantId, 'menu:updated', { entityId: tenantId });
    }
  }

  return { usdRate, eurRate, updatedProducts, updatedAt };
}

/**
 * Cron horario: sincroniza automáticamente USD/EUR y recalcula precios en ARS
 * para todos los comercios con multimoneda o selector público habilitado (modo automático).
 */
export async function runHourlyCurrencySync(): Promise<void> {
  const tenants = await prisma.tenant.findMany({
    where: {
      isActive: true,
      usdRateMode: { not: 'MANUAL' },
      OR: [{ multiCurrencyEnabled: true }, { publicCurrencySwitcher: true }],
    },
    select: { id: true },
  });
  if (tenants.length === 0) return;
  let totalProducts = 0;
  for (const t of tenants) {
    const res = await syncTenantCurrencyRates(t.id, {
      forceFetch: true,
      recalculateProducts: true,
    }).catch(() => null);
    if (res) totalProducts += res.updatedProducts;
  }
  console.log(`💱 [CurrencyCron] ${tenants.length} comercios sincronizados · ${totalProducts} precios actualizados`);
}
