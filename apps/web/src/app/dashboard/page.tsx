'use client';

import DashboardShell from '@/components/layout/DashboardShell';
import { useAuth } from '@/context/AuthContext';
import api from '@/lib/api';
import { useQuery } from '@tanstack/react-query';
import {
  Package, ShoppingCart, TrendingUp, Users,
  ArrowRight, AlertTriangle,
} from 'lucide-react';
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

function DashboardContent() {
  const { user, tenant, subscription } = useAuth();

  const { data: stats }  = useQuery<DashboardStats>({
    queryKey: ['dashboard-stats'],
    queryFn: () => api.get<DashboardStats>('/stats/dashboard').then((r) => r.data),
  });
  const { data: trends = [] } = useQuery<TrendPoint[]>({
    queryKey: ['trends'],
    queryFn: () => api.get<TrendPoint[]>('/stats/trends').then((r) => r.data),
  });
  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ['products-preview'],
    queryFn: () => api.get<Product[]>('/products?limit=5&orderBy=updatedAt').then((r) =>
      Array.isArray(r.data) ? r.data.slice(0, 5) : []
    ),
  });

  const kpis = [
    { label: 'Productos activos', value: stats ? String(stats.productCount) : '—',        icon: Package,     color: 'text-blue-400',   bg: 'bg-blue-500/10'   },
    { label: 'Ventas hoy',        value: stats ? String(stats.todayCount)    : '—',        icon: ShoppingCart, color: 'text-green-400',  bg: 'bg-green-500/10'  },
    { label: 'Ingresos hoy',      value: stats ? fmt(stats.todayRevenue)     : '—',        icon: TrendingUp,  color: 'text-purple-400', bg: 'bg-purple-500/10' },
    { label: 'Usuarios',          value: stats ? String(stats.userCount)     : '—',        icon: Users,       color: 'text-orange-400', bg: 'bg-orange-500/10' },
  ];

  const modules = [
    { key: 'hasPOS',     label: 'Punto de Venta', href: '/pos',       color: 'blue'   },
    { key: 'hasStats',   label: 'Estadísticas',   href: '/stats',     color: 'purple' },
    { key: 'hasBilling', label: 'Facturación',    href: '/billing',   color: 'amber'  },
  ] as const;

  return (
    <div className="space-y-6 max-w-6xl animate-fade-in">
      {/* Welcome */}
      <div>
        <h2 className="text-lg font-semibold text-ivory">
          Bienvenido, {user?.name?.split(' ')[0]} 👋
        </h2>
        <p className="text-sm text-ivory/40 mt-0.5">
          {tenant?.name} · {new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 stagger-children">
        {kpis.map(({ label, value, icon: Icon, color, bg }) => (
          <div key={label} className="bg-navy-light border border-gold/10 rounded-2xl p-5 animate-fade-in-up">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-medium text-ivory/40">{label}</p>
              <div className={`p-2 ${bg} rounded-xl`}>
                <Icon className={`w-4 h-4 ${color}`} />
              </div>
            </div>
            <p className="text-2xl font-bold text-ivory">{value}</p>
          </div>
        ))}
      </div>

      {/* Módulos activos */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 animate-fade-in-up">
        <h3 className="text-sm font-semibold text-ivory mb-3">Módulos de tu plan</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {modules.map(({ key, label, href, color }) => {
            const isActive = subscription?.[key] ?? false;
            const colorMap = {
              blue:   { badge: 'bg-blue-500/10 border-blue-500/20 text-blue-400',   dot: 'bg-blue-500'   },
              purple: { badge: 'bg-purple-500/10 border-purple-500/20 text-purple-400', dot: 'bg-purple-500' },
              amber:  { badge: 'bg-amber-500/10 border-amber-500/20 text-amber-400',  dot: 'bg-amber-500'  },
            } as const;
            const styles = colorMap[color];
            return (
              <Link
                key={key}
                href={isActive ? href : '#'}
                className={`flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                  isActive
                    ? `${styles.badge} hover:opacity-90`
                    : 'bg-white/5 border-gold/10 text-ivory/30 cursor-not-allowed'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`w-1.5 h-1.5 rounded-full ${isActive ? styles.dot : 'bg-ivory/20'}`} />
                  <span className="text-sm font-medium">{label}</span>
                </div>
                {isActive && <ArrowRight className="w-3.5 h-3.5 opacity-60" />}
              </Link>
            );
          })}
        </div>
      </div>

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
                  <stop offset="5%" stopColor="rgb(212 175 55)" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="rgb(212 175 55)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gCompras" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="rgb(96 165 250)" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="rgb(96 165 250)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.06)" />
              <XAxis dataKey="mes" tick={{ fontSize: 11, fill: 'rgba(240,230,210,0.4)' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: 'rgba(240,230,210,0.4)' }} axisLine={false} tickLine={false}
                tickFormatter={(v: number) => v >= 1000 ? `$${(v/1000).toFixed(0)}k` : `$${v}`} />
              <Tooltip
                contentStyle={{ background: 'rgb(15 20 40)', border: '1px solid rgba(212,175,55,0.15)', borderRadius: 12, fontSize: 12 }}
                labelStyle={{ color: 'rgba(240,230,210,0.8)', marginBottom: 4 }}
                formatter={(val: number, name: string) => [
                  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(val),
                  name === 'ventas' ? 'Ventas' : 'Compras',
                ]}
              />
              <Area type="monotone" dataKey="ventas"  stroke="rgb(212 175 55)" strokeWidth={2} fill="url(#gVentas)"  dot={false} />
              <Area type="monotone" dataKey="compras" stroke="rgb(96 165 250)"  strokeWidth={2} fill="url(#gCompras)" dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Products preview */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden animate-fade-in-up">
        <div className="px-5 py-3.5 border-b border-gold/10 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ivory">Inventario reciente</h3>
          <Link href="/inventory" className="text-xs text-gold hover:text-gold-light flex items-center gap-1 transition-colors">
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
            {products.length === 0 ? (
              <tr><td colSpan={4} className="px-5 py-6 text-center text-xs text-ivory/30">Cargando productos…</td></tr>
            ) : products.map((p) => {
              const lowStock = p.minStock > 0 && p.stock <= p.minStock;
              return (
                <tr key={p.id} className="hover:bg-white/3 transition-colors">
                  <td className="px-5 py-3.5 font-medium text-ivory">{p.name}</td>
                  <td className="px-5 py-3.5">
                    <span className="px-2 py-0.5 bg-white/5 text-ivory/50 text-xs rounded-lg">{p.category.name}</span>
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
    </div>
  );
}

export default function DashboardPage() {
  return (
    <DashboardShell>
      <DashboardContent />
    </DashboardShell>
  );
}
