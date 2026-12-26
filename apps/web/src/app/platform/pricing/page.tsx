'use client';

import { useState, useEffect } from 'react';
import { DollarSign, Save, Loader2, RotateCcw, Sliders } from 'lucide-react';
import { toast } from 'sonner';
import platformApi from '@/lib/platformApi';
import {
  DEFAULT_PRICING,
  getDynamicCustomModules,
  fmtARS,
  type PlatformPricingData,
} from '@/lib/plan-catalog';

const FIXED_PLAN_FIELDS: Array<{
  key: keyof PlatformPricingData['plans'];
  title: string;
  subtitle: string;
}> = [
  { key: 'MENU_ONLY', title: 'Plan Menú QR', subtitle: 'Solo carta digital pública en modo lectura' },
  { key: 'BASIC', title: 'Plan Inicial (Básico)', subtitle: 'POS + Caja + Inventario para 1 usuario' },
  { key: 'PLUS', title: 'Plan Profesional (Plus)', subtitle: 'Vendedores (hasta 6), Pedidos Online, Mesas y ARCA' },
  { key: 'PRO', title: 'Plan Empresarial (Pro)', subtitle: 'Usuarios ilimitados, P&L, WhatsApp y Franquicias' },
  { key: 'CUSTOM_BASE', title: 'Base Plan Personalizado', subtitle: 'Costo base antes de sumar módulos elegidos' },
];

const GROUPS = [
  'Operación y Ventas',
  'Personal y Fiscal',
  'Clientes y Compras',
  'Analítica y Expansión',
] as const;

export default function PlatformPricingPage() {
  const [pricing, setPricing] = useState<PlatformPricingData>(DEFAULT_PRICING);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    platformApi
      .get<PlatformPricingData>('/platform/pricing')
      .then(({ data }) => {
        if (data?.plans && data?.modules) setPricing(data);
      })
      .catch(() => toast.error('No se pudieron cargar los precios actuales'))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const { data } = await platformApi.put<PlatformPricingData>('/platform/pricing', pricing);
      setPricing(data);
      toast.success('Precios actualizados · Ya se reflejan en /pricing y en Configuración de los comercios');
    } catch {
      toast.error('Error al guardar precios');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-ivory/50 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-gold" /> Cargando precios...
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-ivory flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-gold" />
            Editor de Precios
          </h1>
          <p className="text-xs text-ivory/55 mt-0.5">
            Modificá únicamente los valores mensuales en ARS de los 5 planes y de cada módulo del Plan Personalizado. Las funcionalidades de cada plan se mantienen fijas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPricing(DEFAULT_PRICING)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restaurar sugeridos
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Guardar precios
          </button>
        </div>
      </div>

      {/* 1. Precios de los 4 planes fijos + base Personalizado */}
      <div className="rounded-2xl bg-navy-light border border-gold/20 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10 flex items-center gap-2">
          <DollarSign className="w-4 h-4 text-gold" />
          <h2 className="text-sm font-bold text-ivory">Planes fijos y base Personalizado (ARS / mes)</h2>
        </div>
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {FIXED_PLAN_FIELDS.map((field) => {
            const val = pricing.plans[field.key];
            return (
              <div
                key={field.key}
                className="rounded-xl bg-navy/70 border border-ivory/10 p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ivory">{field.title}</p>
                  <p className="text-[11px] text-ivory/45 mt-0.5">{field.subtitle}</p>
                  <p className="text-[10px] text-emerald-400/80 mt-1">
                    Anual (-20%): {fmtARS(Math.round(val * 0.8))}/mes
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs text-ivory/45 font-bold">$</span>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    value={val}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        plans: {
                          ...prev.plans,
                          [field.key]: Math.max(0, Math.round(Number(e.target.value) || 0)),
                        },
                      }))
                    }
                    className="w-28 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2.5 py-2 text-sm text-gold font-extrabold font-mono text-right outline-none"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Precios individuales de módulos del Plan Personalizado */}
      <div className="rounded-2xl bg-navy-light border border-gold/20 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10 flex items-center gap-2">
          <Sliders className="w-4 h-4 text-gold" />
          <h2 className="text-sm font-bold text-ivory">Precios por módulo — Plan Personalizado (ARS / mes)</h2>
        </div>
        <div className="p-5 space-y-5">
          {(() => {
            const dynamicModules = getDynamicCustomModules(pricing);
            const dynamicGroups = Array.from(new Set(dynamicModules.map((m) => m.group)));
            return dynamicGroups.map((group) => {
              const items = dynamicModules.filter((m) => m.group === group);
              return (
                <div key={group} className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gold/80">{group}</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {items.map((mod) => (
                      <div
                        key={mod.key}
                        className="rounded-xl bg-navy/60 border border-ivory/10 px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-ivory truncate">{mod.label}</p>
                          <p className="text-[10px] text-ivory/45 truncate">{mod.desc}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-xs text-ivory/45">+$</span>
                          <input
                            type="number"
                            min={0}
                            step={500}
                            value={pricing.modules[mod.key] ?? mod.defaultPrice}
                            onChange={(e) =>
                              setPricing((prev) => ({
                                ...prev,
                                modules: {
                                  ...prev.modules,
                                  [mod.key]: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                },
                              }))
                            }
                            className="w-24 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2 py-1.5 text-xs text-gold font-bold font-mono text-right outline-none"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            });
          })()}
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Guardar todos los precios
        </button>
      </div>
    </div>
  );
}
