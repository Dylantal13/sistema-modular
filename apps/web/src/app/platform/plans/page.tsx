'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Package, DollarSign, Users, Check, Loader2, ArrowRight } from 'lucide-react';
import platformApi from '@/lib/platformApi';
import {
  DEFAULT_PRICING,
  buildPlanTiers,
  fmtARS,
  type PlatformPricingData,
} from '@/lib/plan-catalog';

export default function PlatformPlansPage() {
  const [pricing, setPricing] = useState<PlatformPricingData>(DEFAULT_PRICING);
  const [countsByPlan, setCountsByPlan] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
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
  }, []);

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
                <th className="text-left px-5 py-3.5">Alcance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gold/5">
              {tiers.map((tier) => {
                const count = countsByPlan[tier.key] ?? 0;
                return (
                  <tr key={tier.key} className="hover:bg-white/[0.02] transition-colors align-top">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-2.5 py-0.5 rounded-lg border text-xs font-bold ${tier.badgeClass}`}>
                          {tier.name}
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
                      <ul className="space-y-1 max-w-md">
                        {tier.features.slice(0, 3).map((f) => (
                          <li key={f} className="flex items-start gap-1.5 text-[11px] text-ivory/70">
                            <Check className="w-3 h-3 text-gold shrink-0 mt-0.5" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
