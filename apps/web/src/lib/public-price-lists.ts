export interface PublicPriceList {
  id: string;
  name: string;
  type: 'PERCENTAGE' | 'FIXED' | string;
  adjustmentPct: string | number;
  publicVisibility: 'PRIMARY' | 'SECONDARY' | string;
  autoPaymentMethod?: string | null;
}

export interface PublicPriceEntry {
  priceListId: string;
  price: string | number;
}

export interface ComputedPublicPrices {
  /** Precio protagonista grande */
  headlinePrice: number;
  /** Etiqueta del precio protagonista (null si es el precio base normal) */
  headlineLabel: string | null;
  /** Filas adicionales a mostrar (todas las demás listas públicas + precio de lista si el protagonista fue otra lista) */
  rows: Array<{ label: string; price: number; isBase?: boolean; pct?: number }>;
}

function resolvePriceForList(
  basePrice: number,
  list: PublicPriceList,
  entries?: PublicPriceEntry[],
): number {
  const override = entries?.find((e) => e.priceListId === list.id);
  if (override && Number.isFinite(Number(override.price))) {
    return Number(override.price);
  }
  const pct = Number(list.adjustmentPct || 0);
  return Math.max(0, Math.round(basePrice * (1 + pct / 100) * 100) / 100);
}

/**
 * Resuelve el precio protagonista y TODAS las listas públicas habilitadas
 * para mostrarlas de forma limpia en Tienda Online, Carta Pública y Turnos.
 */
export function computePublicPrices(
  basePrice: number,
  publicPriceLists?: PublicPriceList[] | null,
  priceEntries?: PublicPriceEntry[] | null,
): ComputedPublicPrices {
  const lists = Array.isArray(publicPriceLists) ? publicPriceLists : [];
  if (lists.length === 0) {
    return { headlinePrice: basePrice, headlineLabel: null, rows: [] };
  }

  const primary = lists.find((l) => l.publicVisibility === 'PRIMARY') ?? null;
  const secondaries = lists.filter((l) => l.id !== primary?.id);

  if (primary) {
    const pVal = resolvePriceForList(basePrice, primary, priceEntries ?? undefined);
    const rows: ComputedPublicPrices['rows'] = [
      { label: 'Precio de lista', price: basePrice, isBase: true },
      ...secondaries.map((l) => ({
        label: l.name,
        price: resolvePriceForList(basePrice, l, priceEntries ?? undefined),
        pct: Number(l.adjustmentPct || 0),
      })),
    ];
    return {
      headlinePrice: pVal,
      headlineLabel: primary.name,
      rows,
    };
  }

  // Sin lista PRIMARY: el precio base es protagonista y debajo se muestran todas las listas públicas
  return {
    headlinePrice: basePrice,
    headlineLabel: null,
    rows: secondaries.map((l) => ({
      label: l.name,
      price: resolvePriceForList(basePrice, l, priceEntries ?? undefined),
      pct: Number(l.adjustmentPct || 0),
    })),
  };
}
