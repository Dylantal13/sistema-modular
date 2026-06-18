'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { TrendingUp, TrendingDown, DollarSign } from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';

interface PnL { month: string; sales: number; purchases: number; expenses: number; profit: number; }
interface Margin { id: string; name: string; category: string; price: number; cost: number; margin: number; sold: number; revenue: number; }

const formatCurrency = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(v);

export default function FinancialPage() {
  const [pnl, setPnl] = useState<{ monthly: PnL[]; totals: { sales: number; purchases: number; expenses: number; profit: number } } | null>(null);
  const [margins, setMargins] = useState<Margin[]>([]);
  const [tab, setTab] = useState<'pnl' | 'margins' | 'cashflow'>('pnl');
  const [cashflow, setCashflow] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/financial/pnl'),
      api.get('/financial/margins'),
      api.get('/financial/cashflow'),
    ]).then(([pnlRes, marginsRes, cashRes]) => {
      setPnl(pnlRes.data); setMargins(marginsRes.data); setCashflow(cashRes.data);
    }).catch(() => toast.error('Error al cargar reportes'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="flex justify-center py-20"><div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-ivory">Reportes Financieros</h1>
        <p className="text-sm text-ivory/40">Ganancias, pérdidas y márgenes</p>
      </div>

      <div className="flex gap-2">
        {(['pnl', 'margins', 'cashflow'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm border transition-all ${tab === t ? 'bg-gold/10 text-gold border-gold/30' : 'text-ivory/40 border-gold/10 hover:text-ivory'}`}>
            {t === 'pnl' ? 'Ganancias y Pérdidas' : t === 'margins' ? 'Márgenes' : 'Flujo de Caja'}
          </button>
        ))}
      </div>

      {tab === 'pnl' && pnl && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Ventas', value: formatCurrency(pnl.totals.sales), icon: TrendingUp, color: 'text-emerald-400' },
              { label: 'Compras', value: formatCurrency(pnl.totals.purchases), icon: TrendingDown, color: 'text-red-400' },
              { label: 'Gastos', value: formatCurrency(pnl.totals.expenses), icon: DollarSign, color: 'text-amber-400' },
              { label: 'Ganancia Neta', value: formatCurrency(pnl.totals.profit), icon: TrendingUp, color: pnl.totals.profit >= 0 ? 'text-gold' : 'text-red-400' },
            ].map(k => (
              <div key={k.label} className="bg-navy-light border border-gold/10 rounded-xl p-4">
                <k.icon className={`w-4 h-4 ${k.color} mb-1`} />
                <p className="text-lg font-bold text-ivory">{k.value}</p>
                <p className="text-xs text-ivory/40">{k.label}</p>
              </div>
            ))}
          </div>
          <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
            <div className="flex items-end gap-2 h-48">
              {pnl.monthly.map((m) => (
                <div key={m.month} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <span className="text-[10px] text-ivory/30">{formatCurrency(m.profit)}</span>
                  <div className={`w-full rounded-t ${m.profit >= 0 ? 'bg-emerald-500/80' : 'bg-red-500/80'}`}
                    style={{ height: `${Math.max(4, Math.abs(m.profit) / Math.max(...pnl.monthly.map(x => Math.abs(x.profit)), 1) * 100)}%` }} />
                  <span className="text-[10px] text-ivory/30">{m.month.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'margins' && (
        <div className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-gold/5">
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Producto</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Categoría</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Precio</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Costo</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Margen</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Vendido</th>
            </tr></thead>
            <tbody>
              {margins.map(m => (
                <tr key={m.id} className="border-b border-gold/5">
                  <td className="px-5 py-2 text-ivory/80 text-xs">{m.name}</td>
                  <td className="px-5 py-2 text-ivory/40 text-xs">{m.category}</td>
                  <td className="px-5 py-2 text-ivory/60 text-xs">{formatCurrency(m.price)}</td>
                  <td className="px-5 py-2 text-ivory/40 text-xs">{formatCurrency(m.cost)}</td>
                  <td className={`px-5 py-2 text-xs font-semibold ${m.margin >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{m.margin}%</td>
                  <td className="px-5 py-2 text-ivory/40 text-xs">{m.sold} u.</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'cashflow' && (
        <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <div className="flex items-end gap-2 h-48">
            {cashflow.map((c: any) => {
              const maxVal = Math.max(...cashflow.map((x: any) => Math.abs(x.net)), 1);
              return (
                <div key={c.month} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <span className="text-[10px] text-ivory/30">{formatCurrency(c.net)}</span>
                  <div className={`w-full rounded-t ${c.net >= 0 ? 'bg-emerald-500/80' : 'bg-red-500/80'}`}
                    style={{ height: `${Math.max(4, (Math.abs(c.net) / maxVal) * 100)}%` }} />
                  <span className="text-[10px] text-ivory/30">{c.month.slice(5)}</span>
                </div>
              );
            })}
          </div>
          <div className="flex justify-center gap-6 mt-4 text-xs">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-500/80" /> Ingresos</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-red-500/80" /> Egresos</span>
          </div>
        </div>
      )}
    </motion.div>
  );
}
