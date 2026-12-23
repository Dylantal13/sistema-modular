'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  CreditCard, Layers, Percent, Plus, Trash2, Save, Loader2, Check,
  Banknote, ArrowLeftRight, QrCode, BookOpen,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import PriceListsModal, { type PriceListItem } from '@/components/inventory/PriceListsModal';

export interface PaymentMethodRuleDTO {
  id?: string;
  paymentMethod: 'CASH' | 'DEBIT' | 'CREDIT' | 'TRANSFER' | 'QR' | 'CREDIT_ACCOUNT';
  adjustmentPct: number;
  priceListId: string | null;
  isActive: boolean;
}

export interface InstallmentPlanDTO {
  id: string;
  name: string;
  paymentMethod: 'CREDIT' | 'QR' | 'TRANSFER';
  installments: number;
  surchargePct: number;
  isInterestFree: boolean;
  isActive: boolean;
  sortOrder: number;
}

const METHOD_META: Array<{
  key: PaymentMethodRuleDTO['paymentMethod'];
  label: string;
  hint: string;
  icon: typeof Banknote;
}> = [
  { key: 'CASH',           label: 'Efectivo',         hint: 'Ej: -10% descuento por pago en efectivo', icon: Banknote },
  { key: 'DEBIT',          label: 'Tarjeta de Débito', hint: 'Pago en 1 cuota con débito', icon: CreditCard },
  { key: 'CREDIT',         label: 'Tarjeta de Crédito', hint: 'Ajuste base antes de elegir cuotas', icon: CreditCard },
  { key: 'TRANSFER',       label: 'Transferencia',    hint: 'Alias / CBU bancario', icon: ArrowLeftRight },
  { key: 'QR',             label: 'QR / Billeteras',  hint: 'Mercado Pago, MODO, Nave, Ualá', icon: QrCode },
  { key: 'CREDIT_ACCOUNT', label: 'Cuenta Corriente', hint: 'Fiado / saldo en cuenta del cliente', icon: BookOpen },
];

export default function PricingRulesCard() {
  const [loading, setLoading] = useState(true);
  const [savingRules, setSavingRules] = useState(false);
  const [priceLists, setPriceLists] = useState<PriceListItem[]>([]);
  const [rules, setRules] = useState<Record<string, PaymentMethodRuleDTO>>({});
  const [installments, setInstallments] = useState<InstallmentPlanDTO[]>([]);
  const [showPriceListsModal, setShowPriceListsModal] = useState(false);

  // Form nuevo plan de cuotas
  const [newName, setNewName] = useState('');
  const [newMethod, setNewMethod] = useState<'CREDIT' | 'QR' | 'TRANSFER'>('CREDIT');
  const [newCount, setNewCount] = useState('3');
  const [newSurcharge, setNewSurcharge] = useState('15');
  const [newInterestFree, setNewInterestFree] = useState(false);
  const [addingInst, setAddingInst] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{
        priceLists: PriceListItem[];
        paymentRules: Array<PaymentMethodRuleDTO & { adjustmentPct: string | number }>;
        installmentPlans: Array<InstallmentPlanDTO & { surchargePct: string | number }>;
      }>('/pricing-rules');

      setPriceLists(data.priceLists ?? []);
      const ruleMap: Record<string, PaymentMethodRuleDTO> = {};
      for (const m of METHOD_META) {
        const found = (data.paymentRules ?? []).find((r) => r.paymentMethod === m.key);
        ruleMap[m.key] = {
          paymentMethod: m.key,
          adjustmentPct: found ? Number(found.adjustmentPct) : 0,
          priceListId: found?.priceListId ?? null,
          isActive: found ? found.isActive : true,
        };
      }
      setRules(ruleMap);
      setInstallments(
        (data.installmentPlans ?? []).map((p) => ({
          ...p,
          surchargePct: Number(p.surchargePct),
        })),
      );
    } catch {
      toast.error('No se pudieron cargar las reglas de precios y cobros');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveRules = async () => {
    setSavingRules(true);
    try {
      const payload = METHOD_META.map((m) => ({
        paymentMethod: m.key,
        adjustmentPct: Number(rules[m.key]?.adjustmentPct ?? 0) || 0,
        priceListId: rules[m.key]?.priceListId || null,
        isActive: rules[m.key]?.isActive !== false,
      }));
      await api.put('/pricing-rules/payment-methods', { rules: payload });
      toast.success('Reglas por medio de pago guardadas');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar reglas');
    } finally {
      setSavingRules(false);
    }
  };

  const handleAddInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    const count = parseInt(newCount, 10);
    if (!count || count < 1 || count > 36) {
      toast.warning('Ingresá una cantidad de cuotas entre 1 y 36');
      return;
    }
    const label = newName.trim() || (newInterestFree ? `${count} cuotas sin interés` : `${count} cuotas`);
    setAddingInst(true);
    try {
      await api.post('/pricing-rules/installments', {
        name: label,
        paymentMethod: newMethod,
        installments: count,
        surchargePct: newInterestFree ? 0 : (parseFloat(newSurcharge) || 0),
        isInterestFree: newInterestFree,
      });
      setNewName('');
      toast.success('Plan de cuotas agregado');
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo crear el plan');
    } finally {
      setAddingInst(false);
    }
  };

  const handleDeleteInstallment = async (plan: InstallmentPlanDTO) => {
    const ok = await confirmDialog({
      title: 'Eliminar plan de cuotas',
      message: `¿Eliminar "${plan.name}"?`,
      confirmLabel: 'Eliminar',
    });
    if (!ok) return;
    try {
      await api.delete(`/pricing-rules/installments/${plan.id}`);
      toast.success('Plan eliminado');
      load();
    } catch {
      toast.error('No se pudo eliminar el plan');
    }
  };

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center text-ivory/50 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando precios, medios de pago y cuotas...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Bloque 1: Listas de Precios (acceso directo) ── */}
      <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
              <Layers className="w-4 h-4 text-gold" />
              Listas de Precios ({priceLists.length})
            </h3>
            <p className="text-xs text-ivory/55 mt-0.5">
              Creá listas (Efectivo, Mayorista, Web) y elegí cuáles se muestran en tu Tienda Online o Carta QR.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPriceListsModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold text-navy text-xs font-bold hover:bg-gold-light transition-colors"
          >
            <Layers className="w-3.5 h-3.5" />
            Gestionar listas
          </button>
        </div>

        {priceLists.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
            {priceLists.map((pl) => {
              const pct = Number(pl.adjustmentPct ?? 0);
              return (
                <div
                  key={pl.id}
                  className="rounded-xl bg-navy/60 border border-ivory/10 px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ivory truncate">{pl.name}</p>
                    <p className="text-[11px] text-ivory/50">
                      {pl.publicVisibility === 'PRIMARY'
                        ? 'Principal en web pública'
                        : pl.publicVisibility === 'SECONDARY'
                          ? 'Visible en web pública'
                          : 'Solo POS interno'}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-bold tabular-nums px-2 py-0.5 rounded-lg border ${
                      pct < 0
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                        : pct > 0
                          ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                          : 'bg-white/5 text-ivory/60 border-ivory/10'
                    }`}
                  >
                    {pct > 0 ? `+${pct}%` : `${pct}%`}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Bloque 2: Descuentos y Recargos por Medio de Pago ── */}
      <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
              <Percent className="w-4 h-4 text-gold" />
              Descuentos y Recargos por Medio de Pago
            </h3>
            <p className="text-xs text-ivory/55 mt-0.5">
              Usá valores negativos para descuento (ej: <code className="text-emerald-400">-10</code>) o positivos para recargo (ej: <code className="text-amber-400">+10</code>). Se aplican automáticamente al cobrar en el POS.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSaveRules}
            disabled={savingRules}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold text-navy text-xs font-bold hover:bg-gold-light disabled:opacity-50 transition-colors"
          >
            {savingRules ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Guardar reglas
          </button>
        </div>

        <div className="divide-y divide-ivory/10 border border-ivory/10 rounded-xl overflow-hidden">
          {METHOD_META.map((m) => {
            const Icon = m.icon;
            const r = rules[m.key] ?? { paymentMethod: m.key, adjustmentPct: 0, priceListId: null, isActive: true };
            return (
              <div
                key={m.key}
                className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 px-4 py-3 bg-navy/40"
              >
                <div className="md:col-span-5 flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white/5 border border-ivory/10 flex items-center justify-center text-gold flex-shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ivory">{m.label}</p>
                    <p className="text-[11px] text-ivory/45 truncate">{m.hint}</p>
                  </div>
                </div>

                <div className="md:col-span-3 flex items-center gap-1.5">
                  <span className="text-[11px] text-ivory/50 whitespace-nowrap">Ajuste %</span>
                  <input
                    type="number"
                    step="0.5"
                    min={-99}
                    max={300}
                    value={r.adjustmentPct}
                    onChange={(e) =>
                      setRules((prev) => ({
                        ...prev,
                        [m.key]: { ...r, adjustmentPct: parseFloat(e.target.value) || 0 },
                      }))
                    }
                    className="w-24 bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
                  />
                </div>

                <div className="md:col-span-4">
                  <select
                    value={r.priceListId ?? ''}
                    onChange={(e) =>
                      setRules((prev) => ({
                        ...prev,
                        [m.key]: { ...r, priceListId: e.target.value || null },
                      }))
                    }
                    className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold/50"
                  >
                    <option value="">Sin lista automática</option>
                    {priceLists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        Lista: {pl.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Bloque 3: Planes de Cuotas (Crédito / QR) ── */}
      <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-gold" />
            Planes de Cuotas
          </h3>
          <p className="text-xs text-ivory/55 mt-0.5">
            Configurá planes de 1, 3, 6 o 12 cuotas con recargo financiero o sin interés. Aparecen al instante en el cobro del POS.
          </p>
        </div>

        <form onSubmit={handleAddInstallment} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-4">
            <label className="block text-[11px] text-ivory/55 mb-1">Nombre del plan</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej: 3 cuotas sin interés"
              className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold/50"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] text-ivory/55 mb-1">Medio</label>
            <select
              value={newMethod}
              onChange={(e) => setNewMethod(e.target.value as 'CREDIT' | 'QR' | 'TRANSFER')}
              className="w-full bg-navy border border-ivory/15 rounded-xl px-2.5 py-2 text-xs text-ivory outline-none focus:border-gold/50"
            >
              <option value="CREDIT">Crédito</option>
              <option value="QR">QR</option>
              <option value="TRANSFER">Transferencia</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] text-ivory/55 mb-1">Cuotas</label>
            <input
              type="number"
              min={1}
              max={36}
              value={newCount}
              onChange={(e) => setNewCount(e.target.value)}
              className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] text-ivory/55 mb-1">Recargo %</label>
            <input
              type="number"
              step="0.5"
              min={0}
              max={300}
              disabled={newInterestFree}
              value={newInterestFree ? '0' : newSurcharge}
              onChange={(e) => setNewSurcharge(e.target.value)}
              className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory tabular-nums disabled:opacity-40 outline-none focus:border-gold/50"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={addingInst}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold text-navy text-xs font-bold hover:bg-gold-light disabled:opacity-50 transition-colors"
            >
              {addingInst ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Agregar
            </button>
          </div>
          <div className="sm:col-span-12">
            <label className="inline-flex items-center gap-2 text-xs text-ivory/70 cursor-pointer">
              <input
                type="checkbox"
                checked={newInterestFree}
                onChange={(e) => setNewInterestFree(e.target.checked)}
                className="rounded border-ivory/20 accent-amber-400"
              />
              Marcar como <strong className="text-emerald-400">Sin interés (0%)</strong>
            </label>
          </div>
        </form>

        {installments.length === 0 ? (
          <p className="text-xs text-ivory/45 py-2">
            Todavía no cargaste planes de cuotas. Agregá tus planes habituales (ej: 3 cuotas sin interés, 6 cuotas +25%).
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {installments.map((plan) => (
              <div
                key={plan.id}
                className="rounded-xl bg-navy/60 border border-ivory/10 px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ivory truncate">{plan.name}</p>
                  <p className="text-[11px] text-ivory/50 tabular-nums">
                    {plan.installments} {plan.installments === 1 ? 'cuota' : 'cuotas'} ·{' '}
                    {plan.isInterestFree || plan.surchargePct === 0 ? (
                      <span className="text-emerald-400 font-semibold">Sin interés</span>
                    ) : (
                      <span className="text-amber-400 font-semibold">+{plan.surchargePct}%</span>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteInstallment(plan)}
                  aria-label={`Eliminar ${plan.name}`}
                  className="p-1.5 rounded-lg text-ivory/40 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {showPriceListsModal && (
        <PriceListsModal
          onClose={() => setShowPriceListsModal(false)}
          onChanged={(next) => setPriceLists(next)}
        />
      )}
    </div>
  );
}
