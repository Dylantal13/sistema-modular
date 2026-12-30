'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, X, Loader2, CheckCircle2, History, PlusCircle } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface ProductLite {
  id: string;
  name: string;
  stock: number;
  unit?: string;
  sellByWeight?: boolean;
}

interface ShrinkageRecord {
  id: string;
  quantity: string | number;
  unitCost: string | number;
  totalCost: string | number;
  reason: string;
  notes: string | null;
  createdAt: string;
  product: {
    id: string;
    name: string;
    sku?: string | null;
    unit?: string | null;
  } | null;
}

interface Props {
  open: boolean;
  products: ProductLite[];
  onClose: () => void;
  onSaved: () => void;
}

const REASONS = [
  { key: 'KITCHEN_WASTE', label: 'Desperdicio / Cocina' },
  { key: 'EXPIRED',       label: 'Vencido' },
  { key: 'DAMAGED',       label: 'Rotura / Dañado' },
  { key: 'SPOILED',       label: 'Mal estado' },
  { key: 'THEFT',         label: 'Faltante / Hurto' },
  { key: 'OTHER',         label: 'Otro motivo' },
] as const;

const REASON_LABEL_MAP: Record<string, string> = Object.fromEntries(
  REASONS.map((r) => [r.key, r.label]),
);

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(n);

const fmtQty = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');

export default function ShrinkageModal({ open, products, onClose, onSaved }: Props) {
  const [tab, setTab] = useState<'create' | 'history'>('create');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState<(typeof REASONS)[number]['key']>('KITCHEN_WASTE');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Historial
  const [historyDays, setHistoryDays] = useState<7 | 30 | 90>(30);
  const [historyRows, setHistoryRows] = useState<ShrinkageRecord[]>([]);
  const [historyTotalCost, setHistoryTotalCost] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadHistory = useCallback(async (days: number) => {
    setLoadingHistory(true);
    try {
      const { data } = await api.get<{
        shrinkages: ShrinkageRecord[];
        totalCost: number;
      }>('/shrinkage', { params: { days } });
      setHistoryRows(Array.isArray(data?.shrinkages) ? data.shrinkages : []);
      setHistoryTotalCost(Number(data?.totalCost ?? 0));
    } catch {
      toast.error('No se pudo cargar el historial de mermas');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab('create');
    setProductId(products[0]?.id ?? '');
    setQuantity('1');
    setNotes('');
    loadHistory(historyDays);
  }, [open, products, loadHistory, historyDays]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId],
  );

  const unitLabel = selectedProduct
    ? (selectedProduct.unit || (selectedProduct.sellByWeight ? 'kg' : 'u'))
    : 'u';

  const qtyNum = parseFloat(quantity);
  const validQty = Number.isFinite(qtyNum) && qtyNum > 0;
  const remainingPreview = selectedProduct && validQty
    ? Math.max(0, Math.round((Number(selectedProduct.stock) - qtyNum) * 100) / 100)
    : null;

  const productOptions = useMemo(
    () =>
      products.map((p) => {
        const u = p.unit || (p.sellByWeight ? 'kg' : 'u');
        return {
          value: p.id,
          label: `${p.name} (Stock: ${p.stock} ${u})`,
        };
      }),
    [products],
  );

  const reasonOptions = useMemo(
    () => REASONS.map((r) => ({ value: r.key, label: r.label })),
    [],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId || !validQty) {
      toast.warning('Elegí un producto y una cantidad válida');
      return;
    }
    setSaving(true);
    try {
      await api.post('/shrinkage', {
        productId,
        quantity: qtyNum,
        reason,
        notes: notes.trim() || undefined,
      });
      toast.success(`Merma registrada (-${fmtQty(qtyNum)} ${unitLabel}) y stock actualizado`);
      setQuantity('1');
      setNotes('');
      onSaved();
      await loadHistory(historyDays);
      setTab('history');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo registrar la merma');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shrinkage-modal-title"
        className="relative w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3 border-b border-ivory/10 flex items-start justify-between gap-2 shrink-0">
          <div>
            <h3 id="shrinkage-modal-title" className="text-sm font-bold text-ivory flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Mermas y Desperdicios
            </h3>
            <p className="text-[11px] text-ivory/50 mt-0.5">
              Descontá unidades, kg, metros o litros del stock y consultá el historial de pérdidas.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-ivory/40 hover:text-ivory">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pestañas */}
        <div className="px-5 pt-3 flex items-center gap-2 border-b border-ivory/10 shrink-0">
          <button
            type="button"
            onClick={() => setTab('create')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors -mb-px ${
              tab === 'create'
                ? 'border-gold text-gold'
                : 'border-transparent text-ivory/50 hover:text-ivory/85'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Agregar merma
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors -mb-px ${
              tab === 'history'
                ? 'border-gold text-gold'
                : 'border-transparent text-ivory/50 hover:text-ivory/85'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Historial de mermas
            {historyRows.length > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-white/10 text-[10px] font-bold text-ivory/80 tabular-nums">
                {historyRows.length}
              </span>
            )}
          </button>
        </div>

        {/* Contenido */}
        {tab === 'create' ? (
          <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Producto / Insumo</label>
                <CustomSelect
                  value={productId}
                  onChange={setProductId}
                  options={productOptions}
                  placeholder="Elegí un producto o insumo..."
                  searchable
                  buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/60 mb-1">
                    Cantidad a descontar ({unitLabel})
                  </label>
                  <div className="relative">
                    <DecimalInput
                      step="any"
                      min="0.01"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      placeholder={unitLabel === 'u' ? 'Ej: 2' : 'Ej: 0.5'}
                      className="w-full bg-navy border border-ivory/15 rounded-xl pl-3 pr-12 py-2 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gold pointer-events-none">
                      {unitLabel}
                    </span>
                  </div>
                  {selectedProduct && remainingPreview !== null && (
                    <p className="text-[10px] text-ivory/45 mt-1 tabular-nums">
                      Stock actual: <strong className="text-ivory/75">{selectedProduct.stock} {unitLabel}</strong> → quedará aprox.{' '}
                      <strong className="text-amber-300">{fmtQty(remainingPreview)} {unitLabel}</strong>
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Motivo</label>
                  <CustomSelect
                    value={reason}
                    onChange={(v) => setReason(v as (typeof REASONS)[number]['key'])}
                    options={reasonOptions}
                    buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Observaciones (opcional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej: 1.5 m cortados con falla, bolsa rota o lote vencido"
                  className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold/50"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory/10">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-ivory/70 bg-white/5 hover:bg-white/10 border border-ivory/10"
              >
                Cerrar
              </button>
              <button
                type="submit"
                disabled={saving || !productId || !validQty}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50 transition-colors"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Registrar merma
              </button>
            </div>
          </form>
        ) : (
          <div className="p-5 space-y-3 flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Filtro de período + resumen */}
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="inline-flex rounded-xl bg-navy border border-ivory/15 p-0.5 text-[11px] font-semibold">
                {([7, 30, 90] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setHistoryDays(d);
                      loadHistory(d);
                    }}
                    className={`px-2.5 py-1 rounded-lg transition-colors ${
                      historyDays === d ? 'bg-gold text-navy font-bold' : 'text-ivory/55 hover:text-ivory'
                    }`}
                  >
                    Últimos {d} días
                  </button>
                ))}
              </div>
              <div className="text-right">
                <p className="text-[10px] text-ivory/45 uppercase font-semibold">Costo total perdido</p>
                <p className="text-sm font-extrabold text-amber-300 tabular-nums">{fmtARS(historyTotalCost)}</p>
              </div>
            </div>

            {/* Lista de registros */}
            <div className="flex-1 overflow-y-auto min-h-0 rounded-xl border border-ivory/10 bg-navy/50 divide-y divide-ivory/8">
              {loadingHistory ? (
                <div className="py-12 flex items-center justify-center">
                  <Loader2 className="w-5 h-5 text-gold animate-spin" />
                </div>
              ) : historyRows.length === 0 ? (
                <div className="py-12 text-center px-4">
                  <p className="text-xs font-semibold text-ivory/60">No hay mermas registradas en los últimos {historyDays} días.</p>
                  <p className="text-[11px] text-ivory/40 mt-1">
                    Cuando registres una merma desde la pestaña &ldquo;Agregar merma&rdquo;, aparecerá listada acá.
                  </p>
                </div>
              ) : (
                historyRows.map((row) => {
                  const u = row.product?.unit || 'u';
                  const q = Number(row.quantity);
                  const cost = Number(row.totalCost);
                  const dateStr = new Date(row.createdAt).toLocaleString('es-AR', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  return (
                    <div key={row.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ivory truncate">
                          {row.product?.name ?? 'Producto eliminado'}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-300">
                            {REASON_LABEL_MAP[row.reason] ?? row.reason}
                          </span>
                          <span className="text-[10px] text-ivory/45">{dateStr}</span>
                        </div>
                        {row.notes && (
                          <p className="text-[11px] text-ivory/55 mt-1 break-words">{row.notes}</p>
                        )}
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className="text-xs font-extrabold text-rose-400">
                          -{fmtQty(q)} {u}
                        </p>
                        {cost > 0 && (
                          <p className="text-[10px] text-ivory/50 mt-0.5">{fmtARS(cost)}</p>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-end pt-1 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-ivory/75 bg-white/5 hover:bg-white/10 border border-ivory/10"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
