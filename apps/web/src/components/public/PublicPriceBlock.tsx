'use client';

import {
  computePublicPrices,
  type PublicPriceEntry,
  type PublicPriceList,
} from '@/lib/public-price-lists';

interface Props {
  basePrice: number;
  publicPriceLists?: PublicPriceList[] | null;
  priceEntries?: PublicPriceEntry[] | null;
  /** Formato ARS personalizado si se desea */
  formatPrice?: (n: number) => string;
  /** Tema de texto para adaptar contraste en webs claras vs carta oscura */
  dark?: boolean;
  /** Alineación */
  align?: 'left' | 'right';
  /** Clase opcional para el precio protagonista */
  priceClassName?: string;
}

const defaultFmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function PublicPriceBlock({
  basePrice,
  publicPriceLists,
  priceEntries,
  formatPrice = defaultFmt,
  dark = false,
  align = 'left',
  priceClassName,
}: Props) {
  const computed = computePublicPrices(basePrice, publicPriceLists, priceEntries);
  const alignCls = align === 'right' ? 'items-end text-right' : 'items-start text-left';

  return (
    <div className={`flex flex-col ${alignCls}`}>
      <div className={`flex items-baseline gap-1.5 flex-wrap ${align === 'right' ? 'justify-end' : ''}`}>
        <span className={priceClassName ?? `text-base font-bold tabular-nums ${dark ? 'text-white' : 'text-slate-900'}`}>
          {formatPrice(computed.headlinePrice)}
        </span>
        {computed.headlineLabel && (
          <span
            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
              dark
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
            }`}
          >
            {computed.headlineLabel}
          </span>
        )}
      </div>

      {computed.rows.length > 0 && (
        <div className="mt-1 space-y-0.5">
          {computed.rows.map((row) => (
            <p
              key={row.label}
              className={`text-[11px] leading-tight tabular-nums ${
                dark ? 'text-white/55' : 'text-slate-500'
              }`}
            >
              <span>{row.label}:</span>{' '}
              <span className={`font-semibold ${dark ? 'text-white/80' : 'text-slate-700'}`}>
                {formatPrice(row.price)}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
