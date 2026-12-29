'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ClipboardCheck, Search, Printer, Check, Loader2, Package, RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeInput } from '@/components/ui/MarqueeText';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { formatStockWithUnit } from '@/lib/weight-display';

interface StockProduct {
  id: string;
  name: string;
  sku?: string | null;
  imageUrl?: string | null;
  stock: number;
  unit?: string | null;
  sellByWeight?: boolean;
  sellByPieceVariableWeight?: boolean;
  isService?: boolean;
  category?: { id: string; name: string } | null;
}

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function StockControlView({ onStockUpdated }: { onStockUpdated?: () => void }) {
  const { tenant } = useAuth();
  const scaleEnabled = Boolean(tenant?.weighingScaleEnabled);
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [realDrafts, setRealDrafts] = useState<Record<string, string>>({});
  const [applying, setApplying] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<StockProduct[] | { data?: StockProduct[] }>('/products', {
        params: { onlyOwn: 'true', limit: 1500 },
      });
      const list = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
      setProducts(list.filter((p) => !p.isService));
    } catch {
      toast.error('No se pudo cargar el inventario para control de stock');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      if (p.category?.id && p.category?.name) map.set(p.category.id, p.category.name);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [products]);

  const getStockUnit = (p: StockProduct): string => {
    if (p.sellByPieceVariableWeight) return 'pz';
    if (p.unit === 'pz') return 'pz';
    if (scaleEnabled && p.unit && p.unit !== 'u') return p.unit;
    return 'u';
  };

  const pendingChanges = useMemo(() => {
    const list: Array<{ product: StockProduct; softwareStock: number; realStock: number; diff: number }> = [];
    for (const p of products) {
      const raw = realDrafts[p.id];
      if (raw === undefined || raw.trim() === '') continue;
      const parsed = parseFloat(raw.replace(',', '.'));
      if (!Number.isFinite(parsed) || parsed < 0) continue;
      const soft = Number(p.stock ?? 0);
      const diff = Math.round((parsed - soft) * 1000) / 1000;
      if (Math.abs(diff) > 0.0001) {
        list.push({ product: p, softwareStock: soft, realStock: parsed, diff });
      }
    }
    return list;
  }, [products, realDrafts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter && p.category?.id !== catFilter) return false;
      if (onlyDiff) {
        const raw = realDrafts[p.id];
        if (raw === undefined || raw.trim() === '') return false;
        const parsed = parseFloat(raw.replace(',', '.'));
        if (!Number.isFinite(parsed) || Math.abs(parsed - Number(p.stock ?? 0)) <= 0.0001) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        (p.category?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, search, catFilter, onlyDiff, realDrafts]);

  const handleApplyAdjustments = async () => {
    if (pendingChanges.length === 0) {
      toast.info('No hay diferencias de stock para aplicar');
      return;
    }
    const ok = await confirmDialog({
      title: 'Aplicar control de stock',
      message: `¿Confirmás actualizar el stock real de ${pendingChanges.length} producto${pendingChanges.length !== 1 ? 's' : ''} en Inventario?`,
      confirmLabel: 'Aplicar ajustes',
    });
    if (!ok) return;

    setApplying(true);
    try {
      let updated = 0;
      for (const ch of pendingChanges) {
        await api.patch(`/products/${ch.product.id}`, { stock: ch.realStock });
        updated += 1;
      }
      setProducts((prev) =>
        prev.map((p) => {
          const hit = pendingChanges.find((c) => c.product.id === p.id);
          return hit ? { ...p, stock: hit.realStock } : p;
        }),
      );
      setRealDrafts({});
      onStockUpdated?.();
      toast.success(`Control de stock aplicado: ${updated} producto${updated !== 1 ? 's' : ''} actualizado${updated !== 1 ? 's' : ''}`);
    } catch {
      toast.error('No se pudieron guardar algunos ajustes de stock');
    } finally {
      setApplying(false);
    }
  };

  const handlePrintSheet = () => {
    const win = window.open('', '_blank', 'width=920,height=760');
    if (!win) {
      toast.error('Habilitá las ventanas emergentes para imprimir o guardar en PDF');
      return;
    }
    const printedAt = new Date().toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const rowsHtml = filteredProducts
      .map((p) => {
        const u = getStockUnit(p);
        const raw = realDrafts[p.id];
        const parsed = raw !== undefined && raw.trim() !== '' ? parseFloat(raw.replace(',', '.')) : null;
        const soft = Number(p.stock ?? 0);
        const diff = parsed !== null && Number.isFinite(parsed) ? Math.round((parsed - soft) * 1000) / 1000 : null;
        return `<tr>
          <td><strong>${esc(p.name)}</strong>${p.sku ? ` <small style="color:#64748b">(${esc(p.sku)})</small>` : ''}</td>
          <td style="color:#475569">${esc(p.category?.name || '—')}</td>
          <td style="text-align:right;white-space:nowrap">${esc(formatStockWithUnit(soft, u))}</td>
          <td style="text-align:right;white-space:nowrap">${parsed !== null && Number.isFinite(parsed) ? `<strong>${esc(formatStockWithUnit(parsed, u))}</strong>` : '<span style="color:#94a3b8">___________</span>'}</td>
          <td style="text-align:right;white-space:nowrap">${diff === null ? '—' : diff === 0 ? 'OK' : (diff > 0 ? `+${diff}` : String(diff))}</td>
        </tr>`;
      })
      .join('');

    win.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"/><title>Control de Stock</title><style>
      *{box-sizing:border-box;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;}
      body{font-family:system-ui,-apple-system,sans-serif;font-size:11px;color:#0f172a;padding:18px;margin:0;}
      .head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #4f46e5;padding-bottom:8px;margin-bottom:12px;}
      h1{font-size:17px;margin:0;} .sub{font-size:11px;color:#475569;margin-top:2px;}
      table{width:100%;border-collapse:collapse;}
      th,td{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left;}
      th{background:#f8fafc;font-size:10px;text-transform:uppercase;color:#334155;}
      tr:nth-child(even) td{background:#fcfcfd;}
      .no-print{display:flex;justify-content:flex-end;margin-bottom:10px;}
      .btn{padding:7px 14px;border:none;border-radius:8px;background:#4f46e5;color:#fff;font-weight:700;font-size:12px;cursor:pointer;}
      @media print{@page{size:A4 portrait;margin:0;}body{padding:12mm;}.no-print{display:none!important;}}
    </style></head><body>
      <div class="no-print"><button class="btn" onclick="window.print()">Imprimir / Guardar PDF</button></div>
      <div class="head">
        <div><h1>${esc(tenant?.name || 'Inventario')}</h1><div class="sub">Planilla de Control de Stock (${filteredProducts.length} productos)</div></div>
        <div style="text-align:right;font-size:10.5px;color:#475569;">Impreso: <strong>${esc(printedAt)}</strong></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Producto</th>
            <th>Categoría</th>
            <th style="text-align:right">Stock software</th>
            <th style="text-align:right">Stock real</th>
            <th style="text-align:right">Diferencia</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <script>window.onload=function(){setTimeout(function(){window.print();},200);};</script>
    </body></html>`);
    win.document.close();
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs text-ivory/50">
        <Loader2 className="w-5 h-5 animate-spin text-gold" /> Cargando productos para control de stock...
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Barra superior: Buscador + Categoría + Solo diferencias + Acciones */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <MarqueeInput
            wrapperClassName="flex-1 min-w-[200px]"
            leftIcon={<Search className="w-3.5 h-3.5 text-ivory/40" />}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar producto, SKU o categoría..."
            className="py-2 bg-navy-light border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
          />
          {categories.length > 0 && (
            <div className="w-full sm:w-52">
              <CustomSelect
                value={catFilter}
                onChange={setCatFilter}
                options={[
                  { value: '', label: 'Todas las categorías' },
                  ...categories.map(([id, name]) => ({ value: id, label: name })),
                ]}
                buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
              />
            </div>
          )}
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-navy-light border border-ivory/15 text-xs font-medium text-ivory/75 cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={onlyDiff}
              onChange={(e) => setOnlyDiff(e.target.checked)}
              className="accent-gold rounded"
            />
            Solo con diferencia
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ivory/55">
            Cargá el <strong>Stock real</strong> contado en depósito para detectar diferencias y ajustar el inventario en un toque.
          </p>
          <div className="flex items-center gap-2">
            {Object.keys(realDrafts).length > 0 && (
              <button
                type="button"
                onClick={() => setRealDrafts({})}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Limpiar
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintSheet}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory transition-colors"
            >
              <Printer className="w-3.5 h-3.5 text-gold" /> Imprimir / PDF
            </button>
            <button
              type="button"
              disabled={applying || pendingChanges.length === 0}
              onClick={handleApplyAdjustments}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors disabled:opacity-45"
            >
              {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              Aplicar ajustes ({pendingChanges.length})
            </button>
          </div>
        </div>
      </div>

      {/* Planilla centrada en desktop + tarjetas en mobile */}
      <div className="w-full md:w-fit md:max-w-full md:mx-auto rounded-2xl bg-navy-light border border-ivory/15 overflow-hidden">
        {filteredProducts.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2">
            <ClipboardCheck className="w-8 h-8 text-gold/40 mx-auto" />
            <p className="text-sm font-bold text-ivory">Sin productos para mostrar</p>
            <p className="text-xs text-ivory/50">Probá limpiando los filtros o cargá productos en la pestaña Productos.</p>
          </div>
        ) : (
          <>
            {/* Vista Mobile (< md) */}
            <div className="md:hidden divide-y divide-ivory/10">
              {filteredProducts.map((p) => {
                const u = getStockUnit(p);
                const isFractional = u !== 'u' && u !== 'pz';
                const soft = Number(p.stock ?? 0);
                const raw = realDrafts[p.id] ?? '';
                const parsed = raw.trim() !== '' ? parseFloat(raw.replace(',', '.')) : null;
                const diff = parsed !== null && Number.isFinite(parsed) ? Math.round((parsed - soft) * 1000) / 1000 : null;
                return (
                  <div key={p.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {p.imageUrl ? (
                          <img src={p.imageUrl} alt={p.name} className="w-9 h-9 rounded-lg object-cover border border-ivory/15 shrink-0" />
                        ) : (
                          <div className="w-9 h-9 rounded-lg bg-white/5 border border-ivory/15 flex items-center justify-center shrink-0">
                            <Package className="w-4 h-4 text-ivory/35" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ivory truncate">{p.name}</p>
                          <p className="text-[11px] text-ivory/50 truncate">{p.category?.name || 'Sin categoría'}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="block text-[9px] uppercase font-bold text-ivory/45">Stock software</span>
                        <span className="text-xs font-bold text-ivory tabular-nums">{formatStockWithUnit(soft, u)}</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5 flex-1">
                        <span className="text-[11px] font-semibold text-ivory/65 shrink-0">Stock real:</span>
                        <input
                          type="number"
                          min={0}
                          step={isFractional ? 'any' : '1'}
                          inputMode={isFractional ? 'decimal' : 'numeric'}
                          value={raw}
                          onChange={(e) => setRealDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          placeholder={String(soft)}
                          className="w-24 px-2.5 py-1.5 rounded-lg bg-navy border border-ivory/15 focus:border-gold text-right text-xs font-bold text-ivory tabular-nums outline-none"
                        />
                        <span className="text-[11px] text-ivory/50">{u === 'u' ? 'u.' : u}</span>
                      </div>
                      {diff !== null && (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums shrink-0 ${
                            diff === 0
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : diff > 0
                                ? 'bg-sky-500/15 text-sky-300'
                                : 'bg-red-500/15 text-red-300'
                          }`}
                        >
                          {diff === 0 ? 'OK' : diff > 0 ? `+${diff}` : String(diff)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Vista Desktop (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-auto text-xs border-collapse">
                <thead>
                  <tr className="border-b border-ivory/15 bg-navy/60 text-ivory/60 uppercase text-[10px] tracking-wider">
                    <th className="text-left px-4 py-2.5 font-bold min-w-[200px]">Producto</th>
                    <th className="text-left px-4 py-2.5 font-bold whitespace-nowrap">Categoría</th>
                    <th className="text-right px-4 py-2.5 font-bold whitespace-nowrap">Stock software</th>
                    <th className="text-right px-4 py-2.5 font-bold whitespace-nowrap">Stock real</th>
                    <th className="text-right px-4 py-2.5 font-bold whitespace-nowrap min-w-[100px]">Diferencia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory/10">
                  {filteredProducts.map((p) => {
                    const u = getStockUnit(p);
                    const isFractional = u !== 'u' && u !== 'pz';
                    const soft = Number(p.stock ?? 0);
                    const raw = realDrafts[p.id] ?? '';
                    const parsed = raw.trim() !== '' ? parseFloat(raw.replace(',', '.')) : null;
                    const diff = parsed !== null && Number.isFinite(parsed) ? Math.round((parsed - soft) * 1000) / 1000 : null;
                    return (
                      <tr key={p.id} className="hover:bg-white/[0.025]">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            {p.imageUrl ? (
                              <img src={p.imageUrl} alt={p.name} className="w-8 h-8 rounded-lg object-cover border border-ivory/15 shrink-0" />
                            ) : (
                              <div className="w-8 h-8 rounded-lg bg-white/5 border border-ivory/15 flex items-center justify-center shrink-0">
                                <Package className="w-3.5 h-3.5 text-ivory/35" />
                              </div>
                            )}
                            <div>
                              <p className="font-semibold text-ivory">{p.name}</p>
                              {p.sku && <p className="text-[10px] font-mono text-ivory/40">{p.sku}</p>}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-ivory/65 whitespace-nowrap">
                          {p.category?.name || <span className="text-ivory/35">—</span>}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-ivory/80 tabular-nums whitespace-nowrap">
                          {formatStockWithUnit(soft, u)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <input
                              type="number"
                              min={0}
                              step={isFractional ? 'any' : '1'}
                              inputMode={isFractional ? 'decimal' : 'numeric'}
                              value={raw}
                              onChange={(e) => setRealDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                              placeholder={String(soft)}
                              className="w-24 px-2.5 py-1.5 rounded-lg bg-navy border border-ivory/15 focus:border-gold text-right text-xs font-bold text-ivory tabular-nums outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <span className="text-[11px] text-ivory/50 w-6 text-left">{u === 'u' ? 'u.' : u}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {diff === null ? (
                            <span className="text-ivory/35">—</span>
                          ) : (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                diff === 0
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : diff > 0
                                    ? 'bg-sky-500/15 text-sky-300'
                                    : 'bg-red-500/15 text-red-300'
                              }`}
                            >
                              {diff === 0 ? 'OK' : diff > 0 ? `+${diff}` : String(diff)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
