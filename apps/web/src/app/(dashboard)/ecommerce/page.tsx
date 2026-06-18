'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Globe, Plus, Trash2, RefreshCw, Check } from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';

export default function EcommercePage() {
  const [configs, setConfigs] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ platform: 'tiendanube', apiKey: '', storeId: '' });
  const [syncing, setSyncing] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.get('/ecommerce/configs'), api.get('/ecommerce/sync-logs')])
      .then(([configRes, logRes]) => { setConfigs(configRes.data); setLogs(logRes.data); })
      .catch(() => toast.error('Error al cargar'))
      .finally(() => setLoading(false));
  }, []);

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/ecommerce/configs', form);
      setConfigs(prev => prev.find(c => c.platform === data.platform) ? prev.map(c => c.platform === data.platform ? data : c) : [...prev, data]);
      setForm({ platform: 'tiendanube', apiKey: '', storeId: '' });
      toast.success('Configuración guardada');
    } catch (err: any) { toast.error(err?.response?.data?.error || 'Error'); }
  };

  const syncCatalog = async (configId: string) => {
    setSyncing(configId);
    try {
      const { data } = await api.post(`/ecommerce/sync/${configId}`);
      toast.success(`${data.synced} productos sincronizados con ${data.platform}`);
    } catch (err: any) { toast.error(err?.response?.data?.error || 'Error'); }
    finally { setSyncing(null); }
  };

  const deleteConfig = async (id: string) => {
    await api.delete(`/ecommerce/configs/${id}`);
    setConfigs(prev => prev.filter(c => c.id !== id));
    toast.success('Configuración eliminada');
  };

  if (loading) return <div className="flex justify-center py-20"><div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <h1 className="text-xl font-bold text-ivory">E-commerce</h1>
      <p className="text-sm text-ivory/40">Integración con Tiendanube y Mercado Libre</p>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-ivory/80 mb-3">Conectar tienda</h2>
          <form onSubmit={saveConfig} className="space-y-3">
            <select value={form.platform} onChange={e => setForm({ ...form, platform: e.target.value })}
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory">
              <option value="tiendanube">Tiendanube</option>
              <option value="mercadolibre">Mercado Libre</option>
            </select>
            <input value={form.apiKey} onChange={e => setForm({ ...form, apiKey: e.target.value })} placeholder="API Key / Token" required
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory" />
            <input value={form.storeId} onChange={e => setForm({ ...form, storeId: e.target.value })} placeholder="Store ID (opcional)"
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory" />
            <button type="submit" className="w-full px-4 py-2 bg-gold/90 text-navy font-semibold text-sm rounded-lg flex items-center justify-center gap-2">
              <Plus className="w-4 h-4" /> Guardar configuración
            </button>
          </form>
        </div>

        <div className="space-y-2">
          {configs.length === 0 ? (
            <div className="bg-navy-light border border-gold/10 rounded-xl p-8 text-center">
              <Globe className="w-8 h-8 text-ivory/20 mx-auto mb-2" />
              <p className="text-ivory/30 text-sm">Sin integraciones configuradas</p>
            </div>
          ) : configs.map(c => (
            <div key={c.id} className="bg-navy-light border border-gold/10 rounded-xl p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-gold/60" />
                  <span className="text-sm font-medium text-ivory/80">{c.platform}</span>
                  {c.isActive && <Check className="w-3 h-3 text-emerald-400" />}
                </div>
                <div className="flex gap-1">
                  <button onClick={() => syncCatalog(c.id)} disabled={syncing === c.id}
                    className="p-1.5 text-ivory/30 hover:text-gold"><RefreshCw className={`w-3.5 h-3.5 ${syncing === c.id ? 'animate-spin' : ''}`} /></button>
                  <button onClick={() => deleteConfig(c.id)} className="p-1.5 text-ivory/30 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
              {c.lastSync && <p className="text-xs text-ivory/30">Última sincronización: {new Date(c.lastSync).toLocaleString('es-AR')}</p>}
            </div>
          ))}

          <div className="bg-navy-light border border-gold/10 rounded-xl p-4">
            <h3 className="text-xs font-medium text-ivory/40 mb-2">Log de sincronización</h3>
            {logs.slice(0, 5).map(l => (
              <div key={l.id} className="flex justify-between text-xs py-1">
                <span className="text-ivory/50">{l.action}</span>
                <span className={l.status === 'success' ? 'text-emerald-400' : 'text-red-400'}>{l.status}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
