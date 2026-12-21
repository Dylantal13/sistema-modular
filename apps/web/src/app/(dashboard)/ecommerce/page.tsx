'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Store, Globe, Plus, Trash2, RefreshCw, ExternalLink, Copy, Check, ShoppingBag,
  Truck, Palette, Save, Loader2, QrCode,
} from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';

type StoreTab = 'delivery' | 'design' | 'integrations';

interface DeliveryZoneItem {
  id: string;
  name: string;
  fee: number;
}

export default function EcommercePage() {
  const { tenant, refreshSession } = useAuth();
  const [activeTab, setActiveTab] = useState<StoreTab>('delivery');
  const [copied, setCopied] = useState(false);

  // Envíos y pagos
  const [feeMode, setFeeMode] = useState<'FREE' | 'FIXED' | 'COORDINATE'>('COORDINATE');
  const [fixedFee, setFixedFee] = useState('');
  const [freeAbove, setFreeAbove] = useState('');
  const [minOrder, setMinOrder] = useState('');
  const [estimatedTime, setEstimatedTime] = useState('24 a 48 hs');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [allowMpOnline, setAllowMpOnline] = useState(true);
  const [zones, setZones] = useState<DeliveryZoneItem[]>([]);
  const [savingDelivery, setSavingDelivery] = useState(false);

  // Diseño (hereda color del sistema automáticamente)
  const [storeSubtitle, setStoreSubtitle] = useState('');
  const [storeBannerUrl, setStoreBannerUrl] = useState('');
  const [savingBrand, setSavingBrand] = useState(false);

  // Integraciones externas
  const [configs, setConfigs] = useState<any[]>([]);
  const [loadingExt, setLoadingExt] = useState(true);
  const [form, setForm] = useState({ platform: 'tiendanube', apiKey: '', storeId: '' });
  const [syncing, setSyncing] = useState<string | null>(null);

  useEffect(() => {
    const cfg = tenant?.deliveryConfig;
    setFeeMode(cfg?.feeMode || 'COORDINATE');
    setFixedFee(cfg?.fixedFee ? String(cfg.fixedFee) : '');
    setFreeAbove(cfg?.freeAbove ? String(cfg.freeAbove) : '');
    setMinOrder(cfg?.minOrder ? String(cfg.minOrder) : '');
    setEstimatedTime(cfg?.estimatedTime || '24 a 48 hs');
    setWhatsappNumber(cfg?.whatsappNumber ?? tenant?.phone ?? '');
    setAllowMpOnline(cfg?.allowMpOnline !== false);
    setZones(Array.isArray(cfg?.zones) ? cfg.zones : []);
    setStoreSubtitle(tenant?.menuSubtitle ?? '');
    setStoreBannerUrl(tenant?.menuBannerUrl ?? '');
  }, [tenant]);

  useEffect(() => {
    api.get('/ecommerce/configs')
      .then((res) => setConfigs(Array.isArray(res.data) ? res.data : []))
      .catch(() => {})
      .finally(() => setLoadingExt(false));
  }, []);

  const handleSaveDelivery = async () => {
    setSavingDelivery(true);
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
      toast.success('Configuración de envíos y pagos guardada');
    } catch {
      toast.error('No se pudo guardar la configuración');
    } finally {
      setSavingDelivery(false);
    }
  };

  const handleSaveDesign = async () => {
    setSavingBrand(true);
    try {
      await api.patch('/auth/tenant', {
        menuSubtitle: storeSubtitle.trim() || null,
        menuBannerUrl: storeBannerUrl.trim() || null,
      });
      await refreshSession();
      toast.success('Diseño de la tienda guardado');
    } catch {
      toast.error('No se pudo guardar el diseño');
    } finally {
      setSavingBrand(false);
    }
  };

  const saveExternalConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/ecommerce/configs', form);
      setConfigs((prev) =>
        prev.find((c) => c.platform === data.platform)
          ? prev.map((c) => (c.platform === data.platform ? data : c))
          : [...prev, data],
      );
      setForm({ platform: 'tiendanube', apiKey: '', storeId: '' });
      toast.success('Integración guardada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al guardar');
    }
  };

  const syncCatalog = async (configId: string) => {
    setSyncing(configId);
    try {
      const { data } = await api.post(`/ecommerce/sync/${configId}`);
      toast.success(`${data.synced} productos sincronizados`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al sincronizar');
    } finally {
      setSyncing(null);
    }
  };

  const deleteConfig = async (id: string) => {
    await api.delete(`/ecommerce/configs/${id}`);
    setConfigs((prev) => prev.filter((c) => c.id !== id));
    toast.success('Integración eliminada');
  };

  const storePath = `/tienda/${tenant?.slug || ''}`;

  const handleCopyLink = () => {
    if (typeof window === 'undefined' || !tenant?.slug) return;
    navigator.clipboard?.writeText(`${window.location.origin}${storePath}`).then(() => {
      setCopied(true);
      toast.success('Link copiado');
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* Header único y limpio */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
            <Store className="w-5 h-5 text-gold" /> Tienda Online
          </h1>
          <p className="text-xs text-ivory/50 mt-0.5">
            Catálogo público conectado a tu Inventario con envíos, retiro y QR Mercado Pago.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/pedidos"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/85 transition-colors"
          >
            <ShoppingBag className="w-3.5 h-3.5 text-gold" /> Ver pedidos
          </Link>
          {tenant?.slug && (
            <>
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/85 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                Copiar link
              </button>
              <a
                href={storePath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors shadow-lg shadow-gold/20"
              >
                Abrir tienda <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </>
          )}
        </div>
      </div>

      {/* Contenedor único con 3 pestañas minimalistas que entra en 1 viewport */}
      <div className="rounded-2xl bg-navy-light border border-ivory/10 overflow-hidden">
        {/* Pestañas */}
        <div className="px-4 pt-3 border-b border-ivory/10 flex items-center gap-1.5 overflow-x-auto">
          {([
            { id: 'delivery' as const, label: 'Envíos y Pagos', icon: Truck },
            { id: 'design' as const, label: 'Diseño', icon: Palette },
            { id: 'integrations' as const, label: `Integraciones${configs.length > 0 ? ` (${configs.length})` : ''}`, icon: Globe },
          ]).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-gold text-gold'
                    : 'border-transparent text-ivory/55 hover:text-ivory'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Contenido de la pestaña activa */}
        <div className="p-5">
          {activeTab === 'delivery' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {([
                  { id: 'FREE', label: 'Envío gratis', desc: 'Sin cargo adicional' },
                  { id: 'FIXED', label: 'Precio fijo', desc: 'Importe único de envío' },
                  { id: 'COORDINATE', label: 'A coordinar', desc: 'Se acuerda por WhatsApp' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFeeMode(opt.id)}
                    className={`text-left px-3.5 py-2.5 rounded-xl border transition-all ${
                      feeMode === opt.id
                        ? 'bg-gold/15 border-gold/50 text-ivory'
                        : 'bg-navy/50 border-ivory/10 text-ivory/65 hover:border-ivory/25'
                    }`}
                  >
                    <p className="text-xs font-bold">{opt.label}</p>
                    <p className="text-[11px] text-ivory/45">{opt.desc}</p>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {feeMode === 'FIXED' && (
                  <div>
                    <label className="block text-[11px] text-ivory/60 mb-1">Costo de envío ($)</label>
                    <input
                      type="number"
                      data-vk-inline="true"
                      min="0"
                      value={fixedFee}
                      onChange={(e) => setFixedFee(e.target.value)}
                      placeholder="2500"
                      className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-xs text-ivory outline-none tabular-nums"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] text-ivory/60 mb-1">Envío gratis desde ($)</label>
                  <input
                    type="number"
                    data-vk-inline="true"
                    min="0"
                    value={freeAbove}
                    onChange={(e) => setFreeAbove(e.target.value)}
                    placeholder="Opcional (ej: 50000)"
                    className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-xs text-ivory outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ivory/60 mb-1">Pedido mínimo delivery ($)</label>
                  <input
                    type="number"
                    data-vk-inline="true"
                    min="0"
                    value={minOrder}
                    onChange={(e) => setMinOrder(e.target.value)}
                    placeholder="Opcional (ej: 10000)"
                    className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-xs text-ivory outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ivory/60 mb-1">Demora estimada</label>
                  <input
                    type="text"
                    value={estimatedTime}
                    onChange={(e) => setEstimatedTime(e.target.value)}
                    placeholder="24 a 48 hs"
                    className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
                <div className={feeMode === 'FIXED' ? 'sm:col-span-2 lg:col-span-4' : ''}>
                  <label className="block text-[11px] text-ivory/60 mb-1">WhatsApp de pedidos</label>
                  <input
                    type="text"
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    placeholder="+54 9 11 1234-5678"
                    className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
              </div>

              {/* Zonas opcionales */}
              <div className="space-y-2 pt-2 border-t border-ivory/10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ivory/70">Zonas con tarifa propia <span className="text-ivory/35 font-normal">(opcional)</span></span>
                  <button
                    type="button"
                    onClick={() => setZones((prev) => [...prev, { id: `z-${Date.now().toString(36)}`, name: '', fee: 0 }])}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/10 text-[11px] font-semibold text-gold transition-colors"
                  >
                    <Plus className="w-3 h-3" /> Agregar zona
                  </button>
                </div>
                {zones.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {zones.map((z) => (
                      <div key={z.id} className="flex items-center gap-1.5 bg-navy/60 border border-ivory/10 rounded-xl p-1.5">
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
                          data-vk-inline="true"
                          min="0"
                          value={z.fee}
                          onChange={(e) => setZones((prev) => prev.map((it) => (it.id === z.id ? { ...it, fee: Number(e.target.value) || 0 } : it)))}
                          className="w-20 bg-navy border border-ivory/10 rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setZones((prev) => prev.filter((it) => it.id !== z.id))}
                          className="p-1 text-ivory/40 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-ivory/10">
                <label className="flex items-center gap-2 text-xs text-ivory/80 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allowMpOnline}
                    onChange={(e) => setAllowMpOnline(e.target.checked)}
                    className="w-4 h-4 rounded accent-gold cursor-pointer"
                  />
                  <QrCode className="w-3.5 h-3.5 text-sky-400 flex-shrink-0" />
                  <span>Permitir pago con <strong>QR Mercado Pago</strong> en la tienda online</span>
                </label>
                <button
                  type="button"
                  onClick={handleSaveDelivery}
                  disabled={savingDelivery}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-xs font-bold transition-colors flex-shrink-0"
                >
                  {savingDelivery ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar cambios
                </button>
              </div>
            </div>
          )}

          {activeTab === 'design' && (
            <div className="space-y-4">
              <p className="text-xs text-ivory/55">
                El color principal de tu tienda se sincroniza automáticamente con el color de marca elegido en <strong>Configuración → Apariencia</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs text-ivory/65 mb-1">Descripción / bienvenida</label>
                  <input
                    type="text"
                    value={storeSubtitle}
                    onChange={(e) => setStoreSubtitle(e.target.value)}
                    placeholder="Ej: Envíos a todo el país · Retiro sin cargo en el local"
                    className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/45 rounded-xl px-3.5 py-2.5 text-xs text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ivory/65 mb-1">URL de portada / banner (opcional)</label>
                  <input
                    type="url"
                    value={storeBannerUrl}
                    onChange={(e) => setStoreBannerUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/45 rounded-xl px-3.5 py-2.5 text-xs text-ivory outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end pt-3 border-t border-ivory/10">
                <button
                  type="button"
                  onClick={handleSaveDesign}
                  disabled={savingBrand}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-xs font-bold transition-colors"
                >
                  {savingBrand ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar diseño
                </button>
              </div>
            </div>
          )}

          {activeTab === 'integrations' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <form onSubmit={saveExternalConfig} className="space-y-2.5">
                <p className="text-xs font-semibold text-ivory/75">Conectar plataforma externa (opcional)</p>
                <select
                  value={form.platform}
                  onChange={(e) => setForm({ ...form, platform: e.target.value })}
                  className="w-full px-3 py-2 bg-navy border border-ivory/15 rounded-xl text-xs text-ivory"
                >
                  <option value="tiendanube">Tiendanube</option>
                  <option value="mercadolibre">Mercado Libre</option>
                </select>
                <input
                  value={form.apiKey}
                  onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                  placeholder="API Key / Token"
                  required
                  className="w-full px-3 py-2 bg-navy border border-ivory/15 rounded-xl text-xs text-ivory"
                />
                <input
                  value={form.storeId}
                  onChange={(e) => setForm({ ...form, storeId: e.target.value })}
                  placeholder="Store ID (opcional)"
                  className="w-full px-3 py-2 bg-navy border border-ivory/15 rounded-xl text-xs text-ivory"
                />
                <button
                  type="submit"
                  className="w-full px-4 py-2 bg-gold hover:bg-gold-light text-navy font-bold text-xs rounded-xl flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Guardar integración
                </button>
              </form>

              <div className="space-y-2">
                {loadingExt ? null : configs.length === 0 ? (
                  <div className="bg-navy/50 border border-ivory/10 rounded-xl p-8 text-center">
                    <Globe className="w-6 h-6 text-ivory/25 mx-auto mb-1.5" />
                    <p className="text-ivory/45 text-xs">Sin integraciones externas conectadas</p>
                  </div>
                ) : (
                  configs.map((c) => (
                    <div key={c.id} className="bg-navy/60 border border-ivory/10 rounded-xl p-3 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-ivory capitalize">{c.platform}</p>
                        <p className="text-[11px] text-ivory/45">{c.storeId ? `ID: ${c.storeId}` : 'Conectada'}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => syncCatalog(c.id)}
                          disabled={syncing === c.id}
                          className="px-2.5 py-1.5 rounded-lg bg-gold/15 text-gold text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <RefreshCw className={`w-3 h-3 ${syncing === c.id ? 'animate-spin' : ''}`} /> Sincronizar
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteConfig(c.id)}
                          className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
