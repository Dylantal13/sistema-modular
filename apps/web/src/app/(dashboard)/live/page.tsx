'use client';

import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Radio, TrendingUp, ShoppingCart, DollarSign, AlertTriangle, Clock, User } from 'lucide-react';
import api from '@/lib/api';

interface Snapshot {
  today: { itemsSold: number; revenue: number; transactions: number };
  openRegister: { id: string; openingAmount: number; openedAt: string; openedBy: { name: string } } | null;
  lowStockCount: number;
  lastSales: { id: string; total: number; paymentMethod: string; createdAt: string; user: { name: string } }[];
  timestamp: string;
}

const formatCurrency = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(v);

export default function LiveDashboardPage() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchSnapshot = useCallback(async () => {
    try {
      const { data } = await api.get('/live/snapshot');
      setSnapshot(data);
    } catch { /* silent */ }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    fetchSnapshot();
    const interval = setInterval(fetchSnapshot, 10000); // poll cada 10s
    return () => clearInterval(interval);
  }, [fetchSnapshot]);

  if (loading) return <div className="flex justify-center py-20"><div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" /></div>;
  if (!snapshot) return null;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
            <Radio className="w-5 h-5 text-gold animate-pulse" /> Panel en Vivo
          </h1>
          <p className="text-sm text-ivory/40">Actualización automática cada 10 segundos</p>
        </div>
        <span className="text-xs text-ivory/20">Actualizado: {new Date(snapshot.timestamp).toLocaleTimeString('es-AR')}</span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          { label: 'Ventas hoy', value: snapshot.today.transactions, icon: ShoppingCart, cardCls: 'border-2 border-blue-500/40 border-l-4 border-l-blue-600', iconCls: 'bg-blue-600 text-white', labelCls: 'text-blue-400' },
          { label: 'Productos vendidos', value: snapshot.today.itemsSold, icon: TrendingUp, cardCls: 'border-2 border-emerald-500/40 border-l-4 border-l-emerald-600', iconCls: 'bg-emerald-600 text-white', labelCls: 'text-emerald-400' },
          { label: 'Ingresos hoy', value: formatCurrency(snapshot.today.revenue), icon: DollarSign, cardCls: 'border-2 border-indigo-500/40 border-l-4 border-l-indigo-600', iconCls: 'bg-indigo-600 text-white', labelCls: 'text-indigo-400' },
          {
            label: 'Stock bajo',
            value: snapshot.lowStockCount,
            icon: AlertTriangle,
            cardCls: snapshot.lowStockCount > 0 ? 'border-2 border-amber-500/45 border-l-4 border-l-amber-500' : 'border-2 border-emerald-500/40 border-l-4 border-l-emerald-600',
            iconCls: snapshot.lowStockCount > 0 ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white',
            labelCls: snapshot.lowStockCount > 0 ? 'text-amber-400' : 'text-emerald-400',
          },
        ].map(k => (
          <div key={k.label} className={`bg-navy-light rounded-2xl p-4 shadow-sm animate-in fade-in ${k.cardCls}`}>
            <div className="flex items-center justify-between mb-2">
              <p className={`text-xs font-bold uppercase tracking-wide ${k.labelCls}`}>{k.label}</p>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shadow-xs ${k.iconCls}`}>
                <k.icon className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-extrabold text-ivory tabular-nums">{k.value}</p>
          </div>
        ))}
      </div>

      {snapshot.openRegister && (
        <div className="bg-navy-light border-2 border-emerald-500/40 border-l-4 border-l-emerald-600 rounded-2xl p-4 flex items-center gap-3 shadow-sm">
          <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          <div>
            <p className="text-sm font-semibold text-ivory">Caja abierta por <span className="text-emerald-400 font-bold">{snapshot.openRegister.openedBy.name}</span></p>
            <p className="text-xs text-ivory/55">Desde {new Date(snapshot.openRegister.openedAt).toLocaleTimeString('es-AR')} · Apertura: ${Number(snapshot.openRegister.openingAmount).toLocaleString('es-AR')}</p>
          </div>
        </div>
      )}

      <div className="bg-navy-light border border-ivory/15 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-5 py-3.5 border-b border-ivory/10">
          <h2 className="text-sm font-bold text-ivory flex items-center gap-2"><Clock className="w-4 h-4 text-indigo-400" /> Últimas ventas</h2>
        </div>
        <table className="w-full text-sm">
          <tbody>
            {snapshot.lastSales.length === 0 ? (
              <tr><td className="px-5 py-8 text-center text-ivory/50 text-sm">Sin ventas hoy</td></tr>
            ) : snapshot.lastSales.map(s => (
              <tr key={s.id} className="border-b border-ivory/10">
                <td className="px-5 py-3 text-ivory font-extrabold text-xs tabular-nums">{formatCurrency(s.total)}</td>
                <td className="px-5 py-3">
                  <span className="inline-flex px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/35 text-indigo-300 text-[11px] font-bold">
                    {s.paymentMethod}
                  </span>
                </td>
                <td className="px-5 py-3 text-ivory/75 text-xs font-medium flex items-center gap-1"><User className="w-3.5 h-3.5 text-ivory/50" /> {s.user.name}</td>
                <td className="px-5 py-3 text-ivory/55 text-xs font-mono">{new Date(s.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </motion.div>
  );
}
