'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CreditCard, Percent, Plus, Trash2, Save, Loader2, Search,
  Banknote, ArrowLeftRight, QrCode, BookOpen, Package, Store, Check,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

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

interface WholesaleProductRow {
  id: string;
  name: string;
  sku: string | null;
  price: string | number;
  unit?: string;
  sellByWeight?: boolean;
  wholesalePrice?: string | number | null;
  wholesaleMinQty?: string | number | null;
  category?: { id: string; name: string } | null;
}

interface CategoryOption {
  id: string;
  name: string;
}

type RuleDirection = 'DISCOUNT' | 'NONE' | 'SURCHARGE';

const METHOD_META: Array<{
  key: PaymentMethodRuleDTO['paymentMethod'];
  label: string;
  hint: string;
  icon: typeof Banknote;
}> = [
  { key: 'CASH',           label: 'Efectivo',           hint: 'Pago en efectivo en mostrador', icon: Banknote },
  { key: 'DEBIT',          label: 'Tarjeta de Débito',  hint: 'Pago en 1 cuota con débito', icon: CreditCard },
  { key: 'CREDIT',         label: 'Tarjeta de Crédito', hint: 'Ajuste base antes de elegir cuotas', icon: CreditCard },
  { key: 'TRANSFER',       label: 'Transferencia',      hint: 'Alias / CBU bancario', icon: ArrowLeftRight },
  { key: 'QR',             label: 'QR / Billeteras',    hint: 'Mercado Pago, MODO, Nave, Ualá', icon: QrCode },
  { key: 'CREDIT_ACCOUNT', label: 'Cuenta Corriente',   hint: 'Fiado / saldo en cuenta del cliente', icon: BookOpen },
];

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(n);

export default function PricingRulesCard() {
  const { tenant, refreshSession } = useAuth();
  const isGastronomy = tenant?.businessProfile === 'GASTRONOMY';

  const [loading, setLoading] = useState(true);
  const [savingRules, setSavingRules] = useState(false);

  // Reglas por medio de pago (direction + valor positivo, sin signo menos)
  const [rules, setRules] = useState<Record<string, { direction: RuleDirection; pct: string }>>({});
  const [installments, setInstallments] = useState<InstallmentPlanDTO[]>([]);

  // Form nuevo plan de cuotas
  const [newName, setNewName] = useState('');
  const [newMethod, setNewMethod] = useState<'CREDIT' | 'QR' | 'TRANSFER'>('CREDIT');
  const [newCount, setNewCount] = useState('3');
  const [newSurcharge, setNewSurcharge] = useState('15');
  const [newInterestFree, setNewInterestFree] = useState(false);
  const [addingInst, setAddingInst] = useState(false);

  // Precios Mayoristas (solo Comercio / Servicios)
  const [showWholesaleInStore, setShowWholesaleInStore] = useState(Boolean(tenant?.showWholesaleInStore));
  const [savingStoreToggle, setSavingStoreToggle] = useState(false);
  const [products, setProducts] = useState<WholesaleProductRow[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [wholesaleSearch, setWholesaleSearch] = useState('');
  const [wholesaleFilter, setWholesaleFilter] = useState<'ALL' | 'CONFIGURED'>('ALL');
  const [drafts, setDrafts] = useState<Record<string, { minQty: string; price: string }>>({});
  const [savingProductId, setSavingProductId] = useState<string | null>(null);

  // Atajo en bloque por categoría
  const [bulkCatId, setBulkCatId] = useState('');
  const [bulkMinQty, setBulkMinQty] = useState('6');
  const [bulkDiscPct, setBulkDiscPct] = useState('15');
  const [applyingBulk, setApplyingBulk] = useState(false);

  useEffect(() => {
    setShowWholesaleInStore(Boolean(tenant?.showWholesaleInStore));
  }, [tenant?.showWholesaleInStore]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const requests: Array<Promise<any>> = [
        api.get<{
          paymentRules: Array<PaymentMethodRuleDTO & { adjustmentPct: string | number }>;
          installmentPlans: Array<InstallmentPlanDTO & { surchargePct: string | number }>;
        }>('/pricing-rules'),
      ];
      if (!isGastronomy) {
        requests.push(
          api.get<{ data?: WholesaleProductRow[] } | WholesaleProductRow[]>('/products?limit=250'),
          api.get<CategoryOption[]>('/categories'),
        );
      }

      const [rulesRes, prodRes, catRes] = await Promise.all(requests);
      const data = rulesRes.data;

      const ruleMap: Record<string, { direction: RuleDirection; pct: string }> = {};
      for (const m of METHOD_META) {
        const found = (data.paymentRules ?? []).find((r: PaymentMethodRuleDTO) => r.paymentMethod === m.key);
        const val = found ? Number(found.adjustmentPct) : 0;
        ruleMap[m.key] = {
          direction: val < 0 ? 'DISCOUNT' : val > 0 ? 'SURCHARGE' : 'NONE',
          pct: val !== 0 ? String(Math.abs(val)) : '0',
        };
      }
      setRules(ruleMap);
      setInstallments(
        (data.installmentPlans ?? []).map((p: InstallmentPlanDTO & { surchargePct: string | number }) => ({
          ...p,
          surchargePct: Number(p.surchargePct),
        })),
      );

      if (!isGastronomy && prodRes) {
        const rawList: WholesaleProductRow[] = Array.isArray(prodRes.data)
          ? prodRes.data
          : Array.isArray(prodRes.data?.data)
            ? prodRes.data.data
            : [];
        setProducts(rawList);
        const nextDrafts: Record<string, { minQty: string; price: string }> = {};
        for (const p of rawList) {
          nextDrafts[p.id] = {
            minQty: p.wholesaleMinQty != null ? String(Number(p.wholesaleMinQty)) : '',
            price: p.wholesalePrice != null ? String(Number(p.wholesalePrice)) : '',
          };
        }
        setDrafts(nextDrafts);
      }
      if (!isGastronomy && catRes) {
        setCategories(Array.isArray(catRes.data) ? catRes.data : []);
      }
    } catch {
      toast.error('No se pudieron cargar las reglas de precios y cobros');
    } finally {
      setLoading(false);
    }
  }, [isGastronomy]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveRules = async () => {
    setSavingRules(true);
    try {
      const payload = METHOD_META.map((m) => {
        const r = rules[m.key] ?? { direction: 'NONE', pct: '0' };
        const abs = Math.abs(parseFloat(r.pct) || 0);
        const signed = r.direction === 'DISCOUNT' ? -abs : r.direction === 'SURCHARGE' ? abs : 0;
        return {
          paymentMethod: m.key,
          adjustmentPct: signed,
          priceListId: null,
          isActive: true,
        };
      });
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

  const handleToggleStoreWholesale = async (next: boolean) => {
    setShowWholesaleInStore(next);
    setSavingStoreToggle(true);
    try {
      await api.patch('/auth/tenant', { showWholesaleInStore: next });
      await refreshSession().catch(() => {});
      toast.success(
        next
          ? 'Precios mayoristas habilitados en tu Tienda Online'
          : 'Precios mayoristas visibles solo en el POS',
      );
    } catch {
      setShowWholesaleInStore(!next);
      toast.error('No se pudo actualizar la visibilidad en Tienda Online');
    } finally {
      setSavingStoreToggle(false);
    }
  };

  const handleSaveProductWholesale = async (p: WholesaleProductRow) => {
    const d = drafts[p.id] ?? { minQty: '', price: '' };
    const minVal = d.minQty.trim() ? parseFloat(d.minQty.replace(',', '.')) : null;
    const priceVal = d.price.trim() ? parseFloat(d.price.replace(',', '.')) : null;

    if ((minVal && !priceVal) || (!minVal && priceVal)) {
      toast.warning('Completá tanto la cantidad mínima como el precio mayorista (o dejá ambos vacíos para quitarlo)');
      return;
    }

    setSavingProductId(p.id);
    try {
      await api.patch('/products/wholesale-bulk', {
        productId: p.id,
        wholesaleMinQty: minVal,
        wholesalePrice: priceVal,
      });
      setProducts((prev) =>
        prev.map((item) =>
          item.id === p.id
            ? { ...item, wholesaleMinQty: minVal, wholesalePrice: priceVal }
            : item,
        ),
      );
      toast.success(minVal ? `Precio mayorista guardado para "${p.name}"` : `Precio mayorista quitado de "${p.name}"`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar precio mayorista');
    } finally {
      setSavingProductId(null);
    }
  };

  const handleApplyCategoryBulk = async (e: React.FormEvent) => {
    e.preventDefault();
    const minVal = parseFloat(bulkMinQty.replace(',', '.'));
    const discVal = parseFloat(bulkDiscPct.replace(',', '.'));
    if (!bulkCatId || !minVal || minVal <= 0 || Number.isNaN(discVal) || discVal < 0 || discVal >= 100) {
      toast.warning('Elegí una categoría, cantidad mínima válida y porcentaje de descuento (0–99%)');
      return;
    }
    setApplyingBulk(true);
    try {
      const { data } = await api.patch<{ updatedCount: number }>('/products/wholesale-bulk', {
        categoryId: bulkCatId,
        wholesaleMinQty: minVal,
        discountPct: discVal,
      });
      toast.success(`Precio mayorista aplicado a ${data.updatedCount} producto(s)`);
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo aplicar en bloque');
    } finally {
      setApplyingBulk(false);
    }
  };

  const filteredWholesale = useMemo(() => {
    const q = wholesaleSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (wholesaleFilter === 'CONFIGURED' && !(p.wholesaleMinQty && p.wholesalePrice)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        (p.category?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, wholesaleSearch, wholesaleFilter]);

  const configuredCount = useMemo(
    () => products.filter((p) => p.wholesaleMinQty && p.wholesalePrice).length,
    [products],
  );

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center text-ivory/50 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando precios, medios de pago y cuotas...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Bloque 1: Descuentos y Recargos por Medio de Pago (sin signo menos) ── */}
      <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
              <Percent className="w-4 h-4 text-gold" />
              Descuentos y Recargos por Medio de Pago
            </h3>
            <p className="text-xs text-ivory/55 mt-0.5">
              Elegí si cada medio tiene <strong>Descuento</strong>, <strong>Sin ajuste</strong> o <strong>Recargo</strong>. No hace falta escribir signo menos.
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
            const r = rules[m.key] ?? { direction: 'NONE' as RuleDirection, pct: '0' };
            return (
              <div
                key={m.key}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-navy/40"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white/5 border border-ivory/10 flex items-center justify-center text-gold flex-shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ivory">{m.label}</p>
                    <p className="text-[11px] text-ivory/45 truncate">{m.hint}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="inline-flex rounded-xl bg-navy border border-ivory/15 p-0.5">
                    {([
                      { key: 'DISCOUNT' as const, label: 'Descuento', activeCls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
                      { key: 'NONE' as const, label: 'Sin ajuste', activeCls: 'bg-white/10 text-ivory border-ivory/20' },
                      { key: 'SURCHARGE' as const, label: 'Recargo', activeCls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
                    ]).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() =>
                          setRules((prev) => ({
                            ...prev,
                            [m.key]: {
                              direction: opt.key,
                              pct: opt.key === 'NONE' ? '0' : (r.pct === '0' || !r.pct ? '10' : r.pct),
                            },
                          }))
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                          r.direction === opt.key
                            ? opt.activeCls
                            : 'border-transparent text-ivory/50 hover:text-ivory'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {r.direction !== 'NONE' && (
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={300}
                        value={r.pct}
                        onChange={(e) =>
                          setRules((prev) => ({
                            ...prev,
                            [m.key]: { ...r, pct: e.target.value.replace('-', '') },
                          }))
                        }
                        className="w-20 bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
                      />
                      <span className="text-xs font-bold text-ivory/60">%</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Bloque 2: Planes de Cuotas (Crédito / QR) ── */}
      <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-gold" />
            Planes de Cuotas
          </h3>
          <p className="text-xs text-ivory/55 mt-0.5">
            Configurá planes de 1, 3, 6 o 12 cuotas con recargo financiero o sin interés para cobrar desde el POS.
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

      {/* ── Bloque 3: Precios Mayoristas (SOLO Comercio / Servicios, nunca Gastronomía) ── */}
      {!isGastronomy && (
        <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
                <Package className="w-4 h-4 text-gold" />
                Precios Mayoristas ({configuredCount} configurados)
              </h3>
              <p className="text-xs text-ivory/55 mt-0.5">
                Definí una cantidad o peso mínimo por producto (en su unidad: <code>u</code>, <code>kg</code>, <code>lt</code>). Al llegar a ese mínimo en el POS, baja solo al precio mayorista.
              </p>
            </div>

            <label className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl bg-navy/60 border border-ivory/15 cursor-pointer select-none">
              <Store className="w-3.5 h-3.5 text-gold" />
              <span className="text-xs font-semibold text-ivory/85">Mostrar en Tienda Online</span>
              <input
                type="checkbox"
                disabled={savingStoreToggle}
                checked={showWholesaleInStore}
                onChange={(e) => handleToggleStoreWholesale(e.target.checked)}
                className="w-4 h-4 accent-amber-400 cursor-pointer"
              />
            </label>
          </div>

          {/* Atajo en bloque por categoría */}
          {categories.length > 0 && (
            <form
              onSubmit={handleApplyCategoryBulk}
              className="rounded-xl bg-navy/40 border border-ivory/10 p-3 flex flex-wrap items-end gap-2.5"
            >
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[10px] font-semibold text-ivory/50 uppercase mb-1">
                  Aplicar rápido por categoría
                </label>
                <select
                  value={bulkCatId}
                  onChange={(e) => setBulkCatId(e.target.value)}
                  className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold/50"
                >
                  <option value="">Elegí una categoría...</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="w-24">
                <label className="block text-[10px] font-semibold text-ivory/50 uppercase mb-1">Mínimo</label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={bulkMinQty}
                  onChange={(e) => setBulkMinQty(e.target.value)}
                  className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
                />
              </div>
              <div className="w-24">
                <label className="block text-[10px] font-semibold text-ivory/50 uppercase mb-1">Desc. %</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="99"
                  value={bulkDiscPct}
                  onChange={(e) => setBulkDiscPct(e.target.value)}
                  className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
                />
              </div>
              <button
                type="submit"
                disabled={applyingBulk || !bulkCatId}
                className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-ivory/15 text-xs font-semibold text-ivory disabled:opacity-40 transition-colors"
              >
                {applyingBulk ? 'Aplicando...' : 'Aplicar a categoría'}
              </button>
            </form>
          )}

          {/* Buscador + filtro */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={wholesaleSearch}
                onChange={(e) => setWholesaleSearch(e.target.value)}
                placeholder="Buscar producto por nombre, SKU o categoría..."
                className="w-full bg-navy border border-ivory/15 rounded-xl pl-8 pr-3 py-2 text-xs text-ivory outline-none focus:border-gold/50"
              />
            </div>
            <div className="inline-flex rounded-xl bg-navy border border-ivory/15 p-0.5">
              <button
                type="button"
                onClick={() => setWholesaleFilter('ALL')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold ${
                  wholesaleFilter === 'ALL' ? 'bg-gold text-navy' : 'text-ivory/55 hover:text-ivory'
                }`}
              >
                Todos ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setWholesaleFilter('CONFIGURED')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold ${
                  wholesaleFilter === 'CONFIGURED' ? 'bg-gold text-navy' : 'text-ivory/55 hover:text-ivory'
                }`}
              >
                Con mayorista ({configuredCount})
              </button>
            </div>
          </div>

          {/* Tabla editable por producto */}
          <div className="max-h-[420px] overflow-auto border border-ivory/10 rounded-xl">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-navy z-10 border-b border-ivory/10">
                <tr>
                  <th className="text-left px-3 py-2.5 text-[11px] font-semibold text-ivory/55">Producto</th>
                  <th className="text-right px-3 py-2.5 text-[11px] font-semibold text-ivory/55">Precio actual</th>
                  <th className="text-left px-3 py-2.5 text-[11px] font-semibold text-ivory/55">Mínimo</th>
                  <th className="text-left px-3 py-2.5 text-[11px] font-semibold text-ivory/55">Precio mayorista ($)</th>
                  <th className="text-center px-3 py-2.5 text-[11px] font-semibold text-ivory/55">Descuento</th>
                  <th className="text-right px-3 py-2.5 text-[11px] font-semibold text-ivory/55"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory/5">
                {filteredWholesale.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-ivory/45">
                      No se encontraron productos para esa búsqueda.
                    </td>
                  </tr>
                ) : (
                  filteredWholesale.slice(0, 80).map((p) => {
                    const d = drafts[p.id] ?? { minQty: '', price: '' };
                    const unitLabel = p.sellByWeight ? (p.unit || 'kg') : (p.unit || 'u');
                    const normalPrice = Number(p.price);
                    const draftPriceNum = d.price.trim() !== '' ? Number(d.price) : NaN;
                    const discountPct =
                      Number.isFinite(draftPriceNum) && draftPriceNum > 0 && normalPrice > 0
                        ? ((normalPrice - draftPriceNum) / normalPrice) * 100
                        : null;
                    const isDirty =
                      d.minQty !== (p.wholesaleMinQty != null ? String(Number(p.wholesaleMinQty)) : '') ||
                      d.price !== (p.wholesalePrice != null ? String(Number(p.wholesalePrice)) : '');
                    return (
                      <tr key={p.id} className="hover:bg-white/[0.02]">
                        <td className="px-3 py-2">
                          <p className="font-semibold text-ivory truncate max-w-[220px]">{p.name}</p>
                          <p className="text-[10px] text-ivory/40">
                            {p.category?.name || 'Sin categoría'}
                            {p.sku ? ` · ${p.sku}` : ''} · Unidad: {unitLabel}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-ivory/75 tabular-nums whitespace-nowrap">
                          {fmtARS(normalPrice)}
                          <span className="text-[10px] text-ivory/40">/{unitLabel}</span>
                        </td>
                        <td className="px-3 py-2">
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              placeholder="ej: 6"
                              value={d.minQty}
                              onChange={(e) =>
                                setDrafts((prev) => ({ ...prev, [p.id]: { ...d, minQty: e.target.value } }))
                              }
                              className="w-20 bg-navy border border-ivory/15 rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
                            />
                            <span className="text-[10px] text-ivory/50">{unitLabel}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="ej: 1900"
                            value={d.price}
                            onChange={(e) =>
                              setDrafts((prev) => ({ ...prev, [p.id]: { ...d, price: e.target.value } }))
                            }
                            className="w-28 bg-navy border border-ivory/15 rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
                          />
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap">
                          {discountPct === null ? (
                            <span className="text-ivory/30">—</span>
                          ) : discountPct > 0.05 ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                              -{discountPct.toFixed(1).replace(/\.0$/, '')}%
                            </span>
                          ) : discountPct < -0.05 ? (
                            <span
                              title="El precio mayorista es mayor al precio actual"
                              className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            >
                              +{Math.abs(discountPct).toFixed(1).replace(/\.0$/, '')}%
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/5 text-ivory/50">
                              0%
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            disabled={savingProductId === p.id || !isDirty}
                            onClick={() => handleSaveProductWholesale(p)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                              isDirty
                                ? 'bg-gold text-navy hover:bg-gold-light'
                                : 'bg-white/5 text-ivory/35 cursor-not-allowed'
                            }`}
                          >
                            {savingProductId === p.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Check className="w-3 h-3" />
                            )}
                            Guardar
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
