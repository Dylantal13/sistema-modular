'use client';

import { useEffect, useState } from 'react';
import { X, Users, CheckCircle2, Loader2, HeartHandshake } from 'lucide-react';
import type { SplitCheckoutConfirmPayload, SplitPaymentMethod } from '@/components/pos/PosSplitPaymentModal';

interface Props {
  open: boolean;
  totalAmount: number;
  tableLabel?: string | null;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (payload: SplitCheckoutConfirmPayload) => void;
}

const PERSON_METHODS: Array<{ key: SplitPaymentMethod; label: string }> = [
  { key: 'CASH',     label: 'Efectivo' },
  { key: 'DEBIT',    label: 'Débito' },
  { key: 'CREDIT',   label: 'Crédito' },
  { key: 'TRANSFER', label: 'Transferencia' },
  { key: 'QR',       label: 'QR / Billetera' },
];

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(n);

export default function PosDivideBillModal({
  open,
  totalAmount,
  tableLabel,
  submitting = false,
  onClose,
  onConfirm,
}: Props) {
  const [peopleCount, setPeopleCount] = useState(2);
  const [methods, setMethods] = useState<SplitPaymentMethod[]>(['CASH', 'CASH']);
  const [tipInput, setTipInput] = useState('');

  useEffect(() => {
    if (!open) return;
    setPeopleCount(2);
    setMethods(['CASH', 'CASH']);
    setTipInput('');
  }, [open, totalAmount]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const changeCount = (n: number) => {
    const safe = Math.min(12, Math.max(2, n));
    setPeopleCount(safe);
    setMethods((prev) => {
      const next = [...prev];
      while (next.length < safe) next.push('CASH');
      return next.slice(0, safe);
    });
  };

  if (!open) return null;

  const basePerPerson = Math.floor((totalAmount / peopleCount) * 100) / 100;
  const remainder = Math.round((totalAmount - basePerPerson * peopleCount) * 100) / 100;
  const tipAmount = Math.max(0, parseFloat(tipInput) || 0);

  const shares = Array.from({ length: peopleCount }, (_, idx) => ({
    index: idx,
    method: methods[idx] ?? 'CASH',
    amount: idx === 0 ? Math.round((basePerPerson + remainder) * 100) / 100 : basePerPerson,
  }));

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="divide-bill-title"
        className="relative w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between gap-2">
          <div>
            <h3 id="divide-bill-title" className="text-sm font-bold text-ivory flex items-center gap-2">
              <Users className="w-4 h-4 text-gold" />
              Dividir cuenta{tableLabel ? ` · ${tableLabel}` : ''}
            </h3>
            <p className="text-[11px] text-ivory/50 tabular-nums">
              Total a dividir: <strong className="text-ivory">{fmtARS(totalAmount)}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar dividir cuenta"
            className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Selector de cantidad de personas */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-ivory/60 uppercase tracking-wider">
              ¿Entre cuántas personas dividimos?
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {[2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => changeCount(n)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors tabular-nums ${
                    peopleCount === n
                      ? 'bg-gold text-navy border-gold'
                      : 'bg-navy/60 border-ivory/15 text-ivory/75 hover:border-gold/45'
                  }`}
                >
                  ÷ {n}
                </button>
              ))}
              <input
                type="number"
                min={2}
                max={12}
                value={peopleCount}
                onChange={(e) => changeCount(parseInt(e.target.value, 10) || 2)}
                aria-label="Cantidad de personas"
                className="w-16 bg-navy border border-ivory/15 rounded-xl px-2.5 py-2 text-xs text-center text-ivory font-bold tabular-nums outline-none focus:border-gold/50"
              />
            </div>
          </div>

          {/* Lista por comensal */}
          <div className="space-y-2">
            {shares.map((s) => (
              <div
                key={s.index}
                className="flex items-center justify-between gap-3 rounded-xl bg-navy/60 border border-ivory/10 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ivory">Persona {s.index + 1}</p>
                  <p className="text-xs font-extrabold text-gold tabular-nums">{fmtARS(s.amount)}</p>
                </div>
                <select
                  value={s.method}
                  onChange={(e) => {
                    const nextM = e.target.value as SplitPaymentMethod;
                    setMethods((prev) => prev.map((m, i) => (i === s.index ? nextM : m)));
                  }}
                  className="bg-navy border border-ivory/15 rounded-xl px-3 py-1.5 text-xs text-ivory outline-none focus:border-gold/50"
                >
                  {PERSON_METHODS.map((opt) => (
                    <option key={opt.key} value={opt.key}>{opt.label}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Propina opcional */}
          <div className="rounded-xl bg-navy/40 border border-ivory/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-ivory/75">
              <HeartHandshake className="w-4 h-4 text-gold" />
              <span>Propina de mesa (opcional)</span>
            </div>
            <div className="flex items-center gap-1.5">
              {[0, 10].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setTipInput(pct === 0 ? '' : String(Math.round(totalAmount * (pct / 100))))}
                  className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-[11px] text-ivory/70"
                >
                  {pct === 0 ? 'Sin propina' : '+10%'}
                </button>
              ))}
              <input
                type="number"
                min="0"
                step="10"
                placeholder="$0"
                value={tipInput}
                onChange={(e) => setTipInput(e.target.value)}
                className="w-24 bg-navy border border-ivory/15 rounded-lg px-2.5 py-1 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
              />
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-ivory/10 bg-navy/60 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] text-ivory/50">Total ({peopleCount} partes)</p>
            <p className="text-lg font-bold text-gold tabular-nums">{fmtARS(totalAmount + tipAmount)}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-ivory/70 bg-white/5 hover:bg-white/10 border border-ivory/10"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={submitting || totalAmount <= 0}
              onClick={() =>
                onConfirm({
                  payments: shares.map((s) => ({
                    method: s.method,
                    amount: s.amount,
                    installments: 1,
                    surchargePct: 0,
                    surchargeAmount: 0,
                  })),
                  tipAmount,
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-gold text-navy hover:bg-gold-light disabled:opacity-40 transition-colors"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Cobrar dividida
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
