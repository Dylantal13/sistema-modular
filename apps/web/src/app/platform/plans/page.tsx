'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Package, DollarSign, Users, Check, Loader2, ArrowRight, SlidersHorizontal, X, Save, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import platformApi from '@/lib/platformApi';
import {
  DEFAULT_PRICING,
  buildPlanTiers,
  getDynamicCustomModules,
  fmtARS,
  type PlatformPricingData,
} from '@/lib/plan-catalog';

const BASE_MODULE_EXTRAS = [
  { key: 'hasMenu', label: 'Carta Digital QR', desc: 'Carta pública con QR y catálogo online base.', group: 'Base de Plataforma', audience: 'GASTRONOMY' as const },
  { key: 'hasReturns', label: 'Devoluciones y Cambios', desc: 'Gestión de notas de crédito internas y reingreso de stock.', group: 'Operación y Ventas', audience: 'BOTH' as const },
  { key: 'hasStats', label: 'Estadísticas y Reportes', desc: 'Dashboard de ventas, productos más vendidos y métricas.', group: 'Operación y Ventas', audience: 'BOTH' as const },
  { key: 'hasBarcodeScanner', label: 'Lector de Códigos de Barras', desc: 'Soporte para escáner USB y generación de etiquetas.', group: 'Operación y Ventas', audience: 'RETAIL' as const },
  { key: 'hasMobileApp', label: 'App Mobile (PWA)', desc: 'Acceso optimizado desde celular e instalación PWA.', group: 'Base de Plataforma', audience: 'BOTH' as const },
  { key: 'hasNotifications', label: 'Alertas y Notificaciones', desc: 'Avisos en tiempo real de stock bajo, pedidos y caja.', group: 'Analítica y Expansión', audience: 'BOTH' as const },
];

type FixedPlanKey = 'MENU_ONLY' | 'BASIC' | 'PLUS' | 'PRO';

export default function PlatformPlansPage() {
  const [pricing, setPricing] = useState<PlatformPricingData>(DEFAULT_PRICING);
  const [countsByPlan, setCountsByPlan] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  // Modal de edición dinámica de módulos por plan
  const [editingPlan, setEditingPlan] = useState<{ key: FixedPlanKey; name: string } | null>(null);
  const [selectedMods, setSelectedMods] = useState<string[]>([]);
  const [syncExisting, setSyncExisting] = useState(false);
  const [savingMods, setSavingMods] = useState(false);

  const loadData = () => {
    setLoading(true);
    Promise.all([
      platformApi.get<PlatformPricingData>('/platform/pricing').catch(() => ({ data: DEFAULT_PRICING })),
      platformApi.get<{ tenantCountByPlan?: Array<{ plan: string; count: number }> }>('/platform/stats').catch(() => ({ data: { tenantCountByPlan: [] } })),
    ])
      .then(([pRes, sRes]) => {
        if (pRes.data?.plans && pRes.data?.modules) setPricing(pRes.data);
        const map: Record<string, number> = {};
        for (const item of sRes.data?.tenantCountByPlan ?? []) {
          map[item.plan] = item.count;
        }
        setCountsByPlan(map);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, []);

  const allBankModules = (() => {
    const dynamic = getDynamicCustomModules(pricing);
    const seen = new Set(dynamic.map((m) => m.key));
    const extras = BASE_MODULE_EXTRAS.filter((m) => !seen.has(m.key));
    return [...extras, ...dynamic];
  })();

  const openEditModules = (key: FixedPlanKey, name: string) => {
    const current = pricing.planModules?.[key] ?? [];
    setSelectedMods(current);
    setSyncExisting(false);
    setEditingPlan({ key, name });
  };

  const toggleMod = (modKey: string) => {
    setSelectedMods((prev) => (prev.includes(modKey) ? prev.filter((k) => k !== modKey) : [...prev, modKey]));
  };

  const handleSavePlanModules = async () => {
    if (!editingPlan) return;
    if (selectedMods.length === 0) {
      toast.error('Seleccioná al menos un módulo para este plan');
      return;
    }
    setSavingMods(true);
    try {
      const { data } = await platformApi.put<{ ok: boolean; pricing: PlatformPricingData; syncedCount: number }>(
        `/platform/plans/${editingPlan.key}/modules`,
        { modules: selectedMods, syncExistingTenants: syncExisting },
      );
      if (data?.pricing) setPricing(data.pricing);
      toast.success(
        syncExisting
          ? `Módulos de Plan ${editingPlan.name} guardados y sincronizados en ${data.syncedCount} cliente(s)`
          : `Módulos de Plan ${editingPlan.name} actualizados`,
      );
      setEditingPlan(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudieron guardar los módulos del plan');
    } finally {
      setSavingMods(false);
    }
  };

  const tiers = buildPlanTiers(pricing);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-ivory/50 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-gold" /> Cargando planes...
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-ivory flex items-center gap-2">
            <Package className="w-5 h-5 text-gold" />
            Planes del Sistema (5 Tiers)
          </h1>
          <p className="text-xs text-ivory/55 mt-0.5">
            Resumen oficial de los 5 planes vigentes y cantidad de clientes reales en cada uno. Para cambiar valores, usá el Editor de Precios.
          </p>
        </div>
        <Link
          href="/platform/pricing"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
        >
          <DollarSign className="w-3.5 h-3.5" />
          Editar precios
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <div className="rounded-2xl bg-navy-light border border-gold/15 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10 text-[11px] uppercase tracking-wider text-ivory/45">
                <th className="text-left px-5 py-3.5">Plan</th>
                <th className="text-left px-5 py-3.5">Mensual</th>
                <th className="text-left px-5 py-3.5">Anual (-20%)</th>
                <th className="text-left px-5 py-3.5">Clientes reales</th>
                <th className="text-left px-5 py-3.5">Usuarios</th>
                <th className="text-left px-5 py-3.5">Módulos incluidos</th>
                <th className="text-right px-5 py-3.5">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gold/5">
              {tiers.map((tier) => {
                const count = countsByPlan[tier.key] ?? 0;
                const isFixed = tier.key !== 'CUSTOM';
                const assignedMods = isFixed ? (pricing.planModules?.[tier.key as FixedPlanKey] ?? []) : [];
                return (
                  <tr key={tier.key} className="hover:bg-white/[0.02] transition-colors align-top">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-2.5 py-0.5 rounded-lg border text-xs font-bold ${tier.badgeClass}`}>
                          Plan {tier.shortName || tier.name}
                        </span>
                        {tier.recommended && (
                          <span className="px-2 py-0.5 rounded-full bg-gold/20 text-gold text-[10px] font-bold uppercase">
                            Recomendado
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-ivory/50 mt-1 max-w-xs">{tier.tagline}</p>
                    </td>
                    <td className="px-5 py-4 font-extrabold text-ivory tabular-nums whitespace-nowrap">
                      {tier.key === 'CUSTOM' ? `Desde ${fmtARS(tier.monthlyPrice)}` : fmtARS(tier.monthlyPrice)}
                    </td>
                    <td className="px-5 py-4 text-emerald-400 font-semibold tabular-nums whitespace-nowrap">
                      {tier.key === 'CUSTOM' ? `Desde ${fmtARS(tier.annualPrice)}` : fmtARS(tier.annualPrice)}
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ivory">
                        <Users className="w-3.5 h-3.5 text-gold/80" />
                        {count}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs text-ivory/75 whitespace-nowrap">
                      {tier.maxUsersLabel}
                    </td>
                    <td className="px-5 py-4">
                      {isFixed ? (
                        <div className="space-y-1.5 max-w-md">
                          <span className="inline-block px-2 py-0.5 rounded-md bg-gold/15 text-gold text-[11px] font-bold">
                            {assignedMods.length} módulos configurados
                          </span>
                          <ul className="space-y-1">
                            {tier.features.slice(0, 2).map((f) => (
                              <li key={f} className="flex items-start gap-1.5 text-[11px] text-ivory/65">
                                <Check className="w-3 h-3 text-gold shrink-0 mt-0.5" />
                                <span>{f}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <p className="text-[11px] text-ivory/60 max-w-xs">
                          Módulos 100% a medida por cliente (elegidos en su ficha o al darlo de alta).
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right whitespace-nowrap">
                      {isFixed ? (
                        <button
                          type="button"
                          onClick={() => openEditModules(tier.key as FixedPlanKey, tier.name)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-bold text-gold transition-colors"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          Editar módulos
                        </button>
                      ) : (
                        <span className="text-[11px] text-ivory/40 italic">Por cliente</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Banco dinámico de módulos por plan */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-2xl bg-navy border border-ivory/15 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h2 className="text-base font-bold text-ivory">
                  Módulos incluidos — Plan {editingPlan.name}
                </h2>
                <p className="text-xs text-ivory/50">
                  Elegí del banco de módulos qué herramientas incluye este plan ({selectedMods.length} seleccionados).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {allBankModules.map((mod) => {
                  const active = selectedMods.includes(mod.key);
                  return (
                    <label
                      key={mod.key}
                      className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                        active
                          ? 'bg-gold/10 border-gold/40 text-ivory'
                          : 'bg-navy-light border-ivory/15 text-ivory/65 hover:border-ivory/30'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggleMod(mod.key)}
                        className="mt-0.5 accent-gold rounded shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold leading-snug">{mod.label}</span>
                          {mod.audience === 'GASTRONOMY' && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 text-[9px] font-bold uppercase">
                              Gastro
                            </span>
                          )}
                          {mod.audience === 'RETAIL' && (
                            <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 text-[9px] font-bold uppercase">
                              Comercio
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-ivory/50 leading-snug mt-0.5">{mod.desc}</p>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncExisting}
                    onChange={(e) => setSyncExisting(e.target.checked)}
                    className="mt-0.5 accent-gold rounded shrink-0"
                  />
                  <div className="text-xs text-ivory/90">
                    <span className="font-bold">Sincronizar también a los clientes activos en Plan {editingPlan.name}</span>
                    <p className="text-[11px] text-ivory/60 mt-0.5">
                      Actualiza sus permisos de módulos automáticamente según esta selección.
                    </p>
                  </div>
                </label>
                <p className="flex items-center gap-1.5 text-[11px] text-emerald-300 font-medium pl-6">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  Bloquear un módulo jamás borra información del cliente: sus datos quedan intactos en la base de datos.
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-ivory/10 flex items-center justify-end gap-2 shrink-0 bg-navy-light/50">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingMods}
                onClick={handleSavePlanModules}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
              >
                {savingMods ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Guardar módulos del plan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
