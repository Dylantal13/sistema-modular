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
  Plus,
  Loader2,
  Save,
  Sparkles,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';
import { getPlanTierMeta } from '@/lib/plan-catalog';
import { toast } from 'sonner';

interface Tenant {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  planId: string | null;
  planName: string | null;
  createdAt: string;
  subscription: {
    plan: string;
    isActive: boolean;
    price: number | null;
    paymentStatus: string;
    paymentDueDate: string | null;
    lastPaymentDate: string | null;
    hasMenu?: boolean;
  } | null;
  stats: {
    users: number;
    products: number;
    sales: number;
  };
}

interface PlanOption {
  id: string;
  name: string;
  monthlyPrice: number;
}

interface TenantListResponse {
  tenants: Tenant[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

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

function slugify(input: string) {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export default function PlatformTenantsPage() {
  const router = useRouter();
  const [data, setData] = useState<TenantListResponse | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [seedingDemos, setSeedingDemos] = useState(false);

  const handleSeedDemos = async () => {
    if (!confirm('¿Generar o re-sincronizar las 12 cuentas DEMO por rubro (Panadería, Ferretería, Almacén, Supermercado, Cotillón, Corralón, Resto-Bar, Gimnasio, Barbería, Kiosco, Pet Shop e Indumentaria)? Se actualizan sus planes y módulos recomendados.')) return;
    setSeedingDemos(true);
    try {
      const { data } = await platformApi.post('/platform/seed-demos');
      toast.success(`Demos listas: ${data.createdCount} creadas y ${data.total - data.createdCount} sincronizadas (${data.total} rubros)`);
      fetchTenants();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al generar demos');
    } finally {
      setSeedingDemos(false);
    }
  };
  const [newForm, setNewForm] = useState({
    name: '',
    slug: '',
    email: '',
    phone: '',
    address: '',
    adminName: '',
    adminEmail: '',
    adminPassword: '',
    planId: '',
    preset: 'BASIC_POS' as 'BASIC_POS' | 'MENU_ONLY' | 'FULL',
    price: '',
  });

  const fetchTenants = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '15');
      if (search) params.set('search', search);
      if (statusFilter) params.set('status', statusFilter);
      if (planFilter) params.set('plan', planFilter);
      if (paymentFilter) params.set('paymentStatus', paymentFilter);

      const { data } = await platformApi.get<TenantListResponse>(`/platform/tenants?${params.toString()}`);
      setData(data);
      setError('');
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Error al cargar clientes');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, planFilter, paymentFilter]);

  useEffect(() => {
    fetchTenants();
  }, [fetchTenants]);

  useEffect(() => {
    platformApi.get<PlanOption[]>('/platform/plans')
      .then(({ data }) => setPlans(data || []))
      .catch(() => {});
  }, []);

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('');
    setPlanFilter('');
    setPaymentFilter('');
    setPage(1);
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const payload: any = {
        name: newForm.name.trim(),
        slug: (newForm.slug || slugify(newForm.name)).trim(),
        email: newForm.email.trim(),
        phone: newForm.phone.trim() || null,
        address: newForm.address.trim() || null,
        adminName: newForm.adminName.trim(),
        adminEmail: newForm.adminEmail.trim(),
        adminPassword: newForm.adminPassword,
        planId: newForm.planId || null,
        preset: newForm.planId ? undefined : newForm.preset,
        price: newForm.price ? Number(newForm.price) : null,
      };
      const { data: created } = await platformApi.post('/platform/tenants', payload);
      toast.success(`Cliente "${created.name}" creado correctamente`);
      setCreateOpen(false);
      setNewForm({
        name: '', slug: '', email: '', phone: '', address: '',
        adminName: '', adminEmail: '', adminPassword: '',
        planId: '', preset: 'BASIC_POS', price: '',
      });
      fetchTenants();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al crear el cliente');
    } finally {
      setCreating(false);
    }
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
          <h1 className="text-2xl font-bold text-ivory">Clientes</h1>
          <p className="text-sm text-ivory/50 mt-0.5">
            {data ? `${data.total} negocios registrados en la plataforma` : 'Cargando...'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleSeedDemos}
            disabled={seedingDemos}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-navy-light hover:bg-white/5 border border-gold/30 text-gold text-sm font-semibold rounded-xl transition-colors disabled:opacity-40"
          >
            {seedingDemos ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {seedingDemos ? 'Generando demos…' : 'Cargar 12 Demos por Rubro'}
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gold hover:bg-gold-light text-navy text-sm font-bold rounded-xl transition-colors shadow-lg shadow-gold/15"
          >
            <Plus className="w-4 h-4" />
            Nuevo Cliente
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/35" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Buscar por nombre, slug o email..."
            className="w-full pl-10 pr-4 py-2.5 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory placeholder:text-ivory/30 focus:outline-none focus:border-gold/50 transition-all"
          />
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm border transition-all ${
            hasFilters
              ? 'bg-gold/10 text-gold border-gold/30'
              : 'bg-navy-light text-ivory/60 border-gold/15 hover:text-ivory hover:border-gold/25'
          }`}
        >
          <Filter className="w-4 h-4" />
          Filtros
          {hasFilters && <span className="w-2 h-2 rounded-full bg-gold" />}
        </button>
        {hasFilters && (
          <button
            onClick={clearFilters}
            className="flex items-center justify-center gap-1 px-3 py-2.5 text-xs text-ivory/50 hover:text-ivory transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            Limpiar
          </button>
        )}
      </div>

      {/* Filter panel */}
      {showFilters && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="bg-navy-light border border-gold/15 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-4"
        >
          <div>
            <label className="block text-xs text-ivory/50 mb-1.5">Estado</label>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
            >
              <option value="">Todos</option>
              <option value="active">Activos</option>
              <option value="inactive">Bloqueados / Inactivos</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-ivory/50 mb-1.5">Nivel de Plan</label>
            <select
              value={planFilter}
              onChange={(e) => { setPlanFilter(e.target.value); setPage(1); }}
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
            >
              <option value="">Todos</option>
              <option value="BASIC">Plan Básico</option>
              <option value="PLUS">Plan Plus</option>
              <option value="PRO">Plan Pro</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-ivory/50 mb-1.5">Estado de pago</label>
            <select
              value={paymentFilter}
              onChange={(e) => { setPaymentFilter(e.target.value); setPage(1); }}
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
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
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10 text-xs text-ivory/45">
                <th className="text-left px-5 py-3 font-medium">Cliente</th>
                <th className="text-left px-5 py-3 font-medium">Plan</th>
                <th className="text-right px-5 py-3 font-medium">Cuota</th>
                <th className="text-left px-5 py-3 font-medium">Pago</th>
                <th className="text-center px-5 py-3 font-medium">Usuarios</th>
                <th className="text-center px-5 py-3 font-medium">Ventas</th>
                <th className="text-left px-5 py-3 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center">
                    <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" />
                  </td>
                </tr>
              ) : data && data.tenants.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-ivory/40 text-sm">
                    No se encontraron clientes con esos filtros
                  </td>
                </tr>
              ) : (
                data?.tenants.map((t) => {
                  const sub = t.subscription;
                  const pStatus = sub?.paymentStatus ?? 'pending';
                  const pStyle = PAYMENT_STYLES[pStatus] ?? PAYMENT_STYLES.pending;
                  const pLabel = PAYMENT_LABELS[pStatus] ?? 'Pendiente';

                  return (
                    <tr
                      key={t.id}
                      className="border-b border-gold/5 hover:bg-white/[3%] transition-colors cursor-pointer"
                      onClick={() => router.push(`/platform/tenants/${t.id}`)}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 bg-gold/10 border border-gold/20 rounded-xl flex items-center justify-center flex-shrink-0">
                            <Building2 className="w-4 h-4 text-gold" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-ivory truncate">{t.name}</p>
                            <p className="text-ivory/40 text-xs truncate">{t.slug} · {t.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        {(() => {
                          const meta = getPlanTierMeta(sub?.plan ?? t.planName);
                          return (
                            <span className={`px-2 py-0.5 text-xs rounded-lg border font-medium ${meta.badgeClass}`}>
                              Plan {meta.name}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-5 py-3.5 text-right text-ivory/80 text-xs font-medium tabular-nums">
                        {sub?.price != null
                          ? new Intl.NumberFormat('es-AR', {
                              style: 'currency',
                              currency: 'ARS',
                              minimumFractionDigits: 0,
                            }).format(sub.price)
                          : '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={`px-2 py-0.5 text-xs rounded-lg border ${pStyle}`}>
                          {pLabel}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-center text-ivory/60 text-xs">{t.stats.users}</td>
                      <td className="px-5 py-3.5 text-center text-ivory/60 text-xs">{t.stats.sales}</td>
                      <td className="px-5 py-3.5">
                        <span className={t.isActive ? 'text-emerald-400 text-xs font-medium' : 'text-red-400 text-xs font-medium'}>
                          {t.isActive ? 'Activo' : 'Bloqueado'}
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
          <div className="px-5 py-3 border-t border-gold/10 flex items-center justify-between">
            <span className="text-xs text-ivory/45">
              Página {data.page} de {data.totalPages} ({data.total} clientes)
            </span>
            <div className="flex gap-1.5">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={data.page <= 1}
                className="p-2 rounded-lg border border-gold/15 text-ivory/60 hover:text-ivory hover:border-gold/30 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                disabled={data.page >= data.totalPages}
                className="p-2 rounded-lg border border-gold/15 text-ivory/60 hover:text-ivory hover:border-gold/30 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal Nuevo Cliente */}
      {createOpen && (
        <>
          <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm" onClick={() => setCreateOpen(false)} />
          <div className="fixed inset-0 z-[101] flex items-center justify-center p-4">
            <form
              onSubmit={handleCreateTenant}
              className="bg-navy border border-gold/20 rounded-3xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-5"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-ivory">Dar de alta Nuevo Cliente</h3>
                  <p className="text-xs text-ivory/45 mt-0.5">Se creará el comercio, su usuario administrador y su suscripción</p>
                </div>
                <button type="button" onClick={() => setCreateOpen(false)} className="p-1.5 text-ivory/40 hover:text-ivory">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-gold">1. Datos del Comercio</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Nombre del negocio *</label>
                    <input
                      required
                      value={newForm.name}
                      onChange={(e) => setNewForm({ ...newForm, name: e.target.value, slug: slugify(e.target.value) })}
                      placeholder="Ej: Parrilla Don Julio"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Slug (URL única) *</label>
                    <input
                      required
                      value={newForm.slug}
                      onChange={(e) => setNewForm({ ...newForm, slug: slugify(e.target.value) })}
                      placeholder="parrilla-don-julio"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory font-mono focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Email del negocio *</label>
                    <input
                      required
                      type="email"
                      value={newForm.email}
                      onChange={(e) => setNewForm({ ...newForm, email: e.target.value })}
                      placeholder="contacto@negocio.com"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Teléfono</label>
                    <input
                      value={newForm.phone}
                      onChange={(e) => setNewForm({ ...newForm, phone: e.target.value })}
                      placeholder="+54 9 11 ..."
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                </div>

                <p className="text-xs font-semibold uppercase tracking-wider text-gold pt-2">2. Usuario Administrador Inicial</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Nombre *</label>
                    <input
                      required
                      value={newForm.adminName}
                      onChange={(e) => setNewForm({ ...newForm, adminName: e.target.value })}
                      placeholder="Juan Pérez"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Email de acceso *</label>
                    <input
                      required
                      type="email"
                      value={newForm.adminEmail}
                      onChange={(e) => setNewForm({ ...newForm, adminEmail: e.target.value })}
                      placeholder="admin@negocio.com"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Contraseña *</label>
                    <input
                      required
                      type="password"
                      minLength={6}
                      value={newForm.adminPassword}
                      onChange={(e) => setNewForm({ ...newForm, adminPassword: e.target.value })}
                      placeholder="Mín. 6 caracteres"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                </div>

                <p className="text-xs font-semibold uppercase tracking-wider text-gold pt-2">3. Plan y Módulos Iniciales</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Plan del catálogo</label>
                    <select
                      value={newForm.planId}
                      onChange={(e) => {
                        const selected = plans.find((p) => p.id === e.target.value);
                        setNewForm({
                          ...newForm,
                          planId: e.target.value,
                          price: selected ? String(selected.monthlyPrice) : newForm.price,
                        });
                      }}
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    >
                      <option value="">Usar preset rápido...</option>
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} (${p.monthlyPrice})</option>
                      ))}
                    </select>
                  </div>
                  {!newForm.planId && (
                    <div>
                      <label className="block text-xs text-ivory/50 mb-1">Preset de módulos</label>
                      <select
                        value={newForm.preset}
                        onChange={(e) => setNewForm({ ...newForm, preset: e.target.value as any })}
                        className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                      >
                        <option value="BASIC_POS">POS + Caja + Stats</option>
                        <option value="MENU_ONLY">Solo Carta Digital QR</option>
                        <option value="FULL">Todos los módulos (Full)</option>
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Cuota mensual (ARS)</label>
                    <input
                      type="number"
                      min={0}
                      value={newForm.price}
                      onChange={(e) => setNewForm({ ...newForm, price: e.target.value })}
                      placeholder="0"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-gold/10">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  disabled={creating}
                  className="px-4 py-2 bg-white/5 border border-gold/10 text-ivory/60 text-sm rounded-xl hover:bg-white/10"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="flex items-center gap-2 px-5 py-2 bg-gold hover:bg-gold-light text-navy text-sm font-bold rounded-xl disabled:opacity-40"
                >
                  {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Crear Cliente
                </button>
              </div>
            </form>
          </div>
        </>
      )}
    </motion.div>
  );
}
