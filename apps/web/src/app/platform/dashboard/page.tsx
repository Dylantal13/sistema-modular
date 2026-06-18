'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Building2,
  Users,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  Activity,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';

interface PlatformStats {
  totalTenants: number;
  activeTenants: number;
  inactiveTenants: number;
  tenantCountByPlan: { plan: string; count: number }[];
  totalRevenue: number;
  revenueThisMonth: number;
  pendingPayments: number;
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

const PLAN_COLORS: Record<string, string> = {
  FREE: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  BASIC: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  PRO: 'bg-gold/20 text-gold border-gold/30',
  ENTERPRISE: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
};

const PAYMENT_STATUS: Record<string, { label: string; className: string }> = {
  paid: { label: 'Al día', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  pending: { label: 'Pendiente', className: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  overdue: { label: 'Vencido', className: 'bg-red-500/20 text-red-300 border-red-500/30' },
  cancelled: { label: 'Cancelado', className: 'bg-slate-500/20 text-slate-400 border-slate-500/30' },
};

const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.06 },
  },
} as const;

const item = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' as const } },
} as const;

export default function PlatformDashboardPage() {
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    platformApi.get<PlatformStats>('/platform/stats')
      .then(({ data }) => setStats(data))
      .catch((err) => setError(err?.response?.data?.error ?? 'Error al cargar estadísticas'))
      .finally(() => setLoading(false));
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

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(val);

  const kpiCards = [
    {
      label: 'Total de clientes',
      value: stats.totalTenants,
      icon: Building2,
      color: 'text-blue-400',
      bg: 'bg-blue-500/10 border-blue-500/20',
    },
    {
      label: 'Clientes activos',
      value: stats.activeTenants,
      icon: Activity,
      color: 'text-emerald-400',
      bg: 'bg-emerald-500/10 border-emerald-500/20',
    },
    {
      label: 'Ingresos totales (plataforma)',
      value: formatCurrency(stats.totalRevenue),
      icon: DollarSign,
      color: 'text-gold',
      bg: 'bg-gold/10 border-gold/20',
    },
    {
      label: 'Ingresos este mes',
      value: formatCurrency(stats.revenueThisMonth),
      icon: TrendingUp,
      color: 'text-purple-400',
      bg: 'bg-purple-500/10 border-purple-500/20',
    },
    {
      label: 'Pagos pendientes',
      value: stats.pendingPayments,
      icon: AlertTriangle,
      color: 'text-red-400',
      bg: 'bg-red-500/10 border-red-500/20',
    },
    {
      label: 'Clientes inactivos',
      value: stats.inactiveTenants,
      icon: ArrowDownRight,
      color: 'text-slate-400',
      bg: 'bg-slate-500/10 border-slate-500/20',
    },
  ];

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      {/* Header */}
      <motion.div variants={item}>
        <h1 className="text-xl font-bold text-ivory">Dashboard de Plataforma</h1>
        <p className="text-sm text-ivory/40 mt-1">Resumen global de tu negocio SaaS</p>
      </motion.div>

      {/* KPI Cards */}
      <motion.div variants={item} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className={`${card.bg} border rounded-xl p-4 flex items-start gap-3`}
          >
            <div className={`p-2 rounded-lg ${card.bg.replace('/10', '/20')}`}>
              <card.icon className={`w-5 h-5 ${card.color}`} />
            </div>
            <div>
              <p className={`text-2xl font-bold ${card.color}`}>{card.value}</p>
              <p className="text-xs text-ivory/40 mt-0.5">{card.label}</p>
            </div>
          </div>
        ))}
      </motion.div>

      {/* Plans breakdown */}
      {stats.tenantCountByPlan.length > 0 && (
        <motion.div variants={item} className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-ivory/80 mb-3">Distribución por Plan</h2>
          <div className="flex flex-wrap gap-3">
            {stats.tenantCountByPlan.map((g) => (
              <div
                key={g.plan}
                className={`px-3 py-2 rounded-lg border text-sm ${PLAN_COLORS[g.plan] ?? 'bg-slate-500/20 text-slate-300 border-slate-500/30'}`}
              >
                <span className="font-semibold">{g.plan}</span>
                <span className="ml-2 opacity-70">{g.count}</span>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {/* Recent tenants table */}
      <motion.div variants={item} className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gold/10">
          <h2 className="text-sm font-semibold text-ivory/80 flex items-center gap-2">
            <Users className="w-4 h-4 text-ivory/40" />
            Últimos clientes registrados
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/5">
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Cliente</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Plan</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Pago</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Usuarios</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Productos</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Estado</th>
              </tr>
            </thead>
            <tbody>
              {stats.recentTenants.map((t) => {
                const paymentInfo = PAYMENT_STATUS[t.paymentStatus] ?? PAYMENT_STATUS.pending;
                return (
                  <tr key={t.id} className="border-b border-gold/5 hover:bg-white/[2%] transition-colors">
                    <td className="px-5 py-3">
                      <a href={`/platform/tenants/${t.id}`} className="hover:text-gold transition-colors">
                        <p className="font-medium text-ivory/80">{t.name}</p>
                        <p className="text-ivory/30 text-xs">{t.slug}</p>
                      </a>
                    </td>
                    <td className="px-5 py-3">
                      <span className={`px-2 py-0.5 text-xs rounded border ${PLAN_COLORS[t.plan] ?? ''}`}>
                        {t.plan}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <span className={`px-2 py-0.5 text-xs rounded border ${paymentInfo.className}`}>
                        {paymentInfo.label}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-ivory/40">{t.userCount}</td>
                    <td className="px-5 py-3 text-ivory/40">{t.productCount}</td>
                    <td className="px-5 py-3">
                      <span className={t.isActive ? 'text-emerald-400 text-xs' : 'text-red-400 text-xs'}>
                        {t.isActive ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {stats.recentTenants.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-ivory/30 text-sm">
                    No hay clientes registrados aún
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </motion.div>
    </motion.div>
  );
}
