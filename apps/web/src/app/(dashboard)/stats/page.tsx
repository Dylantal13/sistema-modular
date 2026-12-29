'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from 'recharts';
import {
  BarChart3, ShoppingCart, DollarSign, TrendingUp,
  Star, Loader2, AlertCircle, RefreshCw, Wallet, Route as RouteIcon, Filter, FileDown, X, Check, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeText } from '@/components/ui/MarqueeText';
import { openStatsReportPdf } from '@/lib/stats-report-pdf';

const ClientHistoryDrawer = dynamic(() => import('@/components/clients/ClientHistoryDrawer'), { ssr: false });
const FinancialReportsPanel = dynamic(() => import('@/components/stats/FinancialReportsPanel'), { ssr: false });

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
  const { subscription, tenant } = useAuth();
  const { theme } = useTheme();
  const isLight = theme === 'light';

  const [data,      setData]      = useState<StatsOverview | null>(null);
  const [profitability, setProfitability] = useState<{ byProduct: ProfitProductRow[]; byRoute: ProfitRouteRow[] } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error,     setError]     = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'products' | 'profitability' | 'financial' | 'debtors'>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.replace('#', '');
      const q = new URLSearchParams(window.location.search).get('tab');
      if (hash === 'deudores' || q === 'deudores' || q === 'debtors') return 'debtors';
      if (q === 'finanzas' || q === 'financial') return 'financial';
      if (q === 'productos' || q === 'products') return 'products';
      if (q === 'rentabilidad' || q === 'profitability') return 'profitability';
    }
    return 'overview';
  });

  // ── Productos más vendidos con filtros (Ruta/Zona, Categoría/Marca, Proveedor, Período) ──
  const [topDays, setTopDays] = useState('30');
  const [topRouteId, setTopRouteId] = useState('');
  const [topCategoryId, setTopCategoryId] = useState('');
  const [topSupplierId, setTopSupplierId] = useState('');
  const [topLoading, setTopLoading] = useState(false);
  const [topData, setTopData] = useState<{
    items: Array<{ productId: string; name: string; unit: string; categoryName: string; supplierName: string | null; qty: number; revenue: number }>;
    routes: Array<{ id: string; name: string }>;
    categories: Array<{ id: string; name: string }>;
    suppliers: Array<{ id: string; name: string }>;
  }>({ items: [], routes: [], categories: [], suppliers: [] });

  // ── Resumen de Deudores / Cuenta Corriente con filtro por Ruta / Zona ──
  const [debtorRouteId, setDebtorRouteId] = useState('');
  const [debtorsLoading, setDebtorsLoading] = useState(false);
  const [debtorsData, setDebtorsData] = useState<{
    totalDebt: number;
    debtorsCount: number;
    routes: Array<{ id: string; name: string }>;
    debtors: Array<{ accountId: string; clientId: string; name: string; phone: string | null; balance: number; limit: number; routes: Array<{ id: string; name: string }> }>;
  }>({ totalDebt: 0, debtorsCount: 0, routes: [], debtors: [] });
  const [historyClientId, setHistoryClientId] = useState<string | null>(null);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfSections, setPdfSections] = useState({
    overview: true,
    products: true,
    profitability: true,
    debtors: true,
  });

  const loadTopFiltered = useCallback(async () => {
    setTopLoading(true);
    try {
      const params = new URLSearchParams({ days: topDays });
      if (topRouteId) params.set('routeId', topRouteId);
      if (topCategoryId) params.set('categoryId', topCategoryId);
      if (topSupplierId) params.set('supplierId', topSupplierId);
      const { data: res } = await api.get(`/stats/top-products-filtered?${params}`);
      setTopData({
        items: res.items ?? [],
        routes: res.routes ?? [],
        categories: res.categories ?? [],
        suppliers: res.suppliers ?? [],
      });
    } catch { /* silent */ }
    finally { setTopLoading(false); }
  }, [topDays, topRouteId, topCategoryId, topSupplierId]);

  const loadDebtors = useCallback(async () => {
    if (!subscription?.hasCreditAccount) return;
    setDebtorsLoading(true);
    try {
      const params = new URLSearchParams();
      if (debtorRouteId) params.set('routeId', debtorRouteId);
      const { data: res } = await api.get(`/stats/debtors${params.toString() ? `?${params}` : ''}`);
      setDebtorsData({
        totalDebt: Number(res.totalDebt ?? 0),
        debtorsCount: Number(res.debtorsCount ?? 0),
        routes: res.routes ?? [],
        debtors: res.debtors ?? [],
      });
    } catch { /* silent */ }
    finally { setDebtorsLoading(false); }
  }, [debtorRouteId, subscription?.hasCreditAccount]);

  useEffect(() => { loadTopFiltered(); }, [loadTopFiltered]);
  useEffect(() => { loadDebtors(); }, [loadDebtors]);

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

  const tabs: Array<{ id: 'overview' | 'products' | 'profitability' | 'financial' | 'debtors'; label: string; icon: typeof BarChart3 }> = [
    { id: 'overview',      label: 'Resumen',      icon: BarChart3 },
    { id: 'products',      label: 'Productos',    icon: Filter },
    { id: 'profitability', label: 'Rentabilidad', icon: TrendingUp },
    { id: 'financial',     label: 'Finanzas',     icon: DollarSign },
    ...(subscription?.hasCreditAccount ? [{ id: 'debtors' as const, label: 'Deudores', icon: Wallet }] : []),
  ];

  const handleGeneratePdf = (onlyActiveTab = false) => {
    const sections = onlyActiveTab
      ? {
          overview: activeTab === 'overview',
          products: activeTab === 'products',
          profitability: activeTab === 'profitability',
          debtors: activeTab === 'debtors',
        }
      : pdfSections;

    if (!sections.overview && !sections.products && !sections.profitability && !sections.debtors) {
      toast.warning('Elegí al menos una sección para incluir en el reporte');
      return;
    }

    const routeLabel = topRouteId
      ? (topData.routes.find((r) => r.id === topRouteId)?.name ?? 'Ruta seleccionada')
      : 'Todas';
    const categoryLabel = topCategoryId
      ? (topData.categories.find((c) => c.id === topCategoryId)?.name ?? 'Categoría seleccionada')
      : 'Todas';
    const supplierLabel = topSupplierId
      ? (topData.suppliers.find((s) => s.id === topSupplierId)?.name ?? 'Proveedor seleccionado')
      : 'Todos';
    const debtorRouteLabel = debtorRouteId === 'UNASSIGNED'
      ? 'Sin ruta asignada'
      : debtorRouteId
        ? (debtorsData.routes.find((r) => r.id === debtorRouteId)?.name ?? 'Ruta seleccionada')
        : 'Todas';

    const ok = openStatsReportPdf({
      tenantName: tenant?.name || 'Mi Comercio',
      sections,
      overview: {
        todayTotal: todaySales.total,
        todayCount: todaySales.count,
        monthTotal: monthSales.total,
        monthCount: monthSales.count,
        avgTicket,
        bestSellerName: bestSellerMonth?.name ?? null,
        bestSellerQty: bestSellerMonth?.qty,
        bestSellerRevenue: bestSellerMonth?.revenue,
        last7Days,
      },
      products: {
        days: topDays,
        routeLabel,
        categoryLabel,
        supplierLabel,
        items: topData.items,
      },
      profitability: {
        byProduct: profitability?.byProduct ?? [],
        byRoute: profitability?.byRoute ?? [],
      },
      debtors: {
        enabled: Boolean(subscription?.hasCreditAccount),
        routeLabel: debtorRouteLabel,
        totalDebt: debtorsData.totalDebt,
        debtorsCount: debtorsData.debtorsCount,
        items: debtorsData.debtors,
      },
    });
    if (!ok) {
      toast.error('Habilitá las ventanas emergentes para descargar el PDF');
      return;
    }
    setPdfModalOpen(false);
  };

  return (
    <div className="space-y-5 w-full max-w-7xl">
      {/* ── Encabezado + Pestañas con flechitas < > + Exportar PDF ────── */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 border-b border-ivory/10 pb-0">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <button
            type="button"
            aria-label="Pestañas anteriores"
            onClick={() => document.getElementById('stats-tabs-scroll')?.scrollBy({ left: -160, behavior: 'smooth' })}
            className="sm:hidden shrink-0 w-7 h-7 mb-1 rounded-lg bg-navy-light border border-ivory/15 text-ivory/70 hover:text-gold flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div
            id="stats-tabs-scroll"
            className="flex-1 flex items-center gap-1 overflow-x-auto no-scrollbar scroll-smooth"
          >
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold border-b-2 -mb-px rounded-t-xl transition-colors whitespace-nowrap ${
                    active
                      ? 'border-gold text-gold bg-gold/[0.08]'
                      : 'border-transparent text-ivory/55 hover:text-ivory'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{t.label}</span>
                  {t.id === 'debtors' && debtorsData.debtorsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-extrabold shrink-0">
                      {debtorsData.debtorsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-label="Más pestañas"
            onClick={() => document.getElementById('stats-tabs-scroll')?.scrollBy({ left: 160, behavior: 'smooth' })}
            className="sm:hidden shrink-0 w-7 h-7 mb-1 rounded-lg bg-navy-light border border-ivory/15 text-ivory/70 hover:text-gold flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setPdfModalOpen(true)}
          className="mb-2 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors shrink-0"
        >
          <FileDown className="w-3.5 h-3.5" />
          Exportar PDF
        </button>
      </div>

      {activeTab === 'overview' && (
      <>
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
      </>
      )}

      {/* Ganancia por Producto y por Zona / Ruta */}
      {activeTab === 'profitability' && (
        profitability && (profitability.byProduct.length > 0 || profitability.byRoute.length > 0) ? (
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
        ) : (
          <div className="bg-navy-light border border-gold/10 rounded-2xl p-10 text-center space-y-2">
            <TrendingUp className="w-8 h-8 text-ivory/25 mx-auto" />
            <p className="text-sm font-semibold text-ivory/75">Sin datos de rentabilidad este mes</p>
            <p className="text-xs text-ivory/45">Cuando registres ventas o pedidos en rutas, vas a ver la ganancia neta por producto y por zona acá.</p>
          </div>
        )
      )}

      {/* ── Productos más vendidos con filtros (Ruta / Zona, Categoría / Marca, Proveedor) ── */}
      {activeTab === 'products' && (
      <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ivory flex items-center gap-2">
              <Filter className="w-4 h-4 text-gold" />
              Productos más vendidos por Ruta, Categoría y Proveedor
            </h2>
            <p className="text-xs text-ivory/45 mt-0.5">
              Filtrá el ranking de ventas por recorrido/zona, marca o categoría y proveedor
            </p>
          </div>
          <div className="w-full sm:w-40">
            <CustomSelect
              value={topDays}
              onChange={setTopDays}
              options={[
                { value: '7',  label: 'Últimos 7 días' },
                { value: '30', label: 'Últimos 30 días' },
                { value: '90', label: 'Últimos 90 días' },
              ]}
              buttonClassName="!py-1.5 !px-3 !text-xs !rounded-xl"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {subscription?.hasRoutes && (
            <CustomSelect
              value={topRouteId}
              onChange={setTopRouteId}
              options={[
                { value: '', label: 'Todas las rutas / zonas' },
                ...topData.routes.map((r) => ({ value: r.id, label: r.name })),
              ]}
              buttonClassName="!py-2 !px-3 !text-xs !rounded-xl"
            />
          )}
          <CustomSelect
            value={topCategoryId}
            onChange={setTopCategoryId}
            options={[
              { value: '', label: 'Todas las categorías / marcas' },
              ...topData.categories.map((c) => ({ value: c.id, label: c.name })),
            ]}
            buttonClassName="!py-2 !px-3 !text-xs !rounded-xl"
          />
          <CustomSelect
            value={topSupplierId}
            onChange={setTopSupplierId}
            options={[
              { value: '', label: 'Todos los proveedores' },
              ...topData.suppliers.map((s) => ({ value: s.id, label: s.name })),
            ]}
            buttonClassName="!py-2 !px-3 !text-xs !rounded-xl"
          />
        </div>

        {topLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-ivory/45">
            <Loader2 className="w-4 h-4 animate-spin text-gold" /> Calculando ranking...
          </div>
        ) : topData.items.length === 0 ? (
          <p className="text-xs text-ivory/40 py-8 text-center">
            No hay ventas registradas con los filtros seleccionados en los últimos {topDays} días.
          </p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {topData.items.map((item, idx) => (
              <div key={item.productId} className="flex items-center justify-between gap-3 bg-navy/50 border border-ivory/10 rounded-xl px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-gold/15 text-gold font-extrabold text-[11px] flex items-center justify-center shrink-0">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-ivory truncate">{item.name}</p>
                    <p className="text-[11px] text-ivory/45 truncate">
                      {item.categoryName}{item.supplierName ? ` · ${item.supplierName}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <p className="font-extrabold text-ivory">{fmt(item.revenue)}</p>
                  <p className="text-[11px] text-gold font-semibold">{item.qty} {item.unit}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      {/* ── Finanzas (P&L, Márgenes y Flujo de Caja unificados) ── */}
      {activeTab === 'financial' && <FinancialReportsPanel />}

      {/* ── Resumen de Deudores (Cuenta Corriente) con filtro por Zona / Ruta ── */}
      {activeTab === 'debtors' && subscription?.hasCreditAccount && (
        <div id="deudores" className="bg-navy-light border border-gold/10 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-ivory flex items-center gap-2">
                <Wallet className="w-4 h-4 text-amber-400" />
                Resumen de Deudores (Cuenta Corriente)
              </h2>
              <p className="text-xs text-ivory/45 mt-0.5">
                {debtorsData.debtorsCount} cliente/s con saldo pendiente · Total a cobrar:{' '}
                <strong className="text-amber-400 tabular-nums">{fmt(debtorsData.totalDebt)}</strong>
              </p>
            </div>
            {subscription?.hasRoutes && (
              <div className="w-full sm:w-64">
                <CustomSelect
                  value={debtorRouteId}
                  onChange={setDebtorRouteId}
                  options={[
                    { value: '', label: 'Todas las rutas / zonas' },
                    { value: 'UNASSIGNED', label: 'Sin ruta asignada' },
                    ...debtorsData.routes.map((r) => ({ value: r.id, label: r.name })),
                  ]}
                  buttonClassName="!py-2 !px-3 !text-xs !rounded-xl"
                />
              </div>
            )}
          </div>

          {debtorsLoading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-ivory/45">
              <Loader2 className="w-4 h-4 animate-spin text-gold" /> Cargando deudores...
            </div>
          ) : debtorsData.debtors.length === 0 ? (
            <p className="text-xs text-ivory/40 py-8 text-center">
              No hay clientes con saldo pendiente para el filtro seleccionado.
            </p>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {debtorsData.debtors.map((d) => (
                <button
                  key={d.accountId}
                  type="button"
                  onClick={() => setHistoryClientId(d.clientId)}
                  className="w-full text-left flex items-center justify-between gap-3 bg-navy/50 hover:bg-navy/80 border border-ivory/10 hover:border-gold/30 rounded-xl px-3.5 py-2.5 text-xs transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-ivory truncate">{d.name}</p>
                    <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-ivory/45">
                      {d.phone && <span>{d.phone}</span>}
                      {d.routes.length > 0 ? (
                        d.routes.map((r) => (
                          <span key={r.id} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/25 text-[10px] font-semibold text-sky-300">
                            <RouteIcon className="w-2.5 h-2.5" /> {r.name}
                          </span>
                        ))
                      ) : subscription?.hasRoutes ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/25 text-[10px] font-semibold text-amber-300">
                          Sin ruta
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p className="font-extrabold text-amber-400">{fmt(d.balance)}</p>
                    <p className="text-[10px] text-ivory/45">Ver ficha / cobrar</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {pdfModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-gold/25 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
                  <FileDown className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">Exportar Reporte en PDF</h3>
                  <p className="text-[11px] text-ivory/50">A4 con gráficos vectoriales y filtros activos</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="p-1.5 text-ivory/45 hover:text-ivory rounded-lg hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ivory/50">Secciones a incluir</p>
              {([
                { key: 'overview' as const, label: 'Resumen Ejecutivo + Gráfico de Ingresos (7 días)', show: true },
                { key: 'products' as const, label: `Productos Más Vendidos (últimos ${topDays} días + filtros)`, show: true },
                { key: 'profitability' as const, label: 'Rentabilidad por Producto y por Zona / Ruta', show: true },
                { key: 'debtors' as const, label: `Resumen de Deudores / Cta. Corriente (${debtorsData.debtorsCount})`, show: Boolean(subscription?.hasCreditAccount) },
              ]).filter((o) => o.show).map((opt) => {
                const checked = pdfSections[opt.key];
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setPdfSections((prev) => ({ ...prev, [opt.key]: !prev[opt.key] }))}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left text-xs font-semibold transition-colors ${
                      checked
                        ? 'bg-gold/10 border-gold/40 text-ivory'
                        : 'bg-navy/40 border-ivory/10 text-ivory/50 hover:text-ivory'
                    }`}
                  >
                    <span className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                      checked ? 'bg-gold border-gold text-navy' : 'border-ivory/25'
                    }`}>
                      {checked && <Check className="w-3 h-3" />}
                    </span>
                    <span className="min-w-0">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleGeneratePdf(true)}
                className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory transition-colors"
              >
                Solo pestaña actual
              </button>
              <button
                type="button"
                onClick={() => handleGeneratePdf(false)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
              >
                <FileDown className="w-3.5 h-3.5" />
                Generar PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {historyClientId && (
        <ClientHistoryDrawer
          clientId={historyClientId}
          onClose={() => {
            setHistoryClientId(null);
            loadDebtors();
          }}
        />
      )}
    </div>
  );
}
