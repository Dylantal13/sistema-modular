'use client';

import { useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { KeyRound, ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import Link from 'next/link';
import api from '@/lib/api';

function ResetForm() {
  const params   = useSearchParams();
  const router   = useRouter();
  const token    = params.get('token') ?? '';
  const slug     = params.get('slug')  ?? '';

  const [newPw,    setNewPw]    = useState('');
  const [confirm,  setConfirm]  = useState('');
  const [showPw,   setShowPw]   = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [done,     setDone]     = useState(false);
  const [error,    setError]    = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPw.length < 8) { setError('La contraseña debe tener al menos 8 caracteres.'); return; }
    if (newPw !== confirm) { setError('Las contraseñas no coinciden.'); return; }
    setLoading(true); setError(null);
    try {
      await api.post('/auth/reset-password', { token, tenantSlug: slug, newPassword: newPw });
      setDone(true);
      setTimeout(() => router.push('/login'), 3000);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Token inválido o expirado.';
      setError(msg);
    } finally { setLoading(false); }
  };

  if (!token || !slug) {
    return <p className="text-sm text-red-400 text-center">Link inválido. Solicitá uno nuevo desde /forgot-password.</p>;
  }

  return done ? (
    <div className="bg-green-500/10 border border-green-500/20 rounded-2xl p-5 space-y-2 text-center">
      <CheckCircle2 className="w-8 h-8 text-green-400 mx-auto" />
      <p className="text-sm text-green-400 font-medium">¡Contraseña actualizada!</p>
      <p className="text-xs text-ivory/40">Redirigiendo al login en 3 segundos…</p>
    </div>
  ) : (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-xs text-ivory/50 mb-1.5">Nueva contraseña <span className="text-ivory/30">(mín. 8 caracteres)</span></label>
        <div className="relative">
          <input type={showPw ? 'text' : 'password'} value={newPw} onChange={(e) => setNewPw(e.target.value)} required
            placeholder="••••••••"
            className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 pr-10 outline-none transition-colors" />
          <button type="button" onClick={() => setShowPw(!showPw)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-ivory/30 hover:text-ivory/60">
            {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>
      <div>
        <label className="block text-xs text-ivory/50 mb-1.5">Confirmar contraseña</label>
        <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required
          placeholder="••••••••"
          className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
      </div>
      {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{error}</p>}
      <button type="submit" disabled={loading}
        className="w-full flex items-center justify-center gap-2 py-3 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl transition-colors">
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
        Restablecer contraseña
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen bg-navy flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 bg-gold/10 border border-gold/20 rounded-3xl flex items-center justify-center mx-auto">
            <KeyRound className="w-7 h-7 text-gold" />
          </div>
          <h1 className="text-xl font-bold text-ivory">Nueva contraseña</h1>
        </div>
        <Suspense fallback={<div className="text-center text-ivory/40 text-sm">Cargando…</div>}>
          <ResetForm />
        </Suspense>
        <Link href="/login" className="flex items-center justify-center gap-1.5 text-xs text-ivory/30 hover:text-ivory/60 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio de sesión
        </Link>
      </div>
    </div>
  );
}
