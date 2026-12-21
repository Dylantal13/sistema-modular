'use client';

import { useState, useEffect } from 'react';
import { Truck, Plus, Trash2, Save, Loader2, ExternalLink, Copy, Check, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

export interface DeliveryZoneItem {
  id: string;
  name: string;
  fee: number;
}

export interface DeliveryConfigValue {
  feeMode: 'FREE' | 'FIXED' | 'COORDINATE';
  fixedFee: number;
  freeAbove: number | null;
  minOrder: number | null;
  estimatedTime: string;
  whatsappNumber: string;
  allowMpOnline: boolean;
  zones: DeliveryZoneItem[];
}

export default function DeliveryConfigCard() {
  const { tenant, refreshSession } = useAuth();
  const isRetail = tenant?.businessProfile === 'RETAIL';
  const publicPath = isRetail ? `/tienda/${tenant?.slug || ''}` : `/carta/${tenant?.slug || ''}`;

  const [feeMode, setFeeMode] = useState<'FREE' | 'FIXED' | 'COORDINATE'>('COORDINATE');
  const [fixedFee, setFixedFee] = useState('');
  const [freeAbove, setFreeAbove] = useState('');
  const [minOrder, setMinOrder] = useState('');
  const [estimatedTime, setEstimatedTime] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [allowMpOnline, setAllowMpOnline] = useState(true);
  const [zones, setZones] = useState<DeliveryZoneItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const cfg = tenant?.deliveryConfig;
    if (!cfg) {
      setFeeMode('COORDINATE');
      setFixedFee('');
      setFreeAbove('');
      setMinOrder('');
      setEstimatedTime(isRetail ? '24 a 48 hs' : '30 a 45 min');
      setWhatsappNumber(tenant?.phone || '');
      setAllowMpOnline(true);
      setZones([]);
      return;
    }
    setFeeMode(cfg.feeMode || 'COORDINATE');
    setFixedFee(cfg.fixedFee ? String(cfg.fixedFee) : '');
    setFreeAbove(cfg.freeAbove ? String(cfg.freeAbove) : '');
    setMinOrder(cfg.minOrder ? String(cfg.minOrder) : '');
    setEstimatedTime(cfg.estimatedTime || (isRetail ? '24 a 48 hs' : '30 a 45 min'));
    setWhatsappNumber(cfg.whatsappNumber ?? tenant?.phone ?? '');
    setAllowMpOnline(cfg.allowMpOnline !== false);
    setZones(Array.isArray(cfg.zones) ? cfg.zones : []);
  }, [tenant?.deliveryConfig, tenant?.phone, isRetail]);

  const handleAddZone = () => {
    setZones((prev) => [
      ...prev,
      { id: `z-${Date.now().toString(36)}`, name: '', fee: 0 },
    ]);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const cleanZones = zones
        .map((z) => ({ id: z.id, name: z.name.trim(), fee: Math.max(0, Number(z.fee) || 0) }))
        .filter((z) => z.name.length > 0);
      await api.patch('/auth/tenant', {
        deliveryConfig: {
          feeMode,
          fixedFee: feeMode === 'FIXED' ? Math.max(0, Number(fixedFee) || 0) : 0,
          freeAbove: freeAbove.trim() ? Math.max(0, Number(freeAbove) || 0) : null,
          minOrder: minOrder.trim() ? Math.max(0, Number(minOrder) || 0) : null,
          estimatedTime: estimatedTime.trim(),
          whatsappNumber: whatsappNumber.trim(),
          allowMpOnline,
          zones: cleanZones,
        },
      });
      await refreshSession();
      toast.success('Configuración de envíos y tienda online guardada');
    } catch {
      toast.error('No se pudo guardar la configuración de envíos');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyLink = () => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}${publicPath}`;
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      toast.success('Enlace copiado');
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  return (
    <div className="rounded-xl border border-ivory/10 bg-navy/40 p-4 space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5 text-gold" />
            Envíos a domicilio y pagos en {isRetail ? 'Tienda Online' : 'Carta Pública'}
          </p>
          <p className="text-[11px] text-ivory/50">
            Definí costo de envío, envío gratis desde cierto monto, demora estimada y cobro con QR Mercado Pago.
          </p>
        </div>
        {tenant?.slug && (
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/80 transition-colors"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              Copiar link {isRetail ? 'Tienda' : 'Carta'}
            </button>
            <a
              href={publicPath}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-[11px] font-bold text-gold transition-colors"
            >
              Abrir <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>

      {/* Modalidad de costo de envío */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {([
          { id: 'FREE', label: 'Envío gratis', desc: 'Sin cargo adicional' },
          { id: 'FIXED', label: 'Precio fijo', desc: 'Un importe fijo de envío' },
          { id: 'COORDINATE', label: 'A coordinar', desc: 'Se acuerda por WhatsApp' },
        ] as const).map((opt) => {
          const active = feeMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFeeMode(opt.id)}
              className={`text-left px-3 py-2 rounded-xl border transition-all ${
                active
                  ? 'bg-gold/15 border-gold/50 text-ivory'
                  : 'bg-white/5 border-ivory/10 text-ivory/65 hover:border-ivory/25'
              }`}
            >
              <p className="text-xs font-bold">{opt.label}</p>
              <p className="text-[10px] text-ivory/50">{opt.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Campos numéricos en grilla compacta */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {feeMode === 'FIXED' && (
          <div>
            <label className="block text-[11px] text-ivory/55 mb-1">Costo de envío ($)</label>
            <input
              type="number"
              min="0"
              value={fixedFee}
              onChange={(e) => setFixedFee(e.target.value)}
              placeholder="2500"
              className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-lg px-3 py-1.5 text-xs text-ivory outline-none tabular-nums"
            />
          </div>
        )}
        <div>
          <label className="block text-[11px] text-ivory/55 mb-1">Envío gratis desde ($)</label>
          <input
            type="number"
            min="0"
            value={freeAbove}
            onChange={(e) => setFreeAbove(e.target.value)}
            placeholder="Opcional (ej: 50000)"
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-lg px-3 py-1.5 text-xs text-ivory outline-none tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[11px] text-ivory/55 mb-1">Pedido mínimo delivery ($)</label>
          <input
            type="number"
            min="0"
            value={minOrder}
            onChange={(e) => setMinOrder(e.target.value)}
            placeholder="Opcional (ej: 10000)"
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-lg px-3 py-1.5 text-xs text-ivory outline-none tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[11px] text-ivory/55 mb-1">Demora estimada</label>
          <input
            type="text"
            value={estimatedTime}
            onChange={(e) => setEstimatedTime(e.target.value)}
            placeholder={isRetail ? '24 a 48 hs' : '30 a 45 min'}
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-lg px-3 py-1.5 text-xs text-ivory outline-none"
          />
        </div>
        <div className={feeMode === 'FIXED' ? 'sm:col-span-2 lg:col-span-4' : ''}>
          <label className="block text-[11px] text-ivory/55 mb-1">WhatsApp para coordinar pedidos</label>
          <input
            type="text"
            value={whatsappNumber}
            onChange={(e) => setWhatsappNumber(e.target.value)}
            placeholder="+54 9 11 1234-5678"
            className="w-full bg-white/5 border border-ivory/15 focus:border-gold/45 rounded-lg px-3 py-1.5 text-xs text-ivory outline-none"
          />
        </div>
      </div>

      {/* Zonas de envío opcionales */}
      <div className="space-y-2 pt-2 border-t border-ivory/10">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-ivory/65">
            Zonas / barrios con tarifa propia <span className="text-ivory/35 font-normal">(opcional)</span>
          </p>
          <button
            type="button"
            onClick={handleAddZone}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/10 text-[11px] font-semibold text-gold transition-colors"
          >
            <Plus className="w-3 h-3" /> Agregar zona
          </button>
        </div>
        {zones.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {zones.map((z) => (
              <div key={z.id} className="flex items-center gap-1.5 bg-white/5 border border-ivory/10 rounded-lg p-1.5">
                <input
                  type="text"
                  value={z.name}
                  onChange={(e) => setZones((prev) => prev.map((it) => (it.id === z.id ? { ...it, name: e.target.value } : it)))}
                  placeholder="Ej: Centro"
                  className="flex-1 min-w-0 bg-transparent text-xs text-ivory px-2 py-1 outline-none"
                />
                <span className="text-[11px] text-ivory/40">$</span>
                <input
                  type="number"
                  min="0"
                  value={z.fee}
                  onChange={(e) => setZones((prev) => prev.map((it) => (it.id === z.id ? { ...it, fee: Number(e.target.value) || 0 } : it)))}
                  className="w-20 bg-navy/60 border border-ivory/10 rounded px-2 py-1 text-xs text-ivory tabular-nums outline-none"
                />
                <button
                  type="button"
                  onClick={() => setZones((prev) => prev.filter((it) => it.id !== z.id))}
                  className="p-1 text-ivory/40 hover:text-red-400 transition-colors"
                  title="Quitar zona"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pago QR Mercado Pago en tienda online + botón Guardar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-ivory/10">
        <label className="flex items-center gap-2 text-xs text-ivory/80 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={allowMpOnline}
            onChange={(e) => setAllowMpOnline(e.target.checked)}
            className="w-4 h-4 rounded accent-gold cursor-pointer"
          />
          <QrCode className="w-3.5 h-3.5 text-sky-400 flex-shrink-0" />
          <span>Ofrecer pago con <strong>QR Mercado Pago</strong> en la tienda online (si tu cuenta MP está conectada)</span>
        </label>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-xs font-bold transition-colors flex-shrink-0"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          Guardar envíos
        </button>
      </div>
    </div>
  );
}
