'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  Building2,
  Filter,
  X,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';

interface Tenant {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  subscription: {
    plan: string;
    isActive: boolean;
    price: number;
    paymentStatus: string;
    paymentDueDate: string | null;
    lastPaymentDate: string | null;
  } | null;
  stats: {
    users: number;
    products: number;
    sales: number;
  };
}

interface TenantListResponse {
  tenants: Tenant[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const PLAN_COLORS: Record<string, string> = {
  FREE: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  BASIC: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  PRO: 'bg-gold/20 text-gold border-gold/30',
  ENTERPRISE: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
};

const PAYMENT_LABELS: Record<string, string> = {
  paid: 'Al día',
  pending: 'Pendiente',
  overdue: 'Vencido',
  cancelled: 'Cancelado',
};

const PAYMENT_STYLES: Record<string, string> = {
  paid: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  pending: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  overdue: 'bg-red-500/20 text-red-300 border-red-500/30',
  cancelled: 'bg-slate-500/20 text-slate-400 border-slate-500/30',
};

export default function PlatformTenantsPage() {
  const router = useRouter();
  const [data, setData] = useState<TenantListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);

  const fetchTenants = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '10');
      if (search) params.set('search', search);
      if (statusFilter) params.set('status', statusFilter);
      if (planFilter) params.set('plan', planFilter);
      if (paymentFilter) params.set('paymentStatus', paymentFilter);

      const { data } = await platformApi.get<TenantListResponse>(`/platform/tenants?${params.toString()}`);
      setData(data);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Error al cargar clientes');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, planFilter, paymentFilter]);

  useEffect(() => {
    fetchTenants();
  }, [fetchTenants]);

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('');
    setPlanFilter('');
    setPaymentFilter('');
    setPage(1);
  };

  const hasFilters = search || statusFilter || planFilter || paymentFilter;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-4"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-ivory">Clientes</h1>
          <p className="text-sm text-ivory/40 mt-1">
            {data ? `${data.total} clientes registrados` : 'Cargando...'}
          </p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/30" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Buscar por nombre, slug o email..."
            className="w-full pl-10 pr-4 py-2.5 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory placeholder:text-ivory/25 focus:outline-none focus:border-gold/50 transition-all"
          />
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm border transition-all ${
            hasFilters
              ? 'bg-gold/10 text-gold border-gold/30'
              : 'bg-navy-light text-ivory/50 border-gold/15 hover:text-ivory hover:border-gold/25'
          }`}
        >
          <Filter className="w-4 h-4" />
          Filtros
          {hasFilters && (
            <span className="w-2 h-2 rounded-full bg-gold" />
          )}
        </button>
        {hasFilters && (
          <button
            onClick={clearFilters}
            className="flex items-center gap-1 px-3 py-2.5 text-xs text-ivory/40 hover:text-ivory/70 transition-colors"
          >
            <X className="w-3 h-3" />
            Limpiar
          </button>
        )}
      </div>

      {/* Filter panel */}
      {showFilters && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="bg-navy-light border border-gold/10 rounded-xl p-4 flex flex-wrap gap-4"
        >
          <div>
            <label className="block text-xs text-ivory/40 mb-1.5">Estado</label>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
            >
              <option value="">Todos</option>
              <option value="active">Activos</option>
              <option value="inactive">Inactivos</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-ivory/40 mb-1.5">Plan</label>
            <select
              value={planFilter}
              onChange={(e) => { setPlanFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
            >
              <option value="">Todos</option>
              <option value="FREE">Free</option>
              <option value="BASIC">Basic</option>
              <option value="PRO">Pro</option>
              <option value="ENTERPRISE">Enterprise</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-ivory/40 mb-1.5">Estado de pago</label>
            <select
              value={paymentFilter}
              onChange={(e) => { setPaymentFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
            >
              <option value="">Todos</option>
              <option value="paid">Al día</option>
              <option value="pending">Pendiente</option>
              <option value="overdue">Vencido</option>
              <option value="cancelled">Cancelado</option>
            </select>
          </div>
        </motion.div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-red-500/10 border border-red-500/25 rounded-xl p-4 text-red-300 text-sm">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/5">
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Cliente</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Plan</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Precio</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Pago</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Usuarios</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Ventas</th>
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Estado</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center">
                    <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" />
                  </td>
                </tr>
              ) : data && data.tenants.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-ivory/30 text-sm">
                    No se encontraron clientes
                  </td>
                </tr>
              ) : (
                data?.tenants.map((t) => {
                  const sub = t.subscription;
                  const planStyle = PLAN_COLORS[sub?.plan ?? 'FREE'] ?? PLAN_COLORS.FREE;
                  const pStatus = sub?.paymentStatus ?? 'pending';
                  const pStyle = PAYMENT_STYLES[pStatus] ?? PAYMENT_STYLES.pending;
                  const pLabel = PAYMENT_LABELS[pStatus] ?? 'Pendiente';

                  return (
                    <tr
                      key={t.id}
                      className="border-b border-gold/5 hover:bg-white/[2%] transition-colors cursor-pointer"
                      onClick={() => router.push(`/platform/tenants/${t.id}`)}
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 bg-gold/10 border border-gold/15 rounded-lg flex items-center justify-center flex-shrink-0">
                            <Building2 className="w-3.5 h-3.5 text-gold/70" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-ivory/80 truncate">{t.name}</p>
                            <p className="text-ivory/30 text-xs truncate">{t.slug} · {t.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <span className={`px-2 py-0.5 text-xs rounded border ${planStyle}`}>
                          {sub?.plan ?? 'FREE'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-ivory/60 text-xs">
                        {sub?.price != null
                          ? new Intl.NumberFormat('es-AR', {
                              style: 'currency',
                              currency: 'ARS',
                              minimumFractionDigits: 0,
                            }).format(sub.price)
                          : '—'}
                      </td>
                      <td className="px-5 py-3">
                        <span className={`px-2 py-0.5 text-xs rounded border ${pStyle}`}>
                          {pLabel}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-ivory/40 text-xs">{t.stats.users}</td>
                      <td className="px-5 py-3 text-ivory/40 text-xs">{t.stats.sales}</td>
                      <td className="px-5 py-3">
                        <span className={t.isActive ? 'text-emerald-400 text-xs' : 'text-red-400 text-xs'}>
                          {t.isActive ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && data.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-gold/5 flex items-center justify-between">
            <span className="text-xs text-ivory/30">
              Página {data.page} de {data.totalPages}
            </span>
            <div className="flex gap-1">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={data.page <= 1}
                className="p-2 rounded-lg border border-gold/15 text-ivory/50 hover:text-ivory hover:border-gold/30 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                disabled={data.page >= data.totalPages}
                className="p-2 rounded-lg border border-gold/15 text-ivory/50 hover:text-ivory hover:border-gold/30 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}
