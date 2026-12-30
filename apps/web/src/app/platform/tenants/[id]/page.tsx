'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Building2,
  Save,
  Power,
  PowerOff,
  DollarSign,
  Calendar,
  TrendingUp,
  Users,
  Package,
  ShoppingCart,
  ShoppingBag,
  ScrollText,
  Sliders,
  LayoutGrid,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';
import {
  DEFAULT_PRICING,
  buildPlanTiers,
  computeCustomMonthlyPrice,
  fetchLivePricing,
  getDynamicCustomModules,
  getPlanTierMeta,
  normalizePlanKey,
  type PlanTierKey,
  type PlatformPricingData,
} from '@/lib/plan-catalog';
import { toast } from 'sonner';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { CustomDatePicker } from '@/components/ui/CustomDatePicker';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface SubscriptionData {
  id: string;
  plan: string;
  planId: string | null;
  isActive: boolean;
  price: number | null;
  currency: string;
  paymentStatus: string;
  lastPaymentDate: string | null;
  paymentDueDate: string | null;
  startsAt: string;
  expiresAt: string | null;
  [key: string]: any;
}

interface TenantDetail {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone: string | null;
  address: string | null;
  businessProfile?: 'RETAIL' | 'GASTRONOMY' | 'SERVICES' | 'HYBRID' | string | null;
  isActive: boolean;
  planId: string | null;
  plan: { id: string; name: string; monthlyPrice: number } | null;
  createdAt: string;
  subscription: SubscriptionData | null;
  _count: {
    users: number;
    products: number;
    sales: number;
    purchases: number;
    expenses: number;
    menuOrders?: number;
    promotions?: number;
    auditLogs?: number;
  };
  revenue: {
    total: number;
    thisMonth: number;
    lastMonth: number;
  };
}

interface MonthlyRevenue {
  month: string;
  total: number;
}

interface PlanOption {
  id: string;
  name: string;
  monthlyPrice: number;
  description: string | null;
}

interface ActivityData {
  users: { id: string; name: string; email: string; role: string; isActive: boolean; createdAt: string }[];
  recentSales: {
    id: string;
    total: number;
    discount: number;
    paymentMethod: string;
    docType: string | null;
    invoiceStatus: string | null;
    createdAt: string;
    userName: string;
    itemCount: number;
  }[];
  auditLogs: {
    id: string;
    action: string;
    entity: string;
    entityId: string | null;
    ipAddress: string | null;
    createdAt: string;
    userName: string;
    userEmail: string;
  }[];
  openRegisters: number;
  afipConfig: { cuit: string; production: boolean } | null;
}

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
  }).format(val);

type TabKey = 'overview' | 'subscription' | 'users' | 'sales' | 'logs';

export default function TenantDetailPage() {
  const params = useParams();
  const router = useRouter();
  const tenantId = params.id as string;

  const [tab, setTab] = useState<TabKey>('overview');
  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [revenue, setRevenue] = useState<MonthlyRevenue[]>([]);
  const [activity, setActivity] = useState<ActivityData | null>(null);
  const [livePricing, setLivePricing] = useState<PlatformPricingData>(DEFAULT_PRICING);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Banco único de módulos (idéntico al Landing, /precios, Configuración → Plan y /platform/plans)
  const bankModules = useMemo(() => getDynamicCustomModules(livePricing), [livePricing]);

  useEffect(() => {
    fetchLivePricing().then(setLivePricing);
  }, []);

  // Editable tenant info
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  // Subscription state
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [planEnum, setPlanEnum] = useState('FREE');
  const [businessProfile, setBusinessProfile] = useState<'RETAIL' | 'GASTRONOMY'>('RETAIL');
  const [price, setPrice] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('pending');
  const [paymentDueDate, setPaymentDueDate] = useState('');
  const [lastPaymentDate, setLastPaymentDate] = useState('');
  const [subActive, setSubActive] = useState(true);
  const [modules, setModules] = useState<Record<string, boolean>>({});

  const syncSubToForm = useCallback((sub: SubscriptionData | null, tenantPlanId?: string | null) => {
    if (!sub) return;
    setPlanEnum(normalizePlanKey(sub.plan));
    setSelectedPlanId(sub.planId ?? tenantPlanId ?? '');
    setPrice(sub.price != null ? String(sub.price) : '');
    const rawStatus = (sub.paymentStatus || 'pending').toLowerCase();
    const normalizedStatus =
      rawStatus === 'active' || rawStatus === 'ok' || rawStatus === 'approved'
        ? 'paid'
        : ['paid', 'pending', 'overdue', 'cancelled'].includes(rawStatus)
          ? rawStatus
          : 'pending';
    setPaymentStatus(normalizedStatus);
    setPaymentDueDate(sub.paymentDueDate ? String(sub.paymentDueDate).slice(0, 10) : '');
    setLastPaymentDate(sub.lastPaymentDate ? String(sub.lastPaymentDate).slice(0, 10) : '');
    setSubActive(!!sub.isActive);
    const nextMods: Record<string, boolean> = {};
    for (const m of bankModules) nextMods[m.key] = sub[m.key] === true;
    nextMods.hasMenu = sub.hasMenu === true;
    setModules(nextMods);
  }, [bankModules]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [detailRes, revenueRes, activityRes] = await Promise.all([
        platformApi.get<TenantDetail>(`/platform/tenants/${tenantId}`),
        platformApi.get<MonthlyRevenue[]>(`/platform/tenants/${tenantId}/revenue`),
        platformApi.get<ActivityData>(`/platform/tenants/${tenantId}/activity`),
      ]);

      const t = detailRes.data;
      setTenant(t);
      setRevenue(revenueRes.data || []);
      setActivity(activityRes.data || null);

      setName(t.name);
      setEmail(t.email);
      setPhone(t.phone ?? '');
      setAddress(t.address ?? '');
      setBusinessProfile(t.businessProfile === 'GASTRONOMY' ? 'GASTRONOMY' : 'RETAIL');
      syncSubToForm(t.subscription, t.planId);
      setError('');
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Error al cargar el cliente');
    } finally {
      setLoading(false);
    }
  }, [tenantId, syncSubToForm]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const computeCustomPriceForMap = useCallback(
    (modMap: Record<string, boolean>) => {
      const activeKeys = bankModules.filter((m) => Boolean(modMap[m.key])).map((m) => m.key);
      return computeCustomMonthlyPrice(activeKeys, livePricing);
    },
    [bankModules, livePricing],
  );

  const toggleModule = (key: string) => {
    setModules((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (planEnum === 'CUSTOM') {
        setPrice(String(computeCustomPriceForMap(next)));
      }
      return next;
    });
  };

  const applyModulePreset = (preset: 'ALL' | 'NONE' | 'MENU_ONLY' | 'POS_BASIC') => {
    const next: Record<string, boolean> = {};
    for (const m of bankModules) next[m.key] = preset === 'ALL';
    next.hasMenu = preset === 'ALL' || preset === 'MENU_ONLY' || preset === 'POS_BASIC';
    if (preset === 'POS_BASIC') {
      next.hasPOS = true;
      next.hasCashRegister = true;
      next.hasCRM = true;
      next.hasBilling = true;
    }
    setModules(next);
    if (planEnum === 'CUSTOM') {
      setPrice(String(computeCustomPriceForMap(next)));
    }
  };

  const handleSaveTenant = async () => {
    if (!tenant) return;
    setSaving(true);
    try {
      const res = await platformApi.put(`/platform/tenants/${tenant.id}`, {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || null,
        address: address.trim() || null,
      });
      setTenant((prev) => (prev ? { ...prev, ...res.data } : prev));
      toast.success('Datos del cliente actualizados');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar');
    } finally {
      setSaving(false);
    }
  };

  const computeDefaultModulesForTier = (tier: PlanTierKey): Record<string, boolean> => {
    const out: Record<string, boolean> = {};
    for (const m of bankModules) out[m.key] = false;
    out.hasMenu = true;
    if (tier === 'MENU_ONLY') {
      return out;
    }
    if (tier === 'BASIC') {
      out.hasPOS = true;
      out.hasCashRegister = true;
      out.hasOnlineOrders = true;
      out.hasCRM = true;
      return out;
    }
    if (tier === 'PLUS') {
      out.hasPOS = true;
      out.hasCashRegister = true;
      out.hasOnlineOrders = true;
      out.hasTables = true;
      out.hasHR = true;
      out.hasBilling = true;
      out.hasCRM = true;
      out.hasCreditAccount = true;
      out.hasSuppliers = true;
      out.hasExpenses = true;
      out.hasQuotes = true;
      out.hasAppointments = true;
      out.hasExpiry = true;
      out.hasFinancialReports = true;
      return out;
    }
    if (tier === 'PRO') {
      for (const m of bankModules) out[m.key] = true;
      return out;
    }
    return modules;
  };

  const handleSaveSubscription = async () => {
    if (!tenant) return;
    setSaving(true);
    try {
      const parsedPrice = price.trim() === '' ? null : Number(price);
      if (parsedPrice !== null && (isNaN(parsedPrice) || parsedPrice < 0)) {
        toast.error('El precio mensual debe ser un número mayor o igual a 0');
        setSaving(false);
        return;
      }

      const derivedFlags: Record<string, boolean> = {
        ...modules,
        hasMenu: businessProfile === 'GASTRONOMY' || planEnum === 'MENU_ONLY' || Boolean(modules.hasMenu),
        hasReturns: Boolean(modules.hasPOS),
        hasStats: Boolean(modules.hasPOS || modules.hasFinancialReports),
        hasBarcodeScanner: Boolean(modules.hasPOS),
        hasMobileApp: planEnum !== 'MENU_ONLY',
        hasNotifications: Boolean(modules.hasPOS || modules.hasEcommerce || modules.hasOnlineOrders || modules.hasRoutes),
      };

      const body: Record<string, any> = {
        plan: planEnum,
        planId: selectedPlanId || null,
        businessProfile,
        isActive: subActive,
        price: parsedPrice,
        paymentStatus,
        paymentDueDate: paymentDueDate || null,
        lastPaymentDate: lastPaymentDate || null,
        ...derivedFlags,
      };

      const res = await platformApi.put(`/platform/tenants/${tenant.id}/subscription`, body);
      setTenant((prev) => (prev ? { ...prev, businessProfile, subscription: res.data } : prev));
      syncSubToForm(res.data, selectedPlanId || null);
      toast.success('Suscripción, rubro y módulos guardados correctamente');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar suscripción');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async () => {
    if (!tenant) return;
    try {
      const res = await platformApi.put(`/platform/tenants/${tenant.id}`, {
        isActive: !tenant.isActive,
      });
      setTenant((prev) => (prev ? { ...prev, isActive: res.data.isActive } : prev));
      toast.success(tenant.isActive ? 'Cuenta bloqueada' : 'Cuenta activada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al cambiar estado');
    }
  };

  const liveCustomTotal = useMemo(() => computeCustomPriceForMap(modules), [computeCustomPriceForMap, modules]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !tenant) {
    return (
      <div className="bg-red-500/10 border border-red-500/25 rounded-xl p-4 text-red-300 text-sm">
        {error || 'Cliente no encontrado'}
      </div>
    );
  }

  const activeModulesCount = bankModules.filter((m) => modules[m.key]).length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-6"
    >
      {/* Back button */}
      <button
        onClick={() => router.push('/platform/tenants')}
        className="flex items-center gap-1.5 text-sm text-ivory/50 hover:text-ivory transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Volver a clientes
      </button>

      {/* Tenant header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-navy-light border border-gold/15 rounded-2xl p-5">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 bg-gold/15 border border-gold/25 rounded-2xl flex items-center justify-center flex-shrink-0">
            <Building2 className="w-6 h-6 text-gold" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-ivory truncate">{tenant.name}</h1>
              <span
                className={`px-2 py-0.5 text-[11px] font-semibold rounded-lg border ${
                  tenant.isActive
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
                    : 'bg-red-500/15 text-red-400 border-red-500/25'
                }`}
              >
                {tenant.isActive ? 'Activo' : 'Bloqueado'}
              </span>
            </div>
            <p className="text-xs text-ivory/45 mt-0.5 truncate">
              Slug: <span className="font-mono text-ivory/70">{tenant.slug}</span> · {tenant.email} · Plan:{' '}
              <span className="text-gold font-semibold">
                Plan {(() => { const m = getPlanTierMeta(tenant.subscription?.plan ?? tenant.plan?.name); return m.shortName || m.name; })()}
              </span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {modules.hasMenu && (
            <a
              href={`/carta/${tenant.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-gold/10 text-gold border border-gold/25 hover:bg-gold/20 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Ver Carta QR
            </a>
          )}
          <button
            onClick={handleToggleActive}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition-all ${
              tenant.isActive
                ? 'bg-red-500/10 text-red-400 border-red-500/25 hover:bg-red-500/20'
                : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25 hover:bg-emerald-500/20'
            }`}
          >
            {tenant.isActive ? (
              <>
                <PowerOff className="w-3.5 h-3.5" /> Bloquear cuenta
              </>
            ) : (
              <>
                <Power className="w-3.5 h-3.5" /> Activar cuenta
              </>
            )}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-gold/10">
        {[
          { id: 'overview', label: 'Resumen y Métricas', icon: LayoutGrid },
          { id: 'subscription', label: `Plan y Módulos (${activeModulesCount})`, icon: Sliders },
          { id: 'users', label: `Usuarios (${activity?.users.length ?? tenant._count.users})`, icon: Users },
          { id: 'sales', label: `Movimientos (${tenant._count.sales})`, icon: ShoppingBag },
          { id: 'logs', label: `Logs (${activity?.auditLogs.length ?? 0})`, icon: ScrollText },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as TabKey)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-medium whitespace-nowrap transition-all border-b-2 ${
              tab === t.id
                ? 'text-gold border-gold bg-gold/10'
                : 'text-ivory/50 border-transparent hover:text-ivory hover:bg-white/5'
            }`}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Facturado total', value: formatCurrency(tenant.revenue.total), icon: DollarSign, color: 'text-gold' },
              { label: 'Este mes', value: formatCurrency(tenant.revenue.thisMonth), icon: TrendingUp, color: 'text-emerald-400' },
              { label: 'Mes anterior', value: formatCurrency(tenant.revenue.lastMonth), icon: Calendar, color: 'text-blue-400' },
              { label: 'Usuarios', value: tenant._count.users, icon: Users, color: 'text-purple-400' },
              { label: 'Productos', value: tenant._count.products, icon: Package, color: 'text-amber-400' },
              { label: 'Ventas', value: tenant._count.sales, icon: ShoppingCart, color: 'text-rose-400' },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-navy-light border border-gold/10 rounded-xl p-3.5">
                <kpi.icon className={`w-4 h-4 ${kpi.color} mb-1.5`} />
                <p className="text-lg font-bold text-ivory truncate">{kpi.value}</p>
                <p className="text-[11px] text-ivory/45">{kpi.label}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Revenue chart */}
            <div className="bg-navy-light border border-gold/10 rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-ivory/90 mb-4 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-gold" />
                Ingresos mensuales (últimos 6 meses)
              </h2>
              <div className="flex items-end gap-2 h-36">
                {revenue.map((r) => {
                  const maxVal = Math.max(...revenue.map((x) => x.total), 1);
                  const height = (r.total / maxVal) * 100;
                  return (
                    <div key={r.month} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                      <span className="text-[10px] text-ivory/45 tabular-nums truncate">
                        {formatCurrency(r.total)}
                      </span>
                      <div
                        className="w-full bg-gold/80 hover:bg-gold rounded-t-md transition-colors"
                        style={{ height: `${Math.max(height, 6)}%` }}
                      />
                      <span className="text-[10px] text-ivory/45">{r.month.slice(5)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 pt-3 border-t border-gold/10 grid grid-cols-2 gap-3 text-xs">
                <div className="bg-navy/60 rounded-xl p-3">
                  <p className="text-ivory/45">Estado ARCA / AFIP</p>
                  <p className="font-semibold text-ivory mt-0.5">
                    {activity?.afipConfig
                      ? `CUIT ${activity.afipConfig.cuit} (${activity.afipConfig.production ? 'Producción' : 'Homologación'})`
                      : 'Sin configurar'}
                  </p>
                </div>
                <div className="bg-navy/60 rounded-xl p-3">
                  <p className="text-ivory/45">Cajas abiertas ahora</p>
                  <p className="font-semibold text-ivory mt-0.5">
                    {activity?.openRegisters ?? 0} abierta(s)
                  </p>
                </div>
              </div>
            </div>

            {/* Tenant info form */}
            <div className="bg-navy-light border border-gold/10 rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-ivory/90 mb-4">Información del cliente</h2>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Nombre</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Email</label>
                  <input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Teléfono</label>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Dirección</label>
                    <input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                </div>
                <button
                  onClick={handleSaveTenant}
                  disabled={saving}
                  className="flex items-center gap-2 px-4 py-2.5 bg-gold hover:bg-gold-light text-navy font-bold text-sm rounded-xl transition-colors disabled:opacity-40"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Guardando...' : 'Guardar datos del comercio'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SUBSCRIPTION & MODULES */}
      {tab === 'subscription' && (
        <div className="space-y-6">
          {/* Plan, Billing & Status (único selector de plan) */}
          <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="text-sm font-semibold text-ivory/90">Plan, Cobranza y Vigencia</h2>
              <button
                type="button"
                onClick={handleSaveSubscription}
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 bg-gold hover:bg-gold-light text-navy font-bold text-xs rounded-xl transition-colors disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Guardar cambios
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Plan del Cliente</label>
                <CustomSelect
                  value={planEnum}
                  onChange={(val) => {
                    const nextTier = normalizePlanKey(val);
                    setPlanEnum(nextTier);
                    setSelectedPlanId('');
                    if (nextTier !== 'CUSTOM') {
                      const dynMods = livePricing.planModules?.[nextTier as 'MENU_ONLY' | 'BASIC' | 'PLUS' | 'PRO'];
                      if (Array.isArray(dynMods) && dynMods.length > 0) {
                        const modSet = new Set(dynMods);
                        const nextMap: Record<string, boolean> = {};
                        for (const m of bankModules) nextMap[m.key] = modSet.has(m.key);
                        nextMap.hasMenu = modSet.has('hasMenu') || nextTier === 'MENU_ONLY';
                        setModules(nextMap);
                      } else {
                        setModules(computeDefaultModulesForTier(nextTier));
                      }
                      const tierMeta = buildPlanTiers(livePricing).find((t) => t.key === nextTier);
                      if (tierMeta) {
                        setPrice(String(tierMeta.monthlyPrice));
                        toast.info(`Plan ${tierMeta.name} preseleccionado con sus módulos. Tocá "Guardar cambios" para aplicar.`);
                      }
                    } else {
                      setPrice(String(computeCustomPriceForMap(modules)));
                      toast.info('Plan Pers. seleccionado — el precio se calcula automáticamente según los módulos elegidos.');
                    }
                  }}
                  options={buildPlanTiers(livePricing).map((t) => ({
                    value: t.key,
                    label: t.key === 'CUSTOM'
                      ? `Plan Pers. — Personalizado (módulos a medida, desde ${formatCurrency(t.monthlyPrice)}/mes)`
                      : `Plan ${t.name} (${formatCurrency(t.monthlyPrice)}/mes)`,
                  }))}
                  buttonClassName="!py-2 !bg-navy !border-gold/15"
                />
                {planEnum === 'CUSTOM' ? (
                  <p className="mt-1.5 text-[11px] text-amber-300/90 leading-snug">
                    <strong>Plan Pers. (Personalizado):</strong> el cliente verá la insignia <strong>PLAN PERS.</strong> (no Básico, Plus ni Pro). Activá abajo solo los módulos acordados y definí el precio mensual.
                  </p>
                ) : (
                  <p className="mt-1.5 text-[11px] text-ivory/45 leading-snug">
                    Si armás una combinación a medida de módulos, elegí <strong>Plan Pers. (Personalizado)</strong>.
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Rubro / Perfil Operativo</label>
                <CustomSelect
                  value={businessProfile}
                  onChange={(val) => setBusinessProfile(val === 'GASTRONOMY' ? 'GASTRONOMY' : 'RETAIL')}
                  options={[
                    { value: 'RETAIL', label: 'Comercio / Servicios (Tienda, Inventario, Rutas, Turnos)' },
                    { value: 'GASTRONOMY', label: 'Gastronómico (Carta QR, Mesas, Comandas KDS)' },
                  ]}
                  buttonClassName="!py-2 !bg-navy !border-gold/15"
                />
                <p className="mt-1 text-[10.5px] text-ivory/45 leading-snug">
                  Define el perfil del negocio (también en Plan Pers.) sin borrar datos existentes.
                </p>
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Suscripción</label>
                <button
                  type="button"
                  onClick={() => setSubActive(!subActive)}
                  className={`w-full px-3 py-2 rounded-xl text-sm font-semibold border transition-all ${
                    subActive
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-red-500/15 text-red-300 border-red-500/30'
                  }`}
                >
                  {subActive ? 'Suscripción Activa' : 'Suscripción Inactiva'}
                </button>
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Precio mensual (ARS)</label>
                <DecimalInput
                  min={0}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Estado de pago</label>
                <CustomSelect
                  value={paymentStatus}
                  onChange={(val) => setPaymentStatus(val)}
                  options={[
                    { value: 'paid', label: 'Al día' },
                    { value: 'pending', label: 'Pendiente' },
                    { value: 'overdue', label: 'Vencido' },
                    { value: 'cancelled', label: 'Cancelado' },
                  ]}
                  buttonClassName="!py-2 !bg-navy !border-gold/15"
                />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Último pago</label>
                <CustomDatePicker
                  value={lastPaymentDate}
                  onChange={setLastPaymentDate}
                  allowClear
                />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Próximo vencimiento</label>
                <CustomDatePicker
                  value={paymentDueDate}
                  onChange={setPaymentDueDate}
                  allowClear
                />
              </div>
            </div>
          </div>

          {/* Modules grid */}
          <div className="bg-navy-light border border-gold/10 rounded-2xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-sm font-semibold text-ivory/90 flex items-center gap-2 flex-wrap">
                  <span>Módulos habilitados ({activeModulesCount} de {bankModules.length})</span>
                  {planEnum === 'CUSTOM' && (
                    <span className="px-2.5 py-0.5 rounded-lg bg-gold/15 border border-gold/30 text-xs font-extrabold text-gold tabular-nums">
                      Base {formatCurrency(livePricing.plans.CUSTOM_BASE)} + módulos = {formatCurrency(liveCustomTotal)}/mes
                    </span>
                  )}
                </h2>
                <p className="text-xs text-ivory/45 mt-0.5">
                  Activá o desactivá módulos individuales para este cliente. Bloquear un módulo solo oculta el acceso y <strong>jamás borra datos</strong>.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyModulePreset('ALL')}
                  className="px-2.5 py-1 text-xs rounded-lg bg-gold/15 text-gold hover:bg-gold/25"
                >
                  Todos
                </button>
                <button
                  type="button"
                  onClick={() => applyModulePreset('MENU_ONLY')}
                  className="px-2.5 py-1 text-xs rounded-lg bg-purple-500/15 text-purple-300 hover:bg-purple-500/25"
                >
                  Solo Carta QR
                </button>
                <button
                  type="button"
                  onClick={() => applyModulePreset('POS_BASIC')}
                  className="px-2.5 py-1 text-xs rounded-lg bg-blue-500/15 text-blue-300 hover:bg-blue-500/25"
                >
                  POS Básico
                </button>
                <button
                  type="button"
                  onClick={() => applyModulePreset('NONE')}
                  className="px-2.5 py-1 text-xs rounded-lg bg-white/5 text-ivory/60 hover:bg-white/10"
                >
                  Ninguno
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {bankModules.map((mod) => {
                const active = !!modules[mod.key];
                const modPrice = livePricing.modules[mod.key] ?? mod.defaultPrice;
                return (
                  <button
                    key={mod.key}
                    type="button"
                    onClick={() => toggleModule(mod.key)}
                    className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-gold/15 border-gold/40 text-gold'
                        : 'bg-navy border-ivory/15 text-ivory/60 hover:text-ivory hover:border-gold/30'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 mt-0.5 transition-colors ${
                        active ? 'bg-gold border-gold' : 'border-ivory/25'
                      }`}
                    >
                      {active && (
                        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                          <path
                            d="M2 5l2 2 4-4"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="text-navy"
                          />
                        </svg>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <p className="text-xs font-bold leading-tight text-ivory">{mod.label}</p>
                        {planEnum === 'CUSTOM' && modPrice > 0 && (
                          <span className="text-[10px] font-extrabold text-gold tabular-nums shrink-0">
                            +{formatCurrency(modPrice)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        {mod.audience === 'GASTRONOMY' && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 text-[9px] font-bold uppercase">
                            Gastro
                          </span>
                        )}
                        {mod.audience === 'RETAIL' && (
                          <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 text-[9px] font-bold uppercase">
                            Comercio
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-ivory/55 mt-1 leading-snug">{mod.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 pt-4 border-t border-gold/10 flex justify-end">
              <button
                onClick={handleSaveSubscription}
                disabled={saving}
                className="flex items-center gap-2 px-6 py-2.5 bg-gold hover:bg-gold-light text-navy font-bold text-sm rounded-xl transition-colors disabled:opacity-40 shadow-lg shadow-gold/15"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {saving ? 'Guardando...' : 'Guardar suscripción y módulos'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: USERS */}
      {tab === 'users' && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gold/10">
            <h2 className="text-sm font-semibold text-ivory/90">Usuarios del comercio</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gold/10 text-xs text-ivory/45">
                  <th className="text-left px-5 py-3 font-medium">Nombre</th>
                  <th className="text-left px-5 py-3 font-medium">Email</th>
                  <th className="text-left px-5 py-3 font-medium">Rol</th>
                  <th className="text-left px-5 py-3 font-medium">Estado</th>
                  <th className="text-left px-5 py-3 font-medium">Alta</th>
                </tr>
              </thead>
              <tbody>
                {(activity?.users ?? []).map((u) => (
                  <tr key={u.id} className="border-b border-gold/5">
                    <td className="px-5 py-3 text-ivory font-medium">{u.name}</td>
                    <td className="px-5 py-3 text-ivory/60 text-xs">{u.email}</td>
                    <td className="px-5 py-3">
                      <span className="px-2 py-0.5 rounded-lg text-xs bg-gold/10 text-gold border border-gold/20 font-medium">
                        {u.role}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      {u.isActive ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Activo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-red-400">
                          <XCircle className="w-3.5 h-3.5" /> Inactivo
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-ivory/45 text-xs">
                      {new Date(u.createdAt).toLocaleDateString('es-AR')}
                    </td>
                  </tr>
                ))}
                {(!activity || activity.users.length === 0) && (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-ivory/40 text-sm">
                      Sin usuarios registrados
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: SALES / MOVEMENTS */}
      {tab === 'sales' && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gold/10">
            <h2 className="text-sm font-semibold text-ivory/90">Últimos 30 movimientos de venta</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gold/10 text-xs text-ivory/45">
                  <th className="text-left px-5 py-3 font-medium">Fecha y Hora</th>
                  <th className="text-left px-5 py-3 font-medium">Vendedor</th>
                  <th className="text-center px-5 py-3 font-medium">Ítems</th>
                  <th className="text-left px-5 py-3 font-medium">Pago</th>
                  <th className="text-left px-5 py-3 font-medium">Comprobante</th>
                  <th className="text-right px-5 py-3 font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                {(activity?.recentSales ?? []).map((s) => (
                  <tr key={s.id} className="border-b border-gold/5 hover:bg-white/[2%]">
                    <td className="px-5 py-3 text-ivory/70 text-xs">
                      {new Date(s.createdAt).toLocaleString('es-AR')}
                    </td>
                    <td className="px-5 py-3 text-ivory text-xs font-medium">{s.userName}</td>
                    <td className="px-5 py-3 text-center text-ivory/60 text-xs">{s.itemCount}</td>
                    <td className="px-5 py-3 text-ivory/70 text-xs">{s.paymentMethod}</td>
                    <td className="px-5 py-3 text-xs">
                      {s.docType ? (
                        <span className="px-2 py-0.5 rounded-lg bg-blue-500/15 text-blue-300 border border-blue-500/25">
                          {s.docType}
                        </span>
                      ) : (
                        <span className="text-ivory/35">Sin factura</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right text-emerald-400 font-semibold tabular-nums">
                      {formatCurrency(s.total)}
                    </td>
                  </tr>
                ))}
                {(!activity || activity.recentSales.length === 0) && (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-ivory/40 text-sm">
                      Sin ventas registradas todavía
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: AUDIT LOGS */}
      {tab === 'logs' && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gold/10">
            <h2 className="text-sm font-semibold text-ivory/90">Logs de Auditoría del Cliente</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gold/10 text-xs text-ivory/45">
                  <th className="text-left px-5 py-3 font-medium">Fecha y Hora</th>
                  <th className="text-left px-5 py-3 font-medium">Usuario</th>
                  <th className="text-left px-5 py-3 font-medium">Acción</th>
                  <th className="text-left px-5 py-3 font-medium">Entidad</th>
                  <th className="text-left px-5 py-3 font-medium">IP</th>
                </tr>
              </thead>
              <tbody>
                {(activity?.auditLogs ?? []).map((log) => (
                  <tr key={log.id} className="border-b border-gold/5 hover:bg-white/[2%]">
                    <td className="px-5 py-3 text-ivory/60 text-xs whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('es-AR')}
                    </td>
                    <td className="px-5 py-3">
                      <p className="text-ivory text-xs font-medium">{log.userName}</p>
                      <p className="text-ivory/35 text-[11px]">{log.userEmail}</p>
                    </td>
                    <td className="px-5 py-3">
                      <span className="px-2 py-0.5 rounded-lg text-xs font-mono bg-gold/10 text-gold border border-gold/20">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-ivory/75 text-xs">
                      {log.entity}
                      {log.entityId ? <span className="text-ivory/35 font-mono ml-1.5">#{log.entityId.slice(-6)}</span> : ''}
                    </td>
                    <td className="px-5 py-3 text-ivory/40 text-xs font-mono">{log.ipAddress ?? '—'}</td>
                  </tr>
                ))}
                {(!activity || activity.auditLogs.length === 0) && (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-ivory/40 text-sm">
                      Sin logs registrados para este cliente
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </motion.div>
  );
}
