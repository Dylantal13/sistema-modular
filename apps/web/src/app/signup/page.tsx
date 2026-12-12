'use client';

import { useState, useEffect, Suspense } from 'react';
import { Store, ArrowLeft, CheckCircle2, Loader2, Eye, EyeOff, Info } from 'lucide-react';
import BrandLogo from '@/components/ui/BrandLogo';
import { BUSINESS_PRESET_LIST, type BusinessPresetKey } from '@/lib/business-profiles';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import api from '@/lib/api';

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

function SignupPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const planId = searchParams.get('plan') || undefined;

  // Store
  const [storeName,    setStoreName]    = useState('');
  const [slug,         setSlug]         = useState('');
  const [slugEdited,   setSlugEdited]   = useState(false);
  const [storeEmail,   setStoreEmail]   = useState('');
  const [storePhone,   setStorePhone]   = useState('');
  // Admin
  const [adminName,    setAdminName]    = useState('');
  const [adminEmail,   setAdminEmail]   = useState('');
  const [adminPw,      setAdminPw]      = useState('');
  const [showPw,       setShowPw]       = useState(false);
  const [businessPreset, setBusinessPreset] = useState<BusinessPresetKey>('almacen-kiosco');

  const [loading,  setLoading]  = useState(false);
  const [done,     setDone]     = useState(false);
  const [countdown, setCountdown] = useState(3);
  const [error,    setError]    = useState<string | null>(null);

  useEffect(() => {
    if (!done) return;
    router.prefetch(`/login?slug=${slug}`);
    if (countdown <= 0) {
      router.replace(`/login?slug=${slug}`);
      return;
    }
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [done, countdown, router, slug]);

  const handleStoreName = (v: string) => {
    setStoreName(v);
    if (!slugEdited) setSlug(slugify(v));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminPw.length < 8) { setError('La contraseña debe tener al menos 8 caracteres.'); return; }
    setLoading(true); setError(null);
    try {
      await api.post('/tenants/signup', {
        storeName, slug, storeEmail, storePhone: storePhone || undefined,
        adminName, adminEmail, adminPassword: adminPw,
        businessPreset,
        ...(planId ? { planId } : {}),
      });
      setCountdown(3);
      setDone(true);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al crear el comercio.';
      setError(msg);
    } finally { setLoading(false); }
  };

  if (done) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center p-4">
        <div className="w-full max-w-sm text-center space-y-4">
          <CheckCircle2 className="w-14 h-14 text-green-400 mx-auto" />
          <h2 className="text-xl font-bold text-ivory">¡Comercio creado!</h2>
          <p className="text-sm text-ivory/60">
            Redirigiendo al login en <span className="text-gold font-bold tabular-nums">{countdown}</span> {countdown === 1 ? 'segundo' : 'segundos'}…
          </p>
          <p className="text-xs text-ivory/35">Slug: <span className="text-gold font-mono">{slug}</span></p>
          <button
            type="button"
            onClick={() => router.replace(`/login?slug=${slug}`)}
            className="mt-2 inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
          >
            Ir al login ahora
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-navy flex items-center justify-center p-4">
      <div className="w-full max-w-lg space-y-6 py-8">

        {/* Header */}
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <BrandLogo size="lg" />
          </div>
          <h1 className="text-2xl font-bold text-ivory">Registrá tu comercio</h1>
          <p className="text-sm text-ivory/40">Creá tu cuenta en minutos, sin tarjeta de crédito</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">

          {/* Store section */}
          <div className="bg-white/3 border border-gold/10 rounded-2xl p-5 space-y-4">
            <p className="text-xs font-semibold text-ivory/50 uppercase tracking-wider">Datos del comercio</p>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs text-ivory/50 mb-1.5">Nombre del comercio *</label>
                <input value={storeName} onChange={(e) => handleStoreName(e.target.value)} required
                  placeholder="ej: Mi Comercio"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
              </div>

              <div className="col-span-2">
                <label className="block text-xs text-ivory/50 mb-1.5">
                  Identificador único (URL) *
                  <span className="ml-1 text-ivory/30 font-normal">Solo minúsculas, números y guiones</span>
                </label>
                <div className="flex items-center bg-white/5 border border-gold/15 focus-within:border-gold/40 rounded-xl overflow-hidden transition-colors">
                  <span className="px-3 text-ivory/30 text-xs border-r border-gold/10 h-full flex items-center py-2.5">sistema.app/</span>
                  <input value={slug} onChange={(e) => { setSlug(slugify(e.target.value)); setSlugEdited(true); }} required
                    placeholder="mi-comercio"
                    className="flex-1 bg-transparent text-ivory placeholder-ivory/20 text-sm px-3 py-2.5 outline-none font-mono" />
                </div>
              </div>

              <div>
                <label className="block text-xs text-ivory/50 mb-1.5">Email del comercio *</label>
                <input type="email" value={storeEmail} onChange={(e) => setStoreEmail(e.target.value)} required
                  placeholder="info@comercio.com"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
              </div>

              <div>
                <label className="block text-xs text-ivory/50 mb-1.5">Teléfono <span className="text-ivory/30">(opcional)</span></label>
                <input value={storePhone} onChange={(e) => setStorePhone(e.target.value)}
                  placeholder="+54 9 11 1234-5678"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
              </div>

              <div className="col-span-2 pt-2 border-t border-gold/10">
                <label className="block text-xs text-ivory/60 font-semibold mb-2">
                  Rubro de tu negocio * <span className="text-ivory/35 font-normal">(adaptamos módulos y POS automáticamente; siempre editable)</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {BUSINESS_PRESET_LIST.map((preset) => {
                    const active = businessPreset === preset.key;
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => setBusinessPreset(preset.key)}
                        className={`text-left rounded-xl p-2.5 border transition-all ${
                          active
                            ? 'bg-gold/15 border-gold text-ivory'
                            : 'bg-white/5 border-gold/10 text-ivory/70 hover:border-gold/30'
                        }`}
                      >
                        <p className="text-xs font-bold text-ivory">{preset.shortLabel}</p>
                        <p className="text-[10px] text-ivory/50 line-clamp-2 mt-0.5 leading-snug">{preset.description}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Admin section */}
          <div className="bg-white/3 border border-gold/10 rounded-2xl p-5 space-y-4">
            <p className="text-xs font-semibold text-ivory/50 uppercase tracking-wider">Tu cuenta de administrador</p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-ivory/50 mb-1.5">Tu nombre *</label>
                <input value={adminName} onChange={(e) => setAdminName(e.target.value)} required
                  placeholder="Juan Pérez"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1.5">Tu email *</label>
                <input type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} required
                  placeholder="admin@comercio.com"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-ivory/50 mb-1.5">Contraseña * <span className="text-ivory/30">(mín. 8 caracteres)</span></label>
                <div className="relative">
                  <input type={showPw ? 'text' : 'password'} value={adminPw} onChange={(e) => setAdminPw(e.target.value)} required
                    placeholder="••••••••"
                    className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 pr-10 outline-none transition-colors" />
                  <button type="button" onClick={() => setShowPw(!showPw)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-ivory/30 hover:text-ivory/60">
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Info */}
          <div className="flex items-start gap-2 text-xs text-ivory/30 px-1">
            <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            <span>Al registrarte aceptás los términos de uso. Todos los módulos quedan activados en tu plan.</span>
          </div>

          {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{error}</p>}

          <button type="submit" disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-3 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl transition-colors">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Store className="w-4 h-4" />}
            Crear mi comercio
          </button>
        </form>

        <p className="text-center text-xs text-ivory/30">
          ¿Ya tenés cuenta?{' '}
          <Link href="/login" className="text-gold hover:text-gold-light transition-colors">Iniciar sesión</Link>
        </p>

        <Link href="/" className="flex items-center justify-center gap-1.5 text-xs text-ivory/20 hover:text-ivory/40 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio
        </Link>
      </div>
    </div>
  );
}
