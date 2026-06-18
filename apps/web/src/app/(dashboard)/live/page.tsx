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

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Ventas hoy', value: snapshot.today.transactions, icon: ShoppingCart, color: 'text-blue-400' },
          { label: 'Productos vendidos', value: snapshot.today.itemsSold, icon: TrendingUp, color: 'text-emerald-400' },
          { label: 'Ingresos hoy', value: formatCurrency(snapshot.today.revenue), icon: DollarSign, color: 'text-gold' },
          { label: 'Stock bajo', value: snapshot.lowStockCount, icon: AlertTriangle, color: snapshot.lowStockCount > 0 ? 'text-amber-400' : 'text-emerald-400' },
        ].map(k => (
          <div key={k.label} className="bg-navy-light border border-gold/10 rounded-xl p-4 animate-in fade-in">
            <k.icon className={`w-4 h-4 ${k.color} mb-1`} />
            <p className="text-xl font-bold text-ivory">{k.value}</p>
            <p className="text-[10px] text-ivory/40">{k.label}</p>
          </div>
        ))}
      </div>

      {snapshot.openRegister && (
        <div className="bg-navy-light border border-emerald-500/20 rounded-xl p-4 flex items-center gap-3">
          <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <div>
            <p className="text-sm text-ivory/80">Caja abierta por <span className="text-emerald-400">{snapshot.openRegister.openedBy.name}</span></p>
            <p className="text-xs text-ivory/30">Desde {new Date(snapshot.openRegister.openedAt).toLocaleTimeString('es-AR')} · Apertura: ${Number(snapshot.openRegister.openingAmount).toLocaleString('es-AR')}</p>
          </div>
        </div>
      )}

      <div className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-gold/10">
          <h2 className="text-sm font-semibold text-ivory/80 flex items-center gap-2"><Clock className="w-4 h-4 text-ivory/40" /> Últimas ventas</h2>
        </div>
        <table className="w-full text-sm">
          <tbody>
            {snapshot.lastSales.length === 0 ? (
              <tr><td className="px-5 py-8 text-center text-ivory/30 text-sm">Sin ventas hoy</td></tr>
            ) : snapshot.lastSales.map(s => (
              <tr key={s.id} className="border-b border-gold/5">
                <td className="px-5 py-2 text-ivory/60 text-xs">{formatCurrency(s.total)}</td>
                <td className="px-5 py-2 text-ivory/40 text-xs">{s.paymentMethod}</td>
                <td className="px-5 py-2 text-ivory/30 text-xs flex items-center gap-1"><User className="w-3 h-3" /> {s.user.name}</td>
                <td className="px-5 py-2 text-ivory/20 text-xs">{new Date(s.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </motion.div>
  );
}
