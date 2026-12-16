'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Bell, Plus, Trash2, Mail, MessageCircle, AlertTriangle } from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';

export default function NotificationsPage() {
  const [rules, setRules] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'rules' | 'logs' | 'alerts'>('rules');
  const [form, setForm] = useState({ event: 'low_stock', channel: 'email', recipientEmail: '', recipientPhone: '' });

  useEffect(() => {
    Promise.all([
      api.get('/notifications/rules'),
      api.get('/notifications/logs'),
      api.get('/notifications/alerts'),
    ]).then(([rulesRes, logsRes, alertsRes]) => {
      setRules(rulesRes.data); setLogs(logsRes.data); setAlerts(alertsRes.data);
    }).catch(() => toast.error('Error al cargar'))
      .finally(() => setLoading(false));
  }, []);

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/notifications/rules', form);
      setRules(prev => [data, ...prev]);
      setForm({ event: 'low_stock', channel: 'email', recipientEmail: '', recipientPhone: '' });
      toast.success('Regla creada');
    } catch (err: any) { toast.error(err?.response?.data?.error || 'Error'); }
  };

  const deleteRule = async (id: string) => {
    await api.delete(`/notifications/rules/${id}`);
    setRules(prev => prev.filter(r => r.id !== id));
    toast.success('Regla eliminada');
  };

  if (loading) return <div className="flex justify-center py-20"><div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <h1 className="text-xl font-bold text-ivory">Notificaciones</h1>

      <div className="flex gap-2 flex-wrap">
        {(['rules', 'alerts', 'logs'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-xl text-sm font-bold border transition-all ${
              tab === t
                ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm shadow-indigo-600/20'
                : 'bg-navy-light text-ivory/75 border-ivory/20 hover:border-indigo-500/45 hover:text-ivory'
            }`}>
            {t === 'rules' ? 'Reglas' : t === 'alerts' ? 'Alertas' : 'Historial'}
          </button>
        ))}
      </div>

      {tab === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="bg-navy-light border border-gold/10 rounded-xl p-4">
            <h2 className="text-sm font-semibold text-ivory/80 mb-3">Nueva regla</h2>
            <form onSubmit={createRule} className="space-y-3">
              <select value={form.event} onChange={e => setForm({ ...form, event: e.target.value })}
                className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory">
                <option value="low_stock">Stock bajo</option>
                <option value="payment_due">Pago vencido</option>
                <option value="daily_summary">Resumen diario</option>
                <option value="cash_unclosed">Caja sin cerrar</option>
              </select>
              <select value={form.channel} onChange={e => setForm({ ...form, channel: e.target.value })}
                className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory">
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
              {form.channel === 'email' && (
                <input value={form.recipientEmail} onChange={e => setForm({ ...form, recipientEmail: e.target.value })}
                  placeholder="Email destino" type="email"
                  className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory" />
              )}
              <button type="submit" className="w-full px-4 py-2.5 bg-gold hover:bg-gold-light text-navy font-bold text-sm rounded-xl flex items-center justify-center gap-2 shadow-sm transition-colors">
                <Plus className="w-4 h-4" /> Crear regla
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 space-y-2">
            {rules.length === 0 ? (
              <p className="text-ivory/30 text-sm text-center py-8">Sin reglas configuradas</p>
            ) : rules.map(r => (
              <div key={r.id} className="bg-navy-light border border-gold/10 rounded-xl p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {r.channel === 'email' ? <Mail className="w-4 h-4 text-blue-400" /> : <MessageCircle className="w-4 h-4 text-emerald-400" />}
                  <div>
                    <p className="text-sm text-ivory/80 font-medium">{r.event === 'low_stock' ? 'Stock bajo' : r.event === 'payment_due' ? 'Pago vencido' : r.event === 'daily_summary' ? 'Resumen diario' : 'Caja sin cerrar'}</p>
                    <p className="text-xs text-ivory/30">{r.channel} → {r.recipientEmail || r.recipientPhone || '—'}</p>
                  </div>
                </div>
                <button onClick={() => deleteRule(r.id)} className="p-1.5 text-ivory/30 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'alerts' && alerts && (
        <div className="space-y-4">
          <div className={`bg-navy-light rounded-2xl p-5 shadow-sm border-2 ${alerts.lowStock.count > 0 ? 'border-amber-500/45 border-l-4 border-l-amber-500' : 'border-emerald-500/40 border-l-4 border-l-emerald-600'}`}>
            <div className="flex items-center gap-3 mb-4">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-xs ${alerts.lowStock.count > 0 ? 'bg-amber-500' : 'bg-emerald-600'}`}>
                <AlertTriangle className="w-5 h-5" />
              </div>
              <span className="text-ivory font-bold">{alerts.lowStock.count} productos con stock bajo</span>
            </div>
            {alerts.lowStock.items.length > 0 && (
              <div className="space-y-2">
                {alerts.lowStock.items.map((p: any) => (
                  <div key={p.id} className="flex justify-between items-center text-sm bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5">
                    <span className="text-ivory font-semibold">{p.name}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-xs font-bold tabular-nums">{p.stock} / mín {p.minStock}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-gold/5">
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Evento</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Canal</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Estado</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Fecha</th>
            </tr></thead>
            <tbody>
              {logs.length === 0 ? (
                <tr><td colSpan={4} className="px-5 py-8 text-center text-ivory/30 text-sm">Sin notificaciones enviadas</td></tr>
              ) : logs.map(l => (
                <tr key={l.id} className="border-b border-gold/5">
                  <td className="px-5 py-2 text-ivory/60 text-xs">{l.event}</td>
                  <td className="px-5 py-2 text-ivory/40 text-xs">{l.channel}</td>
                  <td className="px-5 py-2"><span className="text-emerald-400 text-xs">{l.status}</span></td>
                  <td className="px-5 py-2 text-ivory/30 text-xs">{new Date(l.sentAt).toLocaleString('es-AR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </motion.div>
  );
}
