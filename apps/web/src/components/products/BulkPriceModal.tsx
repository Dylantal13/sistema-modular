'use client';

import { useState } from 'react';
import { X, Percent, TrendingUp, TrendingDown, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface BulkPriceCategory {
  id: string;
  name: string;
}

interface BulkPriceModalProps {
  scope: 'MENU' | 'ALL';
  categories: BulkPriceCategory[];
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const QUICK_PCTS = ['5', '10', '15', '20', '30'];

export default function BulkPriceModal({ scope, categories, onClose, onSuccess }: BulkPriceModalProps) {
  const [categoryId, setCategoryId] = useState<string>('ALL');
  const [operation, setOperation] = useState<'increase' | 'decrease'>('increase');
  const [percentage, setPercentage] = useState<string>('10');
  const [field, setField] = useState<'price' | 'both'>('price');
  const [roundTo, setRoundTo] = useState<'none' | '10' | '50' | '100'>('100');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pctNum = parseFloat(percentage) || 0;
  const sampleBase = 10000;
  const rawPreview = operation === 'increase'
    ? sampleBase * (1 + pctNum / 100)
    : Math.max(0, sampleBase * (1 - pctNum / 100));
  const roundStep = roundTo === 'none' ? 0 : Number(roundTo);
  const previewPrice = roundStep > 0
    ? Math.round(rawPreview / roundStep) * roundStep
    : Math.round(rawPreview * 100) / 100;

  const handleApply = async () => {
    if (pctNum <= 0 || pctNum > 1000) {
      setError('Ingresá un porcentaje válido entre 0,1% y 1000%.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.patch<{ updated: number }>('/products/bulk-price', {
        categoryId: categoryId === 'ALL' ? null : categoryId,
        scope,
        percentage: pctNum,
        operation,
        field,
        roundTo,
      });
      toast.success(
        `Precios ${operation === 'increase' ? 'aumentados' : 'reducidos'} un ${pctNum}% en ${data.updated} producto(s)`,
      );
      await onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'No se pudieron actualizar los precios.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}
    >
      <div className="w-full max-w-md bg-navy-light border border-gold/25 rounded-2xl shadow-2xl overflow-hidden animate-scale-in">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gold/15 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center shrink-0">
              <Percent className="w-4 h-4 text-gold" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ivory">Ajuste de precios por inflación</h3>
              <p className="text-[11px] text-ivory/45">
                {scope === 'MENU' ? 'Subí o bajá todos los precios de tu Carta Digital' : 'Subí o bajá masivamente tus precios de catálogo'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1.5 rounded-lg text-ivory/45 hover:text-ivory hover:bg-white/5 transition-colors"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Alcance: Todos o por categoría */}
          <div>
            <label className="block text-xs font-semibold text-ivory/60 mb-1.5">Aplicar a</label>
            <CustomSelect
              value={categoryId}
              onChange={setCategoryId}
              searchable={categories.length > 5}
              options={[
                {
                  value: 'ALL',
                  label: scope === 'MENU' ? 'Todos los productos de la Carta' : 'Todos los productos del catálogo',
                },
                ...categories.map((c) => ({
                  value: c.id,
                  label: `Solo categoría: ${c.name}`,
                })),
              ]}
              buttonClassName="!py-2.5 !px-3.5 !text-sm !rounded-xl !bg-navy !border-ivory/15"
            />
          </div>

          {/* Subir / Bajar */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setOperation('increase')}
              className={`py-2.5 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition-colors ${
                operation === 'increase'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-white/5 border-ivory/10 text-ivory/50 hover:text-ivory'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              Subir precios
            </button>
            <button
              type="button"
              onClick={() => setOperation('decrease')}
              className={`py-2.5 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition-colors ${
                operation === 'decrease'
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-white/5 border-ivory/10 text-ivory/50 hover:text-ivory'
              }`}
            >
              <TrendingDown className="w-3.5 h-3.5" />
              Bajar precios
            </button>
          </div>

          {/* Porcentaje + chips rápidos */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-ivory/60">Porcentaje (%)</label>
            <DecimalInput
              min={0.1}
              max={1000}
              step={0.5}
              value={percentage}
              onChange={(e) => setPercentage(e.target.value)}
              className="w-full bg-navy border border-gold/25 focus:border-gold text-ivory text-base font-bold rounded-xl px-4 py-2.5 outline-none tabular-nums"
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PCTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPercentage(p)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                    percentage === p
                      ? 'bg-gold text-navy border-gold'
                      : 'bg-white/5 border-ivory/10 text-ivory/60 hover:text-ivory'
                  }`}
                >
                  {operation === 'increase' ? '+' : '-'}{p}%
                </button>
              ))}
            </div>
          </div>

          {/* Redondeo */}
          <div>
            <label className="block text-xs font-semibold text-ivory/60 mb-1.5">Redondeo de precios</label>
            <div className="grid grid-cols-4 gap-1.5">
              {([
                { key: 'none', label: 'Exacto' },
                { key: '10',   label: '$10' },
                { key: '50',   label: '$50' },
                { key: '100',  label: '$100' },
              ] as const).map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setRoundTo(r.key)}
                  className={`py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    roundTo === r.key
                      ? 'bg-gold/15 border-gold/40 text-gold'
                      : 'bg-white/5 border-ivory/10 text-ivory/50 hover:text-ivory'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {/* Campo (solo en Inventario) */}
          {scope === 'ALL' && (
            <div className="grid grid-cols-2 gap-2">
              {(['price', 'both'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setField(f)}
                  className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    field === f
                      ? 'bg-gold/15 border-gold/35 text-gold'
                      : 'bg-white/5 border-ivory/10 text-ivory/50 hover:text-ivory'
                  }`}
                >
                  {f === 'price' ? 'Solo precio de venta' : 'Venta + Costo'}
                </button>
              ))}
            </div>
          )}

          {/* Vista previa */}
          <div className="rounded-xl bg-navy/70 border border-ivory/10 px-4 py-2.5 flex items-center justify-between text-xs">
            <span className="text-ivory/50">Ejemplo de cambio:</span>
            <span className="font-mono font-bold text-ivory">
              {fmtARS(sampleBase)} → <span className="text-gold">{fmtARS(previewPrice)}</span>
            </span>
          </div>

          {error && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3.5 py-2">
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-xs font-semibold text-ivory/70"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={saving || pctNum <= 0}
              className="flex-1 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 shadow-lg shadow-gold/20"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Aplicar {operation === 'increase' ? '+' : '-'}{pctNum}%
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
