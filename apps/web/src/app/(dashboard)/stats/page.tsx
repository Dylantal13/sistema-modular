'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from 'recharts';
import {
  BarChart3, ShoppingCart, DollarSign, TrendingUp,
  Star, Loader2, AlertCircle, RefreshCw,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import api from '@/lib/api';

// ── Types ─────────────────────────────────────────────────────────────────

interface DayStat   { date: string; count: number; total: number }
interface Top5Item  { name: string; qty: number; revenue: number }

interface ProfitProductRow {
  productId: string;
  name: string;
  unit: string;
  qtySold: number;
  revenue: number;
  cost: number;
  profit: number;
  marginPct: number;
}

interface ProfitRouteRow {
  routeId: string;
  routeName: string;
  orderCount: number;
  revenue: number;
  estimatedCost: number;
  profit: number;
  marginPct: number;
}

interface StatsOverview {
  todaySales:     { count: number; total: number };
  monthSales:     { count: number; total: number };
  bestSellerMonth: Top5Item | null;
  last7Days:      DayStat[];
  top5:           Top5Item[];
}

// ── Helpers ───────────────────────────────────────────────────────────────

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency', currency: 'ARS', maximumFractionDigits: 0,
  }).format(n);

const fmtK = (n: number) =>
  n >= 1000 ? `$${(n / 1000).toFixed(0)}k` : `$${n}`;

const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function formatChartDate(dateStr: string) {
  const d = new Date(`${dateStr}T12:00:00`);   // noon avoids UTC-shift issues
  return `${DAY_NAMES[d.getDay()]} ${d.getDate()}`;
}

// ── Custom tooltip ────────────────────────────────────────────────────────

interface TooltipProps {
  active?:  boolean;
  payload?: Array<{ value: number; payload: { count: number } }>;
  label?:   string;
}

function ChartTooltip({ active, payload, label }: TooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-navy-light border border-gold/20 rounded-xl px-3.5 py-2.5 shadow-xl shadow-navy/50">
      <p className="text-xs text-ivory/50 mb-1.5 font-medium">{label}</p>
      <p className="text-sm font-bold text-gold">{fmt(payload[0].value)}</p>
      <p className="text-xs text-ivory/30 mt-0.5">
        {payload[0].payload.count} {payload[0].payload.count === 1 ? 'venta' : 'ventas'}
      </p>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════
//  Page component
// ══════════════════════════════════════════════════════════════════════════

export default function StatsPage() {
  const { subscription } = useAuth();
  const { theme } = useTheme();
  const isLight = theme === 'light';

  const [data,      setData]      = useState<StatsOverview | null>(null);
  const [profitability, setProfitability] = useState<{ byProduct: ProfitProductRow[]; byRoute: ProfitRouteRow[] } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error,     setError]     = useState<string | null>(null);

  const hasLoadedRef = useRef(false);
  const load = useCallback(async () => {
    if (!hasLoadedRef.current) setIsLoading(true);
    setError(null);
    try {
      const [overviewRes, profRes] = await Promise.all([
        api.get<StatsOverview>('/stats/overview'),
        api.get<{ byProduct: ProfitProductRow[]; byRoute: ProfitRouteRow[] }>('/stats/profitability').catch(() => ({ data: null })),
      ]);
      setData(overviewRes.data);
      if (profRes.data) setProfitability(profRes.data);
      hasLoadedRef.current = true;
    } catch {
      setError('No se pudo cargar las estadísticas. Verificá la conexión con la API.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // ── Feature flag guard ────────────────────────────────────────────────
  if (!subscription?.hasStats) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs">
          <BarChart3 className="w-12 h-12 text-ivory/20 mx-auto mb-3" />
          <h2 className="text-ivory font-semibold mb-1">Estadísticas no habilitadas</h2>
          <p className="text-ivory/40 text-sm">Actualizá tu plan para ver el dashboard de métricas.</p>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 text-gold animate-spin" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-3">
        <AlertCircle className="w-8 h-8 text-red-400" />
        <p className="text-sm text-ivory/40 text-center max-w-xs">{error}</p>
        <button onClick={load} className="flex items-center gap-1.5 text-xs text-gold hover:text-gold-light transition-colors">
          <RefreshCw className="w-3 h-3" /> Reintentar
        </button>
      </div>
    );
  }

  const { todaySales, monthSales, bestSellerMonth, last7Days, top5 } = data;

  const chartData = last7Days.map((d) => ({
    name:  formatChartDate(d.date),
    total: d.total,
    count: d.count,
  }));

  const avgTicket = monthSales.count > 0
    ? monthSales.total / monthSales.count
    : 0;

  // ── KPI cards con identidad cromática variada ────────────────────────
  const kpis = [
    {
      label: 'Ventas hoy',
      value: fmt(todaySales.total),
      sub:   `${todaySales.count} ${todaySales.count === 1 ? 'transacción' : 'transacciones'}`,
      icon:  DollarSign,
      cardCls: 'border-2 border-emerald-500/40 border-l-4 border-l-emerald-600',
      iconCls: 'bg-emerald-600 text-white',
      labelCls: 'text-emerald-400',
    },
    {
      label: 'Ingresos del mes',
      value: fmt(monthSales.total),
      sub:   `${monthSales.count} ventas totales`,
      icon:  TrendingUp,
      cardCls: 'border-2 border-indigo-500/40 border-l-4 border-l-indigo-600',
      iconCls: 'bg-indigo-600 text-white',
      labelCls: 'text-indigo-400',
    },
    {
      label: 'Ticket promedio',
      value: fmt(avgTicket),
      sub:   'este mes',
      icon:  ShoppingCart,
      cardCls: 'border-2 border-sky-500/40 border-l-4 border-l-sky-600',
      iconCls: 'bg-sky-600 text-white',
      labelCls: 'text-sky-400',
    },
    {
      label: 'Más vendido',
      value: bestSellerMonth?.name ?? '—',
      sub:   bestSellerMonth ? `${bestSellerMonth.qty} unidades` : 'Sin ventas este mes',
      icon:  Star,
      cardCls: 'border-2 border-amber-500/40 border-l-4 border-l-amber-500',
      iconCls: 'bg-amber-500 text-white',
      labelCls: 'text-amber-400',
      truncate: true,
    },
  ];

  const rankBarColors = ['bg-amber-500', 'bg-indigo-500', 'bg-emerald-500', 'bg-sky-500', 'bg-violet-500'];
  const rankBadgeColors = [
    'bg-amber-500 text-white',
    'bg-indigo-600 text-white',
    'bg-emerald-600 text-white',
    'bg-sky-600 text-white',
    'bg-violet-600 text-white',
  ];

  return (
    <div className="space-y-6 w-full max-w-7xl">

      {/* ── KPI row ───────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map(({ label, value, sub, icon: Icon, cardCls, iconCls, labelCls, truncate }) => (
          <div key={label} className={`bg-navy-light rounded-2xl p-5 shadow-sm ${cardCls}`}>
            <div className="flex items-center justify-between mb-3">
              <p className={`text-xs font-bold uppercase tracking-wide ${labelCls}`}>{label}</p>
              <div className={`p-2 rounded-xl shadow-xs ${iconCls}`}>
                <Icon className="w-4 h-4" />
              </div>
            </div>
            <p className={`font-extrabold text-ivory mb-1 ${truncate ? 'text-sm line-clamp-2 leading-tight' : 'text-2xl tabular-nums'}`}>
              {value}
            </p>
            <p className="text-xs text-ivory/55">{sub}</p>
          </div>
        ))}
      </div>

      {/* ── Main row: bar chart + top 5 ──────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">

        {/* Bar chart — últimos 7 días */}
        <div className="lg:col-span-3 bg-navy-light border border-gold/10 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-sm font-semibold text-ivory">Ingresos — últimos 7 días</h3>
              <p className="text-xs text-ivory/40 mt-0.5">Facturación diaria en ARS</p>
            </div>
            <button
              onClick={load}
              className="p-1.5 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-lg transition-colors"
              title="Actualizar"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={chartData} barSize={32} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
              <CartesianGrid
                vertical={false}
                strokeDasharray="4 4"
                stroke={isLight ? 'rgba(15,23,42,0.10)' : 'rgba(239,186,52,0.07)'}
              />
              <XAxis
                dataKey="name"
                axisLine={false}
                tickLine={false}
                tick={{ fill: isLight ? '#475569' : '#8a9099', fontSize: 11 }}
                dy={6}
              />
              <YAxis
                tickFormatter={fmtK}
                axisLine={false}
                tickLine={false}
                tick={{ fill: isLight ? '#475569' : '#5a6070', fontSize: 10 }}
                width={42}
              />
              <Tooltip
                content={<ChartTooltip />}
                cursor={{ fill: isLight ? 'rgba(15,23,42,0.05)' : 'rgba(239,186,52,0.05)', radius: 6 }}
              />
              <Bar
                dataKey="total"
                fill={isLight ? '#4f46e5' : 'rgb(var(--color-gold))'}
                radius={[6, 6, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>

          {/* Summary row under chart */}
          <div className="grid grid-cols-2 gap-3 mt-4 pt-4 border-t border-gold/10">
            <div>
              <p className="text-[10px] text-ivory/30 uppercase tracking-wide mb-1">Total 7 días</p>
              <p className="text-sm font-bold text-gold">
                {fmt(last7Days.reduce((s, d) => s + d.total, 0))}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-ivory/30 uppercase tracking-wide mb-1">Ventas 7 días</p>
              <p className="text-sm font-bold text-ivory">
                {last7Days.reduce((s, d) => s + d.count, 0)} transacciones
              </p>
            </div>
          </div>
        </div>

        {/* Top 5 productos del mes */}
        <div className="lg:col-span-2 bg-navy-light border border-gold/10 rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-ivory mb-4">
            Top productos <span className="text-ivory/30 font-normal">— este mes</span>
          </h3>

          {top5.length === 0 ? (
            <p className="text-sm text-ivory/30 py-8 text-center">Sin ventas registradas este mes</p>
          ) : (
            <div className="space-y-4">
              {top5.map((p, i) => (
                <div key={p.name} className="flex items-center gap-3">
                  <span className={`w-6 h-6 flex-shrink-0 flex items-center justify-center rounded-full text-[11px] font-extrabold shadow-xs ${rankBadgeColors[i] ?? 'bg-slate-600 text-white'}`}>
                    {i + 1}
                  </span>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-ivory truncate">{p.name}</p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <div className="flex-1 h-2 bg-white/10 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${rankBarColors[i] ?? 'bg-indigo-500'}`}
                          style={{ width: `${(p.qty / (top5[0]?.qty || 1)) * 100}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-ivory/60 flex-shrink-0 tabular-nums">{p.qty} u.</span>
                    </div>
                  </div>

                  <div className="text-right flex-shrink-0">
                    <p className="text-xs font-extrabold text-ivory tabular-nums">{fmt(p.revenue)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Best seller highlight */}
          {bestSellerMonth && (
            <div className="mt-5 pt-4 border-t border-gold/10">
              <div className="flex items-start gap-2.5 bg-gold/8 border border-gold/20 rounded-xl p-3">
                <Star className="w-4 h-4 text-gold flex-shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[10px] text-gold/70 font-medium uppercase tracking-wide mb-0.5">
                    Más vendido del mes
                  </p>
                  <p className="text-xs font-semibold text-ivory leading-snug">
                    {bestSellerMonth.name}
                  </p>
                  <p className="text-[10px] text-ivory/30 mt-0.5">
                    {bestSellerMonth.qty} unidades · {fmt(bestSellerMonth.revenue)}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Ganancia por Producto y por Zona / Ruta */}
      {profitability && (profitability.byProduct.length > 0 || profitability.byRoute.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 space-y-3">
            <div>
              <h2 className="text-sm font-bold text-ivory">Ganancia neta por producto (mes en curso)</h2>
              <p className="text-xs text-ivory/45">Facturación menos costo cargado en inventario</p>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {profitability.byProduct.slice(0, 15).map((p) => (
                <div key={p.productId} className="flex items-center justify-between gap-2 bg-navy/50 border border-ivory/10 rounded-xl px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-ivory truncate">{p.name}</p>
                    <p className="text-[10px] text-ivory/45 tabular-nums">
                      {p.qtySold} {p.unit} · Venta {fmt(p.revenue)} · Costo {fmt(p.cost)}
                    </p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p className={`font-extrabold ${p.profit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{fmt(p.profit)}</p>
                    <p className="text-[10px] text-gold">{p.marginPct}% margen</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {subscription?.hasRoutes && (
            <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-ivory">Rentabilidad por zona / ruta (mes en curso)</h2>
                <p className="text-xs text-ivory/45">Pedidos y ganancia estimada por recorrido</p>
              </div>
              {profitability.byRoute.length === 0 ? (
                <p className="text-xs text-ivory/40 py-8 text-center">
                  Todavía no hay pedidos asignados a rutas este mes.
                </p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {profitability.byRoute.map((r) => (
                    <div key={r.routeId} className="flex items-center justify-between gap-2 bg-navy/50 border border-ivory/10 rounded-xl px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-ivory truncate">{r.routeName}</p>
                        <p className="text-[10px] text-ivory/45 tabular-nums">
                          {r.orderCount} pedido/s · Facturado {fmt(r.revenue)}
                        </p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className={`font-extrabold ${r.profit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{fmt(r.profit)}</p>
                        <p className="text-[10px] text-gold">{r.marginPct}% margen</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
