'use client';

import { useState, useEffect } from 'react';
import { KeyRound, ArrowLeft, CheckCircle2, Loader2, MessageCircle, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import api from '@/lib/api';

const DEFAULT_SUPPORT_WA = (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? '5491178149813').replace(/\D/g, '');

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [slug, setSlug] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [ticketCode, setTicketCode] = useState<string | null>(null);
  const [supportWa, setSupportWa] = useState<string>(DEFAULT_SUPPORT_WA);
  const [devUrl, setDevUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const s = params.get('slug') || localStorage.getItem('sm_last_slug') || '';
      if (s) setSlug(s);
    } catch {}
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await api.post<{
        ok: boolean;
        ticketCode?: string;
        supportWhatsapp?: string | null;
        _dev_url?: string;
      }>('/auth/forgot-password', {
        email: email.trim(),
        tenantSlug: slug.trim(),
        contactPhone: contactPhone.trim() || undefined,
      });
      setDone(true);
      if (res.data.ticketCode) setTicketCode(res.data.ticketCode);
      if (res.data.supportWhatsapp) setSupportWa(res.data.supportWhatsapp);
      if (res.data._dev_url) setDevUrl(res.data._dev_url);
    } catch {
      setError('Ocurrió un error. Verificá los datos e intentá de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  const whatsappSupportLink = supportWa
    ? `https://wa.me/${supportWa}?text=${encodeURIComponent(
        `Hola Soporte! Generé el ticket ${ticketCode || ''} para recuperar la contraseña de "${slug}" (${email}).`,
      )}`
    : null;

  return (
    <div className="min-h-screen bg-navy flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 bg-gold/10 border border-gold/20 rounded-3xl flex items-center justify-center mx-auto">
            <KeyRound className="w-7 h-7 text-gold" />
          </div>
          <h1 className="text-xl font-bold text-ivory">Soporte · Recuperar acceso</h1>
          <p className="text-xs text-ivory/50 leading-relaxed">
            Nuestro equipo de soporte técnico procesará tu solicitud al instante y te enviará un enlace seguro.
          </p>
        </div>

        {done ? (
          <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-2xl p-5 space-y-3.5 text-center">
            <CheckCircle2 className="w-9 h-9 text-emerald-400 mx-auto" />
            <div>
              <p className="text-sm text-emerald-300 font-bold">¡Solicitud recibida por Soporte!</p>
              {ticketCode && (
                <p className="text-xs text-gold font-mono mt-1">Ticket #{ticketCode}</p>
              )}
            </div>
            <p className="text-xs text-ivory/65 leading-relaxed">
              En los próximos segundos recibirás tu enlace seguro para crear una nueva contraseña en tu correo{contactPhone ? ' y en tu WhatsApp' : ''}. El enlace expira en 1 hora.
            </p>
            {whatsappSupportLink && (
              <a
                href={whatsappSupportLink}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-green-600 hover:bg-green-500 text-white text-xs font-bold transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                Escribir a Soporte por WhatsApp
              </a>
            )}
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
              <label className="block text-xs text-ivory/55 mb-1.5">Código del comercio *</label>
              <input
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                required
                placeholder="ej: mi-comercio"
                className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs text-ivory/55 mb-1.5">Tu email registrado *</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="admin@tucomercio.com"
                className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs text-ivory/55 mb-1.5">
                WhatsApp de contacto <span className="text-ivory/35">(opcional, para recibirlo ahí)</span>
              </label>
              <input
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="Ej: 5491155551234"
                className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors"
              />
            </div>
            {error && (
              <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{error}</p>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-3 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl transition-colors"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              Solicitar recuperación de acceso
            </button>
          </form>
        )}

        <Link
          href="/login"
          className="flex items-center justify-center gap-1.5 text-xs text-ivory/35 hover:text-ivory/70 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio de sesión
        </Link>
      </div>
    </div>
  );
}
