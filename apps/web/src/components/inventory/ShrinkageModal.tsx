'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, X, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

interface ProductLite {
  id: string;
  name: string;
  stock: number;
  unit?: string;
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

export default function ShrinkageModal({ open, products, onClose, onSaved }: Props) {
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState<(typeof REASONS)[number]['key']>('KITCHEN_WASTE');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProductId(products[0]?.id ?? '');
    setQuantity('1');
    setNotes('');
  }, [open, products]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(quantity);
    if (!productId || !qty || qty <= 0) {
      toast.warning('Elegí un producto y una cantidad válida');
      return;
    }
    setSaving(true);
    try {
      await api.post('/shrinkage', {
        productId,
        quantity: qty,
        reason,
        notes: notes.trim() || undefined,
      });
      toast.success('Merma registrada y stock actualizado');
      onSaved();
      onClose();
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
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shrinkage-modal-title"
        className="relative w-full max-w-md rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="shrinkage-modal-title" className="text-sm font-bold text-ivory flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Registrar Merma / Desperdicio
            </h3>
            <p className="text-[11px] text-ivory/50 mt-0.5">
              Descuenta el stock automáticamente y registra el costo perdido para tu análisis financiero.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-ivory/40 hover:text-ivory">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] text-ivory/55 mb-1">Producto / Insumo</label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold/50"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock: {p.stock})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-ivory/55 mb-1">Cantidad</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
              />
            </div>
            <div>
              <label className="block text-[11px] text-ivory/55 mb-1">Motivo</label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as any)}
                className="w-full bg-navy border border-ivory/15 rounded-xl px-2.5 py-2 text-xs text-ivory outline-none focus:border-gold/50"
              >
                {REASONS.map((r) => (
                  <option key={r.key} value={r.key}>{r.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-ivory/55 mb-1">Observaciones (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Lote vencido o rotura en preparación"
              className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold/50"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl text-xs font-semibold text-ivory/70 bg-white/5 hover:bg-white/10 border border-ivory/10">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            Registrar merma
          </button>
        </div>
      </form>
    </div>
  );
}
