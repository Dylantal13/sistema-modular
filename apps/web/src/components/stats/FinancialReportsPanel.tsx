'use client';

import { useEffect, useState } from 'react';
import { TrendingUp, TrendingDown, DollarSign, Save, Loader2 } from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';

interface PnL {
  month: string;
  sales: number;
  purchases: number;
  expenses: number;
  profit: number;
}

interface Margin {
  id: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  margin: number;
  sold: number;
  revenue: number;
}

const formatCurrency = (v: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(v || 0);

export default function FinancialReportsPanel() {
  const [pnl, setPnl] = useState<{
    monthly: PnL[];
    totals: { sales: number; purchases: number; expenses: number; profit: number };
  } | null>(null);
  const [margins, setMargins] = useState<Margin[]>([]);
  const [subTab, setSubTab] = useState<'pnl' | 'margins' | 'cashflow'>('pnl');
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
      setMargins((prev) =>
        prev.map((x) => (x.id === m.id ? { ...x, cost: data.cost, price: data.price, margin: data.margin } : x)),
      );
      setEdits((prev) => {
        const cp = { ...prev };
        delete cp[m.id];
        return cp;
      });
      toast.success(`Precio y margen de "${m.name}" actualizados`);
    } catch {
      toast.error('Error al guardar cambios');
    } finally {
      setSavingId(null);
    }
  };

  useEffect(() => {
    Promise.all([
      api.get('/financial/pnl').catch(() => ({ data: null })),
      api.get('/financial/margins').catch(() => ({ data: [] })),
      api.get('/financial/cashflow').catch(() => ({ data: [] })),
    ])
      .then(([pnlRes, marginsRes, cashRes]) => {
        setPnl(pnlRes.data);
        setMargins(Array.isArray(marginsRes.data) ? marginsRes.data : []);
        setCashflow(Array.isArray(cashRes.data) ? cashRes.data : []);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-6 h-6 text-gold animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 sm:inline-flex gap-1.5 bg-navy-light border border-ivory/15 rounded-xl p-1">
        {([
          { id: 'pnl' as const, label: 'P&L' },
          { id: 'margins' as const, label: 'Márgenes' },
          { id: 'cashflow' as const, label: 'Flujo de Caja' },
        ]).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all text-center ${
              subTab === t.id ? 'bg-gold text-navy shadow-sm' : 'text-ivory/65 hover:text-ivory'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'pnl' && pnl && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Ventas', value: formatCurrency(pnl.totals.sales), icon: TrendingUp, cls: 'border-emerald-500/40 text-emerald-400' },
              { label: 'Compras', value: formatCurrency(pnl.totals.purchases), icon: TrendingDown, cls: 'border-rose-500/40 text-rose-400' },
              { label: 'Gastos', value: formatCurrency(pnl.totals.expenses), icon: DollarSign, cls: 'border-amber-500/40 text-amber-400' },
              { label: 'Ganancia Neta', value: formatCurrency(pnl.totals.profit), icon: TrendingUp, cls: 'border-indigo-500/40 text-indigo-400' },
            ].map((k) => (
              <div key={k.label} className={`bg-navy-light border rounded-2xl p-4 ${k.cls.split(' ')[0]}`}>
                <div className="flex items-center justify-between mb-1.5">
                  <p className={`text-[11px] font-bold uppercase ${k.cls.split(' ')[1]}`}>{k.label}</p>
                  <k.icon className={`w-4 h-4 ${k.cls.split(' ')[1]}`} />
                </div>
                <p className="text-lg sm:text-xl font-extrabold text-ivory tabular-nums">{k.value}</p>
              </div>
            ))}
          </div>

          <div className="bg-navy-light border border-ivory/10 rounded-2xl p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ivory/50 mb-3">Evolución mensual (últimos 6 meses)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-ivory/10 text-ivory/45 uppercase text-[10px]">
                    <th className="text-left py-2 pr-3">Mes</th>
                    <th className="text-right py-2 px-2">Ventas</th>
                    <th className="text-right py-2 px-2">Compras</th>
                    <th className="text-right py-2 px-2">Gastos</th>
                    <th className="text-right py-2 pl-2">Ganancia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory/10 tabular-nums">
                  {pnl.monthly.map((m) => (
                    <tr key={m.month}>
                      <td className="py-2 pr-3 font-semibold text-ivory">{m.month}</td>
                      <td className="py-2 px-2 text-right text-emerald-400 font-semibold">{formatCurrency(m.sales)}</td>
                      <td className="py-2 px-2 text-right text-rose-400">{formatCurrency(m.purchases)}</td>
                      <td className="py-2 px-2 text-right text-amber-400">{formatCurrency(m.expenses)}</td>
                      <td className={`py-2 pl-2 text-right font-extrabold ${m.profit >= 0 ? 'text-indigo-400' : 'text-red-400'}`}>
                        {formatCurrency(m.profit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'margins' && (
        <div className="bg-navy-light border border-ivory/10 rounded-2xl overflow-hidden">
          {margins.length === 0 ? (
            <p className="py-10 text-center text-xs text-ivory/45">Sin datos de márgenes cargados.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-ivory/10 text-[10px] uppercase text-ivory/45">
                    <th className="text-left px-4 py-2.5">Producto</th>
                    <th className="text-right px-3 py-2.5">Costo</th>
                    <th className="text-right px-3 py-2.5">Precio</th>
                    <th className="text-right px-3 py-2.5">Margen %</th>
                    <th className="text-right px-4 py-2.5">Guardar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory/10">
                  {margins.slice(0, 40).map((m) => {
                    const row = getRowEdit(m);
                    const dirty = Boolean(edits[m.id]);
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-ivory truncate max-w-[180px]">{m.name}</p>
                          <p className="text-[10px] text-ivory/45">{m.category}</p>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            inputMode="decimal"
                            value={row.cost}
                            onChange={(e) => updateRowField(m, 'cost', e.target.value)}
                            className="w-20 px-2 py-1 rounded-lg bg-navy border border-ivory/15 text-right text-xs text-ivory"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            inputMode="decimal"
                            value={row.price}
                            onChange={(e) => updateRowField(m, 'price', e.target.value)}
                            className="w-20 px-2 py-1 rounded-lg bg-navy border border-ivory/15 text-right text-xs text-ivory"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            inputMode="decimal"
                            value={row.margin}
                            onChange={(e) => updateRowField(m, 'margin', e.target.value)}
                            className="w-16 px-2 py-1 rounded-lg bg-navy border border-ivory/15 text-right text-xs text-gold font-bold"
                          />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <button
                            type="button"
                            disabled={!dirty || savingId === m.id}
                            onClick={() => saveMarginRow(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold text-navy font-bold text-[11px] disabled:opacity-35"
                          >
                            {savingId === m.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'cashflow' && (
        <div className="bg-navy-light border border-ivory/10 rounded-2xl p-4">
          {cashflow.length === 0 ? (
            <p className="py-8 text-center text-xs text-ivory/45">Sin movimientos de flujo de caja en el período.</p>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {cashflow.slice(0, 30).map((c: any, idx: number) => (
                <div key={c.date || idx} className="flex items-center justify-between gap-2 bg-navy/50 border border-ivory/10 rounded-xl px-3.5 py-2.5 text-xs tabular-nums">
                  <span className="font-semibold text-ivory">{c.date}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-emerald-400">+{formatCurrency(c.inflow ?? c.income ?? 0)}</span>
                    <span className="text-rose-400">-{formatCurrency(c.outflow ?? c.expense ?? 0)}</span>
                    <span className="font-extrabold text-ivory">{formatCurrency(c.net ?? 0)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
