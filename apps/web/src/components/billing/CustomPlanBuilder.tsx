'use client';

import { useState, useMemo } from 'react';
import { Sliders, Check, Info, MessageCircle, ArrowRight, Search } from 'lucide-react';
import {
  DEFAULT_PRICING,
  SUPPORT_WHATSAPP_URL,
  getDynamicCustomModules,
  resolveCustomDependencies,
  getDependentsOf,
  computeCustomMonthlyPrice,
  fmtARS,
  type PlatformPricingData,
  type PricingAudience,
} from '@/lib/plan-catalog';

interface CustomPlanBuilderProps {
  pricing?: PlatformPricingData;
  initialModules?: string[];
  billingCycle?: 'MONTHLY' | 'ANNUAL';
  audience?: PricingAudience;
  ctaLabel?: string;
  onSelectCustomPlan: (modules: string[], monthlyPrice: number) => void;
}

export default function CustomPlanBuilder({
  pricing = DEFAULT_PRICING,
  initialModules = [],
  billingCycle = 'MONTHLY',
  audience,
  ctaLabel = 'Contratar Plan Personalizado',
  onSelectCustomPlan,
}: CustomPlanBuilderProps) {
  const dynamicModules = useMemo(() => getDynamicCustomModules(pricing), [pricing]);
  const [selected, setSelected] = useState<string[]>(() => resolveCustomDependencies(initialModules, dynamicModules).resolved);
  const [depNotice, setDepNotice] = useState<string | null>(null);
  const [moduleSearch, setModuleSearch] = useState('');
  const [showAllHybrid, setShowAllHybrid] = useState(false);

  const labelByKey = useMemo(
    () => new Map(dynamicModules.map((m) => [m.key, m.label])),
    [dynamicModules],
  );

  const audienceModules = useMemo(() => {
    if (!audience || showAllHybrid) return dynamicModules;
    return dynamicModules.filter(
      (m) => !m.audience || m.audience === 'BOTH' || m.audience === audience || selected.includes(m.key),
    );
  }, [dynamicModules, audience, showAllHybrid, selected]);

  const filteredModules = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!q) return audienceModules;
    return audienceModules.filter((m) => {
      const hay = `${m.label} ${m.desc} ${m.group}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return hay.includes(q);
    });
  }, [audienceModules, moduleSearch]);

  const groups = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const m of filteredModules) {
      if (!seen.has(m.group)) {
        seen.add(m.group);
        list.push(m.group);
      }
    }
    return list;
  }, [filteredModules]);

  const toggleModule = (key: string) => {
    setDepNotice(null);
    const isOn = selected.includes(key);
    if (isOn) {
      const dependents = getDependentsOf(key, selected, dynamicModules);
      if (dependents.length > 0) {
        const depNames = dependents.map((d) => labelByKey.get(d) ?? d).join(', ');
        const toRemove = new Set<string>([key]);
        let changed = true;
        while (changed) {
          changed = false;
          for (const opt of dynamicModules) {
            if (!toRemove.has(opt.key) && (opt.requires ?? []).some((r) => toRemove.has(r))) {
              if (selected.includes(opt.key)) {
                toRemove.add(opt.key);
                changed = true;
              }
            }
          }
        }
        setSelected((prev) => prev.filter((k) => !toRemove.has(k)));
        setDepNotice(`Se desactivó también ${depNames} porque depende de ${labelByKey.get(key) ?? key}.`);
      } else {
        setSelected((prev) => prev.filter((k) => k !== key));
      }
      return;
    }

    const { resolved, autoAdded } = resolveCustomDependencies([...selected, key], dynamicModules);
    setSelected(resolved);
    if (autoAdded.length > 0) {
      const addedNames = autoAdded.map((k) => labelByKey.get(k) ?? k).join(', ');
      setDepNotice(`Dependencia automática: se agregó ${addedNames} (requerido por ${labelByKey.get(key) ?? key}).`);
    }
  };

  const monthlyTotal = computeCustomMonthlyPrice(selected, pricing);
  const effectiveMonthly = billingCycle === 'ANNUAL' ? Math.round(monthlyTotal * 0.8) : monthlyTotal;
  const betterPlanHint =
    monthlyTotal >= pricing.plans.PRO
      ? { name: 'Pro', price: pricing.plans.PRO }
      : monthlyTotal >= pricing.plans.PLUS
        ? { name: 'Plus', price: pricing.plans.PLUS }
        : null;

  const whatsappText = encodeURIComponent(
    `Hola! Tengo una consulta sobre el Plan Personalizado (${selected.length > 0 ? selected.map((k) => labelByKey.get(k) ?? k).join(', ') : 'base'} · ${fmtARS(monthlyTotal)}/mes).`,
  );

  return (
    <div className="rounded-2xl bg-navy-light border border-gold/25">
      <div className="px-5 py-4 rounded-t-2xl border-b border-gold/15 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-gold/10 to-transparent">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold shrink-0">
            <Sliders className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-ivory">Plan Personalizado — Armá tu sistema a medida</h3>
            <p className="text-xs text-ivory/55">
              {audience === 'RETAIL' && !showAllHybrid
                ? `Base de plataforma ${fmtARS(pricing.plans.CUSTOM_BASE)}/mes (Configuración y WebApp Offline) + elegí solo los módulos que necesitás.`
                : `Base de plataforma ${fmtARS(pricing.plans.CUSTOM_BASE)}/mes (incluye Carta QR, Configuración y WebApp Offline) + elegí solo los módulos que necesitás.`}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-[11px] text-ivory/50 uppercase font-semibold">Total estimado</p>
          <p className="text-2xl font-extrabold text-gold tabular-nums">
            {fmtARS(effectiveMonthly)}
            <span className="text-xs font-normal text-ivory/50">/mes</span>
          </p>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {depNotice && (
          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-sky-500/10 border border-sky-400/30 text-xs text-sky-200">
            <Info className="w-4 h-4 text-sky-400 shrink-0" />
            <span>{depNotice}</span>
          </div>
        )}

        {betterPlanHint && (
          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-400/35 text-xs text-amber-200">
            <Sliders className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Tip de ahorro:</strong> por {fmtARS(betterPlanHint.price)}/mes te conviene el{' '}
              <strong>Plan {betterPlanHint.name}</strong> y te llevás todo incluido.
            </span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ivory/40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={moduleSearch}
              onChange={(e) => setModuleSearch(e.target.value)}
              placeholder={`Buscar entre ${audienceModules.length} módulos disponibles (ej: ARCA, WhatsApp, compras...)`}
              className="w-full bg-navy/70 border border-ivory/15 focus:border-gold/50 rounded-xl pl-10 pr-4 py-2 text-xs text-ivory placeholder-ivory/35 outline-none"
            />
          </div>
          {audience && (
            <button
              type="button"
              onClick={() => setShowAllHybrid((v) => !v)}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                showAllHybrid
                  ? 'bg-gold/15 border-gold/45 text-gold'
                  : 'bg-white/[0.04] hover:bg-white/[0.08] border-ivory/15 text-ivory/70 hover:text-ivory'
              }`}
              title="Mostrá módulos de Gastronomía y Comercio juntos si tu negocio es híbrido (ej. pádel + bar, vinoteca + mesas)"
            >
              {showAllHybrid ? `Híbrido: mostrando los ${dynamicModules.length}` : 'Ver todos (negocio híbrido)'}
            </button>
          )}
        </div>

        <div className="space-y-4">
          {groups.map((group) => {
            const items = filteredModules.filter((m) => m.group === group);
            return (
              <div key={group} className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gold/80">{group}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {items.map((mod) => {
                    const checked = selected.includes(mod.key);
                    const price = pricing.modules[mod.key] ?? mod.defaultPrice;
                    const reqLabels = (mod.requires ?? []).map((r) => labelByKey.get(r) ?? r);
                    return (
                      <button
                        key={mod.key}
                        type="button"
                        onClick={() => toggleModule(mod.key)}
                        className={`text-left p-3 rounded-xl border transition-all flex items-start justify-between gap-3 ${
                          checked
                            ? 'bg-gold/12 border-gold/50 shadow-sm'
                            : 'bg-navy/60 border-ivory/10 hover:border-gold/30'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                              checked
                                ? 'bg-gold border-gold text-navy'
                                : 'bg-white/5 border-ivory/25 text-transparent'
                            }`}
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-ivory leading-snug">{mod.label}</p>
                            <p className="text-[11px] text-ivory/50 mt-0.5 leading-snug">{mod.desc}</p>
                            {reqLabels.length > 0 && (
                              <p className="text-[10px] text-sky-300/80 mt-1">
                                Requiere: {reqLabels.join(' + ')}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="text-xs font-extrabold text-gold tabular-nums whitespace-nowrap shrink-0">
                          +{fmtARS(price)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Barra sticky flotante con total en vivo mientras scrolleás */}
        <div className="sticky bottom-3 z-30 mt-4 rounded-xl bg-[#0d1424]/95 backdrop-blur-md border border-gold/40 shadow-2xl shadow-black/50 px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <div>
              <p className="text-[10px] uppercase tracking-wider font-semibold text-ivory/50">
                Total estimado · {selected.length === 0 ? 'Solo base' : `Base + ${selected.length} ${selected.length === 1 ? 'módulo' : 'módulos'}`}
              </p>
              <div className="flex items-baseline gap-2 flex-wrap">
                <p className="text-xl sm:text-2xl font-extrabold text-gold tabular-nums leading-tight">
                  {fmtARS(effectiveMonthly)}
                  <span className="text-xs font-normal text-ivory/50">/mes</span>
                </p>
                {betterPlanHint && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/35 text-amber-200">
                    Tip: Plan {betterPlanHint.name} ({fmtARS(betterPlanHint.price)}/mes) incluye todo
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={`${SUPPORT_WHATSAPP_URL}?text=${whatsappText}`}
              target="_blank"
              rel="noopener noreferrer"
              title="¿Tenés dudas? Escribinos por WhatsApp"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold transition-colors shrink-0"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="hidden md:inline">WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => onSelectCustomPlan(selected, monthlyTotal)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-xs sm:text-sm shadow-lg shadow-gold/20 transition-colors"
            >
              <span>{ctaLabel}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
