'use client';

import { useState, useEffect } from 'react';
import { CalendarCheck, Save, Loader2, ExternalLink, Copy, Check } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

export default function BookingConfigCard({ hideHeaderLinks = false }: { hideHeaderLinks?: boolean }) {
  const { tenant, refreshSession } = useAuth();
  const [slotIntervalMin, setSlotIntervalMin] = useState<string>('30');
  const [maxConcurrentBookings, setMaxConcurrentBookings] = useState<string>('1');
  const [includeServices, setIncludeServices] = useState<boolean>(false);
  const [subtitle, setSubtitle] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSlotIntervalMin(String(tenant?.bookingConfig?.slotIntervalMin ?? 30));
    setMaxConcurrentBookings(String(tenant?.bookingConfig?.maxConcurrentBookings ?? 1));
    setIncludeServices(Boolean(tenant?.bookingConfig?.includeServices));
    setSubtitle(tenant?.menuSubtitle ?? '');
    setBannerUrl(tenant?.menuBannerUrl ?? '');
  }, [tenant]);

  const handleSave = async () => {
    const parsedInterval = Math.max(5, Math.min(180, Math.round(Number(slotIntervalMin) || 30)));
    const parsedCapacity = Math.max(1, Math.min(50, Math.round(Number(maxConcurrentBookings) || 1)));
    setSaving(true);
    try {
      await api.patch('/auth/tenant', {
        bookingConfig: {
          slotIntervalMin: parsedInterval,
          maxConcurrentBookings: parsedCapacity,
          includeServices,
        },
        menuSubtitle: subtitle.trim() || null,
        menuBannerUrl: bannerUrl.trim() || null,
      });
      await refreshSession();
      toast.success('Configuración de agenda guardada');
    } catch {
      toast.error('No se pudo guardar la configuración de agenda');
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
    <div className="space-y-4">
      {!hideHeaderLinks && tenant?.slug && (
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-ivory/10">
          <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
            <CalendarCheck className="w-3.5 h-3.5 text-gold" /> Agenda y Web de Reservas
          </p>
          <div className="flex items-center gap-1.5">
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
        </div>
      )}

      {/* Intervalo manual + Capacidad simultánea */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-ivory/65 mb-1">Cada cuánto son los turnos (minutos)</label>
          <input
            type="number"
            inputMode="numeric"
            data-vk-inline="true"
            min={5}
            max={180}
            value={slotIntervalMin}
            onChange={(e) => setSlotIntervalMin(e.target.value)}
            placeholder="30"
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-sm text-ivory outline-none tabular-nums"
          />
        </div>

        <div>
          <label className="block text-xs text-ivory/65 mb-1">Turnos simultáneos por horario</label>
          <input
            type="number"
            inputMode="numeric"
            data-vk-inline="true"
            min={1}
            max={50}
            value={maxConcurrentBookings}
            onChange={(e) => setMaxConcurrentBookings(e.target.value)}
            placeholder="1"
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-sm text-ivory outline-none tabular-nums"
          />
        </div>
      </div>

      {/* Opcional: incluir selección de servicios */}
      <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-ivory/10 hover:border-gold/30 cursor-pointer transition-colors">
        <input
          type="checkbox"
          checked={includeServices}
          onChange={(e) => setIncludeServices(e.target.checked)}
          className="mt-0.5 w-4 h-4 rounded border-ivory/30 bg-navy accent-[var(--color-gold)] cursor-pointer flex-shrink-0"
        />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ivory">Incluir servicios</p>
          <p className="text-[11px] text-ivory/50 leading-snug mt-0.5">
            Si lo activás, los clientes y vos van a poder elegir servicios cargados en Inventario al pedir un turno. Desactivado, el turno pide solo fecha, horario y datos del cliente.
          </p>
        </div>
      </label>

      {/* Textos y portada de la web pública (el color hereda automáticamente el del sistema) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-ivory/10">
        <div>
          <label className="block text-xs text-ivory/65 mb-1">Subtítulo / bienvenida (opcional)</label>
          <input
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Ej: Reservá tu turno online en 1 minuto"
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
          />
        </div>
        <div>
          <label className="block text-xs text-ivory/65 mb-1">URL de portada / banner (opcional)</label>
          <input
            type="url"
            value={bannerUrl}
            onChange={(e) => setBannerUrl(e.target.value)}
            placeholder="https://..."
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
          />
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-ivory/10">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-xs font-bold transition-colors"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          Guardar agenda
        </button>
      </div>
    </div>
  );
}
