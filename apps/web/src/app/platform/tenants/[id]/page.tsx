'use client';

import { useEffect, useState } from 'react';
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
  Receipt,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';
import { toast } from 'sonner';

interface TenantDetail {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone: string | null;
  address: string | null;
  isActive: boolean;
  createdAt: string;
  subscription: {
    id: string;
    plan: string;
    isActive: boolean;
    price: number | null;
    currency: string;
    paymentStatus: string;
    lastPaymentDate: string | null;
    paymentDueDate: string | null;
    hasPOS: boolean;
    hasBilling: boolean;
    hasStats: boolean;
    hasCashRegister: boolean;
    hasSuppliers: boolean;
    hasExpenses: boolean;
    hasQuotes: boolean;
    hasReturns: boolean;
    hasCRM: boolean;
    hasCreditAccount: boolean;
    hasFinancialReports: boolean;
    hasAutoPurchases: boolean;
    hasNotifications: boolean;
    hasBarcodeScanner: boolean;
    hasPaymentGateway: boolean;
    hasEcommerce: boolean;
    hasAppointments: boolean;
    hasMobileApp: boolean;
    hasLiveDashboard: boolean;
    startsAt: string;
    expiresAt: string | null;
  } | null;
  _count: {
    users: number;
    products: number;
    sales: number;
    purchases: number;
    expenses: number;
  };
  revenue: {
    total: number;
    thisMonth: number;
    lastMonth: number;
  };
  lastSales: {
    id: string;
    total: number;
    paymentMethod: string;
    createdAt: string;
  }[];
}

interface MonthlyRevenue {
  month: string;
  total: number;
}

const PLAN_COLORS: Record<string, string> = {
  FREE: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  BASIC: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  PRO: 'bg-gold/20 text-gold border-gold/30',
  ENTERPRISE: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
};

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
  }).format(val);

const formatDate = (d: string | null) => {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('es-AR');
};

export default function TenantDetailPage() {
  const params = useParams();
  const router = useRouter();
  const tenantId = params.id as string;

  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [revenue, setRevenue] = useState<MonthlyRevenue[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Editable fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  // Subscription editable
  const [plan, setPlan] = useState('FREE');
  const [price, setPrice] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('pending');
  const [paymentDueDate, setPaymentDueDate] = useState('');
  const [lastPaymentDate, setLastPaymentDate] = useState('');
  const [subActive, setSubActive] = useState(true);
  const [modules, setModules] = useState<Record<string, boolean>>({});

  useEffect(() => {
    Promise.all([
      platformApi.get<TenantDetail>(`/platform/tenants/${tenantId}`),
      platformApi.get<MonthlyRevenue[]>(`/platform/tenants/${tenantId}/revenue`),
    ])
      .then(([detailRes, revenueRes]) => {
        setTenant(detailRes.data);
        setRevenue(revenueRes.data);

        // Populate editable fields
        const t = detailRes.data;
        setName(t.name);
        setEmail(t.email);
        setPhone(t.phone ?? '');
        setAddress(t.address ?? '');
        if (t.subscription) {
          setPlan(t.subscription.plan);
          setPrice(t.subscription.price != null ? String(t.subscription.price) : '');
          setPaymentStatus(t.subscription.paymentStatus);
          setPaymentDueDate(t.subscription.paymentDueDate ? t.subscription.paymentDueDate.slice(0, 10) : '');
          setLastPaymentDate(t.subscription.lastPaymentDate ? t.subscription.lastPaymentDate.slice(0, 10) : '');
          setSubActive(t.subscription.isActive);
          setModules({
            hasPOS: t.subscription.hasPOS,
            hasBilling: t.subscription.hasBilling,
            hasStats: t.subscription.hasStats,
            hasCashRegister: t.subscription.hasCashRegister,
            hasSuppliers: t.subscription.hasSuppliers,
            hasExpenses: t.subscription.hasExpenses,
            hasQuotes: t.subscription.hasQuotes,
            hasReturns: t.subscription.hasReturns,
            hasCRM: t.subscription.hasCRM,
            hasCreditAccount: t.subscription.hasCreditAccount,
            hasFinancialReports: t.subscription.hasFinancialReports,
            hasAutoPurchases: t.subscription.hasAutoPurchases,
            hasNotifications: t.subscription.hasNotifications,
            hasBarcodeScanner: t.subscription.hasBarcodeScanner,
            hasPaymentGateway: t.subscription.hasPaymentGateway,
            hasEcommerce: t.subscription.hasEcommerce,
            hasAppointments: t.subscription.hasAppointments,
            hasMobileApp: t.subscription.hasMobileApp,
            hasLiveDashboard: t.subscription.hasLiveDashboard,
          });
        }
      })
      .catch((err) => setError(err?.response?.data?.error ?? 'Error al cargar el cliente'))
      .finally(() => setLoading(false));
  }, [tenantId]);

  const toggleModule = (key: string) => {
    setModules((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSaveTenant = async () => {
    if (!tenant) return;
    setSaving(true);
    try {
      const res = await platformApi.put(`/platform/tenants/${tenant.id}`, {
        name, email, phone, address,
      });
      setTenant((prev) => (prev ? { ...prev, ...res.data } : prev));
      toast.success('Cliente actualizado');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSubscription = async () => {
    if (!tenant) return;
    setSaving(true);
    try {
      const body: any = {
        plan,
        isActive: subActive,
        price: price ? Number(price) : null,
        paymentStatus,
        paymentDueDate: paymentDueDate ? new Date(paymentDueDate).toISOString() : null,
        lastPaymentDate: lastPaymentDate ? new Date(lastPaymentDate).toISOString() : null,
        ...modules,
      };
      const res = await platformApi.put(`/platform/tenants/${tenant.id}/subscription`, body);
      setTenant((prev) => (prev ? { ...prev, subscription: res.data } : prev));
      toast.success('Suscripción actualizada');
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
      toast.error(err?.response?.data?.error ?? 'Error');
    }
  };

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

  const monthRevenueDiff = tenant.revenue.lastMonth > 0
    ? (((tenant.revenue.thisMonth - tenant.revenue.lastMonth) / tenant.revenue.lastMonth) * 100).toFixed(1)
    : null;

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
        className="flex items-center gap-1.5 text-sm text-ivory/40 hover:text-ivory/70 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Volver a clientes
      </button>

      {/* Tenant header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gold/10 border border-gold/15 rounded-xl flex items-center justify-center flex-shrink-0">
            <Building2 className="w-5 h-5 text-gold" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-ivory">{tenant.name}</h1>
            <p className="text-sm text-ivory/40">{tenant.slug} · ID: {tenant.id}</p>
          </div>
        </div>
        <button
          onClick={handleToggleActive}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border transition-all ${
            tenant.isActive
              ? 'bg-red-500/10 text-red-400 border-red-500/20 hover:bg-red-500/20'
              : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20'
          }`}
        >
          {tenant.isActive ? (
            <>
              <PowerOff className="w-4 h-4" /> Bloquear cuenta
            </>
          ) : (
            <>
              <Power className="w-4 h-4" /> Activar cuenta
            </>
          )}
        </button>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Ingresos totales', value: formatCurrency(tenant.revenue.total), icon: DollarSign, color: 'text-gold' },
          { label: 'Este mes', value: formatCurrency(tenant.revenue.thisMonth), icon: TrendingUp, color: 'text-emerald-400' },
          { label: 'Mes anterior', value: formatCurrency(tenant.revenue.lastMonth), icon: Calendar, color: 'text-blue-400' },
          { label: 'Usuarios', value: tenant._count.users, icon: Users, color: 'text-purple-400' },
          { label: 'Productos', value: tenant._count.products, icon: Package, color: 'text-amber-400' },
          { label: 'Ventas', value: tenant._count.sales, icon: ShoppingCart, color: 'text-rose-400' },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-navy-light border border-gold/10 rounded-xl p-3">
            <kpi.icon className={`w-4 h-4 ${kpi.color} mb-1.5`} />
            <p className="text-lg font-bold text-ivory">{kpi.value}</p>
            <p className="text-[10px] text-ivory/40">{kpi.label}</p>
          </div>
        ))}
      </div>

      {/* Revenue chart (simple bars) */}
      {revenue.length > 0 && (
        <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-ivory/80 mb-4 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-gold/60" />
            Ingresos mensuales (últimos 6 meses)
          </h2>
          <div className="flex items-end gap-2 h-32">
            {revenue.map((r) => {
              const maxVal = Math.max(...revenue.map((x) => x.total), 1);
              const height = (r.total / maxVal) * 100;
              return (
                <div key={r.month} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <span className="text-[10px] text-ivory/30 tabular-nums">
                    {formatCurrency(r.total)}
                  </span>
                  <div className="w-full bg-gold/80 hover:bg-gold rounded-t transition-colors" style={{ height: `${Math.max(height, 4)}%` }} />
                  <span className="text-[10px] text-ivory/30">{r.month.slice(5)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Tenant info form */}
        <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-ivory/80 mb-4">Información del cliente</h2>
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-ivory/40 mb-1">Nombre</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
              />
            </div>
            <div>
              <label className="block text-xs text-ivory/40 mb-1">Email</label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
              />
            </div>
            <div>
              <label className="block text-xs text-ivory/40 mb-1">Teléfono</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
              />
            </div>
            <div>
              <label className="block text-xs text-ivory/40 mb-1">Dirección</label>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
              />
            </div>
            <button
              onClick={handleSaveTenant}
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 bg-gold/90 hover:bg-gold text-navy font-semibold text-sm rounded-lg transition-colors disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </button>
          </div>
        </div>

        {/* Subscription management */}
        <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-ivory/80 mb-4">Suscripción y cobranza</h2>
          <div className="space-y-3">
            {/* Plan & subscription active */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-ivory/40 mb-1">Plan</label>
                <select
                  value={plan}
                  onChange={(e) => setPlan(e.target.value)}
                  className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
                >
                  <option value="FREE">Free</option>
                  <option value="BASIC">Basic</option>
                  <option value="PRO">Pro</option>
                  <option value="ENTERPRISE">Enterprise</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-ivory/40 mb-1">Suscripción activa</label>
                <button
                  onClick={() => setSubActive(!subActive)}
                  className={`w-full px-3 py-2 rounded-lg text-sm font-medium border transition-all ${
                    subActive
                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                      : 'bg-red-500/10 text-red-300 border-red-500/20'
                  }`}
                >
                  {subActive ? 'Activa' : 'Inactiva'}
                </button>
              </div>
            </div>

            {/* Price & payment status */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-ivory/40 mb-1">Precio mensual (ARS)</label>
                <input
                  type="number"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
                />
              </div>
              <div>
                <label className="block text-xs text-ivory/40 mb-1">Estado de pago</label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value)}
                  className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
                >
                  <option value="paid">Al día</option>
                  <option value="pending">Pendiente</option>
                  <option value="overdue">Vencido</option>
                  <option value="cancelled">Cancelado</option>
                </select>
              </div>
            </div>

            {/* Dates */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-ivory/40 mb-1">Último pago</label>
                <input
                  type="date"
                  value={lastPaymentDate}
                  onChange={(e) => setLastPaymentDate(e.target.value)}
                  className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
                />
              </div>
              <div>
                <label className="block text-xs text-ivory/40 mb-1">Próximo vencimiento</label>
                <input
                  type="date"
                  value={paymentDueDate}
                  onChange={(e) => setPaymentDueDate(e.target.value)}
                  className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modules management */}
      <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-ivory/80 mb-4">Módulos habilitados</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {[
            { key: 'hasPOS', label: 'POS', desc: 'Punto de Venta' },
            { key: 'hasBilling', label: 'Facturación', desc: 'Facturación AFIP' },
            { key: 'hasStats', label: 'Estadísticas', desc: 'Reportes y dashboards' },
            { key: 'hasCashRegister', label: 'Caja', desc: 'Control de caja registradora' },
            { key: 'hasSuppliers', label: 'Proveedores', desc: 'Gestión de proveedores' },
            { key: 'hasExpenses', label: 'Gastos', desc: 'Gastos operativos' },
            { key: 'hasQuotes', label: 'Cotizaciones', desc: 'Presupuestos a clientes' },
            { key: 'hasReturns', label: 'Devoluciones', desc: 'Devoluciones y NC' },
            { key: 'hasCRM', label: 'CRM', desc: 'Gestión de clientes' },
            { key: 'hasCreditAccount', label: 'Cta. Corriente', desc: 'Ventas a crédito' },
            { key: 'hasFinancialReports', label: 'Financiero', desc: 'Reportes P&L y márgenes' },
            { key: 'hasAutoPurchases', label: 'Pedidos Auto', desc: 'Pedidos automáticos a proveedores' },
            { key: 'hasNotifications', label: 'Notificaciones', desc: 'Alertas y notificaciones' },
            { key: 'hasBarcodeScanner', label: 'Escáner', desc: 'Código de barras en POS' },
            { key: 'hasPaymentGateway', label: 'Cobranzas', desc: 'MercadoPago y links de pago' },
            { key: 'hasEcommerce', label: 'E-commerce', desc: 'Tiendanube / Mercado Libre' },
            { key: 'hasAppointments', label: 'Turnos', desc: 'Agenda y turnos' },
            { key: 'hasMobileApp', label: 'App Móvil', desc: 'PWA para empleados' },
            { key: 'hasLiveDashboard', label: 'Panel en Vivo', desc: 'Dashboard tiempo real' },
          ].map((mod) => (
            <button
              key={mod.key}
              onClick={() => toggleModule(mod.key)}
              className={`flex items-start gap-3 p-3 rounded-xl border text-left transition-all ${
                modules[mod.key]
                  ? 'bg-gold/10 border-gold/25 text-gold'
                  : 'bg-navy border-gold/10 text-ivory/30 hover:text-ivory/50 hover:border-gold/15'
              }`}
            >
              <div
                className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 mt-0.5 transition-colors ${
                  modules[mod.key]
                    ? 'bg-gold border-gold'
                    : 'border-ivory/20'
                }`}
              >
                {modules[mod.key] && (
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                    <path d="M2 5l2 2 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-navy" />
                  </svg>
                )}
              </div>
              <div>
                <p className="text-sm font-medium">{mod.label}</p>
                <p className="text-[10px] opacity-60">{mod.desc}</p>
              </div>
            </button>
          ))}
        </div>
        <button
          onClick={handleSaveSubscription}
          disabled={saving}
          className="mt-4 flex items-center gap-2 px-4 py-2 bg-gold/90 hover:bg-gold text-navy font-semibold text-sm rounded-lg transition-colors disabled:opacity-40"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Guardando...' : 'Guardar suscripción'}
        </button>
      </div>

      {/* Last sales */}
      {tenant.lastSales.length > 0 && (
        <div className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gold/10">
            <h2 className="text-sm font-semibold text-ivory/80 flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-ivory/40" />
              Últimas ventas
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gold/5">
                  <th className="text-left px-5 py-2 text-ivory/40 font-medium text-xs">ID</th>
                  <th className="text-left px-5 py-2 text-ivory/40 font-medium text-xs">Total</th>
                  <th className="text-left px-5 py-2 text-ivory/40 font-medium text-xs">Método</th>
                  <th className="text-left px-5 py-2 text-ivory/40 font-medium text-xs">Fecha</th>
                </tr>
              </thead>
              <tbody>
                {tenant.lastSales.map((s) => (
                  <tr key={s.id} className="border-b border-gold/5">
                    <td className="px-5 py-2 text-ivory/30 text-xs font-mono">{s.id.slice(-8)}</td>
                    <td className="px-5 py-2 text-ivory/60 text-xs">{formatCurrency(s.total)}</td>
                    <td className="px-5 py-2 text-ivory/40 text-xs">{s.paymentMethod}</td>
                    <td className="px-5 py-2 text-ivory/40 text-xs">{new Date(s.createdAt).toLocaleDateString('es-AR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </motion.div>
  );
}
