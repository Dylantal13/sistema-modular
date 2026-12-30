'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Building2,
  Users,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  Activity,
  Server,
  Package,
  ShoppingCart,
  UtensilsCrossed,
  ScrollText,
  RefreshCw,
  Crown,
  ArrowUpRight,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';
import { getPlanTierMeta, normalizePlanKey, type PlanTierKey } from '@/lib/plan-catalog';

interface PlatformStats {
  totalTenants: number;
  activeTenants: number;
  inactiveTenants: number;
  tenantCountByPlan: { plan: string; count: number }[];
  totalRevenue: number;
  revenueThisMonth: number;
  mrr: number;
  pendingPayments: number;
  globalCounts: {
    users: number;
    products: number;
    sales: number;
    menuOrders: number;
    auditLogs: number;
  };
  systemHealth: {
    status: string;
    uptimeSeconds: number;
    memoryRssMb: number;
    heapUsedMb: number;
    nodeVersion: string;
    serverTime: string;
  };
  topTenants: {
    tenantId: string;
    name: string;
    slug: string;
    salesCount: number;
    monthRevenue: number;
  }[];
  recentTenants: {
    id: string;
    name: string;
    slug: string;
    email: string;
    isActive: boolean;
    createdAt: string;
    plan: string;
    paymentStatus: string;
    price: number;
    subscriptionActive: boolean;
    userCount: number;
    productCount: number;
    saleCount: number;
  }[];
}

const PAYMENT_STATUS: Record<string, { label: string; className: string }> = {
  paid: { label: 'Al día', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  pending: { label: 'Pendiente', className: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  overdue: { label: 'Vencido', className: 'bg-red-500/20 text-red-300 border-red-500/30' },
  cancelled: { label: 'Cancelado', className: 'bg-slate-500/20 text-slate-400 border-slate-500/30' },
};

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(val);

function formatUptime(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${sec % 60}s`;
}

export default function PlatformDashboardPage() {
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadStats = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const { data } = await platformApi.get<PlatformStats>('/platform/stats');
      setStats(data);
      setError('');
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Error al cargar estadísticas');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadStats();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/25 rounded-xl p-4 text-red-300 text-sm">
        {error}
      </div>
    );
  }

  if (!stats) return null;

  const kpiCards = [
    {
      label: 'MRR (Suscripciones activas)',
      value: formatCurrency(stats.mrr),
      sub: `${stats.activeTenants} clientes activos`,
      icon: DollarSign,
      color: 'text-gold',
      bg: 'bg-gold/10 border-gold/25',
    },
    {
      label: 'Clientes totales',
      value: stats.totalTenants,
      sub: `${stats.activeTenants} activos · ${stats.inactiveTenants} inactivos`,
      icon: Building2,
      color: 'text-blue-400',
      bg: 'bg-blue-500/10 border-blue-500/20',
    },
    {
      label: 'Volumen vendido este mes',
      value: formatCurrency(stats.revenueThisMonth),
      sub: `Histórico: ${formatCurrency(stats.totalRevenue)}`,
      icon: TrendingUp,
      color: 'text-emerald-400',
      bg: 'bg-emerald-500/10 border-emerald-500/20',
    },
    {
      label: 'Pagos vencidos / pendientes',
      value: stats.pendingPayments,
      sub: stats.pendingPayments > 0 ? 'Requiere seguimiento' : 'Todo al día',
      icon: AlertTriangle,
      color: stats.pendingPayments > 0 ? 'text-red-400' : 'text-emerald-400',
      bg: stats.pendingPayments > 0 ? 'bg-red-500/10 border-red-500/25' : 'bg-emerald-500/10 border-emerald-500/20',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ivory">Dashboard de Plataforma</h1>
          <p className="text-sm text-ivory/50 mt-0.5">
            Métricas globales del SaaS, facturación de clientes y salud del servidor
          </p>
        </div>
        <button
          onClick={() => loadStats(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-navy-light border border-gold/15 text-sm text-ivory/80 hover:border-gold/35 hover:text-gold transition-all self-start sm:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Main KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div key={card.label} className={`${card.bg} border rounded-2xl p-4 flex items-start gap-3`}>
            <div className="p-2.5 rounded-xl bg-navy/60 border border-white/5">
              <card.icon className={`w-5 h-5 ${card.color}`} />
            </div>
            <div className="min-w-0">
              <p className={`text-2xl font-bold ${card.color} truncate`}>{card.value}</p>
              <p className="text-xs font-medium text-ivory/70 mt-0.5">{card.label}</p>
              <p className="text-[11px] text-ivory/40 mt-0.5">{card.sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Global Platform Activity + System Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Global entity counts */}
        <div className="lg:col-span-2 bg-navy-light border border-gold/10 rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-ivory/90 mb-4 flex items-center gap-2">
            <Activity className="w-4 h-4 text-gold" />
            Volumen Global del Sistema
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: 'Usuarios', value: stats.globalCounts.users, icon: Users, color: 'text-blue-400' },
              { label: 'Productos', value: stats.globalCounts.products, icon: Package, color: 'text-amber-400' },
              { label: 'Ventas POS', value: stats.globalCounts.sales, icon: ShoppingCart, color: 'text-emerald-400' },
              { label: 'Pedidos Carta', value: stats.globalCounts.menuOrders, icon: UtensilsCrossed, color: 'text-purple-400' },
              { label: 'Logs Audit', value: stats.globalCounts.auditLogs, icon: ScrollText, color: 'text-gold' },
            ].map((m) => (
              <div key={m.label} className="bg-navy/70 border border-gold/10 rounded-xl p-3">
                <m.icon className={`w-4 h-4 ${m.color} mb-2`} />
                <p className="text-xl font-bold text-ivory">{m.value.toLocaleString('es-AR')}</p>
                <p className="text-[11px] text-ivory/45">{m.label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* System Health */}
        <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ivory/90 mb-3 flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-400" />
              Salud del Servidor API
            </h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1.5 border-b border-gold/5">
                <span className="text-ivory/50">Estado</span>
                <span className="text-emerald-400 font-semibold">Operativo (OK)</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-gold/5">
                <span className="text-ivory/50">Uptime</span>
                <span className="text-ivory font-mono">{formatUptime(stats.systemHealth.uptimeSeconds)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-gold/5">
                <span className="text-ivory/50">Memoria RAM (RSS / Heap)</span>
                <span className="text-ivory font-mono">
                  {stats.systemHealth.memoryRssMb} MB / {stats.systemHealth.heapUsedMb} MB
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-ivory/50">Runtime</span>
                <span className="text-ivory font-mono">Node {stats.systemHealth.nodeVersion}</span>
              </div>
            </div>
          </div>
          <Link
            href="/platform/logs"
            className="mt-3 inline-flex items-center justify-center gap-1.5 w-full py-2 rounded-xl bg-gold/10 border border-gold/20 text-gold text-xs font-semibold hover:bg-gold/15 transition-colors"
          >
            Ver logs globales del sistema
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Top Tenants this month + Plan distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-navy-light border border-gold/10 rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-ivory/90 mb-3 flex items-center gap-2">
            <Crown className="w-4 h-4 text-gold" />
            Top Clientes por Ventas este Mes
          </h2>
          {stats.topTenants.length === 0 ? (
            <p className="text-xs text-ivory/40 py-6 text-center">Sin ventas registradas este mes</p>
          ) : (
            <div className="space-y-2.5">
              {stats.topTenants.map((t, idx) => (
                <Link
                  key={t.tenantId}
                  href={`/platform/tenants/${t.tenantId}`}
                  className="flex items-center justify-between p-3 rounded-xl bg-navy/60 border border-gold/10 hover:border-gold/30 transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-gold/15 text-gold text-xs font-bold flex items-center justify-center flex-shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ivory truncate">{t.name}</p>
                      <p className="text-[11px] text-ivory/40">{t.salesCount} ventas</p>
                    </div>
                  </div>
                  <span className="text-sm font-bold text-emerald-400 tabular-nums">
                    {formatCurrency(t.monthRevenue)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="bg-navy-light border border-gold/10 rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-ivory/90 mb-3">Distribución por Plan</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(['BASIC', 'PLUS', 'PRO', 'CUSTOM'] as PlanTierKey[]).map((tierKey) => {
              const meta = getPlanTierMeta(tierKey);
              const count = stats.tenantCountByPlan
                .filter((g) => normalizePlanKey(g.plan) === tierKey)
                .reduce((acc, g) => acc + g.count, 0);
              return (
                <div
                  key={tierKey}
                  className="p-3.5 rounded-xl bg-navy/60 border border-gold/10 flex items-center justify-between gap-2"
                >
                  <span className="text-sm font-semibold text-ivory truncate">Plan {meta.shortName || meta.name}</span>
                  <span className={`px-2.5 py-0.5 rounded-lg border text-sm font-bold shrink-0 ${meta.badgeClass}`}>
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent tenants table */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gold/10 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ivory/90 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-gold" />
            Últimos clientes registrados
          </h2>
          <Link href="/platform/tenants" className="text-xs text-gold hover:underline">
            Ver todos →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10 text-xs text-ivory/45">
                <th className="text-left px-5 py-3 font-medium">Cliente</th>
                <th className="text-left px-5 py-3 font-medium">Plan</th>
                <th className="text-right px-5 py-3 font-medium">Cuota</th>
                <th className="text-left px-5 py-3 font-medium">Pago</th>
                <th className="text-center px-5 py-3 font-medium">Usuarios / Ventas</th>
                <th className="text-left px-5 py-3 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {stats.recentTenants.map((t) => {
                const paymentInfo = PAYMENT_STATUS[t.paymentStatus] ?? PAYMENT_STATUS.pending;
                return (
                  <tr key={t.id} className="border-b border-gold/5 hover:bg-white/[3%] transition-colors">
                    <td className="px-5 py-3">
                      <Link href={`/platform/tenants/${t.id}`} className="hover:text-gold transition-colors">
                        <p className="font-medium text-ivory">{t.name}</p>
                        <p className="text-ivory/40 text-xs">{t.slug} · {t.email}</p>
                      </Link>
                    </td>
                    <td className="px-5 py-3">
                      {(() => {
                        const meta = getPlanTierMeta(t.plan);
                        return (
                          <span className={`px-2 py-0.5 text-xs rounded-lg border font-medium ${meta.badgeClass}`}>
                            Plan {meta.shortName || meta.name}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-5 py-3 text-right text-ivory/80 font-medium tabular-nums">
                      {t.price > 0 ? formatCurrency(t.price) : '—'}
                    </td>
                    <td className="px-5 py-3">
                      <span className={`px-2 py-0.5 text-xs rounded-lg border ${paymentInfo.className}`}>
                        {paymentInfo.label}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-center text-ivory/60 text-xs">
                      {t.userCount} usr · {t.saleCount} vtas
                    </td>
                    <td className="px-5 py-3">
                      <span className={t.isActive ? 'text-emerald-400 text-xs font-medium' : 'text-red-400 text-xs font-medium'}>
                        {t.isActive ? 'Activo' : 'Bloqueado'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {stats.recentTenants.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-ivory/40 text-sm">
                    No hay clientes registrados aún
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}
