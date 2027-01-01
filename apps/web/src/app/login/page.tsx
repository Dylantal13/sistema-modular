'use client';

import { useState, useEffect, FormEvent, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, AlertCircle, Hash, UtensilsCrossed, Wrench, Scissors, Store, Sun, Moon } from 'lucide-react';
import BrandLogo from '@/components/ui/BrandLogo';
import FullscreenToggleButton from '@/components/ui/FullscreenToggleButton';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { PwaInstallButton } from '@/components/pwa/PwaInstallButton';

export default function LoginPage() {
  const { login, pinLogin, demoLogin, isAuthenticated } = useAuth();
  const { theme, toggleTheme } = useTheme();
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
    <div className="min-h-screen bg-navy flex items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      <div className="relative w-full max-w-4xl space-y-4">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ivory/60 hover:text-ivory transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver al inicio
          </Link>
          <div className="flex items-center gap-1.5">
            <FullscreenToggleButton />
            <button
              type="button"
              onClick={(e) => toggleTheme(e)}
              title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="p-2 text-ivory/60 hover:text-gold hover:bg-white/5 rounded-xl transition-all active:scale-90"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Contenedor único dividido al medio — estética sobria y precisa */}
        <div className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl bg-navy-light border border-ivory/15 shadow-xl overflow-hidden animate-scale-in">
          {/* Columna izquierda: Acceso de clientes */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-3 mb-6">
                <BrandLogo size="sm" />
                <div>
                  <h1 className="text-base font-bold text-ivory tracking-tight leading-tight">Ingresá a tu comercio</h1>
                  <p className="text-xs text-ivory/45 mt-0.5">Cuenta de usuario o PIN de mostrador</p>
                </div>
              </div>

              {/* Mode tabs con indicador de línea fina */}
              <div className="flex border-b border-ivory/15 mb-5 gap-5">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('email')}
                  className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition-colors ${
                    mode === 'email'
                      ? 'border-gold text-ivory'
                      : 'border-transparent text-ivory/45 hover:text-ivory/75'
                  }`}
                >
                  Email y contraseña
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode('pin')}
                  className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition-colors inline-flex items-center gap-1.5 ${
                    mode === 'pin'
                      ? 'border-gold text-ivory'
                      : 'border-transparent text-ivory/45 hover:text-ivory/75'
                  }`}
                >
                  <Hash className="w-3 h-3" /> PIN rápido
                </button>
              </div>

              {/* Error */}
              {error && (
                <div className="flex items-start gap-2.5 bg-red-500/10 border border-red-500/20 rounded-lg p-3 mb-4">
                  <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-red-400">{error}</p>
                </div>
              )}

              {/* ── Email form ─────────────────────────────────────────────────── */}
              {mode === 'email' && (
                <form onSubmit={handleSubmit} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-ivory/55 mb-1.5">Código del comercio</label>
                      <input type="text" value={form.tenantSlug} onChange={(e) => setForm((f) => ({ ...f, tenantSlug: e.target.value }))}
                        placeholder="mi-comercio" required
                        className="w-full bg-navy border border-ivory/15 text-ivory placeholder-ivory/35 text-sm rounded-lg px-3 py-2.5 outline-none focus:border-gold transition-colors" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-ivory/55 mb-1.5">Email</label>
                      <input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                        placeholder="usuario@comercio.com" required
                        className="w-full bg-navy border border-ivory/15 text-ivory placeholder-ivory/35 text-sm rounded-lg px-3 py-2.5 outline-none focus:border-gold transition-colors" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-ivory/55 mb-1.5">Contraseña</label>
                    <div className="relative">
                      <input type={showPassword ? 'text' : 'password'} value={form.password}
                        onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                        placeholder="••••••••" required
                        className="w-full bg-navy border border-ivory/15 text-ivory placeholder-ivory/35 text-sm rounded-lg px-3 py-2.5 pr-10 outline-none focus:border-gold transition-colors" />
                      <button type="button" onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-ivory/35 hover:text-ivory transition-colors">
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <label className="flex items-center gap-2 text-xs text-ivory/60 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-3.5 h-3.5 rounded accent-gold cursor-pointer"
                      />
                      <span>Mantener sesión</span>
                    </label>
                    <Link href={`/forgot-password${form.tenantSlug ? `?slug=${form.tenantSlug}` : ''}`} className="text-xs text-ivory/45 hover:text-ivory transition-colors">
                      ¿Olvidaste tu contraseña?
                    </Link>
                  </div>

                  <button type="submit" disabled={isLoading}
                    className="w-full flex items-center justify-center gap-2 bg-gold hover:bg-gold-light disabled:bg-gold/50 disabled:cursor-not-allowed text-navy text-sm font-bold rounded-lg py-2.5 transition-colors">
                    {isLoading ? <><Loader2 className="w-4 h-4 animate-spin" />Ingresando...</> : 'Ingresar'}
                  </button>
                </form>
              )}

              {/* ── PIN form ───────────────────────────────────────────────────── */}
              {mode === 'pin' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-medium text-ivory/55 mb-1.5">Código del comercio</label>
                    <input type="text" value={pinSlug} onChange={(e) => setPinSlug(e.target.value)}
                      placeholder="mi-comercio"
                      className="w-full bg-navy border border-ivory/15 text-ivory placeholder-ivory/35 text-sm rounded-lg px-3 py-2.5 outline-none focus:border-gold transition-colors" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-ivory/55 mb-3 text-center">PIN de 4 dígitos</label>
                    <div className="flex gap-2.5 justify-center">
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
                          className="w-12 h-12 text-center text-xl font-bold bg-navy border border-ivory/15 text-ivory rounded-lg outline-none focus:border-gold transition-colors"
                        />
                      ))}
                    </div>
                  </div>
                  {isLoading && (
                    <div className="flex justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-gold" />
                    </div>
                  )}
                  <p className="text-[11px] text-ivory/40 text-center">El PIN lo configura el administrador en Empleados.</p>
                </div>
              )}
            </div>

            <div className="mt-5 pt-4 border-t border-ivory/15">
              <PwaInstallButton variant="login" />
            </div>
          </div>

          {/* Columna derecha: Cuentas de prueba */}
          <div className="lg:col-span-5 bg-navy/60 border-t lg:border-t-0 lg:border-l border-ivory/15 p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-5">
              <div>
                <h2 className="text-sm font-bold text-ivory tracking-tight">
                  Cuentas de prueba
                </h2>
                <p className="text-xs text-ivory/50 mt-1 leading-relaxed">
                  Entrá con datos precargados por 2 minutos para recorrer el sistema según tu rubro (los cambios son temporales).
                </p>
              </div>

              {typeof window !== 'undefined' && window.location.search.includes('demoExpired=1') && (
                <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-xs text-amber-200 leading-relaxed">
                  Tu sesión de prueba de 2 minutos finalizó. Podés volver a ingresar o crear tu propia cuenta.
                </div>
              )}

              <div className="divide-y divide-ivory/15 border-y border-ivory/15">
                {([
                  { profile: 'GASTRONOMY',  label: 'Gastronomía',                 sub: 'Carta QR, Mesas, KDS y POS (Plan Pro)', icon: UtensilsCrossed },
                  { profile: 'RETAIL',      label: 'Comercio y Servicios',        sub: 'Stock, Tienda Online, Turnos y POS (Plan Pro)', icon: Wrench },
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
                        setError('No se pudo iniciar la cuenta de prueba. Intentá nuevamente.');
                        setDemoLoading(null);
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 py-3.5 px-1 text-left transition-colors hover:bg-white/[0.03] disabled:opacity-50 group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {demoLoading === d.profile ? (
                        <Loader2 className="w-4 h-4 text-gold animate-spin flex-shrink-0" />
                      ) : (
                        <d.icon className="w-4 h-4 text-ivory/50 group-hover:text-gold transition-colors flex-shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ivory group-hover:text-gold transition-colors truncate">{d.label}</p>
                        <p className="text-[11px] text-ivory/45 truncate mt-0.5">{d.sub}</p>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-ivory/30 group-hover:text-ivory group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] text-ivory/45">
                ¿Todavía no tenés cuenta?
              </p>
              <Link
                href="/#planes"
                className="w-full inline-flex items-center justify-between py-2.5 px-3.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory text-xs font-semibold transition-colors"
              >
                <span>Ver planes y precios</span>
                <ArrowRight className="w-3.5 h-3.5 text-gold" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
