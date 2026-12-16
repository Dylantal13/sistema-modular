'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { TrendingUp, TrendingDown, DollarSign, Save, Loader2 } from 'lucide-react';
import { getCategoryBadgeClasses } from '@/lib/color-system';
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
  const [edits, setEdits] = useState<Record<string, { cost: string; price: string; margin: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const getRowEdit = (m: Margin) =>
    edits[m.id] ?? { cost: String(m.cost), price: String(m.price), margin: String(m.margin) };

  const updateRowField = (m: Margin, field: 'cost' | 'price' | 'margin', val: string) => {
    const cur = getRowEdit(m);
    const next = { ...cur, [field]: val };
    const costNum = parseFloat(next.cost) || 0;
    const priceNum = parseFloat(next.price) || 0;
    const marginNum = parseFloat(next.margin);

    if (field === 'margin' && costNum > 0 && !isNaN(marginNum)) {
      next.price = String(Math.round(costNum * (1 + marginNum / 100)));
    } else if ((field === 'cost' || field === 'price') && costNum > 0) {
      next.margin = String(Math.round(((priceNum - costNum) / costNum) * 10000) / 100);
    }
    setEdits((prev) => ({ ...prev, [m.id]: next }));
  };

  const saveMarginRow = async (m: Margin) => {
    const row = getRowEdit(m);
    const costPrice = parseFloat(row.cost);
    const price = parseFloat(row.price);
    if (isNaN(costPrice) || costPrice < 0 || isNaN(price) || price <= 0) {
      toast.error('Ingresá un costo y precio válidos');
      return;
    }
    setSavingId(m.id);
    try {
      const { data } = await api.patch(`/financial/margins/${m.id}`, { costPrice, price });
      setMargins((prev) => prev.map((x) => (x.id === m.id ? { ...x, cost: data.cost, price: data.price, margin: data.margin } : x)));
      setEdits((prev) => { const cp = { ...prev }; delete cp[m.id]; return cp; });
      toast.success(`Precio y margen de "${m.name}" actualizados`);
    } catch {
      toast.error('Error al guardar cambios');
    } finally {
      setSavingId(null);
    }
  };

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

      <div className="flex gap-2 flex-wrap">
        {(['pnl', 'margins', 'cashflow'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-xl text-sm font-bold border transition-all ${
              tab === t
                ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm shadow-indigo-600/20'
                : 'bg-navy-light text-ivory/75 border-ivory/20 hover:border-indigo-500/45 hover:text-ivory'
            }`}>
            {t === 'pnl' ? 'Ganancias y Pérdidas' : t === 'margins' ? 'Márgenes' : 'Flujo de Caja'}
          </button>
        ))}
      </div>

      {tab === 'pnl' && pnl && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            {[
              { label: 'Ventas', value: formatCurrency(pnl.totals.sales), icon: TrendingUp, cardCls: 'border-2 border-emerald-500/40 border-l-4 border-l-emerald-600', iconBg: 'bg-emerald-600 text-white', labelCls: 'text-emerald-400' },
              { label: 'Compras', value: formatCurrency(pnl.totals.purchases), icon: TrendingDown, cardCls: 'border-2 border-rose-500/40 border-l-4 border-l-rose-600', iconBg: 'bg-rose-600 text-white', labelCls: 'text-rose-400' },
              { label: 'Gastos', value: formatCurrency(pnl.totals.expenses), icon: DollarSign, cardCls: 'border-2 border-amber-500/40 border-l-4 border-l-amber-500', iconBg: 'bg-amber-500 text-white', labelCls: 'text-amber-400' },
              {
                label: 'Ganancia Neta',
                value: formatCurrency(pnl.totals.profit),
                icon: TrendingUp,
                cardCls: pnl.totals.profit >= 0 ? 'border-2 border-indigo-500/45 border-l-4 border-l-indigo-600' : 'border-2 border-rose-500/45 border-l-4 border-l-rose-600',
                iconBg: pnl.totals.profit >= 0 ? 'bg-indigo-600 text-white' : 'bg-rose-600 text-white',
                labelCls: pnl.totals.profit >= 0 ? 'text-indigo-400' : 'text-rose-400',
              },
            ].map(k => (
              <div key={k.label} className={`bg-navy-light rounded-2xl p-4 shadow-sm ${k.cardCls}`}>
                <div className="flex items-center justify-between mb-2">
                  <p className={`text-xs font-bold uppercase tracking-wide ${k.labelCls}`}>{k.label}</p>
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shadow-xs ${k.iconBg}`}>
                    <k.icon className="w-4 h-4" />
                  </div>
                </div>
                <p className="text-xl font-extrabold text-ivory tabular-nums">{k.value}</p>
              </div>
            ))}
          </div>
          <div className="bg-navy-light border border-ivory/15 rounded-2xl p-5 shadow-sm">
            <div className="flex items-end gap-2.5 h-52">
              {pnl.monthly.map((m) => (
                <div key={m.month} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-bold text-ivory/75 tabular-nums truncate max-w-full">{formatCurrency(m.profit)}</span>
                  <div className={`w-full rounded-t-lg ${m.profit >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`}
                    style={{ height: `${Math.max(8, Math.abs(m.profit) / Math.max(...pnl.monthly.map(x => Math.abs(x.profit)), 1) * 100)}%` }} />
                  <span className="text-[11px] font-semibold text-ivory/60">{m.month.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'margins' && (
        <div className="bg-navy-light border border-gold/10 rounded-xl overflow-x-auto">
          <div className="px-5 py-3 border-b border-ivory/10 text-xs text-ivory/55">
            El costo proviene del campo <b>Costo</b> del producto (se actualiza en compras o podés editarlo directamente acá). Si cambiás el <b>Margen %</b>, se recalcula el precio de venta automáticamente.
          </div>
          <table className="w-full text-sm">
            <thead><tr className="border-b border-gold/10">
              <th className="text-left px-4 py-3 text-ivory/50 text-xs">Producto</th>
              <th className="text-left px-4 py-3 text-ivory/50 text-xs">Categoría</th>
              <th className="text-left px-4 py-3 text-ivory/50 text-xs">Costo ($)</th>
              <th className="text-left px-4 py-3 text-ivory/50 text-xs">Precio ($)</th>
              <th className="text-left px-4 py-3 text-ivory/50 text-xs">Margen (%)</th>
              <th className="text-left px-4 py-3 text-ivory/50 text-xs">Vendido</th>
              <th className="text-right px-4 py-3 text-ivory/50 text-xs">Guardar</th>
            </tr></thead>
            <tbody>
              {margins.map(m => {
                const row = getRowEdit(m);
                const dirty = !!edits[m.id];
                const marginVal = parseFloat(row.margin) || 0;
                return (
                  <tr key={m.id} className="border-b border-ivory/10 hover:bg-white/3">
                    <td className="px-4 py-2.5 text-ivory font-medium text-xs">{m.name}</td>
                    <td className="px-4 py-2.5">
                      <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-bold border ${getCategoryBadgeClasses(m.category)}`}>
                        {m.category}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="number"
                        min="0"
                        value={row.cost}
                        onChange={(e) => updateRowField(m, 'cost', e.target.value)}
                        className="w-24 bg-white/5 border border-ivory/15 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="number"
                        min="1"
                        value={row.price}
                        onChange={(e) => updateRowField(m, 'price', e.target.value)}
                        className="w-24 bg-white/5 border border-ivory/15 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory font-semibold tabular-nums outline-none"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="number"
                        step="0.5"
                        value={row.margin}
                        onChange={(e) => updateRowField(m, 'margin', e.target.value)}
                        className={`w-20 bg-white/5 border border-ivory/15 focus:border-gold rounded-lg px-2 py-1 text-xs font-bold tabular-nums outline-none ${marginVal >= 0 ? 'text-emerald-500' : 'text-red-400'}`}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-ivory/55 text-xs tabular-nums">{m.sold} u.</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => saveMarginRow(m)}
                        disabled={!dirty || savingId === m.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-gold text-navy hover:bg-gold-light disabled:opacity-25 disabled:cursor-not-allowed transition-all"
                      >
                        {savingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        Guardar
                      </button>
                    </td>
                  </tr>
                );
              })}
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
