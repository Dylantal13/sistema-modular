'use client';

import { useState, useEffect, Suspense } from 'react';
import {
  Store, ArrowLeft, ArrowRight, Check, Loader2, Eye, EyeOff, Info, Sparkles, UtensilsCrossed, Wrench, Scissors,
} from 'lucide-react';
import BrandLogo from '@/components/ui/BrandLogo';
import { type BusinessPresetKey } from '@/lib/business-profiles';
import Link from 'next/link';
import { SITE_DOMAIN } from '@/lib/site-config';
import { useRouter, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import BankTransferModal from '@/components/billing/BankTransferModal';
import CustomPlanBuilder from '@/components/billing/CustomPlanBuilder';
import {
  DEFAULT_PRICING,
  buildPlanTiers,
  fetchLivePricing,
  fmtARS,
  type PlanTierUI,
  type PlatformPricingData,
} from '@/lib/plan-catalog';

function slugify(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40);
}

export default function SignupPageWrapper() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-navy flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-gold animate-spin" />
      </div>
    }>
      <SignupPage />
    </Suspense>
  );
}

const UNIFIED_RUBROS: {
  key: BusinessPresetKey;
  label: string;
  desc: string;
  icon: typeof UtensilsCrossed;
}[] = [
  { key: 'restaurante-bar', label: 'Gastronomía', desc: 'Carta QR, mesas, cocina y POS', icon: UtensilsCrossed },
  { key: 'almacen-kiosco', label: 'Comercio y Servicios', desc: 'Stock, Tienda Online, Turnos y POS', icon: Wrench },
];

function SignupPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedPlan = (searchParams.get('plan') || '').toUpperCase();

  // Si alguien entra a /signup sin haber elegido plan, lo llevamos a la sección de planes en la landing
  useEffect(() => {
    if (!preselectedPlan) {
      router.replace('/#planes');
    }
  }, [preselectedPlan, router]);

  // Paso 1 = Datos del comercio + admin, Paso 2 = Elegí tu plan → abre BankTransferModal
  const [step, setStep] = useState<1 | 2>(1);

  // Store
  const [storeName, setStoreName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [storeEmail, setStoreEmail] = useState('');
  const [storePhone, setStorePhone] = useState('');
  // Admin
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPw, setAdminPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [businessPreset, setBusinessPreset] = useState<BusinessPresetKey>('almacen-kiosco');

  const [checkingSlug, setCheckingSlug] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Plans state (Step 2)
  const [livePricing, setLivePricing] = useState<PlatformPricingData>(DEFAULT_PRICING);
  const [billing, setBilling] = useState<'monthly' | 'annual'>('monthly');
  const [selectedPlan, setSelectedPlan] = useState<PlanTierUI | null>(null);
  const [selectedCustomModules, setSelectedCustomModules] = useState<string[] | undefined>(undefined);
  const [showCustomBuilder, setShowCustomBuilder] = useState(false);

  useEffect(() => {
    fetchLivePricing().then(setLivePricing);
  }, []);

  const fixedTiers = buildPlanTiers(livePricing).filter((t) => t.key !== 'CUSTOM');
  const customBasePrice =
    billing === 'monthly'
      ? livePricing.plans.CUSTOM_BASE
      : Math.round(livePricing.plans.CUSTOM_BASE * 0.8);

  const handleStoreName = (v: string) => {
    setStoreName(v);
    if (!slugEdited) setSlug(slugify(v));
  };

  const handleContinueToPlans = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanSlug = slugify(slug || storeName);
    if (cleanSlug.length < 2) {
      setError('Ingresá un identificador válido para tu comercio (al menos 2 caracteres).');
      return;
    }
    if (adminPw.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    setSlug(cleanSlug);
    setCheckingSlug(true);
    try {
      const { data } = await api.get<{ available: boolean; error?: string }>('/tenants/check-slug', {
        params: { slug: cleanSlug },
      });
      if (!data.available) {
        setError(data.error || `El identificador "${cleanSlug}" ya está en uso. Elegí otro.`);
        return;
      }
      setStep(2);
      // Si vino con ?plan=PLUS (etc.) desde la landing, pre-abrir directamente ese plan
      if (preselectedPlan) {
        const match = fixedTiers.find((t) => t.key === preselectedPlan);
        if (match) {
          setSelectedCustomModules(undefined);
          setSelectedPlan(match);
        }
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setError('No pudimos validar el identificador del comercio. Intentá nuevamente.');
    } finally {
      setCheckingSlug(false);
    }
  };

  const signupData = {
    storeName: storeName.trim(),
    slug: slug.trim(),
    storeEmail: storeEmail.trim(),
    storePhone: storePhone.trim() || undefined,
    adminName: adminName.trim(),
    adminEmail: adminEmail.trim().toLowerCase(),
    adminPassword: adminPw,
    businessPreset,
    rememberMe,
  };

  // ── PASO 2: ELEGÍ TU PLAN + PASARELA DE PAGO ─────────────────────────────
  if (step === 2) {
    return (
      <div className="min-h-screen bg-navy text-ivory py-10 px-4">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-xs font-semibold text-ivory/75 hover:text-gold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver a mis datos
            </button>
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gold/10 border border-gold/25 text-xs text-gold font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              Paso 2 de 2 · Elegí tu plan para activar <strong>{storeName}</strong>
            </span>
          </div>

          <div className="text-center max-w-2xl mx-auto space-y-3">
            <h1 className="text-3xl sm:text-4xl font-extrabold text-ivory tracking-tight">
              Elegí el plan para tu comercio
            </h1>
            <p className="text-sm text-ivory/55">
              Seleccioná tu plan y realizá la transferencia bancaria para activar tu cuenta al instante.
            </p>

            {/* Toggle Mensual / Anual */}
            <div className="pt-2 inline-flex items-center p-1 rounded-full bg-navy-light border border-ivory/10">
              {(['monthly', 'annual'] as const).map((period) => (
                <button
                  key={period}
                  type="button"
                  onClick={() => setBilling(period)}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${
                    billing === period
                      ? 'bg-gold text-navy shadow'
                      : 'text-ivory/60 hover:text-ivory'
                  }`}
                >
                  {period === 'monthly' ? 'Mensual' : 'Anual (-20%)'}
                </button>
              ))}
            </div>
          </div>

          {/* 4 planes fijos */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            {fixedTiers.map((plan) => {
              const featured = Boolean(plan.recommended);
              const price = billing === 'monthly' ? plan.monthlyPrice : plan.annualPrice;
              return (
                <div
                  key={plan.key}
                  className={`relative rounded-2xl p-5 flex flex-col justify-between transition-all ${
                    featured
                      ? 'bg-navy-light border-2 border-gold/55 shadow-2xl shadow-gold/10 lg:-translate-y-1.5'
                      : 'bg-navy-light/70 border border-ivory/10 hover:border-ivory/25'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <h3 className="text-base font-extrabold text-ivory">Plan {plan.name}</h3>
                      {featured && (
                        <span className="text-[10px] font-extrabold uppercase tracking-wider bg-gold text-navy px-2.5 py-0.5 rounded-full">
                          Recomendado
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ivory/50 min-h-[36px]">{plan.description}</p>

                    <div className="my-4 pb-4 border-b border-ivory/10">
                      <span className="text-2xl sm:text-3xl font-extrabold text-ivory tabular-nums">{fmtARS(price)}</span>
                      <span className="text-xs text-ivory/45"> / mes</span>
                      {billing === 'annual' && (
                        <p className="text-[11px] text-emerald-400 mt-1">
                          Facturado anual ({fmtARS(price * 12)}/año)
                        </p>
                      )}
                    </div>

                    <ul className="space-y-2 mb-6">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-2 text-xs text-ivory/75">
                          <Check className="w-3.5 h-3.5 text-gold flex-shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomModules(undefined);
                      setSelectedPlan(plan);
                    }}
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-extrabold transition-all ${
                      featured
                        ? 'bg-gold hover:bg-gold-light text-navy shadow-lg shadow-gold/20'
                        : 'bg-ivory/5 hover:bg-ivory/10 border border-ivory/10 text-ivory'
                    }`}
                  >
                    Elegir Plan {plan.name}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* 5to Plan: Personalizado */}
          <div className="rounded-2xl bg-gradient-to-r from-navy-light via-navy-light to-gold/10 border border-gold/30 p-6 flex flex-col md:flex-row items-center justify-between gap-5">
            <div className="text-center md:text-left max-w-2xl">
              <div className="inline-flex items-center gap-2 mb-1">
                <h3 className="text-lg font-extrabold text-ivory">Plan Personalizado</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-gold/15 border border-gold/30 text-gold text-[10px] font-bold uppercase">
                  Desde {fmtARS(customBasePrice)}/mes
                </span>
              </div>
              <p className="text-xs sm:text-sm text-ivory/60">
                Armá tu plan eligiendo módulo por módulo y pagá solo por lo que usa tu comercio.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCustomBuilder((v) => !v)}
              className="px-5 py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm inline-flex items-center gap-2 shrink-0 shadow-lg shadow-gold/20 transition-colors"
            >
              {showCustomBuilder ? 'Ocultar configurador' : 'Armar mi plan a medida'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {showCustomBuilder && (
            <CustomPlanBuilder
              pricing={livePricing}
              billingCycle={billing === 'annual' ? 'ANNUAL' : 'MONTHLY'}
              ctaLabel="Elegir Plan Personalizado"
              onSelectCustomPlan={(modules, monthlyPrice) => {
                setSelectedCustomModules(modules);
                setSelectedPlan({
                  key: 'CUSTOM',
                  name: 'Personalizado',
                  tagline: `${modules.length} módulo(s) elegidos`,
                  description: 'Plan armado a medida',
                  monthlyPrice,
                  annualPrice: Math.round(monthlyPrice * 0.8),
                  maxUsersLabel: modules.includes('hasHR') ? 'Hasta 6 vendedores' : '1 usuario',
                  badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
                  features: [],
                });
              }}
            />
          )}
        </div>

        {selectedPlan && (
          <BankTransferModal
            mode="signup"
            plan={selectedPlan}
            customModules={selectedCustomModules}
            billingCycle={billing === 'annual' ? 'ANNUAL' : 'MONTHLY'}
            initialSignupData={signupData}
            onClose={() => setSelectedPlan(null)}
          />
        )}
      </div>
    );
  }

  if (!preselectedPlan && step === 1) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 text-gold animate-spin" />
          <p className="text-xs text-ivory/55">Redirigiendo a planes…</p>
        </div>
      </div>
    );
  }

  // ── PASO 1: DATOS DEL COMERCIO Y CUENTA (COMPACTO EN 1 VIEWPORT) ─────────
  return (
    <div className="min-h-screen bg-navy flex items-center justify-center p-4">
      <div className="w-full max-w-4xl space-y-4 py-4">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Link
            href="/#planes"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ivory/65 hover:text-gold transition-colors px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver a planes
          </Link>
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <span className="text-xs font-semibold text-gold bg-gold/10 border border-gold/25 px-3 py-1 rounded-full">
              Paso 1 de 2 · Datos de tu comercio
            </span>
          </div>
          <Link href="/login" className="text-xs text-ivory/55 hover:text-gold transition-colors">
            ¿Ya tenés cuenta? <span className="font-semibold text-gold">Ingresá</span>
          </Link>
        </div>

        <form onSubmit={handleContinueToPlans} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Columna izquierda: Datos del comercio + 3 rubros unificados */}
          <div className="lg:col-span-7 bg-navy-light border border-gold/15 rounded-2xl p-5 space-y-3.5">
            <p className="text-xs font-bold text-ivory/60 uppercase tracking-wider">Datos del comercio</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-ivory/55 mb-1">Nombre del comercio *</label>
                <input value={storeName} onChange={(e) => handleStoreName(e.target.value)} required
                  placeholder="ej: Mi Comercio"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none transition-colors" />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs text-ivory/55 mb-1">
                  Identificador único (URL) *
                  <span className="ml-1 text-ivory/35 font-normal">Solo minúsculas, números y guiones</span>
                </label>
                <div className="flex items-center bg-white/5 border border-gold/15 focus-within:border-gold/40 rounded-xl overflow-hidden transition-colors">
                  <span className="px-3 text-ivory/35 text-xs border-r border-gold/10 h-full flex items-center py-2">{SITE_DOMAIN}/</span>
                  <input value={slug} onChange={(e) => { setSlug(slugify(e.target.value)); setSlugEdited(true); }} required
                    placeholder="mi-comercio"
                    className="flex-1 bg-transparent text-ivory placeholder-ivory/25 text-sm px-3 py-2 outline-none font-mono" />
                </div>
              </div>

              <div>
                <label className="block text-xs text-ivory/55 mb-1">Email del comercio *</label>
                <input type="email" value={storeEmail} onChange={(e) => setStoreEmail(e.target.value)} required
                  placeholder="info@comercio.com"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none transition-colors" />
              </div>

              <div>
                <label className="block text-xs text-ivory/55 mb-1">Teléfono <span className="text-ivory/35">(opcional)</span></label>
                <input value={storePhone} onChange={(e) => setStorePhone(e.target.value)}
                  placeholder="+54 9 11 1234-5678"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none transition-colors" />
              </div>
            </div>

            <div className="pt-2.5 border-t border-gold/10">
              <label className="block text-xs text-ivory/65 font-semibold mb-2">
                Tipo de negocio * <span className="text-ivory/40 font-normal">(siempre editable)</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {UNIFIED_RUBROS.map((rubro) => {
                  const active = businessPreset === rubro.key;
                  const Icon = rubro.icon;
                  return (
                    <button
                      key={rubro.key}
                      type="button"
                      onClick={() => setBusinessPreset(rubro.key)}
                      className={`text-left rounded-xl p-3 border transition-all ${
                        active
                          ? 'bg-gold/15 border-gold text-ivory'
                          : 'bg-white/5 border-gold/10 text-ivory/70 hover:border-gold/30'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Icon className="w-4 h-4 text-gold flex-shrink-0" />
                        <p className="text-xs font-bold text-ivory">{rubro.label}</p>
                      </div>
                      <p className="text-[10px] text-ivory/50 leading-snug">{rubro.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Columna derecha: Cuenta de administrador + continuar */}
          <div className="lg:col-span-5 bg-navy-light border border-gold/15 rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3.5">
              <p className="text-xs font-bold text-ivory/60 uppercase tracking-wider">Tu cuenta de administrador</p>

              <div>
                <label className="block text-xs text-ivory/55 mb-1">Tu nombre *</label>
                <input value={adminName} onChange={(e) => setAdminName(e.target.value)} required
                  placeholder="Juan Pérez"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none transition-colors" />
              </div>

              <div>
                <label className="block text-xs text-ivory/55 mb-1">Tu email *</label>
                <input type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} required
                  placeholder="admin@comercio.com"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none transition-colors" />
              </div>

              <div>
                <label className="block text-xs text-ivory/55 mb-1">Contraseña * <span className="text-ivory/35">(mín. 8 caracteres)</span></label>
                <div className="relative">
                  <input type={showPw ? 'text' : 'password'} value={adminPw} onChange={(e) => setAdminPw(e.target.value)} required
                    placeholder="••••••••"
                    className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 pr-10 outline-none transition-colors" />
                  <button type="button" onClick={() => setShowPw(!showPw)}
                    aria-label={showPw ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-ivory/50 hover:text-ivory/80">
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-ivory/70 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded accent-gold cursor-pointer"
                />
                <span>Mantener sesión iniciada al crear mi cuenta</span>
              </label>

              <label className="flex items-start gap-2 text-xs text-ivory/75 cursor-pointer select-none">
                <input
                  type="checkbox"
                  required
                  className="mt-0.5 w-4 h-4 rounded accent-gold cursor-pointer"
                />
                <span>
                  Acepto los{' '}
                  <a href="/terminos" target="_blank" rel="noopener noreferrer" className="text-gold underline hover:text-gold-light">
                    Términos y Condiciones
                  </a>{' '}
                  y la{' '}
                  <a href="/privacidad" target="_blank" rel="noopener noreferrer" className="text-gold underline hover:text-gold-light">
                    Política de Privacidad
                  </a>
                  .
                </span>
              </label>
            </div>

            <div className="space-y-3 pt-3 border-t border-gold/10">
              <div className="flex items-start gap-2 text-[11px] text-ivory/45">
                <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-gold/70" />
                <span>En el siguiente paso confirmás tu plan y adjuntás el comprobante para activar tu comercio al instante.</span>
              </div>

              {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3.5 py-2">{error}</p>}

              <button type="submit" disabled={checkingSlug}
                className="w-full flex items-center justify-center gap-2 py-2.5 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl transition-colors shadow-lg shadow-gold/20">
                {checkingSlug ? <Loader2 className="w-4 h-4 animate-spin" /> : <Store className="w-4 h-4" />}
                Continuar y activar plan
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
