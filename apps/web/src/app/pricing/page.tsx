'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Check, ArrowRight, Store, QrCode, Zap, Building2, Crown, MessageCircle,
} from 'lucide-react';
import {
  DEFAULT_PRICING,
  SUPPORT_WHATSAPP_URL,
  buildPlanTiers,
  fetchLivePricing,
  fmtARS,
  type PlatformPricingData,
  type PlanTierUI,
} from '@/lib/plan-catalog';
import CustomPlanBuilder from '@/components/billing/CustomPlanBuilder';
import BankTransferModal from '@/components/billing/BankTransferModal';

const TIER_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  MENU_ONLY: QrCode,
  BASIC: Building2,
  PLUS: Zap,
  PRO: Crown,
};

export default function PricingPage() {
  const [pricing, setPricing] = useState<PlatformPricingData>(DEFAULT_PRICING);
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'annual'>('monthly');
  const [checkoutModal, setCheckoutModal] = useState<{
    plan: PlanTierUI;
    customModules?: string[];
  } | null>(null);

  useEffect(() => {
    fetchLivePricing().then(setPricing);
  }, []);

  const fixedTiers = buildPlanTiers(pricing).filter((t) => t.key !== 'CUSTOM');
  const billingCycle = billingPeriod === 'annual' ? 'ANNUAL' : 'MONTHLY';

  return (
    <div className="min-h-screen bg-navy text-ivory">
      <nav className="flex items-center justify-between px-6 py-4 max-w-6xl mx-auto">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-gold/15 border border-gold/30 rounded-xl flex items-center justify-center">
            <Store className="w-4 h-4 text-gold" />
          </div>
          <span className="font-bold text-ivory text-sm tracking-tight">Sistema Modular</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link href="/login" className="text-sm text-ivory/50 hover:text-ivory transition-colors">Iniciar sesión</Link>
          <Link href="/signup" className="flex items-center gap-1.5 text-sm font-semibold bg-gold hover:bg-gold-light text-navy px-4 py-2 rounded-xl transition-colors">
            Registrarse <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </nav>

      <section className="max-w-4xl mx-auto px-6 pt-12 pb-8 text-center">
        <h1 className="text-4xl sm:text-5xl font-extrabold text-ivory leading-tight mb-4">
          Elegí el plan <span className="text-gold">perfecto</span><br /> para tu negocio
        </h1>
        <p className="text-base sm:text-lg text-ivory/55 max-w-2xl mx-auto">
          Desde una carta digital QR para tu restaurante hasta un sistema POS completo con vendedores, facturación ARCA y sucursales — o armá tu propio plan módulo por módulo.
        </p>

        <div className="inline-flex items-center gap-2 bg-white/5 border border-gold/15 rounded-full p-1 mt-7">
          <button
            type="button"
            onClick={() => setBillingPeriod('monthly')}
            className={`px-5 py-2 rounded-full text-sm font-semibold transition-all ${
              billingPeriod === 'monthly'
                ? 'bg-gold text-navy shadow-lg shadow-gold/20'
                : 'text-ivory/55 hover:text-ivory'
            }`}
          >
            Mensual
          </button>
          <button
            type="button"
            onClick={() => setBillingPeriod('annual')}
            className={`px-5 py-2 rounded-full text-sm font-semibold transition-all ${
              billingPeriod === 'annual'
                ? 'bg-gold text-navy shadow-lg shadow-gold/20'
                : 'text-ivory/55 hover:text-ivory'
            }`}
          >
            <span className="flex items-center gap-1.5">
              Anual
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                billingPeriod === 'annual' ? 'bg-navy/30 text-navy' : 'bg-emerald-500/15 text-emerald-300'
              }`}>
                -20%
              </span>
            </span>
          </button>
        </div>
      </section>

      {/* 4 Planes fijos */}
      <section className="max-w-6xl mx-auto px-6 pb-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {fixedTiers.map((tier) => {
            const Icon = TIER_ICONS[tier.key] ?? Store;
            const displayPrice = billingPeriod === 'annual' ? tier.annualPrice : tier.monthlyPrice;
            return (
              <div
                key={tier.key}
                className={`relative rounded-2xl p-6 flex flex-col justify-between border transition-all ${
                  tier.recommended
                    ? 'bg-gradient-to-b from-gold/12 to-navy-light border-gold/45 shadow-xl shadow-gold/10'
                    : 'bg-navy-light border-ivory/10 hover:border-gold/30'
                }`}
              >
                {tier.recommended && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-gold text-navy text-[10px] font-extrabold uppercase tracking-wider">
                    Recomendado
                  </span>
                )}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="w-10 h-10 rounded-xl bg-gold/10 border border-gold/25 flex items-center justify-center text-gold">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${tier.badgeClass}`}>
                      {tier.maxUsersLabel}
                    </span>
                  </div>
                  <h2 className="text-xl font-extrabold text-ivory">{tier.name}</h2>
                  <p className="text-xs text-ivory/50 mt-1 min-h-[34px]">{tier.description}</p>

                  <div className="my-5 pb-5 border-b border-ivory/10">
                    <div className="flex items-baseline gap-1">
                      <span className="text-3xl font-extrabold text-gold tabular-nums">
                        {fmtARS(displayPrice)}
                      </span>
                      <span className="text-xs text-ivory/45">/mes</span>
                    </div>
                    {billingPeriod === 'annual' && (
                      <p className="text-[11px] text-emerald-400 mt-1">
                        Facturado anualmente ({fmtARS(displayPrice * 12)})
                      </p>
                    )}
                  </div>

                  <ul className="space-y-2.5 mb-6">
                    {tier.features.map((f, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs text-ivory/80 leading-snug">
                        <Check className="w-3.5 h-3.5 text-gold shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => setCheckoutModal({ plan: tier })}
                  className={`w-full py-2.5 rounded-xl text-xs font-extrabold transition-colors ${
                    tier.recommended
                      ? 'bg-gold hover:bg-gold-light text-navy shadow-lg shadow-gold/20'
                      : 'bg-white/10 hover:bg-gold hover:text-navy text-ivory'
                  }`}
                >
                  Elegir {tier.name}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Plan 5: Personalizado módulo por módulo */}
      <section className="max-w-6xl mx-auto px-6 pb-16">
        <CustomPlanBuilder
          pricing={pricing}
          billingCycle={billingCycle}
          ctaLabel="Contratar ahora"
          onSelectCustomPlan={(modules, monthlyPrice) => {
            const customTier: PlanTierUI = {
              key: 'CUSTOM',
              name: 'Personalizado',
              tagline: `${modules.length} módulo(s) elegidos`,
              description: 'Plan armado a medida',
              monthlyPrice,
              annualPrice: Math.round(monthlyPrice * 0.8),
              maxUsersLabel: modules.includes('hasHR') ? 'Hasta 6 vendedores' : '1 usuario',
              badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
              features: [],
            };
            setCheckoutModal({ plan: customTier, customModules: modules });
          }}
        />

        <div className="mt-8 text-center">
          <a
            href={`${SUPPORT_WHATSAPP_URL}?text=${encodeURIComponent('Hola! Quiero asesoramiento para elegir un plan de Sistema Modular.')}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300 hover:text-emerald-200 underline"
          >
            <MessageCircle className="w-4 h-4" />
            ¿Necesitás ayuda para elegir? Hablá con nosotros por WhatsApp (+54 9 11 7814-9813)
          </a>
        </div>
      </section>

      {checkoutModal && (
        <BankTransferModal
          mode="signup"
          plan={checkoutModal.plan}
          customModules={checkoutModal.customModules}
          billingCycle={billingCycle}
          onClose={() => setCheckoutModal(null)}
        />
      )}
    </div>
  );
}
