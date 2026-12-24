'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  X, Plus, Trash2, Banknote, CreditCard, ArrowLeftRight, QrCode, BookOpen,
  CheckCircle2, Loader2, HeartHandshake,
} from 'lucide-react';
import type { PaymentMethodRuleDTO, InstallmentPlanDTO } from '@/components/settings/PricingRulesCard';

export type SplitPaymentMethod = 'CASH' | 'DEBIT' | 'CREDIT' | 'TRANSFER' | 'QR' | 'CREDIT_ACCOUNT';

export interface SplitPaymentLine {
  id: string;
  method: SplitPaymentMethod;
  baseAmount: number;
  installments: number;
  surchargePct: number;
  surchargeAmount: number;
  finalAmount: number;
  reference?: string;
}

export interface SplitCheckoutConfirmPayload {
  payments: Array<{
    method: SplitPaymentMethod;
    amount: number;
    installments: number;
    surchargePct: number;
    surchargeAmount: number;
    reference?: string;
  }>;
  tipAmount: number;
}

interface Props {
  open: boolean;
  baseTotal: number;
  clientName?: string | null;
  hasClient: boolean;
  hasCreditAccountModule: boolean;
  paymentRules: PaymentMethodRuleDTO[];
  installmentPlans: InstallmentPlanDTO[];
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (payload: SplitCheckoutConfirmPayload) => void;
}

const METHOD_OPTIONS: Array<{ key: SplitPaymentMethod; label: string; icon: typeof Banknote }> = [
  { key: 'CASH',           label: 'Efectivo',         icon: Banknote },
  { key: 'DEBIT',          label: 'Débito',           icon: CreditCard },
  { key: 'CREDIT',         label: 'Crédito',          icon: CreditCard },
  { key: 'TRANSFER',       label: 'Transferencia',    icon: ArrowLeftRight },
  { key: 'QR',             label: 'QR / Billetera',   icon: QrCode },
  { key: 'CREDIT_ACCOUNT', label: 'Fiado / Cta. Corriente', icon: BookOpen },
];

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(n);

export default function PosSplitPaymentModal({
  open,
  baseTotal,
  clientName,
  hasClient,
  hasCreditAccountModule,
  paymentRules,
  installmentPlans,
  submitting = false,
  onClose,
  onConfirm,
}: Props) {
  const [lines, setLines] = useState<Array<{
    id: string;
    method: SplitPaymentMethod;
    baseAmount: string;
    installmentPlanId: string;
    reference: string;
  }>>([]);
  const [tipInput, setTipInput] = useState('');

  const ruleByMethod = useMemo(() => {
    const map = new Map<string, PaymentMethodRuleDTO>();
    for (const r of paymentRules) map.set(r.paymentMethod, r);
    return map;
  }, [paymentRules]);

  useEffect(() => {
    if (!open) return;
    setLines([
      {
        id: 'p1',
        method: 'CASH',
        baseAmount: String(Math.round(baseTotal * 100) / 100),
        installmentPlanId: '',
        reference: '',
      },
    ]);
    setTipInput('');
  }, [open, baseTotal]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const computedLines: SplitPaymentLine[] = useMemo(() => {
    return lines.map((line) => {
      const base = Math.max(0, parseFloat(line.baseAmount) || 0);
      const rule = ruleByMethod.get(line.method);
      const baseRulePct = rule?.isActive !== false ? Number(rule?.adjustmentPct ?? 0) : 0;

      const selectedPlan = installmentPlans.find((p) => p.id === line.installmentPlanId);
      const installments = selectedPlan ? selectedPlan.installments : 1;
      const planPct = selectedPlan ? (selectedPlan.isInterestFree ? 0 : Number(selectedPlan.surchargePct)) : 0;

      const totalPct = Math.round((baseRulePct + planPct) * 100) / 100;
      const surchargeAmount = Math.round(base * (totalPct / 100) * 100) / 100;
      const finalAmount = Math.max(0, Math.round((base + surchargeAmount) * 100) / 100);

      return {
        id: line.id,
        method: line.method,
        baseAmount: base,
        installments,
        surchargePct: totalPct,
        surchargeAmount,
        finalAmount,
        reference: line.reference.trim() || undefined,
      };
    });
  }, [lines, ruleByMethod, installmentPlans]);

  const coveredBase = Math.round(computedLines.reduce((acc, l) => acc + l.baseAmount, 0) * 100) / 100;
  const remainingBase = Math.round((baseTotal - coveredBase) * 100) / 100;
  const totalSurcharge = Math.round(computedLines.reduce((acc, l) => acc + l.surchargeAmount, 0) * 100) / 100;
  const tipAmount = Math.max(0, parseFloat(tipInput) || 0);
  const grandTotal = Math.max(0, Math.round((baseTotal + totalSurcharge + tipAmount) * 100) / 100);

  const hasInvalidCreditAccount = computedLines.some((l) => l.method === 'CREDIT_ACCOUNT' && !hasClient);
  const canConfirm =
    !submitting &&
    computedLines.length > 0 &&
    computedLines.every((l) => l.finalAmount > 0) &&
    Math.abs(remainingBase) <= 0.5 &&
    !hasInvalidCreditAccount;

  const addLine = () => {
    const nextAmt = Math.max(0, remainingBase);
    setLines((prev) => [
      ...prev,
      {
        id: `p${Date.now()}`,
        method: 'DEBIT',
        baseAmount: nextAmt > 0 ? String(nextAmt) : '',
        installmentPlanId: '',
        reference: '',
      },
    ]);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="split-payment-title"
        className="relative w-full max-w-xl max-h-[92vh] flex flex-col rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between gap-2">
          <div>
            <h3 id="split-payment-title" className="text-sm font-bold text-ivory">
              Cobro Mixto, Cuotas y Cuenta Corriente
            </h3>
            <p className="text-[11px] text-ivory/50 tabular-nums">
              Subtotal carrito: <strong className="text-ivory">{fmtARS(baseTotal)}</strong>
              {clientName ? ` · Cliente: ${clientName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar cobro mixto"
            className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {lines.map((line, idx) => {
            const calc = computedLines[idx];
            const plansForMethod = installmentPlans.filter(
              (p) => p.isActive && p.paymentMethod === line.method,
            );
            return (
              <div
                key={line.id}
                className="rounded-xl bg-navy/60 border border-ivory/10 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-ivory/60 uppercase tracking-wider">
                    Pago #{idx + 1}
                  </span>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((x) => x.id !== line.id))}
                      aria-label="Quitar medio de pago"
                      className="text-ivory/40 hover:text-rose-400 p-1 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] text-ivory/50 mb-1">Medio de pago</label>
                    <select
                      value={line.method}
                      onChange={(e) => {
                        const nextM = e.target.value as SplitPaymentMethod;
                        setLines((prev) =>
                          prev.map((x) =>
                            x.id === line.id ? { ...x, method: nextM, installmentPlanId: '' } : x,
                          ),
                        );
                      }}
                      className="w-full bg-navy border border-ivory/15 rounded-xl px-2.5 py-2 text-xs text-ivory outline-none focus:border-gold/50"
                    >
                      {METHOD_OPTIONS.filter(
                        (o) => o.key !== 'CREDIT_ACCOUNT' || hasCreditAccountModule,
                      ).map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-[11px] text-ivory/50 mb-1">Monto base ($)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.baseAmount}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) => (x.id === line.id ? { ...x, baseAmount: e.target.value } : x)),
                        )
                      }
                      className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
                    />
                  </div>

                  <div className="sm:col-span-3 flex flex-col justify-end">
                    <div className="rounded-xl bg-white/5 border border-ivory/10 px-2.5 py-2 text-right">
                      <p className="text-[10px] text-ivory/45">A cobrar</p>
                      <p className="text-xs font-bold text-gold tabular-nums">
                        {fmtARS(calc?.finalAmount ?? 0)}
                      </p>
                    </div>
                  </div>
                </div>

                {plansForMethod.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center pt-1">
                    <select
                      value={line.installmentPlanId}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) =>
                            x.id === line.id ? { ...x, installmentPlanId: e.target.value } : x,
                          ),
                        )
                      }
                      className="w-full bg-navy border border-ivory/15 rounded-xl px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold/50"
                    >
                      <option value="">1 cuota (sin plan adicional)</option>
                      {plansForMethod.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.isInterestFree || p.surchargePct === 0 ? '0%' : `+${p.surchargePct}%`})
                        </option>
                      ))}
                    </select>

                    {calc && calc.installments > 1 && (
                      <p className="text-xs text-ivory/75 tabular-nums text-right">
                        <strong>{calc.installments} cuotas</strong> de{' '}
                        <span className="text-gold font-bold">
                          {fmtARS(calc.finalAmount / calc.installments)}
                        </span>
                      </p>
                    )}
                  </div>
                )}

                {calc && calc.surchargePct !== 0 && (
                  <p className="text-[11px] tabular-nums text-ivory/60">
                    Ajuste aplicado ({calc.surchargePct > 0 ? `+${calc.surchargePct}%` : `${calc.surchargePct}%`}):{' '}
                    <span className={calc.surchargeAmount < 0 ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                      {calc.surchargeAmount > 0 ? '+' : ''}
                      {fmtARS(calc.surchargeAmount)}
                    </span>
                  </p>
                )}

                {line.method === 'CREDIT_ACCOUNT' && !hasClient && (
                  <p className="text-[11px] text-rose-400 font-medium">
                    Seleccioná un cliente en el carrito del POS para cargar este saldo a Cuenta Corriente.
                  </p>
                )}
              </div>
            );
          })}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={addLine}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-gold" />
              Dividir con otro medio
            </button>

            <span
              className={`text-xs font-bold tabular-nums ${
                Math.abs(remainingBase) <= 0.5 ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {Math.abs(remainingBase) <= 0.5
                ? 'Monto cubierto al 100%'
                : remainingBase > 0
                  ? `Falta asignar: ${fmtARS(remainingBase)}`
                  : `Excedente: ${fmtARS(Math.abs(remainingBase))}`}
            </span>
          </div>

          {/* Propina digital opcional (Decreto 731/2024 — separada de lo fiscal) */}
          <div className="rounded-xl bg-navy/40 border border-ivory/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-ivory/75">
              <HeartHandshake className="w-4 h-4 text-gold" />
              <span>Propina (opcional · fuera de facturación)</span>
            </div>
            <div className="flex items-center gap-1.5">
              {[0, 10].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setTipInput(pct === 0 ? '' : String(Math.round(baseTotal * (pct / 100))))}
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

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-ivory/10 bg-navy/60 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] text-ivory/50">Total final a cobrar</p>
            <p className="text-lg font-bold text-gold tabular-nums">{fmtARS(grandTotal)}</p>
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
              disabled={!canConfirm}
              onClick={() =>
                onConfirm({
                  payments: computedLines.map((l) => ({
                    method: l.method,
                    amount: l.finalAmount,
                    installments: l.installments,
                    surchargePct: l.surchargePct,
                    surchargeAmount: l.surchargeAmount,
                    reference: l.reference,
                  })),
                  tipAmount,
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-gold text-navy hover:bg-gold-light disabled:opacity-40 transition-colors"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Confirmar cobro
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
