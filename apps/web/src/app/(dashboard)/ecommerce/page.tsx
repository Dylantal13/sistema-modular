'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Store, Globe, Plus, Trash2, RefreshCw, ExternalLink, Copy, Check, ShoppingBag,
} from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import DeliveryConfigCard from '@/components/settings/DeliveryConfigCard';

export default function EcommercePage() {
  const { tenant } = useAuth();
  const [configs, setConfigs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ platform: 'tiendanube', apiKey: '', storeId: '' });
  const [syncing, setSyncing] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showExternal, setShowExternal] = useState(false);

  useEffect(() => {
    api.get('/ecommerce/configs')
      .then((configRes) => setConfigs(Array.isArray(configRes.data) ? configRes.data : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const saveConfig = async (e: React.FormEvent) => {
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
      toast.success(`${data.synced} productos sincronizados con ${data.platform}`);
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
      toast.success('Link de tu Tienda Online copiado');
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* Encabezado principal de Tienda Online */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
            <Store className="w-5 h-5 text-gold" /> Tienda Online
          </h1>
          <p className="text-xs text-ivory/55 mt-0.5">
            Tu catálogo público conectado al Inventario con envíos a domicilio, retiro en local y cobro con QR Mercado Pago.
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

      {/* Configuración completa de Envíos, Zonas y QR Mercado Pago en Tienda Online */}
      <DeliveryConfigCard />

      {/* Integraciones externas opcionales (Tiendanube / Mercado Libre) */}
      <div className="rounded-2xl bg-navy-light border border-ivory/10 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-gold" /> Integraciones externas (opcional)
            </p>
            <p className="text-[11px] text-ivory/50">
              Conectá tu catálogo con Tiendanube o Mercado Libre si ya vendés en esas plataformas.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowExternal((v) => !v)}
            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80"
          >
            {showExternal ? 'Ocultar' : `Configurar (${configs.length})`}
          </button>
        </div>

        {showExternal && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-ivory/10">
            <form onSubmit={saveConfig} className="space-y-2.5">
              <select
                value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
                className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-xs text-ivory"
              >
                <option value="tiendanube">Tiendanube</option>
                <option value="mercadolibre">Mercado Libre</option>
              </select>
              <input
                value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                placeholder="API Key / Token"
                required
                className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-xs text-ivory"
              />
              <input
                value={form.storeId}
                onChange={(e) => setForm({ ...form, storeId: e.target.value })}
                placeholder="Store ID (opcional)"
                className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-xs text-ivory"
              />
              <button
                type="submit"
                className="w-full px-4 py-2 bg-gold hover:bg-gold-light text-navy font-bold text-xs rounded-xl flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Guardar integración
              </button>
            </form>

            <div className="space-y-2">
              {loading ? null : configs.length === 0 ? (
                <div className="bg-navy/60 border border-ivory/10 rounded-xl p-6 text-center">
                  <Globe className="w-6 h-6 text-ivory/25 mx-auto mb-1.5" />
                  <p className="text-ivory/40 text-xs">Sin integraciones externas conectadas</p>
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
    </motion.div>
  );
}
