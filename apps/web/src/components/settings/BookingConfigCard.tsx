'use client';

import { useState, useEffect, useRef } from 'react';
import { CalendarCheck, Save, Loader2, ExternalLink, Copy, Check, Upload, Trash2, Image as ImageIcon } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { compressImageFile } from '@/lib/image-compress';

export default function BookingConfigCard({ hideHeaderLinks = false }: { hideHeaderLinks?: boolean }) {
  const { tenant, refreshSession } = useAuth();
  const [slotIntervalMin, setSlotIntervalMin] = useState<string>('30');
  const [maxConcurrentBookings, setMaxConcurrentBookings] = useState<string>('1');
  const [includeServices, setIncludeServices] = useState<boolean>(false);
  const [subtitle, setSubtitle] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSlotIntervalMin(String(tenant?.bookingConfig?.slotIntervalMin ?? 30));
    setMaxConcurrentBookings(String(tenant?.bookingConfig?.maxConcurrentBookings ?? 1));
    setIncludeServices(Boolean(tenant?.bookingConfig?.includeServices));
    setSubtitle(tenant?.menuSubtitle ?? '');
    setBannerUrl(tenant?.menuBannerUrl ?? '');
  }, [tenant]);

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, { maxWidth: 1280, maxHeight: 640, quality: 0.84 });
      setBannerUrl(dataUrl);
      toast.success('Portada cargada. Guardá para aplicar los cambios.');
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo cargar la imagen');
    }
  };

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

      {/* Intervalo + Capacidad */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Cada cuántos minutos</label>
          <input
            type="number"
            inputMode="numeric"
            data-vk-inline="true"
            min={5}
            max={180}
            value={slotIntervalMin}
            onChange={(e) => setSlotIntervalMin(e.target.value)}
            placeholder="30"
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none tabular-nums"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Turnos simultáneos</label>
          <input
            type="number"
            inputMode="numeric"
            data-vk-inline="true"
            min={1}
            max={50}
            value={maxConcurrentBookings}
            onChange={(e) => setMaxConcurrentBookings(e.target.value)}
            placeholder="1"
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none tabular-nums"
          />
        </div>
      </div>

      {/* Checkbox compacto: Incluir servicios */}
      <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-ivory/10 hover:border-gold/35 cursor-pointer transition-colors">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ivory">Incluir selección de servicios</p>
          <p className="text-[11px] text-ivory/45 truncate">
            Desactivado: el cliente elige solo fecha, horario y sus datos.
          </p>
        </div>
        <input
          type="checkbox"
          checked={includeServices}
          onChange={(e) => setIncludeServices(e.target.checked)}
          className="w-4 h-4 rounded border-ivory/30 bg-navy accent-[var(--color-gold)] cursor-pointer flex-shrink-0"
        />
      </label>

      {/* Subtítulo */}
      <div>
        <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Mensaje de bienvenida (opcional)</label>
        <input
          type="text"
          value={subtitle}
          onChange={(e) => setSubtitle(e.target.value)}
          placeholder="Ej: Reservá tu turno online en 1 minuto"
          className="w-full bg-white/5 border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
        />
      </div>

      {/* Subida de portada / banner */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-[11px] font-semibold text-ivory/65">Foto de portada (opcional)</label>
          {bannerUrl && (
            <button
              type="button"
              onClick={() => setBannerUrl('')}
              className="inline-flex items-center gap-1 text-[11px] text-red-400 hover:text-red-300 font-semibold"
            >
              <Trash2 className="w-3 h-3" /> Quitar
            </button>
          )}
        </div>
        <input
          ref={bannerInputRef}
          type="file"
          accept="image/*"
          onChange={handleBannerUpload}
          className="hidden"
        />
        {bannerUrl ? (
          <div className="relative rounded-xl overflow-hidden border border-ivory/15 group">
            <img src={bannerUrl} alt="Portada" className="w-full h-24 object-cover" />
            <button
              type="button"
              onClick={() => bannerInputRef.current?.click()}
              className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center gap-1.5 text-xs font-bold text-white transition-opacity"
            >
              <Upload className="w-3.5 h-3.5" /> Cambiar imagen
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => bannerInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 py-4 px-3 rounded-xl border border-dashed border-ivory/20 hover:border-gold/50 bg-white/[0.02] hover:bg-white/[0.04] text-xs font-semibold text-ivory/65 hover:text-ivory transition-colors"
          >
            <ImageIcon className="w-4 h-4 text-gold" />
            Subir foto de portada desde tu dispositivo
          </button>
        )}
      </div>

      <div className="flex justify-end pt-1">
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
