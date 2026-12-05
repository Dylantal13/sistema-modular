'use client';

import { useState, useEffect } from 'react';
import {
  Package, Plus, Pencil, Trash2, Loader2, X, Save, RefreshCw, Users,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';
import { clsx } from 'clsx';
import { toast } from 'sonner';

interface Plan {
  id: string;
  name: string;
  description: string | null;
  monthlyPrice: number;
  annualPrice: number;
  maxUsers: number;
  isActive: boolean;
  sortOrder: number;
  isDefault: boolean;
  tenantCount?: number;
  hasPOS: boolean; hasBilling: boolean; hasStats: boolean; hasCashRegister: boolean;
  hasSuppliers: boolean; hasExpenses: boolean; hasQuotes: boolean; hasReturns: boolean;
  hasCRM: boolean; hasCreditAccount: boolean; hasFinancialReports: boolean; hasAutoPurchases: boolean;
  hasNotifications: boolean; hasBarcodeScanner: boolean; hasPaymentGateway: boolean; hasEcommerce: boolean;
  hasAppointments: boolean; hasMobileApp: boolean; hasLiveDashboard: boolean;
  hasWhatsapp: boolean; hasExpiry: boolean; hasMenu: boolean;
}

const FEATURE_FLAGS = [
  { key: 'hasPOS', label: 'POS y Ventas' },
  { key: 'hasMenu', label: 'Carta Digital QR' },
  { key: 'hasStats', label: 'Estadísticas' },
  { key: 'hasCashRegister', label: 'Control de Caja' },
  { key: 'hasBilling', label: 'Facturación ARCA' },
  { key: 'hasSuppliers', label: 'Proveedores y Compras' },
  { key: 'hasExpenses', label: 'Gastos Operativos' },
  { key: 'hasQuotes', label: 'Cotizaciones' },
  { key: 'hasReturns', label: 'Devoluciones' },
  { key: 'hasCRM', label: 'CRM / Clientes' },
  { key: 'hasCreditAccount', label: 'Cuenta Corriente' },
  { key: 'hasFinancialReports', label: 'Reportes Financieros' },
  { key: 'hasAutoPurchases', label: 'Pedidos Automáticos' },
  { key: 'hasNotifications', label: 'Notificaciones' },
  { key: 'hasBarcodeScanner', label: 'Escáner Cód. Barras' },
  { key: 'hasPaymentGateway', label: 'Pasarela de Pagos' },
  { key: 'hasEcommerce', label: 'E-commerce' },
  { key: 'hasAppointments', label: 'Turnos / Agenda' },
  { key: 'hasMobileApp', label: 'App Móvil PWA' },
  { key: 'hasLiveDashboard', label: 'Dashboard en Vivo' },
  { key: 'hasWhatsapp', label: 'WhatsApp' },
  { key: 'hasExpiry', label: 'Vencimientos' },
];

const defaultPlan = (): Omit<Plan, 'id' | 'tenantCount'> => ({
  name: '', description: '', monthlyPrice: 0, annualPrice: 0, maxUsers: 5,
  isActive: true, sortOrder: 0, isDefault: false,
  hasPOS: false, hasBilling: false, hasStats: false, hasCashRegister: false,
  hasSuppliers: false, hasExpenses: false, hasQuotes: false, hasReturns: false,
  hasCRM: false, hasCreditAccount: false, hasFinancialReports: false, hasAutoPurchases: false,
  hasNotifications: false, hasBarcodeScanner: false, hasPaymentGateway: false, hasEcommerce: false,
  hasAppointments: false, hasMobileApp: false, hasLiveDashboard: false,
  hasWhatsapp: false, hasExpiry: false, hasMenu: false,
});

export default function PlatformPlansPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [form, setForm] = useState<Omit<Plan, 'id' | 'tenantCount'>>(defaultPlan());
  const [saving, setSaving] = useState(false);

  const loadPlans = async () => {
    setLoading(true);
    try {
      const { data } = await platformApi.get('/platform/plans');
      setPlans(data || []);
    } catch {
      toast.error('Error al cargar planes');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadPlans(); }, []);

  const openCreate = () => {
    setEditingPlan(null);
    setForm(defaultPlan());
    setModalOpen(true);
  };

  const openEdit = (plan: Plan) => {
    setEditingPlan(plan);
    setForm({
      name: plan.name,
      description: plan.description ?? '',
      monthlyPrice: Number(plan.monthlyPrice || 0),
      annualPrice: Number(plan.annualPrice || 0),
      maxUsers: Number(plan.maxUsers || 5),
      isActive: plan.isActive,
      sortOrder: Number(plan.sortOrder || 0),
      isDefault: plan.isDefault,
      hasPOS: !!plan.hasPOS, hasBilling: !!plan.hasBilling, hasStats: !!plan.hasStats,
      hasCashRegister: !!plan.hasCashRegister, hasSuppliers: !!plan.hasSuppliers,
      hasExpenses: !!plan.hasExpenses, hasQuotes: !!plan.hasQuotes, hasReturns: !!plan.hasReturns,
      hasCRM: !!plan.hasCRM, hasCreditAccount: !!plan.hasCreditAccount,
      hasFinancialReports: !!plan.hasFinancialReports, hasAutoPurchases: !!plan.hasAutoPurchases,
      hasNotifications: !!plan.hasNotifications, hasBarcodeScanner: !!plan.hasBarcodeScanner,
      hasPaymentGateway: !!plan.hasPaymentGateway, hasEcommerce: !!plan.hasEcommerce,
      hasAppointments: !!plan.hasAppointments, hasMobileApp: !!plan.hasMobileApp,
      hasLiveDashboard: !!plan.hasLiveDashboard, hasWhatsapp: !!plan.hasWhatsapp,
      hasExpiry: !!plan.hasExpiry, hasMenu: !!plan.hasMenu,
    });
    setModalOpen(true);
  };

  const setAllFlags = (val: boolean) => {
    const next: any = { ...form };
    for (const f of FEATURE_FLAGS) next[f.key] = val;
    setForm(next);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('El nombre del plan es obligatorio');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        name: form.name.trim(),
        description: form.description?.trim() || null,
        monthlyPrice: Number(form.monthlyPrice) || 0,
        annualPrice: Number(form.annualPrice) || 0,
        maxUsers: Math.max(1, Number(form.maxUsers) || 1),
        sortOrder: Number(form.sortOrder) || 0,
      };
      if (editingPlan) {
        await platformApi.put(`/platform/plans/${editingPlan.id}`, payload);
        toast.success('Plan actualizado');
      } else {
        await platformApi.post('/platform/plans', payload);
        toast.success('Plan creado');
      }
      setModalOpen(false);
      loadPlans();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al guardar el plan');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (plan: Plan) => {
    if (!confirm(`¿Eliminar el plan "${plan.name}"? No se puede deshacer.`)) return;
    try {
      await platformApi.delete(`/platform/plans/${plan.id}`);
      toast.success('Plan eliminado');
      loadPlans();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'No se puede eliminar (hay clientes usando este plan)');
    }
  };

  const handleSync = async (planId: string) => {
    if (!confirm('Esto actualizará los módulos de TODOS los clientes asignados a este plan. ¿Continuar?')) return;
    try {
      const { data } = await platformApi.post(`/platform/plans/${planId}/sync`);
      toast.success(`${data.syncedTenants} cliente(s) sincronizados`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al sincronizar');
    }
  };

  const formatPrice = (p: number) =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(p).replace(/\s/g, '');

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ivory flex items-center gap-2">
            <Package className="w-5 h-5 text-gold" /> Gestión de Planes
          </h1>
          <p className="text-sm text-ivory/50 mt-0.5">
            Creá planes personalizados (ej: Solo Carta QR, POS Básico, Full) y sincronizalos con tus clientes
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gold hover:bg-gold-light text-navy text-sm font-bold rounded-xl transition-colors"
        >
          <Plus className="w-4 h-4" /> Nuevo Plan
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-6 h-6 text-gold animate-spin" />
        </div>
      ) : plans.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-2 bg-navy-light border border-gold/10 rounded-2xl">
          <Package className="w-10 h-10 text-ivory/20" />
          <p className="text-sm text-ivory/40">No hay planes creados todavía</p>
          <button onClick={openCreate} className="text-sm text-gold hover:text-gold-light transition-colors">
            Crear el primer plan
          </button>
        </div>
      ) : (
        <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gold/10 text-xs text-ivory/45 uppercase tracking-wider">
                  <th className="text-left px-5 py-3 font-medium">Plan</th>
                  <th className="text-right px-5 py-3 font-medium">Mensual</th>
                  <th className="text-right px-5 py-3 font-medium">Anual</th>
                  <th className="text-center px-5 py-3 font-medium">Clientes</th>
                  <th className="text-center px-5 py-3 font-medium">Usuarios</th>
                  <th className="text-center px-5 py-3 font-medium">Módulos</th>
                  <th className="text-center px-5 py-3 font-medium">Estado</th>
                  <th className="text-right px-5 py-3 font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => {
                  const moduleCount = FEATURE_FLAGS.filter((f) => (plan as any)[f.key]).length;
                  return (
                    <tr key={plan.id} className="border-b border-gold/5 hover:bg-white/[3%] transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="text-ivory font-semibold">{plan.name}</p>
                        {plan.description && (
                          <p className="text-xs text-ivory/45 mt-0.5">{plan.description}</p>
                        )}
                        {plan.isDefault && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 bg-gold/15 text-gold text-[10px] font-semibold rounded">
                            Default
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right text-ivory font-semibold tabular-nums">
                        {formatPrice(plan.monthlyPrice)}
                      </td>
                      <td className="px-5 py-3.5 text-right text-ivory/60 tabular-nums">
                        {formatPrice(plan.annualPrice)}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span className="inline-flex items-center gap-1 text-xs text-ivory/70">
                          <Users className="w-3.5 h-3.5 text-ivory/40" />
                          {plan.tenantCount ?? 0}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-center text-ivory/60">
                        {plan.maxUsers >= 999 ? 'Ilimitado' : plan.maxUsers}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span className="inline-block px-2 py-0.5 bg-gold/10 text-gold text-xs rounded-lg font-semibold">
                          {moduleCount} / {FEATURE_FLAGS.length}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span className={clsx(
                          'inline-block px-2 py-0.5 rounded-lg text-xs font-semibold',
                          plan.isActive
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : 'bg-red-500/10 text-red-400 border border-red-500/20',
                        )}>
                          {plan.isActive ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => handleSync(plan.id)}
                            title="Sincronizar clientes en este plan"
                            className="p-1.5 text-ivory/40 hover:text-gold transition-colors"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openEdit(plan)}
                            title="Editar plan"
                            className="p-1.5 text-ivory/40 hover:text-ivory transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(plan)}
                            title="Eliminar plan"
                            className="p-1.5 text-ivory/40 hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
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

      {modalOpen && (
        <>
          <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm" onClick={() => setModalOpen(false)} />
          <div className="fixed inset-0 z-[101] flex items-center justify-center p-4">
            <div className="bg-navy border border-gold/20 rounded-3xl p-6 max-w-2xl w-full max-h-[88vh] overflow-y-auto shadow-2xl">
              <div className="flex items-center justify-between mb-5">
                <h3 className="text-lg font-bold text-ivory">
                  {editingPlan ? `Editar ${editingPlan.name}` : 'Nuevo Plan'}
                </h3>
                <button onClick={() => setModalOpen(false)} className="p-1 text-ivory/40 hover:text-ivory">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs text-ivory/50">Nombre *</label>
                    <input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Ej: Solo Carta Digital"
                      className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory mt-1 outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-ivory/50">Descripción</label>
                    <input
                      value={form.description || ''}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      placeholder="Breve detalle del plan"
                      className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory mt-1 outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-ivory/50">Precio Mensual (ARS)</label>
                    <input
                      type="number"
                      min={0}
                      value={form.monthlyPrice}
                      onChange={(e) => setForm({ ...form, monthlyPrice: Number(e.target.value) })}
                      className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory mt-1 outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-ivory/50">Precio Anual (ARS)</label>
                    <input
                      type="number"
                      min={0}
                      value={form.annualPrice}
                      onChange={(e) => setForm({ ...form, annualPrice: Number(e.target.value) })}
                      className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory mt-1 outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-ivory/50">Max Usuarios</label>
                    <input
                      type="number"
                      min={1}
                      value={form.maxUsers}
                      onChange={(e) => setForm({ ...form, maxUsers: Number(e.target.value) })}
                      className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory mt-1 outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-ivory/50">Orden</label>
                    <input
                      type="number"
                      value={form.sortOrder}
                      onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })}
                      className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory mt-1 outline-none focus:border-gold/50"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-6">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                      className="w-4 h-4 rounded accent-gold"
                    />
                    <span className="text-sm text-ivory/70">Plan activo</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isDefault}
                      onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
                      className="w-4 h-4 rounded accent-gold"
                    />
                    <span className="text-sm text-ivory/70">Plan por defecto</span>
                  </label>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-sm font-semibold text-ivory">Módulos incluidos ({FEATURE_FLAGS.filter((f) => (form as any)[f.key]).length})</h4>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setAllFlags(true)}
                        className="text-xs px-2.5 py-1 rounded-lg bg-gold/10 text-gold hover:bg-gold/20"
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        onClick={() => setAllFlags(false)}
                        className="text-xs px-2.5 py-1 rounded-lg bg-white/5 text-ivory/60 hover:bg-white/10"
                      >
                        Ninguno
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {FEATURE_FLAGS.map(({ key, label }) => (
                      <label
                        key={key}
                        className={clsx(
                          'flex items-center gap-2 cursor-pointer p-2.5 rounded-xl border transition-colors',
                          (form as any)[key]
                            ? 'bg-gold/10 border-gold/25 text-ivory'
                            : 'bg-white/[2%] border-gold/5 text-ivory/40 hover:text-ivory/70',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={(form as any)[key] === true}
                          onChange={(e) => setForm({ ...form, [key]: e.target.checked } as any)}
                          className="w-4 h-4 rounded accent-gold"
                        />
                        <span className="text-xs font-medium">{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-gold/10">
                <button
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                  className="px-4 py-2 bg-white/5 border border-gold/10 text-ivory/60 text-sm rounded-xl hover:bg-white/10 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex items-center gap-2 px-5 py-2 bg-gold text-navy text-sm font-bold rounded-xl hover:bg-gold-light disabled:opacity-40 transition-colors"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {editingPlan ? 'Actualizar' : 'Crear'} Plan
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
