'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet, FileText, Plus, Trash2, X, Loader2, Layers, Eye, Save, Check,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import type { PriceListItem } from '@/components/inventory/PriceListsModal';

interface CategoryOption { id: string; name: string; }

interface ExportProduct {
  id: string;
  name: string;
  sku: string | null;
  price: string;
  costPrice?: string | null;
  stock: number;
  unit?: string;
  isService?: boolean;
  isInternalSupply?: boolean;
  category: { id: string; name: string } | null;
}

interface MarginColumn {
  id: string;
  savedId?: string;
  name: string;
  pct: string;
}

interface Props {
  tenantName: string;
  categories: CategoryOption[];
  priceLists: PriceListItem[];
  onPriceListsChanged?: (next: PriceListItem[]) => void;
  onClose: () => void;
}

const STORAGE_KEY = 'sm_export_price_lists_v1';

const DEFAULT_COLUMNS: MarginColumn[] = [
  { id: 'c1', name: 'Mayorista', pct: '25' },
  { id: 'c2', name: 'Gremio',    pct: '40' },
  { id: 'c3', name: 'Público',   pct: '65' },
];

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
  }).format(n);

function applyRounding(val: number, step: number): number {
  const safe = Math.max(0, val);
  if (step > 0) return Math.round(safe / step) * step;
  return Math.round(safe * 100) / 100;
}

function escHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function ExportPriceListsModal({
  tenantName,
  categories,
  priceLists,
  onPriceListsChanged,
  onClose,
}: Props) {
  const [products, setProducts] = useState<ExportProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [savedLists, setSavedLists] = useState<PriceListItem[]>(priceLists);
  const [savingToDb, setSavingToDb] = useState(false);

  const [baseMode, setBaseMode] = useState<'COST' | 'PRICE'>(
    priceLists.length > 0
      ? (priceLists[0].baseSource === 'COST' ? 'COST' : 'PRICE')
      : 'COST',
  );
  const [noCostBehavior, setNoCostBehavior] = useState<'BLANK' | 'FALLBACK_PRICE' | 'EXCLUDE'>('FALLBACK_PRICE');
  const [roundStep, setRoundStep] = useState<number>(100);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [clientMode, setClientMode] = useState(true);
  const [columns, setColumns] = useState<MarginColumn[]>(() =>
    priceLists.length > 0
      ? priceLists.map((pl) => ({
          id: pl.id,
          savedId: pl.id,
          name: pl.name,
          pct: String(Number(pl.adjustmentPct || 0)),
        }))
      : DEFAULT_COLUMNS,
  );
  const [exporting, setExporting] = useState(false);

  useEffect(() => { setSavedLists(priceLists); }, [priceLists]);

  // Restaurar preferencias de redondeo/modo (pero priorizar listas guardadas en DB si existen)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (typeof parsed.roundStep === 'number') setRoundStep(parsed.roundStep);
      if (typeof parsed.clientMode === 'boolean') setClientMode(parsed.clientMode);
      if (priceLists.length === 0) {
        if (parsed.baseMode === 'COST' || parsed.baseMode === 'PRICE') setBaseMode(parsed.baseMode);
        if (Array.isArray(parsed.columns) && parsed.columns.length > 0) {
          setColumns(parsed.columns);
        }
      }
    } catch { /* ignore */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Guardar preferencias automáticamente
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ baseMode, roundStep, clientMode, columns }));
    } catch { /* ignore */ }
  }, [baseMode, roundStep, clientMode, columns]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const { data } = await api.get<ExportProduct[]>('/products', { params: { onlyOwn: 'true' } });
        if (active && Array.isArray(data)) {
          setProducts(data.filter((p) => !p.isInternalSupply));
        }
      } catch {
        toast.error('No se pudieron cargar los productos para exportar');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const addColumn = () => {
    setColumns((prev) => [
      ...prev,
      { id: `c_${Date.now()}`, name: `Lista ${prev.length + 1}`, pct: baseMode === 'COST' ? '30' : '0' },
    ]);
  };

  const updateColumn = (id: string, field: 'name' | 'pct', val: string) => {
    setColumns((prev) => prev.map((c) => (c.id === id ? { ...c, [field]: val } : c)));
  };

  const removeColumn = (id: string) => {
    if (columns.length <= 1) return;
    setColumns((prev) => prev.filter((c) => c.id !== id));
  };

  const toggleSavedListInExport = (pl: PriceListItem) => {
    const exists = columns.some((c) => c.savedId === pl.id || c.id === pl.id);
    if (exists) {
      if (columns.length <= 1) {
        toast.info('Dejá al menos 1 lista para exportar');
        return;
      }
      setColumns((prev) => prev.filter((c) => c.savedId !== pl.id && c.id !== pl.id));
    } else {
      setBaseMode('PRICE');
      setColumns((prev) => [
        ...prev,
        { id: pl.id, savedId: pl.id, name: pl.name, pct: String(Number(pl.adjustmentPct || 0)) },
      ]);
    }
  };

  const handleSaveListsToDb = async () => {
    const validCols = columns.filter((c) => c.name.trim().length > 0);
    if (validCols.length === 0) {
      toast.error('Poné nombre a al menos una lista para guardar');
      return;
    }
    setSavingToDb(true);
    try {
      for (const col of validCols) {
        const cleanName = col.name.trim();
        const pctVal = parseFloat(col.pct) || 0;
        const existing = savedLists.find(
          (sl) => sl.id === col.savedId || sl.name.toLowerCase() === cleanName.toLowerCase(),
        );
        if (existing) {
          await api.patch(`/price-lists/${existing.id}`, { name: cleanName, adjustmentPct: pctVal });
        } else {
          await api.post('/price-lists', {
            name: cleanName,
            type: 'PERCENTAGE',
            adjustmentPct: pctVal,
            publicVisibility: 'INTERNAL',
          });
        }
      }
      const { data } = await api.get<PriceListItem[]>('/price-lists');
      const fresh = Array.isArray(data) ? data : [];
      setSavedLists(fresh);
      onPriceListsChanged?.(fresh);
      setColumns((prev) =>
        prev.map((col) => {
          const match = fresh.find((sl) => sl.name.toLowerCase() === col.name.trim().toLowerCase());
          return match ? { ...col, id: match.id, savedId: match.id } : col;
        }),
      );
      toast.success('Listas guardadas en el comercio (se actualizan dinámicamente con Inventario)');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudieron guardar las listas');
    } finally {
      setSavingToDb(false);
    }
  };

  const { rows, missingCostCount } = useMemo(() => {
    let missing = 0;
    const filtered = products.filter((p) => {
      if (categoryFilter && p.category?.id !== categoryFilter) return false;
      if (onlyInStock && !p.isService && Number(p.stock) <= 0) return false;
      const cost = p.costPrice != null && p.costPrice !== '' ? Number(p.costPrice) : 0;
      if (baseMode === 'COST' && cost <= 0) {
        missing += 1;
        if (noCostBehavior === 'EXCLUDE') return false;
      }
      return true;
    });

    const computed = filtered.map((p) => {
      const unit = p.unit || 'u';
      const cost = p.costPrice != null && p.costPrice !== '' ? Number(p.costPrice) : 0;
      const currentPrice = Number(p.price) || 0;
      const baseValue = baseMode === 'COST'
        ? (cost > 0 ? cost : (noCostBehavior === 'FALLBACK_PRICE' ? currentPrice : null))
        : currentPrice;

      const pricesByCol: Record<string, number | null> = {};
      for (const col of columns) {
        const pct = parseFloat(col.pct);
        if (baseValue === null || !Number.isFinite(pct)) {
          pricesByCol[col.id] = null;
        } else {
          pricesByCol[col.id] = applyRounding(baseValue * (1 + pct / 100), roundStep);
        }
      }

      return {
        product: p,
        unit,
        cost,
        currentPrice,
        pricesByCol,
      };
    });

    return { rows: computed, missingCostCount: missing };
  }, [products, categoryFilter, onlyInStock, baseMode, noCostBehavior, columns, roundStep]);

  const handleExportExcel = async () => {
    if (rows.length === 0) {
      toast.info('No hay productos para exportar con los filtros seleccionados.');
      return;
    }
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const data = rows.map((r) => {
        const obj: Record<string, string | number> = {
          Producto: r.product.name,
          SKU: r.product.sku ?? '',
          Categoría: r.product.category?.name ?? 'Sin categoría',
          Unidad: r.unit,
        };
        if (!clientMode) {
          obj['Stock'] = Number(r.product.stock ?? 0);
          obj['Costo ($)'] = r.cost > 0 ? r.cost : '';
          obj['Precio actual ($)'] = r.currentPrice;
        }
        for (const col of columns) {
          const pctNum = parseFloat(col.pct) || 0;
          const label = clientMode
            ? `${col.name.trim() || 'Lista'} ($)`
            : `${col.name.trim() || 'Lista'} (${pctNum >= 0 ? `+${pctNum}%` : `${pctNum}%`})`;
          const val = r.pricesByCol[col.id];
          obj[label] = val !== null ? val : '';
        }
        return obj;
      });

      const ws = XLSX.utils.json_to_sheet(data);
      const baseCols = clientMode
        ? [{ wch: 32 }, { wch: 14 }, { wch: 18 }, { wch: 9 }]
        : [{ wch: 32 }, { wch: 14 }, { wch: 18 }, { wch: 9 }, { wch: 10 }, { wch: 14 }, { wch: 16 }];
      ws['!cols'] = [...baseCols, ...columns.map(() => ({ wch: 18 }))];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Listas de Precios');
      const today = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `listas-de-precios-${today}.xlsx`);
      toast.success(`Excel descargado (${rows.length} productos · ${columns.length} listas)`);
    } catch {
      toast.error('No se pudo generar el archivo Excel.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportPdf = () => {
    if (rows.length === 0) {
      toast.info('No hay productos para exportar con los filtros seleccionados.');
      return;
    }
    const w = window.open('', '_blank', 'width=960,height=1100');
    if (!w) {
      toast.error('Habilitá las ventanas emergentes para generar el PDF.');
      return;
    }

    const todayLabel = new Intl.DateTimeFormat('es-AR', {
      day: '2-digit', month: '2-digit', year: 'numeric',
    }).format(new Date());

    const headersHtml = [
      '<th>Producto</th>',
      '<th>Categoría</th>',
      '<th style="text-align:center">Unid.</th>',
      ...(!clientMode ? ['<th style="text-align:right">Costo</th>'] : []),
      ...columns.map((c) => {
        const pctNum = parseFloat(c.pct) || 0;
        const sub = !clientMode ? `<div style="font-size:9px;font-weight:500;color:#666">${pctNum >= 0 ? `+${pctNum}%` : `${pctNum}%`}</div>` : '';
        return `<th style="text-align:right">${escHtml(c.name.trim() || 'Lista')}${sub}</th>`;
      }),
    ].join('');

    const rowsHtml = rows.map((r) => {
      const unitSuffix = r.unit !== 'u' ? `<span style="color:#666;font-size:9px"> /${escHtml(r.unit)}</span>` : '';
      const cells = [
        `<td><strong>${escHtml(r.product.name)}</strong>${r.product.sku ? `<div style="font-size:9px;color:#777;font-family:monospace">${escHtml(r.product.sku)}</div>` : ''}</td>`,
        `<td style="color:#555">${escHtml(r.product.category?.name ?? '—')}</td>`,
        `<td style="text-align:center;color:#555">${escHtml(r.unit)}</td>`,
        ...(!clientMode ? [`<td style="text-align:right;font-family:monospace;color:#555">${r.cost > 0 ? fmtARS(r.cost) : '—'}</td>`] : []),
        ...columns.map((c) => {
          const v = r.pricesByCol[c.id];
          return `<td style="text-align:right;font-family:monospace;font-weight:700">${v !== null ? `${fmtARS(v)}${unitSuffix}` : '—'}</td>`;
        }),
      ];
      return `<tr>${cells.join('')}</tr>`;
    }).join('');

    w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Lista de Precios - ${escHtml(tenantName)}</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#111;background:#fff;padding:24px;max-width:297mm;margin:0 auto}
.hdr{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px}
.brand{font-size:18px;font-weight:900;letter-spacing:.3px}
.sub{font-size:11px;color:#555;margin-top:2px}
.meta{text-align:right;font-size:10px;color:#444;line-height:1.5}
table{width:100%;border-collapse:collapse}
th{padding:7px 8px;font-size:10px;text-transform:uppercase;letter-spacing:.3px;background:#f4f4f6;border-bottom:2px solid #222;text-align:left}
td{padding:6px 8px;border-bottom:1px solid #e5e7eb;vertical-align:middle}
tr:nth-child(even) td{background:#fafafa}
.footer{margin-top:16px;padding-top:8px;border-top:1px solid #ddd;display:flex;justify-content:space-between;font-size:9px;color:#777}
@media print{@page{size:auto;margin:10mm}body{padding:0}}
</style></head><body>
<div class="hdr">
  <div>
    <div class="brand">${escHtml(tenantName.toUpperCase())}</div>
    <div class="sub">Lista de Precios${categoryFilter ? ` · ${escHtml(categories.find((c) => c.id === categoryFilter)?.name ?? '')}` : ''}</div>
  </div>
  <div class="meta">
    <div><strong>Vigencia:</strong> ${todayLabel}</div>
    <div>${rows.length} productos · ${columns.length} ${columns.length === 1 ? 'lista' : 'listas'}</div>
  </div>
</div>
<table>
  <thead><tr>${headersHtml}</tr></thead>
  <tbody>${rowsHtml}</tbody>
</table>
<div class="footer">
  <span>Precios expresados en Pesos Argentinos (ARS). Sujetos a modificación sin previo aviso.</span>
  <span>Generado con Prisma POS</span>
</div>
<script>window.onload=function(){window.print();};<\/script>
</body></html>`);
    w.document.close();
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-navy border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-ivory flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-gold" />
              Exportar listas de precios
            </h3>
            <p className="text-xs text-ivory/45 mt-0.5">
              Configurá tus márgenes lado a lado y descargá en Excel o PDF listo para clientes.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-ivory/40 hover:text-ivory hover:bg-white/5 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {loading ? (
            <div className="flex items-center justify-center py-14">
              <Loader2 className="w-6 h-6 text-gold animate-spin" />
            </div>
          ) : (
            <>
              {/* Base de cálculo + Redondeo + Categoría */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-ivory/55 mb-1">Calcular sobre</label>
                  <div className="grid grid-cols-2 rounded-xl bg-white/[0.04] border border-ivory/10 p-0.5">
                    <button
                      type="button"
                      onClick={() => setBaseMode('COST')}
                      className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        baseMode === 'COST' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                      }`}
                    >
                      Costo + %
                    </button>
                    <button
                      type="button"
                      onClick={() => setBaseMode('PRICE')}
                      className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        baseMode === 'PRICE' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                      }`}
                    >
                      Precio ± %
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-ivory/55 mb-1">Redondeo</label>
                  <CustomSelect
                    value={String(roundStep)}
                    onChange={(val) => setRoundStep(Number(val))}
                    options={[
                      { value: '0', label: 'Sin redondeo (exacto)' },
                      { value: '10', label: 'Redondear a $10' },
                      { value: '50', label: 'Redondear a $50' },
                      { value: '100', label: 'Redondear a $100' },
                      { value: '500', label: 'Redondear a $500' },
                    ]}
                    buttonClassName="!py-2 !text-xs !rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-ivory/55 mb-1">Categoría</label>
                  <CustomSelect
                    value={categoryFilter}
                    onChange={setCategoryFilter}
                    searchable={categories.length > 5}
                    options={[
                      { value: '', label: 'Todas las categorías' },
                      ...categories.map((c) => ({ value: c.id, label: c.name })),
                    ]}
                    buttonClassName="!py-2 !text-xs !rounded-xl"
                  />
                </div>
              </div>

              {/* Aviso si faltan costos en modo COST */}
              {baseMode === 'COST' && missingCostCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs">
                  <span className="text-amber-300">
                    {missingCostCount} producto{missingCostCount !== 1 ? 's' : ''} no tiene{missingCostCount !== 1 ? 'n' : ''} costo cargado:
                  </span>
                  <CustomSelect
                    value={noCostBehavior}
                    onChange={(v) => setNoCostBehavior(v as 'BLANK' | 'FALLBACK_PRICE' | 'EXCLUDE')}
                    options={[
                      { value: 'FALLBACK_PRICE', label: 'Usar precio actual como base' },
                      { value: 'BLANK', label: 'Dejar celdas en blanco' },
                      { value: 'EXCLUDE', label: 'Excluirlos de la lista' },
                    ]}
                    className="min-w-[215px]"
                    buttonClassName="!py-1 !px-2.5 !text-xs !rounded-lg !border-amber-500/35"
                  />
                </div>
              )}

              {/* Listas guardadas del comercio (dinámicas, reutilizables en POS y Rutas) */}
              {savedLists.length > 0 && (
                <div className="rounded-xl border border-gold/25 bg-gold/[0.04] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-gold flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      Listas guardadas del comercio
                    </span>
                    <span className="text-[10px] text-ivory/45">Tocá para incluir o quitar de la exportación</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {savedLists.map((pl) => {
                      const active = columns.some((c) => c.savedId === pl.id || c.id === pl.id);
                      const pctNum = Number(pl.adjustmentPct || 0);
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => toggleSavedListInExport(pl)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                            active
                              ? 'bg-gold text-navy border-gold'
                              : 'bg-navy-light text-ivory/70 border-ivory/15 hover:border-gold/40'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          <span>{pl.name}</span>
                          <span className={`text-[10px] tabular-nums ${active ? 'text-navy/80' : 'text-ivory/45'}`}>
                            {pctNum >= 0 ? `+${pctNum}%` : `${pctNum}%`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Columnas / Márgenes configurables */}
              <div className="rounded-xl border border-ivory/10 bg-white/[0.02] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ivory">
                    Listas a exportar (lado a lado)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveListsToDb}
                      disabled={savingToDb}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 transition-colors disabled:opacity-50"
                      title="Guardar estas listas con su nombre en el comercio para usarlas también en POS y Rutas"
                    >
                      {savingToDb ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                      Guardar en el comercio
                    </button>
                    <button
                      type="button"
                      onClick={addColumn}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/40 text-[11px] font-semibold text-gold transition-colors"
                    >
                      <Plus className="w-3 h-3" /> Nueva lista
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {columns.map((col) => (
                    <div key={col.id} className="flex items-center gap-1.5 bg-navy-light border border-ivory/15 rounded-xl px-2.5 py-1.5">
                      <input
                        value={col.name}
                        onChange={(e) => updateColumn(col.id, 'name', e.target.value)}
                        placeholder="Nombre lista"
                        className="flex-1 min-w-0 bg-transparent text-xs font-medium text-ivory placeholder-ivory/30 outline-none"
                      />
                      <div className="relative w-20 shrink-0">
                        <input
                          type="number"
                          step="0.5"
                          value={col.pct}
                          onChange={(e) => updateColumn(col.id, 'pct', e.target.value)}
                          className="w-full bg-white/5 border border-ivory/15 rounded-lg pl-2 pr-5 py-1 text-xs text-right tabular-nums text-gold font-semibold outline-none"
                        />
                        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-ivory/45">%</span>
                      </div>
                      {columns.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeColumn(col.id)}
                          className="p-1 text-ivory/35 hover:text-red-400 transition-colors"
                          title="Quitar columna"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-ivory/70">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={clientMode}
                      onChange={(e) => setClientMode(e.target.checked)}
                      className="accent-gold rounded"
                    />
                    Modo cliente (oculta costos y stock interno)
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={onlyInStock}
                      onChange={(e) => setOnlyInStock(e.target.checked)}
                      className="accent-gold rounded"
                    />
                    Solo productos con stock
                  </label>
                </div>
              </div>

              {/* Vista previa en vivo */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-ivory/50">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Eye className="w-3.5 h-3.5 text-gold" />
                    Vista previa ({Math.min(5, rows.length)} de {rows.length} productos)
                  </span>
                </div>
                <div className="rounded-xl border border-ivory/10 overflow-x-auto bg-navy-light">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-ivory/10 bg-white/[0.02]">
                        <th className="text-left px-3 py-2 font-semibold text-ivory/50">Producto</th>
                        {!clientMode && <th className="text-right px-3 py-2 font-semibold text-ivory/50">Costo</th>}
                        {columns.map((c) => (
                          <th key={c.id} className="text-right px-3 py-2 font-semibold text-gold whitespace-nowrap">
                            {c.name.trim() || 'Lista'} ({Number(c.pct) >= 0 ? `+${c.pct || 0}%` : `${c.pct}%`})
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ivory/10">
                      {rows.slice(0, 5).map((r) => (
                        <tr key={r.product.id}>
                          <td className="px-3 py-2 text-ivory max-w-[200px] truncate">
                            {r.product.name}
                            {r.unit !== 'u' && <span className="text-[10px] text-ivory/45 ml-1">({r.unit})</span>}
                          </td>
                          {!clientMode && (
                            <td className="px-3 py-2 text-right tabular-nums text-ivory/55 whitespace-nowrap">
                              {r.cost > 0 ? fmtARS(r.cost) : '—'}
                            </td>
                          )}
                          {columns.map((c) => {
                            const val = r.pricesByCol[c.id];
                            return (
                              <td key={c.id} className="px-3 py-2 text-right tabular-nums font-semibold text-ivory whitespace-nowrap">
                                {val !== null ? fmtARS(val) : '—'}
                                {val !== null && r.unit !== 'u' && (
                                  <span className="text-[10px] text-ivory/45">/{r.unit}</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      {rows.length === 0 && (
                        <tr>
                          <td colSpan={columns.length + (clientMode ? 1 : 2)} className="px-3 py-6 text-center text-ivory/35">
                            Sin productos para estos filtros
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-2 bg-white/[0.01]">
          <span className="text-xs text-ivory/45 tabular-nums">
            {rows.length} productos listos para exportar
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={loading || rows.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-ivory border border-ivory/15 transition-colors disabled:opacity-40"
            >
              <FileText className="w-3.5 h-3.5 text-rose-400" />
              Exportar PDF
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={loading || exporting || rows.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-gold hover:bg-gold-light text-navy transition-colors disabled:opacity-40"
            >
              {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
              Descargar Excel (.xlsx)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
