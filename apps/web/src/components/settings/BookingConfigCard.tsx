'use client';

import { useState, useEffect } from 'react';
import { CalendarCheck, Save, Loader2, ExternalLink, Copy, Check, Sun, Moon, Palette } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

const INTERVAL_OPTIONS = [15, 20, 30, 45, 60];

export default function BookingConfigCard() {
  const { tenant, refreshSession } = useAuth();
  const [slotIntervalMin, setSlotIntervalMin] = useState<number>(30);
  const [maxConcurrentBookings, setMaxConcurrentBookings] = useState<number>(1);
  const [subtitle, setSubtitle] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [menuTheme, setMenuTheme] = useState<'DARK' | 'LIGHT'>('DARK');
  const [accentColor, setAccentColor] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSlotIntervalMin(tenant?.bookingConfig?.slotIntervalMin ?? 30);
    setMaxConcurrentBookings(tenant?.bookingConfig?.maxConcurrentBookings ?? 1);
    setSubtitle(tenant?.menuSubtitle ?? '');
    setBannerUrl(tenant?.menuBannerUrl ?? '');
    setMenuTheme(tenant?.menuTheme === 'LIGHT' ? 'LIGHT' : 'DARK');
    setAccentColor(tenant?.menuAccentColor || tenant?.themeAccentColor || '#f5ba46');
  }, [tenant]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.patch('/auth/tenant', {
        bookingConfig: {
          slotIntervalMin,
          maxConcurrentBookings: Math.max(1, Math.min(50, Number(maxConcurrentBookings) || 1)),
        },
        menuSubtitle: subtitle.trim() || null,
        menuBannerUrl: bannerUrl.trim() || null,
        menuTheme,
        menuAccentColor: accentColor.trim() || null,
      });
      await refreshSession();
      toast.success('Configuración de Turnos y Web de Reservas guardada');
    } catch {
      toast.error('No se pudo guardar la configuración de reservas');
    } finally {
      setSaving(false);
    }
  };

  const publicPath = `/reservas/${tenant?.slug || ''}`;

  const handleCopy = () => {
    if (typeof window === 'undefined' || !tenant?.slug) return;
    navigator.clipboard?.writeText(`${window.location.origin}${publicPath}`).then(() => {
      setCopied(true);
      toast.success('Link de reservas copiado');
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  return (
    <div className="rounded-xl border border-ivory/10 bg-navy/40 p-4 space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
            <CalendarCheck className="w-3.5 h-3.5 text-gold" />
            Agenda de Turnos y Personalización de Web de Reservas
          </p>
          <p className="text-[11px] text-ivory/50">
            Definí cada cuántos minutos se ofrecen turnos, cuántas personas podés atender en simultáneo y la estética de tu web pública.
          </p>
        </div>
        {tenant?.slug && (
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/80 transition-colors"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              Copiar link
            </button>
            <a
              href={publicPath}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-[11px] font-bold text-gold transition-colors"
            >
              Abrir web <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>

      {/* Intervalo + Capacidad simultánea */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] text-ivory/60 mb-1.5">Cada cuánto son los turnos</label>
          <div className="grid grid-cols-5 gap-1.5">
            {INTERVAL_OPTIONS.map((min) => (
              <button
                key={min}
                type="button"
                onClick={() => setSlotIntervalMin(min)}
                className={`py-1.5 rounded-lg text-xs font-bold border transition-all tabular-nums ${
                  slotIntervalMin === min
                    ? 'bg-gold text-navy border-gold'
                    : 'bg-white/5 border-ivory/10 text-ivory/70 hover:border-ivory/25'
                }`}
              >
                {min}m
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[11px] text-ivory/60 mb-1.5">
            Turnos simultáneos por horario <span className="text-ivory/35">(ej: cantidad de sillones / boxes)</span>
          </label>
          <input
            type="number"
            min={1}
            max={50}
            value={maxConcurrentBookings}
            onChange={(e) => setMaxConcurrentBookings(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-lg px-3 py-1.5 text-xs text-ivory outline-none tabular-nums"
          />
        </div>
      </div>

      {/* Personalización visual compartida de Web Pública (Tienda / Reservas) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-ivory/10">
        <div className="sm:col-span-2">
          <label className="block text-[11px] text-ivory/55 mb-1">Subtítulo / bienvenida de la web pública</label>
          <input
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Ej: Reservá tu turno online en 1 minuto"
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-lg px-3 py-1.5 text-xs text-ivory outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] text-ivory/55 mb-1">Tema de la web pública</label>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setMenuTheme('DARK')}
              className={`py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center justify-center gap-1 ${
                menuTheme === 'DARK' ? 'bg-gold/20 border-gold text-gold' : 'bg-white/5 border-ivory/10 text-ivory/60'
              }`}
            >
              <Moon className="w-3 h-3" /> Oscuro
            </button>
            <button
              type="button"
              onClick={() => setMenuTheme('LIGHT')}
              className={`py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center justify-center gap-1 ${
                menuTheme === 'LIGHT' ? 'bg-gold/20 border-gold text-gold' : 'bg-white/5 border-ivory/10 text-ivory/60'
              }`}
            >
              <Sun className="w-3 h-3" /> Claro
            </button>
          </div>
        </div>
        <div>
          <label className="block text-[11px] text-ivory/55 mb-1 flex items-center gap-1">
            <Palette className="w-3 h-3 text-gold" /> Color de acento
          </label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={accentColor || '#f5ba46'}
              onChange={(e) => setAccentColor(e.target.value)}
              className="w-8 h-8 rounded-lg bg-transparent border border-ivory/15 cursor-pointer"
            />
            <input
              type="text"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              placeholder="#f5ba46"
              className="flex-1 min-w-0 bg-white/5 border border-ivory/15 rounded-lg px-2 py-1.5 text-xs font-mono text-ivory outline-none"
            />
          </div>
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <label className="block text-[11px] text-ivory/55 mb-1">URL de imagen de portada / banner (opcional)</label>
          <input
            type="url"
            value={bannerUrl}
            onChange={(e) => setBannerUrl(e.target.value)}
            placeholder="https://..."
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-lg px-3 py-1.5 text-xs text-ivory outline-none"
          />
        </div>
        <div className="flex items-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-xs font-bold transition-colors"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Guardar agenda
          </button>
        </div>
      </div>
    </div>
  );
}
