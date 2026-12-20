'use client';

import { useState, useEffect, FormEvent, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, AlertCircle, Hash, UtensilsCrossed, Wrench, Scissors, Sparkles } from 'lucide-react';
import BrandLogo from '@/components/ui/BrandLogo';
import { useAuth } from '@/context/AuthContext';
import { PwaInstallButton } from '@/components/pwa/PwaInstallButton';

export default function LoginPage() {
  const { login, pinLogin, demoLogin, isAuthenticated } = useAuth();
  const [demoLoading, setDemoLoading] = useState<string | null>(null);
  const router = useRouter();

  // ── Mode toggle ───────────────────────────────────────────────────────
  const [mode, setMode] = useState<'email' | 'pin'>('email');

  // ── Email login form ──────────────────────────────────────────────────
  const [form, setForm] = useState({
    tenantSlug: '',
    email: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);

  // ── PIN login ─────────────────────────────────────────────────────────
  const [pinSlug, setPinSlug]   = useState('');
  const [pin,     setPin]       = useState('');
  const pinRefs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];

  const [isLoading, setIsLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error,     setError]     = useState<string | null>(null);

  // Prefetch /dashboard y leer ?slug=... de la URL
  useEffect(() => {
    router.prefetch('/dashboard');
    try {
      const params = new URLSearchParams(window.location.search);
      const urlSlug = params.get('slug')?.trim();
      const savedSlug = localStorage.getItem('sm_last_slug') || '';
      const initialSlug = urlSlug || savedSlug;
      if (initialSlug) {
        setForm((f) => ({ ...f, tenantSlug: initialSlug }));
        setPinSlug(initialSlug);
      }
    } catch { /* ignore */ }
  }, []);

  // Si ya está autenticado, sincronizar indicador de sesión y redirigir de forma segura (nunca durante render)
  useEffect(() => {
    if (!isAuthenticated) return;
    try {
      const secure = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `sm_logged_in=1; path=/; max-age=${30 * 24 * 60 * 60}; SameSite=Lax${secure}`;
      const params = new URLSearchParams(window.location.search);
      const from = params.get('from');
      const target = from && from.startsWith('/') && !from.startsWith('/login') ? from : '/dashboard';
      window.location.replace(target);
    } catch {
      router.replace('/dashboard');
    }
  }, [isAuthenticated, router]);

  if (isAuthenticated) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-gold animate-spin" />
          <p className="text-sm text-ivory/60">Ingresando al panel…</p>
        </div>
      </div>
    );
  }

  const handleSwitchMode = (m: 'email' | 'pin') => {
    setMode(m); setError(null); setPin('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      await login({ ...form, rememberMe });
      try { localStorage.setItem('sm_last_slug', form.tenantSlug.trim()); } catch { /* ignore */ }
      const params = new URLSearchParams(window.location.search);
      const from = params.get('from');
      const target = from && from.startsWith('/') && !from.startsWith('/login') ? from : '/dashboard';
      window.location.replace(target);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Error al iniciar sesión. Verificá tus credenciales.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePinDigit = (idx: number, val: string) => {
    if (!/^\d?$/.test(val)) return;
    const digits = pin.split('');
    digits[idx] = val;
    const next = digits.join('');
    setPin(next);
    if (val && idx < 3) pinRefs[idx + 1].current?.focus();
    if (next.length === 4) handlePinSubmit(next);
  };

  const handlePinKeyDown = (idx: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !pin[idx] && idx > 0) pinRefs[idx - 1].current?.focus();
  };

  const handlePinSubmit = async (pinValue: string) => {
    if (pinValue.length !== 4 || !pinSlug) return;
    setError(null);
    setIsLoading(true);
    try {
      await pinLogin(pinValue, pinSlug);
      try { localStorage.setItem('sm_last_slug', pinSlug.trim()); } catch { /* ignore */ }
      const params = new URLSearchParams(window.location.search);
      const from = params.get('from');
      const target = from && from.startsWith('/') && !from.startsWith('/login') ? from : '/dashboard';
      window.location.replace(target);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'PIN incorrecto.';
      setError(msg);
      setPin('');
      pinRefs[0].current?.focus();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-navy flex items-center justify-center p-4">
      {/* Background glow */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[400px] bg-gold/5 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-4xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ivory/65 hover:text-gold transition-colors px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver al inicio
          </Link>
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold hover:text-gold-light transition-colors px-3 py-1.5 rounded-xl bg-gold/10 hover:bg-gold/15 border border-gold/25"
          >
            Ver planes y precios
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* 2-Column 1-Viewport Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch animate-scale-in">
          {/* Columna izquierda: Acceso de clientes */}
          <div className="lg:col-span-7 bg-navy-light border border-gold/15 rounded-2xl shadow-2xl shadow-black/40 p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-3 mb-5">
                <div className="flex items-center gap-3">
                  <BrandLogo size="sm" />
                  <div>
                    <h1 className="text-lg font-bold text-ivory leading-tight">Ingresá a tu comercio</h1>
                    <p className="text-xs text-ivory/50">Accedé con tu cuenta o PIN de mostrador</p>
                  </div>
                </div>
              </div>

              {/* Mode tabs */}
              <div className="flex bg-white/5 rounded-xl p-1 mb-5">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('email')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all ${mode === 'email' ? 'bg-gold text-navy shadow' : 'text-ivory/45 hover:text-ivory'}`}
                >
                  Email y contraseña
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode('pin')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 ${mode === 'pin' ? 'bg-gold text-navy shadow' : 'text-ivory/45 hover:text-ivory'}`}
                >
                  <Hash className="w-3 h-3" /> PIN rápido
                </button>
              </div>

              {/* Error */}
              {error && (
                <div className="flex items-start gap-2.5 bg-red-500/10 border border-red-500/20 rounded-xl p-3 mb-4">
                  <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-red-400">{error}</p>
                </div>
              )}

              {/* ── Email form ─────────────────────────────────────────────────── */}
              {mode === 'email' && (
                <form onSubmit={handleSubmit} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-ivory/55 mb-1">Código del comercio</label>
                      <input type="text" value={form.tenantSlug} onChange={(e) => setForm((f) => ({ ...f, tenantSlug: e.target.value }))}
                        placeholder="ej: mi-comercio" required
                        className="w-full bg-white/5 border border-gold/15 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-gold/45 focus:ring-1 focus:ring-gold/30 transition-colors" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ivory/55 mb-1">Email</label>
                      <input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                        placeholder="usuario@comercio.com" required
                        className="w-full bg-white/5 border border-gold/15 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-gold/45 focus:ring-1 focus:ring-gold/30 transition-colors" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ivory/55 mb-1">Contraseña</label>
                    <div className="relative">
                      <input type={showPassword ? 'text' : 'password'} value={form.password}
                        onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                        placeholder="••••••••" required
                        className="w-full bg-white/5 border border-gold/15 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3.5 py-2.5 pr-10 outline-none focus:border-gold/40 focus:ring-1 focus:ring-gold/30 transition-colors" />
                      <button type="button" onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-ivory/35 hover:text-ivory transition-colors">
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <label className="flex items-center gap-2 text-xs text-ivory/65 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded accent-gold cursor-pointer"
                      />
                      <span>Mantener sesión iniciada</span>
                    </label>
                    <Link href={`/forgot-password${form.tenantSlug ? `?slug=${form.tenantSlug}` : ''}`} className="text-xs text-ivory/45 hover:text-gold transition-colors">
                      ¿Olvidaste tu contraseña?
                    </Link>
                  </div>

                  <button type="submit" disabled={isLoading}
                    className="w-full flex items-center justify-center gap-2 bg-gold hover:bg-gold-light disabled:bg-gold/50 disabled:cursor-not-allowed text-navy text-sm font-bold rounded-xl py-2.5 transition-colors shadow-lg shadow-gold/20">
                    {isLoading ? <><Loader2 className="w-4 h-4 animate-spin" />Ingresando...</> : 'Ingresar a mi cuenta'}
                  </button>
                </form>
              )}

              {/* ── PIN form ───────────────────────────────────────────────────── */}
              {mode === 'pin' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-ivory/55 mb-1.5">Código del comercio</label>
                    <input type="text" value={pinSlug} onChange={(e) => setPinSlug(e.target.value)}
                      placeholder="ej: mi-comercio"
                      className="w-full bg-white/5 border border-gold/15 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-gold/45 focus:ring-1 focus:ring-gold/30 transition-colors" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ivory/55 mb-3 text-center">PIN de 4 dígitos</label>
                    <div className="flex gap-3 justify-center">
                      {[0, 1, 2, 3].map((idx) => (
                        <input
                          key={idx}
                          ref={pinRefs[idx]}
                          type="password"
                          inputMode="numeric"
                          maxLength={1}
                          value={pin[idx] ?? ''}
                          onChange={(e) => handlePinDigit(idx, e.target.value)}
                          onKeyDown={(e) => handlePinKeyDown(idx, e)}
                          className="w-14 h-14 text-center text-2xl font-bold bg-white/5 border border-gold/15 text-ivory rounded-2xl outline-none focus:border-gold/60 focus:ring-2 focus:ring-gold/30 transition-all"
                        />
                      ))}
                    </div>
                  </div>
                  {isLoading && (
                    <div className="flex justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-gold" />
                    </div>
                  )}
                  <p className="text-xs text-ivory/40 text-center">El PIN es configurado por el administrador en la sección de empleados.</p>
                </div>
              )}
            </div>

            <div className="mt-5 pt-4 border-t border-ivory/10 flex justify-center">
              <PwaInstallButton variant="login" />
            </div>
          </div>

          {/* Columna derecha: Demos interactivas + Acceso directo a Planes */}
          <div className="lg:col-span-5 bg-gradient-to-b from-gold/10 via-navy-light to-navy-light border border-gold/30 rounded-2xl shadow-2xl shadow-black/40 p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gold/15 border border-gold/30 text-[10px] font-extrabold uppercase tracking-wider text-gold">
                  <Sparkles className="w-3 h-3" /> Demo en vivo · Sin registro
                </span>
                <h2 className="text-lg font-extrabold text-ivory mt-2.5 leading-tight">
                  Probá Prisma POS en 1 clic
                </h2>
                <p className="text-xs text-ivory/60 mt-1">
                  Explorá el sistema completo con datos de ejemplo según tu rubro.
                </p>
              </div>

              <div className="space-y-2.5">
                {([
                  { profile: 'GASTRONOMY', label: 'Gastronomía / Restaurante', sub: 'Carta QR, Mesas, KDS y POS', icon: UtensilsCrossed },
                  { profile: 'RETAIL',     label: 'Comercio / Local',          sub: 'Stock, Código de barras y POS', icon: Wrench },
                  { profile: 'SERVICES',   label: 'Servicios / Turnos',        sub: 'Agenda, Abonos y Clientes', icon: Scissors },
                ] as const).map((d) => (
                  <button
                    key={d.profile}
                    type="button"
                    disabled={Boolean(demoLoading) || isLoading}
                    onClick={async () => {
                      setError(null);
                      setDemoLoading(d.profile);
                      try {
                        await demoLogin(d.profile);
                        window.location.replace('/dashboard');
                      } catch {
                        setError('No se pudo iniciar la demo. Intentá nuevamente.');
                        setDemoLoading(null);
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-navy/70 hover:bg-gold/15 border border-ivory/10 hover:border-gold/45 text-left transition-all disabled:opacity-50 group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/25 flex items-center justify-center flex-shrink-0">
                        {demoLoading === d.profile ? (
                          <Loader2 className="w-4 h-4 text-gold animate-spin" />
                        ) : (
                          <d.icon className="w-4 h-4 text-gold" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ivory truncate">{d.label}</p>
                        <p className="text-[11px] text-ivory/50 truncate">{d.sub}</p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-ivory/35 group-hover:text-gold group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-gold/15 space-y-2.5">
              <p className="text-xs text-ivory/60 text-center">
                ¿Querés activar Prisma POS en tu negocio?
              </p>
              <Link
                href="/pricing"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gold/15 hover:bg-gold hover:text-navy border border-gold/40 text-gold text-xs font-extrabold transition-all"
              >
                Elegir mi plan y contratar
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
