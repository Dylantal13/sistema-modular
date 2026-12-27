'use client';

import { useEffect, useMemo, useState } from 'react';
import { X, Printer, Barcode, CheckSquare, Square, Search } from 'lucide-react';
import { toast } from 'sonner';
import { renderCode128Svg } from '@/lib/barcode-svg';
import { CustomSelect } from '@/components/ui/CustomSelect';

export interface LabelPrintableProduct {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  price: string | number;
  stock?: number;
  variants?: Array<{
    id: string;
    name: string;
    sku?: string | null;
    barcode?: string | null;
    price?: string | number | null;
    stock?: number;
  }>;
}

type LabelFormat = 'A4_3x8' | 'A4_4x10' | 'THERMAL_50x25' | 'THERMAL_60x40';

interface Props {
  open: boolean;
  products: LabelPrintableProduct[];
  tenantName?: string;
  onClose: () => void;
}

interface LabelEntry {
  key: string;
  title: string;
  subtitle?: string;
  code: string;
  price: number;
  stock: number;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const esc = (s: string) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export default function BarcodeLabelsModal({ open, products, tenantName, onClose }: Props) {
  const [format, setFormat] = useState<LabelFormat>('A4_3x8');
  const [showPrice, setShowPrice] = useState(true);
  const [showBarcode, setShowBarcode] = useState(true);
  const [search, setSearch] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});

  const entries: LabelEntry[] = useMemo(() => {
    const list: LabelEntry[] = [];
    for (const p of products) {
      if (p.variants && p.variants.length > 0) {
        for (const v of p.variants) {
          list.push({
            key: `${p.id}:${v.id}`,
            title: p.name,
            subtitle: v.name,
            code: v.barcode || v.sku || p.barcode || p.sku || v.id.slice(-8).toUpperCase(),
            price: Number(v.price ?? p.price ?? 0),
            stock: Number(v.stock ?? 0),
          });
        }
      } else {
        list.push({
          key: p.id,
          title: p.name,
          code: p.barcode || p.sku || p.id.slice(-8).toUpperCase(),
          price: Number(p.price ?? 0),
          stock: Number(p.stock ?? 0),
        });
      }
    }
    return list;
  }, [products]);

  useEffect(() => {
    if (!open) return;
    const init: Record<string, number> = {};
    for (const e of entries) init[e.key] = 1;
    setQuantities(init);
  }, [open, entries]);

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        (e.subtitle ?? '').toLowerCase().includes(q) ||
        e.code.toLowerCase().includes(q),
    );
  }, [entries, search]);

  const totalLabels = useMemo(
    () => Object.values(quantities).reduce((acc, n) => acc + Math.max(0, Number(n) || 0), 0),
    [quantities],
  );

  const handlePrint = () => {
    const itemsToPrint: LabelEntry[] = [];
    for (const e of entries) {
      const qty = Math.min(500, Math.max(0, Math.floor(quantities[e.key] ?? 0)));
      for (let i = 0; i < qty; i++) itemsToPrint.push(e);
    }
    if (itemsToPrint.length === 0) {
      toast.warning('Seleccioná al menos 1 etiqueta para imprimir');
      return;
    }

    const w = window.open('', '_blank', 'width=900,height=700');
    if (!w) {
      toast.error('Habilitá las ventanas emergentes para imprimir etiquetas.');
      return;
    }

    const isThermal = format === 'THERMAL_50x25' || format === 'THERMAL_60x40';
    const pageCss =
      format === 'THERMAL_50x25'
        ? '@page { size: 50mm 25mm; margin: 1.5mm; } .grid { display: block; } .label { width: 47mm; height: 22mm; page-break-after: always; border: none; padding: 1mm; }'
        : format === 'THERMAL_60x40'
          ? '@page { size: 60mm 40mm; margin: 2mm; } .grid { display: block; } .label { width: 56mm; height: 36mm; page-break-after: always; border: none; padding: 1.5mm; }'
          : format === 'A4_4x10'
            ? '@page { size: A4; margin: 8mm; } .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; } .label { height: 25.5mm; border: 0.4pt dashed #cbd5e1; padding: 2mm; }'
            : '@page { size: A4; margin: 8mm; } .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; } .label { height: 32mm; border: 0.4pt dashed #cbd5e1; padding: 2.5mm; }';

    const labelsHtml = itemsToPrint
      .map((it) => {
        const svg = showBarcode
          ? renderCode128Svg(it.code, { height: isThermal ? 22 : 28, moduleWidth: 1.2, showText: true })
          : '';
        return `<div class="label">
          <div class="top">
            <div class="name">${esc(it.title)}${it.subtitle ? ` <span class="var">(${esc(it.subtitle)})</span>` : ''}</div>
            ${showPrice ? `<div class="price">${fmtARS(it.price)}</div>` : ''}
          </div>
          ${svg ? `<div class="bc">${svg}</div>` : `<div class="code">${esc(it.code)}</div>`}
        </div>`;
      })
      .join('');

    w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas — ${esc(tenantName || 'Prisma POS')}</title>
      <style>
        *{box-sizing:border-box;margin:0;padding:0}
        body{font-family:Segoe UI,Arial,sans-serif;color:#0f172a;background:#fff}
        ${pageCss}
        .label{display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;break-inside:avoid}
        .top{display:flex;justify-content:space-between;align-items:flex-start;gap:4px}
        .name{font-size:8.5pt;font-weight:700;line-height:1.15;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
        .var{font-weight:500;color:#475569}
        .price{font-size:10.5pt;font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums}
        .bc{width:100%;margin-top:2px}
        .code{font-family:Consolas,monospace;font-size:8pt;color:#475569;text-align:center}
      </style></head><body><div class="grid">${labelsHtml}</div>
      <script>window.onload=function(){window.print();};</script></body></html>`);
    w.document.close();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="labels-modal-title"
        className="relative w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between gap-2">
          <div>
            <h3 id="labels-modal-title" className="text-sm font-bold text-ivory flex items-center gap-2">
              <Barcode className="w-4 h-4 text-gold" />
              Impresión Masiva de Etiquetas
            </h3>
            <p className="text-[11px] text-ivory/50">
              Planchas A4 autoadhesivas o rollo térmico con código de barras Code 128 vectorial.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controles de formato */}
        <div className="px-5 py-3 border-b border-ivory/10 bg-navy/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CustomSelect
              value={format}
              onChange={(v) => setFormat(v as LabelFormat)}
              options={[
                { value: 'A4_3x8', label: 'Plancha A4 (3×8 · 24/hoja)' },
                { value: 'A4_4x10', label: 'Plancha A4 Compacta (4×10 · 40/hoja)' },
                { value: 'THERMAL_50x25', label: 'Rollo Térmico 50×25 mm' },
                { value: 'THERMAL_60x40', label: 'Rollo Térmico 60×40 mm' },
              ]}
              className="min-w-[230px]"
              buttonClassName="!py-1.5 !px-3 !text-xs !rounded-xl !bg-navy !border-ivory/15"
            />

            <label className="inline-flex items-center gap-1.5 text-xs text-ivory/75 cursor-pointer">
              <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} className="accent-amber-400" />
              Precio
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-ivory/75 cursor-pointer">
              <input type="checkbox" checked={showBarcode} onChange={(e) => setShowBarcode(e.target.checked)} className="accent-amber-400" />
              Código de barras
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next: Record<string, number> = {};
                for (const e of entries) next[e.key] = Math.max(1, Math.min(100, Math.floor(e.stock || 1)));
                setQuantities(next);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-[11px] font-semibold text-ivory/80"
            >
              Usar stock
            </button>
            <button
              type="button"
              onClick={() => {
                const next: Record<string, number> = {};
                for (const e of entries) next[e.key] = 0;
                setQuantities(next);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-[11px] font-semibold text-ivory/60"
            >
              Limpiar
            </button>
          </div>
        </div>

        {/* Buscador */}
        <div className="px-5 pt-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ivory/35 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar producto, variante o código..."
              className="w-full bg-navy border border-ivory/15 rounded-xl pl-8 pr-3 py-1.5 text-xs text-ivory outline-none focus:border-gold/50"
            />
          </div>
        </div>

        {/* Lista */}
        <div className="flex-1 overflow-y-auto p-5 space-y-1.5">
          {filtered.map((e) => {
            const qty = quantities[e.key] ?? 0;
            return (
              <div
                key={e.key}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-navy/50 border border-ivory/10"
              >
                <button
                  type="button"
                  onClick={() => setQuantities((prev) => ({ ...prev, [e.key]: qty > 0 ? 0 : 1 }))}
                  className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                >
                  {qty > 0 ? (
                    <CheckSquare className="w-4 h-4 text-gold flex-shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-ivory/30 flex-shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ivory truncate">
                      {e.title} {e.subtitle ? <span className="text-ivory/50">· {e.subtitle}</span> : null}
                    </p>
                    <p className="text-[11px] text-ivory/45 font-mono tabular-nums">
                      {e.code} · {fmtARS(e.price)} · Stock: {e.stock}
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <span className="text-[11px] text-ivory/45">Copias</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={qty}
                    onChange={(ev) =>
                      setQuantities((prev) => ({ ...prev, [e.key]: Math.max(0, parseInt(ev.target.value, 10) || 0) }))
                    }
                    className="w-16 bg-navy border border-ivory/15 rounded-lg px-2 py-1 text-xs text-center text-ivory tabular-nums outline-none focus:border-gold/50"
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3.5 border-t border-ivory/10 bg-navy/60 flex items-center justify-between gap-3">
          <span className="text-xs text-ivory/65 tabular-nums">
            Total a imprimir: <strong className="text-gold">{totalLabels}</strong> etiqueta{totalLabels === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl text-xs font-semibold text-ivory/70 bg-white/5 hover:bg-white/10 border border-ivory/10">
              Cerrar
            </button>
            <button
              type="button"
              disabled={totalLabels === 0}
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-gold text-navy hover:bg-gold-light disabled:opacity-40 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir etiquetas
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
