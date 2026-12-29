'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Layers, Plus, Search, Printer, MessageCircle, FileDown, Trash2,
  Loader2, Check, X, Globe,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeText } from '@/components/ui/MarqueeText';
import { exportSheetsToExcel } from '@/lib/excel-io';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

interface PriceListDTO {
  id: string;
  name: string;
  adjustmentPct: string | number;
  baseSource?: 'PRICE' | 'COST';
  publicVisibility?: string;
}

interface SheetProduct {
  id: string;
  name: string;
  sku?: string | null;
  price: string | number;
  costPrice?: string | number | null;
  unit?: string;
  sellByPieceVariableWeight?: boolean;
  category?: { id: string; name: string } | null;
  defaultSupplierId?: string | null;
  priceEntries?: Array<{ priceListId: string; price: string | number; marginPct?: string | number | null }>;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default function PriceListsSheetView() {
  const { tenant } = useAuth();
  const [lists, setLists] = useState<PriceListDTO[]>([]);
  const [products, setProducts] = useState<SheetProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeListId, setActiveListId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [savingProductId, setSavingProductId] = useState<string | null>(null);

  // Crear nueva lista inline limpio
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPct, setNewPct] = useState('20');
  const [newBaseSource, setNewBaseSource] = useState<'COST' | 'PRICE'>('COST');
  const [savingList, setSavingList] = useState(false);

  // Drafts de edición rápida por fila
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editMarginDraft, setEditMarginDraft] = useState('');
  const [editPriceDraft, setEditPriceDraft] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [plRes, prodRes] = await Promise.all([
        api.get<PriceListDTO[]>('/price-lists'),
        api.get<SheetProduct[]>('/products?lite=true&forSale=true&onlyOwn=true'),
      ]);
      const arr = Array.isArray(plRes.data) ? plRes.data : [];
      setLists(arr);
      setProducts(Array.isArray(prodRes.data) ? prodRes.data : []);
      setActiveListId((prev) => (prev && arr.some((l) => l.id === prev) ? prev : arr[0]?.id ?? ''));
    } catch {
      toast.error('No se pudieron cargar las listas de precios');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeList = useMemo(() => lists.find((l) => l.id === activeListId) ?? null, [lists, activeListId]);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      if (p.category?.id && p.category?.name) map.set(p.category.id, p.category.name);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [products]);

  const computeRow = useCallback(
    (p: SheetProduct, pl: PriceListDTO) => {
      const basePrice = Number(p.price) || 0;
      const cost = Number(p.costPrice) || 0;
      const isCostBase = pl.baseSource === 'COST' && cost > 0;
      const baseVal = isCostBase ? cost : basePrice;
      const listPct = Number(pl.adjustmentPct || 0);
      const entry = p.priceEntries?.find((e) => e.priceListId === pl.id);
      const customMargin =
        entry && entry.marginPct !== null && entry.marginPct !== undefined && String(entry.marginPct) !== ''
          ? Number(entry.marginPct)
          : null;
      const fixedPrice = customMargin === null && entry && Number(entry.price) > 0 ? Number(entry.price) : null;
      const finalPrice =
        fixedPrice !== null
          ? fixedPrice
          : customMargin !== null
            ? Math.round(baseVal * (1 + customMargin / 100))
            : Math.round(baseVal * (1 + listPct / 100));
      const effectiveMargin =
        customMargin !== null
          ? customMargin
          : fixedPrice !== null && baseVal > 0
            ? Math.round(((fixedPrice - baseVal) / baseVal) * 1000) / 10
            : listPct;
      const unitLabel = p.sellByPieceVariableWeight ? 'kg' : (p.unit || 'u');
      return {
        cost,
        basePrice,
        finalPrice,
        effectiveMargin,
        isCustom: customMargin !== null || fixedPrice !== null,
        customMargin,
        fixedPrice,
        unitLabel,
      };
    },
    [],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter && p.category?.id !== catFilter) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q);
    });
  }, [products, search, catFilter]);

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSavingList(true);
    try {
      const { data } = await api.post<PriceListDTO>('/price-lists', {
        name: newName.trim(),
        adjustmentPct: parseFloat(newPct.replace(',', '.')) || 0,
        baseSource: newBaseSource,
      });
      setLists((prev) => [...prev, data]);
      setActiveListId(data.id);
      setCreating(false);
      setNewName('');
      setNewPct('20');
      toast.success(`Lista "${data.name}" creada`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo crear la lista');
    } finally {
      setSavingList(false);
    }
  };

  const handleDeleteList = async (pl: PriceListDTO) => {
    if (!(await confirmDialog({ title: 'Eliminar lista', message: `¿Eliminar la lista "${pl.name}"?`, confirmLabel: 'Eliminar' }))) return;
    try {
      await api.delete(`/price-lists/${pl.id}`);
      setLists((prev) => {
        const next = prev.filter((l) => l.id !== pl.id);
        setActiveListId(next[0]?.id ?? '');
        return next;
      });
      toast.success(`Lista "${pl.name}" eliminada`);
    } catch {
      toast.error('No se pudo eliminar la lista');
    }
  };

  const handleSetWebDefault = async (pl: PriceListDTO) => {
    const isAlreadyWeb = pl.publicVisibility === 'PRIMARY';
    try {
      await api.patch('/price-lists/web-default', { priceListId: isAlreadyWeb ? null : pl.id });
      setLists((prev) =>
        prev.map((l) => ({
          ...l,
          publicVisibility: !isAlreadyWeb && l.id === pl.id ? 'PRIMARY' : 'HIDDEN',
        })),
      );
      toast.success(
        isAlreadyWeb
          ? 'La Tienda Online volvió a usar el precio base'
          : `"${pl.name}" ahora es la lista activa de tu Tienda Online`,
      );
    } catch {
      toast.error('No se pudo actualizar la lista de la Tienda Online');
    }
  };

  const startEditRow = (p: SheetProduct) => {
    if (!activeList) return;
    const info = computeRow(p, activeList);
    setEditingRowId(p.id);
    setEditMarginDraft(info.customMargin !== null ? String(info.customMargin) : '');
    setEditPriceDraft(info.fixedPrice !== null ? String(info.fixedPrice) : '');
  };

  const saveEditRow = async (p: SheetProduct) => {
    if (!activeList) return;
    setSavingProductId(p.id);
    try {
      const mVal = editMarginDraft.trim() !== '' ? parseFloat(editMarginDraft.replace(',', '.')) : null;
      const pVal = editPriceDraft.trim() !== '' ? parseFloat(editPriceDraft.replace(',', '.')) : null;
      const payload =
        pVal !== null && Number.isFinite(pVal) && pVal > 0
          ? { productId: p.id, price: pVal, marginPct: null }
          : mVal !== null && Number.isFinite(mVal)
            ? { productId: p.id, marginPct: mVal, price: null }
            : { productId: p.id, price: null, marginPct: null };

      const { data } = await api.patch(`/price-lists/${activeList.id}/entry`, payload);
      setProducts((prev) =>
        prev.map((item) => {
          if (item.id !== p.id) return item;
          const others = (item.priceEntries ?? []).filter((e) => e.priceListId !== activeList.id);
          if (data?.removed) return { ...item, priceEntries: others };
          return {
            ...item,
            priceEntries: [...others, { priceListId: activeList.id, price: data.price, marginPct: data.marginPct }],
          };
        }),
      );
      setEditingRowId(null);
      toast.success(data?.removed ? 'Restaurado al margen general de la lista' : 'Precio puntual guardado');
    } catch {
      toast.error('No se pudo guardar el precio puntual');
    } finally {
      setSavingProductId(null);
    }
  };

  const handlePrintPdf = () => {
    if (!activeList) return;
    const win = window.open('', '_blank', 'width=840,height=740');
    if (!win) {
      toast.error('Habilitá las ventanas emergentes para imprimir');
      return;
    }
    const rows = filteredProducts
      .map((p) => {
        const info = computeRow(p, activeList);
        return `<tr>
          <td><strong>${esc(p.name)}</strong>${p.category?.name ? ` <small style="color:#666">(${esc(p.category.name)})</small>` : ''}</td>
          <td style="text-align:right;font-weight:800;white-space:nowrap">${fmtARS(info.finalPrice)} / ${esc(info.unitLabel)}</td>
        </tr>`;
      })
      .join('');
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Lista de Precios — ${esc(activeList.name)}</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#111;padding:24px;max-width:780px;margin:0 auto;}
      .head{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #111;padding-bottom:8px;margin-bottom:14px;}
      h1{font-size:19px;margin:0;} table{width:100%;border-collapse:collapse;}
      th,td{border-bottom:1px solid #e5e7eb;padding:7px 8px;text-align:left;} th{background:#f3f4f6;font-size:11px;text-transform:uppercase;}
      @media print{@page{size:A4 portrait;margin:10mm;}body{padding:0;}}
    </style></head><body>
      <div class="head">
        <div><h1>${esc(tenant?.name || 'Lista de Precios')}</h1><div>${esc(activeList.name)}</div></div>
        <div style="text-align:right;font-size:11px;color:#555;">Actualizado: ${new Date().toLocaleDateString('es-AR')}</div>
      </div>
      <table><thead><tr><th>Producto</th><th style="text-align:right">Precio</th></tr></thead><tbody>${rows}</tbody></table>
      <script>window.onload=function(){window.print();};</script>
    </body></html>`);
    win.document.close();
  };

  const handleShareWhatsapp = () => {
    if (!activeList) return;
    const lines = filteredProducts.slice(0, 45).map((p) => {
      const info = computeRow(p, activeList);
      return `• ${p.name}: *${fmtARS(info.finalPrice)}* / ${info.unitLabel}`;
    });
    const text = [
      `*${tenant?.name || 'Lista de Precios'}* — ${activeList.name}`,
      `Vigencia: ${new Date().toLocaleDateString('es-AR')}`,
      '',
      ...lines,
      filteredProducts.length > 45 ? `\n(+${filteredProducts.length - 45} productos más)` : null,
    ].filter((l) => l !== null).join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleExportExcel = async () => {
    if (!activeList) return;
    try {
      await exportSheetsToExcel(
        [
          {
            name: activeList.name.slice(0, 28),
            rows: filteredProducts.map((p) => {
              const info = computeRow(p, activeList);
              return {
                Producto: p.name,
                Categoría: p.category?.name ?? '',
                Unidad: info.unitLabel,
                Precio: info.finalPrice,
              };
            }),
          },
        ],
        `lista-precios-${activeList.name.toLowerCase().replace(/\s+/g, '-')}.xlsx`,
      );
      toast.success('Lista exportada a Excel');
    } catch {
      toast.error('Error al exportar Excel');
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs text-ivory/50">
        <Loader2 className="w-5 h-5 animate-spin text-gold" /> Cargando listas de precios...
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Selector de lista + Nueva lista + Acciones PDF/WhatsApp/Excel */}
      {(lists.length > 0 || creating) && (
      <div className="rounded-2xl bg-navy-light border border-ivory/10 p-3.5 space-y-3">
        {lists.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
            <div className="w-full sm:w-64">
              <CustomSelect
                value={activeListId}
                onChange={setActiveListId}
                options={lists.map((l) => {
                  const pct = Number(l.adjustmentPct || 0);
                    const pctTxt = pct > 0 ? `+${pct}%` : `${pct}%`;
                    return {
                      value: l.id,
                      label: `${l.name} (${pctTxt} ${l.baseSource === 'COST' ? 's/ costo' : 's/ base'})`,
                    };
                  })}
                buttonClassName="!py-2 !px-3 !text-xs !font-bold !rounded-xl !border-gold/35 !bg-navy"
              />
            </div>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> Nueva lista
            </button>
            {activeList && (
              <>
                <button
                  type="button"
                  onClick={() => handleSetWebDefault(activeList)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                    activeList.publicVisibility === 'PRIMARY'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-white/5 border-ivory/15 text-ivory/75 hover:border-gold/40 hover:text-gold'
                  }`}
                  title="Usar esta lista en tu Tienda Online"
                >
                  <Globe className="w-3.5 h-3.5" />
                  {activeList.publicVisibility === 'PRIMARY' ? 'Activa en Tienda Web' : 'Usar en Tienda Web'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteList(activeList)}
                  title="Eliminar lista"
                  className="p-2 rounded-xl bg-white/5 hover:bg-red-500/15 border border-ivory/15 text-ivory/50 hover:text-red-400 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>

          {activeList && (
            <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handlePrintPdf}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-ivory"
              >
                <Printer className="w-3.5 h-3.5 text-gold shrink-0" /> PDF
              </button>
              <button
                type="button"
                onClick={handleShareWhatsapp}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" /> WhatsApp
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory/85"
              >
                <FileDown className="w-3.5 h-3.5 text-sky-400 shrink-0" /> Excel
              </button>
            </div>
          )}
        </div>
        )}

        {/* Formulario rápido para crear nueva lista */}
        {creating && (
          <form onSubmit={handleCreateList} className="p-3 rounded-xl bg-navy border border-gold/30 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-4">
              <label className="block text-[10px] text-ivory/55 mb-1">Nombre de la lista *</label>
              <input
                required
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ej: Mayorista, Distribuidor, Minorista..."
                className="w-full bg-navy-light border border-ivory/15 focus:border-gold rounded-lg px-3 py-1.5 text-xs text-ivory outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[10px] text-ivory/55 mb-1">Base de cálculo</label>
              <CustomSelect
                value={newBaseSource}
                onChange={(v) => setNewBaseSource(v as 'COST' | 'PRICE')}
                options={[
                  { value: 'COST', label: 'Sobre Costo' },
                  { value: 'PRICE', label: 'Sobre Precio base' },
                ]}
                buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] text-ivory/55 mb-1">Margen (%)</label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={newPct}
                onChange={(e) => setNewPct(e.target.value)}
                placeholder="20"
                className="w-full bg-navy-light border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory tabular-nums outline-none"
              />
            </div>
            <div className="sm:col-span-3 flex gap-1.5">
              <button
                type="submit"
                disabled={savingList}
                className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-3 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
              >
                {savingList ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Crear
              </button>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-ivory/60"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        )}

        {/* Buscador y categoría */}
        {activeList && (
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar producto en esta lista..."
                className="w-full pl-8 pr-3 py-1.5 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
              />
            </div>
            {categories.length > 0 && (
              <div className="sm:w-52">
                <CustomSelect
                  value={catFilter}
                  onChange={setCatFilter}
                  options={[
                    { value: '', label: 'Todas las categorías' },
                    ...categories.map(([id, name]) => ({ value: id, label: name })),
                  ]}
                  buttonClassName="!py-1.5 !px-3 !text-xs !rounded-xl !border-ivory/15"
                />
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* Planilla limpia Producto | Costo | Margen | Precio por kg / u. */}
      {!activeList ? (
        !creating && (
        <div className="rounded-2xl bg-navy-light border border-ivory/10 py-14 px-4 text-center space-y-2.5">
          <Layers className="w-9 h-9 text-gold/40 mx-auto" />
          <p className="text-sm font-bold text-ivory">Todavía no tenés listas de precios</p>
          <p className="text-xs text-ivory/50 max-w-md mx-auto">
            Creá listas con diferentes márgenes sobre costo (ej: Minorista +35%, Mayorista +20%, Distribuidor +12%) y compartilas en PDF o WhatsApp.
          </p>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
          >
            <Plus className="w-3.5 h-3.5" /> Crear primera lista
          </button>
        </div>
        )
      ) : (
        <div className="rounded-2xl bg-navy-light border border-ivory/10 overflow-hidden">
          <div className="divide-y divide-ivory/10">
            {/* Cabecera escritorio */}
            <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-4 py-2.5 bg-white/[0.02] text-[10px] font-bold uppercase tracking-wider text-ivory/45">
              <div className="col-span-5">Producto</div>
              <div className="col-span-2 text-right">Costo</div>
              <div className="col-span-2 text-right">Margen</div>
              <div className="col-span-3 text-right">Precio en lista</div>
            </div>

            {filteredProducts.map((p) => {
              const info = computeRow(p, activeList);
              const isEditing = editingRowId === p.id;
              return (
                <div key={p.id} className="px-3.5 sm:px-4 py-2.5 hover:bg-white/[0.02] transition-colors">
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-7 sm:col-span-5 min-w-0">
                      <p className="text-xs font-semibold text-ivory">
                        <MarqueeText text={p.name} />
                      </p>
                      <p className="text-[10px] text-ivory/45 sm:hidden tabular-nums">
                        {info.cost > 0 ? `Costo ${fmtARS(info.cost)} · ` : ''}
                        {info.effectiveMargin >= 0 ? `+${info.effectiveMargin}%` : `${info.effectiveMargin}%`}
                        {info.isCustom ? ' (puntual)' : ''}
                      </p>
                    </div>
                    <div className="hidden sm:block sm:col-span-2 text-right text-xs text-ivory/55 tabular-nums">
                      {info.cost > 0 ? fmtARS(info.cost) : '—'}
                    </div>
                    <div className="hidden sm:block sm:col-span-2 text-right text-xs tabular-nums">
                      <span className={info.isCustom ? 'text-sky-300 font-bold' : 'text-ivory/65'}>
                        {info.effectiveMargin >= 0 ? `+${info.effectiveMargin}%` : `${info.effectiveMargin}%`}
                      </span>
                    </div>
                    <div className="col-span-5 sm:col-span-3 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingRowId(null) : startEditRow(p))}
                        className="text-right group"
                        title="Tocá para definir margen o precio puntual en esta lista"
                      >
                        <span className="text-sm font-extrabold text-gold group-hover:underline tabular-nums">
                          {fmtARS(info.finalPrice)}
                        </span>
                        <span className="text-[10px] text-ivory/50 ml-0.5">/{info.unitLabel}</span>
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-2 pt-2 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-2 bg-navy/60 rounded-xl p-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] text-ivory/55">Margen %:</span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            value={editMarginDraft}
                            onChange={(e) => {
                              setEditMarginDraft(e.target.value);
                              if (e.target.value.trim()) setEditPriceDraft('');
                            }}
                            placeholder={String(Number(activeList.adjustmentPct || 0))}
                            className="w-20 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none"
                          />
                        </div>
                        <span className="text-[10px] text-ivory/35">o</span>
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] text-ivory/55">Precio fijo $:</span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            value={editPriceDraft}
                            onChange={(e) => {
                              setEditPriceDraft(e.target.value);
                              if (e.target.value.trim()) setEditMarginDraft('');
                            }}
                            placeholder={String(info.finalPrice)}
                            className="w-24 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditMarginDraft('');
                            setEditPriceDraft('');
                          }}
                          className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] text-ivory/65"
                        >
                          Usar general
                        </button>
                        <button
                          type="button"
                          disabled={savingProductId === p.id}
                          onClick={() => saveEditRow(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-50"
                        >
                          {savingProductId === p.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                          Guardar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
