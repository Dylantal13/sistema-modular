'use client';

import { confirmDialog } from '@/components/ui/ConfirmDialog';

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
  Layers,
  Trash2,
  CalendarClock,
  AlertTriangle,
  Unlock,
  CheckCircle2,
  Ban,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';
import { computeCustomMonthlyPrice, DEFAULT_PRICING, getPlanTierMeta } from '@/lib/plan-catalog';
import { toast } from 'sonner';
import { CustomSelect } from '@/components/ui/CustomSelect';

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
    accountStatus?: string;
    isBlocked?: boolean;
    billingStatus?: {
      accountStatus: 'ACTIVE' | 'GRACE' | 'BLOCKED';
      isBlocked: boolean;
      paymentDueDate: string | null;
      graceEndsAt: string | null;
      graceRemainingMs: number | null;
      overdueDays: number;
    };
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

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<Tenant | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Billing / Due date modal state
  const [billingTarget, setBillingTarget] = useState<Tenant | null>(null);
  const [dueDateInput, setDueDateInput] = useState('');
  const [savingBilling, setSavingBilling] = useState(false);

  const toDatetimeLocal = (iso: string | null | undefined) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const openBillingModal = (t: Tenant) => {
    setBillingTarget(t);
    setDueDateInput(toDatetimeLocal(t.subscription?.paymentDueDate));
  };

  const applyBillingPatch = async (payload: {
    paymentDueDate?: string | null;
    action?: 'SET_DUE_DATE' | 'UNLOCK' | 'REGISTER_PAYMENT' | 'BLOCK';
    extendDays?: number;
  }) => {
    if (!billingTarget) return;
    setSavingBilling(true);
    try {
      const { data: res } = await platformApi.patch(`/platform/tenants/${billingTarget.id}/billing`, payload);
      toast.success(
        payload.action === 'REGISTER_PAYMENT'
          ? 'Pago registrado y vencimiento extendido (+30 días)'
          : payload.action === 'UNLOCK'
            ? 'Cuenta desbloqueada correctamente'
            : payload.action === 'BLOCK'
              ? 'Cuenta bloqueada por falta de pago'
              : 'Fecha de vencimiento actualizada',
      );
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tenants: prev.tenants.map((item) =>
            item.id === billingTarget.id
              ? {
                  ...item,
                  isActive: payload.action === 'REGISTER_PAYMENT' || payload.action === 'UNLOCK' ? true : item.isActive,
                  subscription: item.subscription
                    ? {
                        ...item.subscription,
                        paymentDueDate: res.subscription.paymentDueDate,
                        paymentStatus: res.subscription.paymentStatus,
                        accountStatus: res.subscription.accountStatus,
                        isBlocked: res.subscription.isBlocked,
                        billingStatus: res.subscription.billingStatus,
                      }
                    : item.subscription,
                }
              : item,
          ),
        };
      });
      setBillingTarget(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar vencimiento');
    } finally {
      setSavingBilling(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await platformApi.delete(`/platform/tenants/${deleteTarget.id}`);
      toast.success(`Cliente "${deleteTarget.name}" eliminado permanentemente`);
      setData((prev) =>
        prev
          ? {
              ...prev,
              total: Math.max(0, prev.total - 1),
              tenants: prev.tenants.filter((t) => t.id !== deleteTarget.id),
            }
          : prev,
      );
      setDeleteTarget(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al eliminar el cliente');
    } finally {
      setDeleting(false);
    }
  };

  const handleSeedDemos = async () => {
    if (!(await confirmDialog({
      title: 'Sincronizar cuentas DEMO',
      message: '¿Generar o re-sincronizar las 12 cuentas DEMO por rubro (Panadería, Ferretería, Almacén, Supermercado, Cotillón, Corralón, Resto-Bar, Gimnasio, Barbería, Kiosco, Pet Shop e Indumentaria)? Se actualizan sus planes y módulos recomendados.',
      confirmLabel: 'Sincronizar',
      variant: 'default',
    }))) return;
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
  const DYNAMIC_MODULE_FLAGS: Array<{ key: string; label: string }> = [
    { key: 'hasPOS', label: 'Punto de Venta (POS)' },
    { key: 'hasCashRegister', label: 'Caja y Turnos' },
    { key: 'hasBilling', label: 'Facturación ARCA' },
    { key: 'hasFinancialReports', label: 'Estadísticas y Finanzas' },
    { key: 'hasCRM', label: 'Clientes (CRM)' },
    { key: 'hasCreditAccount', label: 'Cuenta Corriente' },
    { key: 'hasRoutes', label: 'Rutas y Reparto' },
    { key: 'hasEcommerce', label: 'Tienda Online' },
    { key: 'hasOnlineOrders', label: 'Pedidos Online' },
    { key: 'hasMenu', label: 'Carta Digital QR' },
    { key: 'hasTables', label: 'Mesas / Salón' },
    { key: 'hasAppointments', label: 'Turnos y Agenda' },
    { key: 'hasHR', label: 'Personal y RRHH' },
    { key: 'hasWhatsapp', label: 'WhatsApp Bot' },
    { key: 'hasFranchise', label: 'Franquicias' },
    { key: 'hasSuppliers', label: 'Proveedores y Compras' },
    { key: 'hasExpenses', label: 'Gastos' },
    { key: 'hasExpiry', label: 'Vencimientos y Lotes' },
    { key: 'hasReturns', label: 'Devoluciones' },
  ];

  const computeFlagsPrice = (flags: Record<string, boolean>) => {
    const activeKeys = Object.entries(flags)
      .filter(([, enabled]) => Boolean(enabled))
      .map(([k]) => k);
    return computeCustomMonthlyPrice(activeKeys, DEFAULT_PRICING);
  };

  const INITIAL_CUSTOM_FLAGS: Record<string, boolean> = {
    hasPOS: true,
    hasCashRegister: true,
    hasStats: true,
    hasFinancialReports: true,
    hasCRM: true,
    hasSuppliers: true,
  };

  const [newForm, setNewForm] = useState({
    name: '',
    slug: '',
    email: '',
    phone: '',
    address: '',
    businessProfile: 'RETAIL' as 'RETAIL' | 'GASTRONOMY' | 'SERVICES' | 'HYBRID',
    adminName: '',
    adminEmail: '',
    adminPassword: '',
    planId: '',
    preset: 'BASIC_POS' as 'BASIC_POS' | 'MENU_ONLY' | 'FULL',
    price: String(computeFlagsPrice(INITIAL_CUSTOM_FLAGS)),
  });
  const [newFeatureFlags, setNewFeatureFlags] = useState<Record<string, boolean>>(INITIAL_CUSTOM_FLAGS);

  const updateCustomFlags = (nextFlags: Record<string, boolean>) => {
    const synced: Record<string, boolean> = {
      ...nextFlags,
      hasStats: Boolean(nextFlags.hasFinancialReports || nextFlags.hasPOS),
    };
    setNewFeatureFlags(synced);
    if (!newForm.planId) {
      setNewForm((prev) => ({
        ...prev,
        price: String(computeFlagsPrice(synced)),
      }));
    }
  };

  const applyPlanFlagsToForm = (planId: string) => {
    const selected = plans.find((p) => p.id === planId) as (PlanOption & Record<string, unknown>) | undefined;
    if (selected) {
      const next: Record<string, boolean> = {};
      for (const m of DYNAMIC_MODULE_FLAGS) {
        next[m.key] = selected[m.key] === true;
      }
      next.hasStats = Boolean(next.hasFinancialReports || next.hasPOS || selected.hasStats === true);
      setNewFeatureFlags(next);
      setNewForm((prev) => ({
        ...prev,
        planId,
        price: String(selected.monthlyPrice),
      }));
    } else {
      setNewForm((prev) => ({
        ...prev,
        planId: '',
        price: String(computeFlagsPrice(newFeatureFlags)),
      }));
    }
  };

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
        businessProfile: newForm.businessProfile,
        adminName: newForm.adminName.trim(),
        adminEmail: newForm.adminEmail.trim(),
        adminPassword: newForm.adminPassword,
        planId: newForm.planId || null,
        preset: newForm.planId ? undefined : newForm.preset,
        featureFlags: newFeatureFlags,
        price: newForm.price ? Number(newForm.price) : null,
      };
      const { data: created } = await platformApi.post('/platform/tenants', payload);
      toast.success(`Cliente "${created.name}" creado correctamente`);
      setCreateOpen(false);
      setNewForm({
        name: '', slug: '', email: '', phone: '', address: '',
        businessProfile: 'RETAIL',
        adminName: '', adminEmail: '', adminPassword: '',
        planId: '', preset: 'BASIC_POS', price: '',
      });
      setNewFeatureFlags({ hasPOS: true, hasCashRegister: true, hasStats: true, hasCRM: true, hasSuppliers: true });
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
            {seedingDemos ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}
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
            <CustomSelect
              value={statusFilter}
              onChange={(val) => { setStatusFilter(val); setPage(1); }}
              options={[
                { value: '', label: 'Todos' },
                { value: 'active', label: 'Activos' },
                { value: 'inactive', label: 'Bloqueados / Inactivos' },
              ]}
              buttonClassName="!py-2 !bg-navy !border-gold/15"
            />
          </div>
          <div>
            <label className="block text-xs text-ivory/50 mb-1.5">Nivel de Plan</label>
            <CustomSelect
              value={planFilter}
              onChange={(val) => { setPlanFilter(val); setPage(1); }}
              options={[
                { value: '', label: 'Todos' },
                { value: 'BASIC', label: 'Plan Básico' },
                { value: 'PLUS', label: 'Plan Plus' },
                { value: 'PRO', label: 'Plan Pro' },
                { value: 'CUSTOM', label: 'Plan Pers. (Personalizado)' },
              ]}
              buttonClassName="!py-2 !bg-navy !border-gold/15"
            />
          </div>
          <div>
            <label className="block text-xs text-ivory/50 mb-1.5">Estado de pago</label>
            <CustomSelect
              value={paymentFilter}
              onChange={(val) => { setPaymentFilter(val); setPage(1); }}
              options={[
                { value: '', label: 'Todos' },
                { value: 'paid', label: 'Al día' },
                { value: 'pending', label: 'Pendiente' },
                { value: 'overdue', label: 'Vencido' },
                { value: 'cancelled', label: 'Cancelado' },
              ]}
              buttonClassName="!py-2 !bg-navy !border-gold/15"
            />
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
                <th className="text-left px-5 py-3 font-medium">Vencimiento</th>
                <th className="text-center px-4 py-3 font-medium">Usuarios</th>
                <th className="text-center px-4 py-3 font-medium">Ventas</th>
                <th className="text-left px-5 py-3 font-medium">Estado</th>
                <th className="text-right px-5 py-3 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center">
                    <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" />
                  </td>
                </tr>
              ) : data && data.tenants.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-ivory/40 text-sm">
                    No se encontraron clientes con esos filtros
                  </td>
                </tr>
              ) : (
                data?.tenants.map((t) => {
                  const sub = t.subscription;
                  const bs = sub?.billingStatus;
                  const accStatus = bs?.accountStatus ?? (sub?.isBlocked ? 'BLOCKED' : 'ACTIVE');
                  const dueDate = sub?.paymentDueDate ? new Date(sub.paymentDueDate) : null;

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
                              Plan {meta.shortName || meta.name}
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
                        <div className="space-y-0.5">
                          <p className="text-xs text-ivory/80 tabular-nums">
                            {dueDate
                              ? dueDate.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })
                              : 'Sin fecha'}
                          </p>
                          <span
                            className={`inline-block px-2 py-0.5 text-[10px] font-semibold rounded-md border ${
                              accStatus === 'BLOCKED'
                                ? 'bg-red-500/20 text-red-300 border-red-500/30'
                                : accStatus === 'GRACE'
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                            }`}
                          >
                            {accStatus === 'BLOCKED'
                              ? 'Bloqueada (Mora)'
                              : accStatus === 'GRACE'
                                ? `En gracia (${bs?.overdueDays ?? 1}d)`
                                : 'Al día'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-center text-ivory/60 text-xs">{t.stats.users}</td>
                      <td className="px-4 py-3.5 text-center text-ivory/60 text-xs">{t.stats.sales}</td>
                      <td className="px-5 py-3.5">
                        <span className={t.isActive && !bs?.isBlocked ? 'text-emerald-400 text-xs font-medium' : 'text-red-400 text-xs font-medium'}>
                          {!t.isActive ? 'Inactivo' : bs?.isBlocked ? 'Suspendido' : 'Activo'}
                        </span>
                      </td>
                      <td
                        className="px-5 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openBillingModal(t)}
                            title="Gestionar vencimiento, pagos y bloqueo"
                            className="p-2 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/10 hover:border-gold/30 text-ivory/70 hover:text-gold transition-colors"
                          >
                            <CalendarClock className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(t)}
                            title="Eliminar cuenta permanentemente"
                            className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-400 hover:text-red-300 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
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

      {/* Modal Gestión de Vencimiento y Bloqueo */}
      {billingTarget && (
        <>
          <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm" onClick={() => !savingBilling && setBillingTarget(null)} />
          <div className="fixed inset-0 z-[101] flex items-center justify-center p-4">
            <div className="bg-navy border border-gold/25 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                    <CalendarClock className="w-5 h-5 text-gold" />
                    Vencimiento y Estado de Pago
                  </h3>
                  <p className="text-xs text-ivory/50 mt-0.5">
                    {billingTarget.name} ({billingTarget.email})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !savingBilling && setBillingTarget(null)}
                  className="p-1 text-ivory/40 hover:text-ivory"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-ivory/60 mb-1.5">
                    Fecha y hora de vencimiento (período de gracia automático: 3 días)
                  </label>
                  <input
                    type="datetime-local"
                    value={dueDateInput}
                    onChange={(e) => setDueDateInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-navy-light border border-gold/20 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingBilling}
                  onClick={() =>
                    applyBillingPatch({
                      action: 'SET_DUE_DATE',
                      paymentDueDate: dueDateInput ? new Date(dueDateInput).toISOString() : null,
                    })
                  }
                  className="w-full py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  {savingBilling ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Guardar fecha de vencimiento
                </button>
              </div>

              <div className="pt-3 border-t border-gold/10 space-y-2">
                <p className="text-[11px] uppercase tracking-wider text-ivory/45 font-semibold">Acciones rápidas</p>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    disabled={savingBilling}
                    onClick={() => applyBillingPatch({ action: 'REGISTER_PAYMENT', extendDays: 30 })}
                    className="w-full py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-40"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Registrar pago (+30 días y activar)
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={savingBilling}
                      onClick={() => applyBillingPatch({ action: 'UNLOCK' })}
                      className="py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                      <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                      Desbloquear
                    </button>
                    <button
                      type="button"
                      disabled={savingBilling}
                      onClick={() => applyBillingPatch({ action: 'BLOCK' })}
                      className="py-2 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Bloquear cuenta
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modal Confirmar Eliminación Permanente */}
      {deleteTarget && (
        <>
          <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm" onClick={() => !deleting && setDeleteTarget(null)} />
          <div className="fixed inset-0 z-[101] flex items-center justify-center p-4">
            <div className="bg-navy border border-red-500/35 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-5">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 flex-shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-ivory">Eliminar usuario / comercio</h3>
                  <p className="text-xs text-red-300/90 mt-0.5 font-medium">
                    Esta acción es permanente e irreversible.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-navy-light border border-red-500/20 p-3.5 space-y-1 text-xs">
                <p className="text-ivory font-bold text-sm">{deleteTarget.name}</p>
                <p className="text-ivory/60 font-mono">{deleteTarget.slug}</p>
                <p className="text-ivory/75">{deleteTarget.email}</p>
              </div>

              <p className="text-xs text-ivory/60 leading-relaxed">
                Se eliminarán permanentemente el comercio, sus usuarios de acceso, suscripción, productos, ventas y todos sus registros asociados de la base de datos.
              </p>

              <div className="flex justify-end gap-2.5 pt-2 border-t border-ivory/10">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/70 text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  Eliminar permanentemente
                </button>
              </div>
            </div>
          </div>
        </>
      )}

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
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Rubro / Perfil operativo *</label>
                    <CustomSelect
                      value={newForm.businessProfile}
                      onChange={(val) => setNewForm({ ...newForm, businessProfile: val as 'RETAIL' | 'GASTRONOMY' | 'SERVICES' | 'HYBRID' })}
                      options={[
                        { value: 'RETAIL', label: 'Comercio / Distribuidora' },
                        { value: 'GASTRONOMY', label: 'Gastronomía / Restaurante' },
                        { value: 'SERVICES', label: 'Servicios / Turnos' },
                        { value: 'HYBRID', label: 'Híbrido (Comercio + Carta)' },
                      ]}
                      buttonClassName="!py-2 !bg-navy-light !border-gold/15"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Dirección (opc.)</label>
                    <input
                      value={newForm.address}
                      onChange={(e) => setNewForm({ ...newForm, address: e.target.value })}
                      placeholder="Ej: Av. San Martín 1234"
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

                <p className="text-xs font-semibold uppercase tracking-wider text-gold pt-2">3. Plan y Módulos Dinámicos</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Plan del catálogo (carga módulos y precio)</label>
                    <CustomSelect
                      value={newForm.planId}
                      onChange={applyPlanFlagsToForm}
                      searchable={plans.length > 6}
                      options={[
                        { value: '', label: 'Plan Pers. (Personalizado — elegir módulos abajo)' },
                        ...plans.map((p) => ({ value: p.id, label: `${p.name} ($${Number(p.monthlyPrice).toLocaleString('es-AR')})` })),
                      ]}
                      buttonClassName="!py-2 !bg-navy-light !border-gold/15"
                    />
                    {!newForm.planId && (
                      <p className="mt-1 text-[11px] text-amber-300/90 leading-snug">
                        Se asignará como <strong>Plan Pers.</strong> (no Básico, Plus ni Pro).
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">
                      Cuota mensual (ARS) {!newForm.planId && <span className="text-gold/80">· suma automática</span>}
                    </label>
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

                {/* Selector dinámico 1 a 1 de módulos */}
                <div className="rounded-2xl bg-navy-light/70 border border-ivory/10 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-bold text-ivory">
                      Módulos habilitados ({DYNAMIC_MODULE_FLAGS.filter((m) => Boolean(newFeatureFlags[m.key])).length} activos)
                      {!newForm.planId && (
                        <span className="ml-2 font-semibold text-gold">
                          Base ${DEFAULT_PRICING.plans.CUSTOM_BASE.toLocaleString('es-AR')} + módulos = ${computeFlagsPrice(newFeatureFlags).toLocaleString('es-AR')}/mes
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const all: Record<string, boolean> = {};
                          for (const m of DYNAMIC_MODULE_FLAGS) all[m.key] = true;
                          updateCustomFlags(all);
                        }}
                        className="px-2 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 text-[10px] font-bold text-gold"
                      >
                        Activar todos
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCustomFlags({ hasPOS: true, hasCashRegister: true })}
                        className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] font-semibold text-ivory/65"
                      >
                        Solo básicos
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {DYNAMIC_MODULE_FLAGS.map((m) => {
                      const active = Boolean(newFeatureFlags[m.key]);
                      const modPrice = DEFAULT_PRICING.modules[m.key];
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => updateCustomFlags({ ...newFeatureFlags, [m.key]: !newFeatureFlags[m.key] })}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border text-left transition-colors flex items-center justify-between gap-1 ${
                            active
                              ? 'bg-gold/15 border-gold/45 text-gold'
                              : 'bg-navy border-ivory/10 text-ivory/50 hover:text-ivory/80'
                          }`}
                        >
                          <span className="truncate">{active ? '✓ ' : ''}{m.label}</span>
                          {!newForm.planId && modPrice ? (
                            <span className="text-[10px] opacity-75 shrink-0 tabular-nums">+${(modPrice / 1000).toFixed(modPrice % 1000 === 0 ? 0 : 1)}k</span>
                          ) : null}
                        </button>
                      );
                    })}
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
