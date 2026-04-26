'use client';

import { useState } from 'react';
import { KeyRound, ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import Link from 'next/link';
import api from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email,      setEmail]      = useState('');
  const [slug,       setSlug]       = useState('');
  const [loading,    setLoading]    = useState(false);
  const [done,       setDone]       = useState(false);
  const [devUrl,     setDevUrl]     = useState<string | null>(null);
  const [error,      setError]      = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const res = await api.post<{ ok: boolean; _dev_url?: string }>('/auth/forgot-password', { email, tenantSlug: slug });
      setDone(true);
      if (res.data._dev_url) setDevUrl(res.data._dev_url);
    } catch {
      setError('Ocurrió un error. Verificá los datos e intentá de nuevo.');
    } finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-navy flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6">

        {/* Logo */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 bg-gold/10 border border-gold/20 rounded-3xl flex items-center justify-center mx-auto">
            <KeyRound className="w-7 h-7 text-gold" />
          </div>
          <h1 className="text-xl font-bold text-ivory">Recuperar contraseña</h1>
          <p className="text-sm text-ivory/40">Te enviamos un link para restablecer tu acceso</p>
        </div>

        {done ? (
          <div className="bg-green-500/10 border border-green-500/20 rounded-2xl p-5 space-y-3 text-center">
            <CheckCircle2 className="w-8 h-8 text-green-400 mx-auto" />
            <p className="text-sm text-green-400 font-medium">¡Listo! Revisá tu bandeja de entrada.</p>
            <p className="text-xs text-ivory/40">El link expira en 1 hora.</p>
            {devUrl && (
              <div className="bg-white/5 border border-white/10 rounded-xl p-3 text-left">
                <p className="text-[10px] text-amber-400 font-semibold mb-1">🛠 Modo desarrollo — link directo:</p>
                <a href={devUrl} className="text-[10px] text-blue-400 underline break-all">{devUrl}</a>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs text-ivory/50 mb-1.5">Identificador del comercio</label>
              <input value={slug} onChange={(e) => setSlug(e.target.value)} required
                placeholder="ej: pesca-del-sur"
                className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
            </div>
            <div>
              <label className="block text-xs text-ivory/50 mb-1.5">Tu email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required
                placeholder="admin@tucomerco.com"
                className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
            </div>
            {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{error}</p>}
            <button type="submit" disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-3 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl transition-colors">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              Enviar link de recuperación
            </button>
          </form>
        )}

        <Link href="/login" className="flex items-center justify-center gap-1.5 text-xs text-ivory/30 hover:text-ivory/60 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio de sesión
        </Link>
      </div>
    </div>
  );
}
