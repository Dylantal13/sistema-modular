'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ClipboardCheck, Search, Printer, Check, Loader2, Package, RotateCcw, AlertTriangle, X,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeInput } from '@/components/ui/MarqueeText';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { formatStockWithUnit } from '@/lib/weight-display';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface StockProduct {
  id: string;
  name: string;
  sku?: string | null;
  imageUrl?: string | null;
  stock: number;
  unit?: string | null;
  sellByWeight?: boolean;
  sellByPieceVariableWeight?: boolean;
  estimatedPieceWeight?: string | number | null;
  isService?: boolean;
  category?: { id: string; name: string } | null;
}

interface Props {
  onClose: () => void;
  onStockUpdated?: () => void;
}

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function StockControlView({ onClose, onStockUpdated }: Props) {
  const { tenant } = useAuth();
  const scaleEnabled = Boolean(tenant?.weighingScaleEnabled);
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [realDrafts, setRealDrafts] = useState<Record<string, string>>({});
  const [unitOverrides, setUnitOverrides] = useState<Record<string, 'pz' | 'kg'>>({});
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

  const getBaseStockUnit = (p: StockProduct): string => {
    if (p.sellByPieceVariableWeight) return 'pz';
    if (p.unit === 'pz') return 'pz';
    if (scaleEnabled && p.unit && p.unit !== 'u') return p.unit;
    return 'u';
  };

  const getInputUnit = (p: StockProduct): string => {
    if (p.sellByPieceVariableWeight) return unitOverrides[p.id] ?? 'pz';
    return getBaseStockUnit(p);
  };

  /** Convierte el valor cargado al stock base del producto (si es pieza pesable en kg, convierte usando peso estimado o deja decimal). */
  const resolveRealStockInBaseUnit = (p: StockProduct, rawVal: string): { baseStock: number; enteredVal: number; inputUnit: string } | null => {
    if (!rawVal || rawVal.trim() === '') return null;
    const parsed = parseFloat(rawVal.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    const inputUnit = getInputUnit(p);
    if (p.sellByPieceVariableWeight && inputUnit === 'kg') {
      const pieceKg = Number(p.estimatedPieceWeight || 1);
      const inPieces = pieceKg > 0 ? Math.round((parsed / pieceKg) * 1000) / 1000 : parsed;
      return { baseStock: inPieces, enteredVal: parsed, inputUnit: 'kg' };
    }
    return { baseStock: Math.round(parsed * 1000) / 1000, enteredVal: parsed, inputUnit };
  };

  const pendingChanges = useMemo(() => {
    const list: Array<{
      product: StockProduct;
      softwareStock: number;
      realStock: number;
      diff: number;
      inputUnit: string;
      enteredVal: number;
    }> = [];
    for (const p of products) {
      const resolved = resolveRealStockInBaseUnit(p, realDrafts[p.id] ?? '');
      if (!resolved) continue;
      const soft = Number(p.stock ?? 0);
      const diff = Math.round((resolved.baseStock - soft) * 1000) / 1000;
      if (Math.abs(diff) > 0.0001) {
        list.push({
          product: p,
          softwareStock: soft,
          realStock: resolved.baseStock,
          diff,
          inputUnit: resolved.inputUnit,
          enteredVal: resolved.enteredVal,
        });
      }
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, realDrafts, unitOverrides]);

  const missingCount = useMemo(() => pendingChanges.filter((c) => c.diff < 0).length, [pendingChanges]);
  const surplusCount = useMemo(() => pendingChanges.filter((c) => c.diff > 0).length, [pendingChanges]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter && p.category?.id !== catFilter) return false;
      if (onlyDiff) {
        const hit = pendingChanges.some((c) => c.product.id === p.id);
        if (!hit) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        (p.category?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, search, catFilter, onlyDiff, pendingChanges]);

  const handleApplyAdjustments = async () => {
    if (pendingChanges.length === 0) {
      toast.info('No hay diferencias de stock para aplicar');
      return;
    }
    const ok = await confirmDialog({
      title: 'Aplicar control de stock',
      message: `Se detectaron ${pendingChanges.length} diferencia(s) (${missingCount} faltante(s), ${surplusCount} sobrante(s)). ¿Confirmás actualizar el stock real en Inventario?`,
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
        const baseU = getBaseStockUnit(p);
        const resolved = resolveRealStockInBaseUnit(p, realDrafts[p.id] ?? '');
        const soft = Number(p.stock ?? 0);
        const diff = resolved ? Math.round((resolved.baseStock - soft) * 1000) / 1000 : null;
        const rowStyle = diff !== null && diff !== 0 ? 'background:#fef2f2;' : '';
        return `<tr style="${rowStyle}">
          <td><strong>${esc(p.name)}</strong>${p.sku ? ` <small style="color:#64748b">(${esc(p.sku)})</small>` : ''}</td>
          <td style="color:#475569">${esc(p.category?.name || '—')}</td>
          <td style="text-align:right;white-space:nowrap">${esc(formatStockWithUnit(soft, baseU))}</td>
          <td style="text-align:right;white-space:nowrap">${resolved ? `<strong>${esc(formatStockWithUnit(resolved.enteredVal, resolved.inputUnit))}</strong>` : '<span style="color:#94a3b8">___________</span>'}</td>
          <td style="text-align:right;white-space:nowrap;font-weight:700;color:${diff === null ? '#94a3b8' : diff === 0 ? '#059669' : diff < 0 ? '#dc2626' : '#d97706'}">${diff === null ? '—' : diff === 0 ? 'OK' : (diff > 0 ? `+${diff} ${esc(baseU)}` : `${diff} ${esc(baseU)}`)}</td>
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
      .no-print{display:flex;justify-content:flex-end;margin-bottom:10px;}
      .btn{padding:7px 14px;border:none;border-radius:8px;background:#4f46e5;color:#fff;font-weight:700;font-size:12px;cursor:pointer;}
      @media print{@page{size:A4 portrait;margin:0;}body{padding:12mm;}.no-print{display:none!important;}}
    </style></head><body>
      <div class="no-print"><button class="btn" onclick="window.print()">Imprimir / Guardar PDF</button></div>
      <div class="head">
        <div><h1>${esc(tenant?.name || 'Inventario')}</h1><div class="sub">Control de Stock (${filteredProducts.length} productos · ${pendingChanges.length} diferencia/s)</div></div>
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-4xl h-[92dvh] max-h-[92dvh] flex flex-col bg-navy border border-ivory/15 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header del modal */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4 text-gold" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-ivory truncate">Control de Stock</h3>
              <p className="text-[11px] text-ivory/50 truncate">
                Compará el stock del software con tu conteo real respetando la unidad de cada producto.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/5 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filtros + Banner llamativo de diferencias */}
        <div className="px-4 sm:px-5 py-3 border-b border-ivory/10 space-y-2.5 bg-navy/40 shrink-0">
          {pendingChanges.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-200">
              <div className="flex items-center gap-2 text-xs font-bold">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span>
                  Atención: {pendingChanges.length} producto{pendingChanges.length !== 1 ? 's' : ''} con diferencia de stock
                  {missingCount > 0 ? ` · ${missingCount} faltante${missingCount !== 1 ? 's' : ''}` : ''}
                  {surplusCount > 0 ? ` · ${surplusCount} sobrante${surplusCount !== 1 ? 's' : ''}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOnlyDiff((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-[11px] font-bold text-red-200 transition-colors"
              >
                {onlyDiff ? 'Ver todos' : 'Ver solo diferencias'}
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <MarqueeInput
              wrapperClassName="flex-1 min-w-[180px]"
              leftIcon={<Search className="w-3.5 h-3.5 text-ivory/40" />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto, SKU o categoría..."
              className="py-2 bg-navy-light border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
            />
            {categories.length > 0 && (
              <div className="w-full sm:w-48">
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
          </div>
        </div>

        {/* Cuerpo scrolleable */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs text-ivory/50">
              <Loader2 className="w-5 h-5 animate-spin text-gold" /> Cargando productos...
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <ClipboardCheck className="w-8 h-8 text-gold/40 mx-auto" />
              <p className="text-sm font-bold text-ivory">Sin productos para mostrar</p>
              <p className="text-xs text-ivory/50">Probá limpiando los filtros de búsqueda.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredProducts.map((p) => {
                const baseU = getBaseStockUnit(p);
                const inputU = getInputUnit(p);
                const allowDecimals = p.sellByPieceVariableWeight || (baseU !== 'u' && baseU !== 'pz');
                const soft = Number(p.stock ?? 0);
                const raw = realDrafts[p.id] ?? '';
                const resolved = resolveRealStockInBaseUnit(p, raw);
                const diff = resolved ? Math.round((resolved.baseStock - soft) * 1000) / 1000 : null;
                const hasMissing = diff !== null && diff < -0.0001;
                const hasSurplus = diff !== null && diff > 0.0001;

                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      hasMissing
                        ? 'bg-red-500/10 border-red-500/40'
                        : hasSurplus
                          ? 'bg-amber-500/10 border-amber-500/40'
                          : 'bg-navy-light border-ivory/15'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      {/* Producto + Categoría + Stock software */}
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {p.imageUrl ? (
                          <img src={p.imageUrl} alt={p.name} className="w-9 h-9 rounded-lg object-cover border border-ivory/15 shrink-0" />
                        ) : (
                          <div className="w-9 h-9 rounded-lg bg-white/5 border border-ivory/15 flex items-center justify-center shrink-0">
                            <Package className="w-4 h-4 text-ivory/35" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-xs font-bold text-ivory truncate">{p.name}</p>
                            {p.category?.name && (
                              <span className="px-1.5 py-0.5 rounded bg-white/5 border border-ivory/15 text-[10px] font-semibold text-ivory/70">
                                {p.category.name}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-ivory/55 mt-0.5 tabular-nums">
                            Stock software: <strong className="text-ivory">{formatStockWithUnit(soft, baseU)}</strong>
                          </p>
                        </div>
                      </div>

                      {/* Input Stock real + selector pz/kg si es pieza pesable + Diferencia */}
                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                        {p.sellByPieceVariableWeight && (
                          <div className="inline-flex rounded-lg bg-navy border border-ivory/15 p-0.5">
                            <button
                              type="button"
                              onClick={() => setUnitOverrides((prev) => ({ ...prev, [p.id]: 'pz' }))}
                              className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${
                                inputU === 'pz' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                              }`}
                            >
                              pz
                            </button>
                            <button
                              type="button"
                              onClick={() => setUnitOverrides((prev) => ({ ...prev, [p.id]: 'kg' }))}
                              className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${
                                inputU === 'kg' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                              }`}
                            >
                              kg
                            </button>
                          </div>
                        )}

                        <div className="inline-flex items-center gap-1.5">
                          <span className="text-[11px] text-ivory/55 sm:hidden">Real:</span>
                          <DecimalInput
                            min={0}
                            allowDecimals={Boolean(allowDecimals)}
                            inputMode={allowDecimals ? 'decimal' : 'numeric'}
                            value={raw}
                            onChange={(e) => setRealDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                            placeholder={String(soft)}
                            className="w-24 px-2.5 py-1.5 rounded-lg bg-navy border border-ivory/15 focus:border-gold text-right text-xs font-bold text-ivory tabular-nums outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <span className="text-[11px] font-semibold text-ivory/60 w-6">
                            {inputU === 'u' ? 'u.' : inputU}
                          </span>
                        </div>

                        <div className="min-w-[82px] text-right">
                          {diff === null ? (
                            <span className="text-xs text-ivory/35">—</span>
                          ) : diff === 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-300">
                              <Check className="w-3 h-3" /> OK
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-extrabold tabular-nums ${
                                hasMissing
                                  ? 'bg-red-500/15 border-red-500/40 text-red-300'
                                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                              }`}
                            >
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              {diff > 0 ? `+${diff}` : String(diff)} {baseU === 'u' ? 'u.' : baseU}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-2 bg-navy/50 shrink-0">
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
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 transition-colors"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={applying || pendingChanges.length === 0}
              onClick={handleApplyAdjustments}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors disabled:opacity-45"
            >
              {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              Aplicar ajustes ({pendingChanges.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
