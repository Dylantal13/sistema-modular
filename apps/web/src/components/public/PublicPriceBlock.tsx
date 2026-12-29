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
      </div>
    </div>
  );
}
