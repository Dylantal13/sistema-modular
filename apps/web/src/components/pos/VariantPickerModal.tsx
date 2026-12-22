'use client';

import { X } from 'lucide-react';

export interface PosVariantOption {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  price?: string | null;
  stock: number;
}

interface Props {
  productName: string;
  basePrice: number;
  variants: PosVariantOption[];
  resolvePrice: (rawPrice: number) => number;
  onSelect: (variant: PosVariantOption) => void;
  onClose: () => void;
}

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function VariantPickerModal({
  productName,
  basePrice,
  variants,
  resolvePrice,
  onSelect,
  onClose,
}: Props) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
      <div className="bg-navy border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ivory truncate">{productName}</h3>
            <p className="text-[11px] text-ivory/45">Elegí una variante para agregar</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-ivory/40 hover:text-ivory rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-[60vh] overflow-y-auto grid grid-cols-2 gap-2">
          {variants.map((v) => {
            const rawPrice = v.price !== null && v.price !== undefined ? Number(v.price) : basePrice;
            const finalPrice = resolvePrice(rawPrice);
            const outOfStock = v.stock <= 0;
            return (
              <button
                key={v.id}
                type="button"
                disabled={outOfStock}
                onClick={() => onSelect(v)}
                className={`text-left p-3 rounded-xl border transition-colors ${
                  outOfStock
                    ? 'bg-white/[0.02] border-ivory/10 opacity-40 cursor-not-allowed'
                    : 'bg-navy-light border-ivory/15 hover:border-gold/50 hover:bg-white/[0.04]'
                }`}
              >
                <p className="text-xs font-semibold text-ivory truncate">{v.name}</p>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <span className="text-xs font-bold text-gold tabular-nums">{fmt(finalPrice)}</span>
                  <span className={`text-[10px] tabular-nums ${v.stock <= 3 ? 'text-amber-400' : 'text-ivory/45'}`}>
                    {outOfStock ? 'Sin stock' : `${v.stock} u.`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
