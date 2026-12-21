'use client';

import { useState } from 'react';
import { useAuth, type AuthSubscription } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import api from '@/lib/api';
import { useQuery } from '@tanstack/react-query';
import {
  Package, ShoppingCart, TrendingUp, Users,
  ArrowRight, AlertTriangle, Percent, FileText,
  UtensilsCrossed, Armchair, Wallet, CalendarCheck,
  UserRound, Receipt, BarChart3, Sparkles, SlidersHorizontal, X,
} from 'lucide-react';
import { getOrderMonitorIcon, getOrderMonitorLabel } from '@/components/ui/OrderMonitorIcon';
import { resolveDomainLabels } from '@/lib/business-profiles';
import { preloadModuleChunk } from '@/lib/keep-alive-registry';
import BusinessSetupWizard, { type StepId as WizardStepId } from '@/components/onboarding/BusinessSetupWizard';
import { motion } from 'framer-motion';
import Link from 'next/link';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis,
  CartesianGrid, Tooltip,
} from 'recharts';

interface DashboardStats {
  todayCount: number;
  todayRevenue: number;
  userCount: number;
  productCount: number;
}

interface TrendPoint { mes: string; ventas: number; compras: number; }
interface Product { id: string; name: string; price: string; stock: number; minStock: number; category: { name: string }; }

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function DashboardPage() {
  const { user, tenant, subscription } = useAuth();
  const { theme } = useTheme();
  const isLight = theme === 'light';
  const [wizardStep, setWizardStep] = useState<WizardStepId | null>(null);
  const [hideSetupBar, setHideSetupBar] = useState(() => {
    if (typeof window === 'undefined') return false;
    try { return localStorage.getItem('sm_hide_dash_setup_bar_v1') === '1'; } catch { return false; }
  });

  const disabledSet = new Set(tenant?.disabledModules ?? []);
  const isMenuOnly = Boolean(subscription?.hasMenu && !subscription?.hasPOS);
  const employeeAllowedSet = new Set(
    tenant?.employeeAllowedModules ?? ['hasPOS', 'mod:inventory', 'hasMenu'],
  );

  const isModuleActive = (opts: {
    flag?: keyof AuthSubscription | null;
    moduleKey?: string;
    adminOnly?: boolean;
    href?: string;
  }) => {
    if (opts.adminOnly && user?.role !== 'ADMIN') return false;
    if (isMenuOnly && opts.href === '/inventory') return false;
    if (opts.href === '/mesas' && tenant?.operatesWithTables === false) return false;
    if (opts.flag && subscription?.[opts.flag] !== true) return false;
    if (opts.flag && disabledSet.has(String(opts.flag))) return false;
    if (opts.moduleKey && disabledSet.has(opts.moduleKey)) return false;
    if (opts.href === '/pedidos' && disabledSet.has('hasMenu')) return false;
    if (user?.role === 'EMPLOYEE') {
      const empKey = opts.moduleKey ?? (opts.flag ? String(opts.flag) : null);
      if (!empKey || !employeeAllowedSet.has(empKey)) return false;
    }
    return true;
  };

  const posEnabled = isModuleActive({ flag: 'hasPOS', href: '/pos' });
  const inventoryEnabled = isModuleActive({ moduleKey: 'mod:inventory', href: '/inventory' });
  const MonitorIcon = getOrderMonitorIcon(tenant?.orderMonitorIcon);
  const monitorLabel = getOrderMonitorLabel(tenant?.orderMonitorIcon, tenant?.businessProfile);
  const domainLabels = resolveDomainLabels(tenant?.businessPreset, tenant?.businessProfile);

  const { data: stats }  = useQuery<DashboardStats>({
    queryKey: ['dashboard-stats'],
    queryFn: () => api.get<DashboardStats>('/stats/dashboard').then((r) => r.data),
  });
  const { data: trends = [] } = useQuery<TrendPoint[]>({
    queryKey: ['trends'],
    queryFn: () => api.get<TrendPoint[]>('/stats/trends').then((r) => r.data),
  });
  const { data: products = [], isLoading: loadingProducts } = useQuery<Product[]>({
    queryKey: ['products-preview'],
    enabled: inventoryEnabled,
    queryFn: () => api.get<Product[] | { data: Product[] }>('/products?limit=5&orderBy=updatedAt').then((r) => {
      const list = Array.isArray(r.data) ? r.data : (Array.isArray(r.data?.data) ? r.data.data : []);
      return list.slice(0, 5);
    }),
  });

  const kpis = [
    { label: 'Productos activos', value: stats ? String(stats.productCount) : '—', icon: Package,      cardCls: 'border-2 border-blue-500/40 border-l-4 border-l-blue-600',       iconCls: 'bg-blue-600 text-white',    labelCls: 'text-blue-400' },
    { label: 'Ventas hoy',        value: stats ? String(stats.todayCount)    : '—', icon: ShoppingCart, cardCls: 'border-2 border-emerald-500/40 border-l-4 border-l-emerald-600', iconCls: 'bg-emerald-600 text-white', labelCls: 'text-emerald-400' },
    { label: 'Ingresos hoy',      value: stats ? fmt(stats.todayRevenue)     : '—', icon: TrendingUp,   cardCls: 'border-2 border-violet-500/40 border-l-4 border-l-violet-600',   iconCls: 'bg-violet-600 text-white',  labelCls: 'text-violet-400' },
    { label: 'Usuarios',          value: stats ? String(stats.userCount)     : '—', icon: Users,        cardCls: 'border-2 border-orange-500/40 border-l-4 border-l-orange-500',   iconCls: 'bg-orange-500 text-white',  labelCls: 'text-orange-400' },
  ];

  const quickActions = [
    { label: 'Punto de Venta',             desc: 'Cobrar nueva venta',       href: '/pos',         icon: ShoppingCart,    iconCls: 'bg-indigo-600 text-white',  enabled: posEnabled },
    { label: 'Carta Digital QR',           desc: 'Platos, precios y QR',     href: '/carta',       icon: UtensilsCrossed, iconCls: 'bg-amber-500 text-white',   enabled: isModuleActive({ flag: 'hasMenu', href: '/carta' }) },
    { label: monitorLabel,                 desc: 'Pedidos en vivo',          href: '/pedidos',     icon: MonitorIcon,     iconCls: 'bg-orange-500 text-white',  enabled: isModuleActive({ flag: 'hasOnlineOrders', moduleKey: 'mod:pedidos', href: '/pedidos' }) },
    { label: domainLabels.tablesLabel,     desc: 'Salón y comandas',         href: '/mesas',       icon: Armchair,        iconCls: 'bg-rose-600 text-white',    enabled: isModuleActive({ flag: 'hasTables', href: '/mesas' }) },
    { label: domainLabels.inventoryLabel,  desc: 'Productos y stock',        href: '/inventory',   icon: Package,         iconCls: 'bg-sky-600 text-white',     enabled: inventoryEnabled },
    { label: 'Caja',                       desc: 'Turnos y movimientos',     href: '/caja',        icon: Wallet,          iconCls: 'bg-teal-600 text-white',    enabled: isModuleActive({ flag: 'hasCashRegister', href: '/caja' }) },
    { label: 'Descuentos',                 desc: 'Descuentos y ofertas',     href: '/promociones', icon: Percent,         iconCls: 'bg-orange-500 text-white',  enabled: isModuleActive({ moduleKey: 'mod:promociones', href: '/promociones' }) },
    { label: 'Turnos',                     desc: 'Agenda y reservas',        href: '/turnos',      icon: CalendarCheck,   iconCls: 'bg-violet-600 text-white',  enabled: tenant?.businessProfile !== 'GASTRONOMY' && isModuleActive({ flag: 'hasAppointments', href: '/turnos' }) },
    { label: 'Facturación ARCA',           desc: 'Facturas A, B, C y NC',    href: '/billing',     icon: FileText,        iconCls: 'bg-emerald-600 text-white', enabled: isModuleActive({ flag: 'hasBilling', href: '/billing' }) },
    { label: domainLabels.clientsLabel,    desc: 'Clientes y fidelización',  href: '/clientes',    icon: UserRound,       iconCls: 'bg-blue-600 text-white',    enabled: isModuleActive({ flag: 'hasCRM', href: '/clientes' }) },
    { label: 'Ventas',                     desc: 'Historial y comprobantes', href: '/ventas',      icon: Receipt,         iconCls: 'bg-slate-600 text-white',   enabled: isModuleActive({ flag: 'hasPOS', moduleKey: 'mod:ventas', href: '/ventas' }) },
    { label: 'Estadísticas',               desc: 'Métricas del negocio',     href: '/stats',       icon: BarChart3,       iconCls: 'bg-violet-600 text-white',  enabled: isModuleActive({ flag: 'hasStats', href: '/stats' }) },
  ]
    .filter((a) => a.enabled)
    .slice(0, 8);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Welcome header + primary CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ivory">
            Hola, {user?.name?.split(' ')[0]}
          </h2>
          <p className="text-sm text-ivory/55 mt-0.5 capitalize">
            {tenant?.name} · {new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
        {posEnabled && (
          <Link
            href="/pos"
            onMouseEnter={() => preloadModuleChunk('/pos')}
            onFocus={() => preloadModuleChunk('/pos')}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm shadow-lg shadow-gold/20 transition-all hover:-translate-y-0.5 active:scale-95"
          >
            <ShoppingCart className="w-4 h-4" />
            Nueva Venta (POS)
          </Link>
        )}
      </div>

      {/* Acceso discreto al Asistente de Configuración / Hardware (solo admins) */}
      {user?.role === 'ADMIN' && !hideSetupBar && (
        <div className="rounded-2xl bg-navy-light border border-gold/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-gold" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-ivory">
                Asistente de configuración del negocio
              </p>
              <p className="text-[11px] text-ivory/55">
                Activá solo lo que usás: cajón de dinero, balanzas, visor cliente, modificadores o recetas/escandallos.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setWizardStep('hardware')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-bold text-gold transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Hardware y Operativa
            </button>
            <button
              type="button"
              onClick={() => setWizardStep('store')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80 transition-colors"
            >
              Asistente completo
            </button>
            <button
              type="button"
              onClick={() => {
                setHideSetupBar(true);
                try { localStorage.setItem('sm_hide_dash_setup_bar_v1', '1'); } catch {}
              }}
              title="Ocultar aviso"
              className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map(({ label, value, icon: Icon, cardCls, iconCls, labelCls }, i) => (
          <motion.div
            key={label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: i * 0.05 }}
            className={`bg-navy-light rounded-2xl p-5 shadow-sm transition-colors ${cardCls}`}
          >
            <div className="flex items-center justify-between mb-3">
              <p className={`text-xs font-bold uppercase tracking-wide ${labelCls}`}>{label}</p>
              <div className={`p-2 rounded-xl shadow-xs ${iconCls}`}>
                <Icon className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl sm:text-3xl font-extrabold text-ivory tabular-nums">{value}</p>
          </motion.div>
        ))}
      </div>

      {/* Accesos rápidos grandes y claros */}
      {quickActions.length > 0 && (
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-ivory/55 mb-3">Accesos rápidos</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {quickActions.map(({ label, desc, href, icon: Icon, iconCls }, i) => (
              <motion.div
                key={href}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: 0.15 + i * 0.04 }}
              >
                <Link
                  href={href}
                  onMouseEnter={() => preloadModuleChunk(href)}
                  onFocus={() => preloadModuleChunk(href)}
                  className="group flex items-center gap-3.5 p-4 rounded-2xl bg-navy-light border border-ivory/15 hover:border-indigo-500/50 shadow-sm transition-all hover:-translate-y-0.5 active:scale-[0.98]"
                >
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm ${iconCls}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-ivory group-hover:text-indigo-400 transition-colors truncate">{label}</p>
                    <p className="text-xs text-ivory/55 truncate">{desc}</p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-ivory/40 group-hover:text-indigo-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </Link>
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {/* Trend chart */}
      {trends.length > 0 && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 animate-fade-in-up">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-semibold text-ivory">Ventas vs Compras — últimos 6 meses</h3>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-gold inline-block" />Ventas</span>
              <span className="flex items-center gap-1.5 text-ivory/40"><span className="w-2 h-2 rounded-full bg-blue-400 inline-block" />Compras</span>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <AreaChart data={trends} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="gVentas" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="rgb(var(--color-gold))" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="rgb(var(--color-gold))" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gCompras" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={isLight ? '#1d4ed8' : 'rgb(96 165 250)'} stopOpacity={0.22} />
                  <stop offset="95%" stopColor={isLight ? '#1d4ed8' : 'rgb(96 165 250)'} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={isLight ? 'rgba(15,23,42,0.10)' : 'rgba(212,175,55,0.06)'} />
              <XAxis dataKey="mes" tick={{ fontSize: 11, fill: isLight ? '#475569' : 'rgba(240,230,210,0.4)' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: isLight ? '#475569' : 'rgba(240,230,210,0.4)' }} axisLine={false} tickLine={false}
                tickFormatter={(v: number) => v >= 1000 ? `$${(v/1000).toFixed(0)}k` : `$${v}`} />
              <Tooltip
                contentStyle={
                  isLight
                    ? { background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 12, fontSize: 12, color: '#0f172a', boxShadow: '0 8px 24px -6px rgba(15,23,42,0.12)' }
                    : { background: 'rgb(15 20 40)', border: '1px solid rgba(212,175,55,0.15)', borderRadius: 12, fontSize: 12 }
                }
                labelStyle={{ color: isLight ? '#334155' : 'rgba(240,230,210,0.8)', marginBottom: 4, fontWeight: 600 }}
                formatter={(val: number, name: string) => [
                  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(val),
                  name === 'ventas' ? 'Ventas' : 'Compras',
                ]}
              />
              <Area type="monotone" dataKey="ventas"  stroke="rgb(var(--color-gold))" strokeWidth={2} fill="url(#gVentas)"  dot={false} />
              <Area type="monotone" dataKey="compras" stroke={isLight ? '#1d4ed8' : 'rgb(96 165 250)'} strokeWidth={2} fill="url(#gCompras)" dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Products preview (solo si el módulo Inventario está activo) */}
      {inventoryEnabled && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden animate-fade-in-up">
          <div className="px-5 py-3.5 border-b border-gold/10 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ivory">{domainLabels.inventoryLabel} reciente</h3>
            <Link
              href="/inventory"
              onMouseEnter={() => preloadModuleChunk('/inventory')}
              onFocus={() => preloadModuleChunk('/inventory')}
              className="text-xs text-gold hover:text-gold-light flex items-center gap-1 transition-colors"
            >
              Ver todo <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10">
                {['Producto', 'Categoría', 'Precio', 'Stock'].map((h) => (
                  <th key={h} className="text-left px-5 py-3 text-xs font-medium text-ivory/40 uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gold/5">
              {loadingProducts ? (
                <tr><td colSpan={4} className="px-5 py-6 text-center text-xs text-ivory/30">Cargando productos…</td></tr>
              ) : products.length === 0 ? (
                <tr><td colSpan={4} className="px-5 py-6 text-center text-xs text-ivory/30">Todavía no hay productos cargados.</td></tr>
              ) : products.map((p) => {
                const lowStock = p.minStock > 0 && p.stock <= p.minStock;
                return (
                  <tr key={p.id} className="hover:bg-white/3 transition-colors">
                    <td className="px-5 py-3.5 font-medium text-ivory">{p.name}</td>
                    <td className="px-5 py-3.5">
                      <span className="px-2 py-0.5 bg-white/5 text-ivory/50 text-xs rounded-lg">{p.category?.name ?? 'Sin categoría'}</span>
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-gold">{fmt(Number(p.price))}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-1.5">
                        {lowStock && <AlertTriangle className="w-3 h-3 text-amber-400" />}
                        <span className={`font-semibold text-sm ${lowStock ? 'text-amber-400' : 'text-green-400'}`}>
                          {p.stock} u.
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}
      {wizardStep && (
        <BusinessSetupWizard
          isManualReplay
          initialStep={wizardStep}
          onClose={() => setWizardStep(null)}
        />
      )}
    </div>
  );
}
