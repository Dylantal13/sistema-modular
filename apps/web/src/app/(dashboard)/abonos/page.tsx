'use client';

import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarCheck, Plus, Search, AlertTriangle, CheckCircle2, Clock,
  DollarSign, MessageCircle, X, Save, Loader2, History, Pause, Play, Trash2, Pencil,
  Layers, UserCheck, ShieldAlert,
} from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface ClientOption {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
}

interface PaymentRecord {
  id: string;
  amount: number;
  periodLabel: string;
  paymentMethod: string;
  paidAt: string;
  notes: string | null;
}

interface SubscriptionPlanItem {
  id: string;
  name: string;
  description: string | null;
  amount: number;
  frequency: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
  weeklyLimit: number | null;
  monthlyLimit: number | null;
  _count?: { subscriptions: number };
}

interface AttendanceRecord {
  id: string;
  checkedInAt: string;
  notes: string | null;
}

interface ClientSub {
  id: string;
  clientId: string;
  planId?: string | null;
  name: string;
  amount: number;
  billingDay: number;
  frequency: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
  weeklyLimit?: number | null;
  monthlyLimit?: number | null;
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED';
  nextDueDate: string;
  lastPaidAt: string | null;
  alertDaysBefore: number;
  notes: string | null;
  dueStatus: 'OVERDUE' | 'DUE_SOON' | 'UP_TO_DATE' | 'PAUSED' | 'CANCELLED';
  daysUntilDue: number | null;
  weekCheckIns?: number;
  monthCheckIns?: number;
  checkedInToday?: boolean;
  lastCheckInAt?: string | null;
  client: ClientOption;
  payments: PaymentRecord[];
}

interface Summary {
  totalActive: number;
  overdueCount: number;
  dueSoonCount: number;
  monthlyRecurring: number;
}

const fmt = (v: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(v);

const FREQ_LABEL: Record<string, string> = {
  MONTHLY: 'Mensual',
  QUARTERLY: 'Trimestral',
  ANNUAL: 'Anual',
};

const DUE_BADGE: Record<string, { label: string; cls: string }> = {
  OVERDUE:    { label: 'Vencido',    cls: 'bg-red-500/15 text-red-300 border-red-500/30' },
  DUE_SOON:   { label: 'Por vencer', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  UP_TO_DATE: { label: 'Al día',     cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  PAUSED:     { label: 'Pausado',    cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
  CANCELLED:  { label: 'Cancelado',  cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' },
};

export default function AbonosPage() {
  const [activeTab, setActiveTab] = useState<'subs' | 'plans'>('subs');
  const [subs, setSubs] = useState<ClientSub[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [summary, setSummary] = useState<Summary>({ totalActive: 0, overdueCount: 0, dueSoonCount: 0, monthlyRecurring: 0 });
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Create / Edit Abono modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClientSub | null>(null);
  const [saving, setSaving] = useState(false);
  const [planSuggestOpen, setPlanSuggestOpen] = useState(false);
  const [form, setForm] = useState({
    clientId: '',
    planId: '',
    name: '',
    amount: '',
    billingDay: '10',
    frequency: 'MONTHLY' as 'MONTHLY' | 'QUARTERLY' | 'ANNUAL',
    weeklyLimit: '',
    monthlyLimit: '',
    nextDueDate: new Date().toISOString().slice(0, 10),
    alertDaysBefore: '5',
    notes: '',
  });

  // Plan ABM modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlanItem | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [planForm, setPlanForm] = useState({
    name: '',
    description: '',
    amount: '',
    frequency: 'MONTHLY' as 'MONTHLY' | 'QUARTERLY' | 'ANNUAL',
    weeklyLimit: '',
    monthlyLimit: '',
  });

  // Attendance / Check-in modal
  const [checkInSub, setCheckInSub] = useState<ClientSub | null>(null);
  const [attendances, setAttendances] = useState<AttendanceRecord[]>([]);
  const [loadingAtt, setLoadingAtt] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkInNotes, setCheckInNotes] = useState('');

  // Pay modal
  const [payingSub, setPayingSub] = useState<ClientSub | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'TRANSFER' | 'CASH' | 'CARD'>('TRANSFER');
  const [payNotes, setPayNotes] = useState('');
  const [paying, setPaying] = useState(false);

  // History modal
  const [historySub, setHistorySub] = useState<ClientSub | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ filter });
      if (search.trim()) params.set('search', search.trim());
      const [subRes, cliRes, planRes] = await Promise.all([
        api.get(`/abonos?${params.toString()}`),
        api.get('/clients?limit=200'),
        api.get<SubscriptionPlanItem[]>('/abonos/plans').catch(() => ({ data: [] as SubscriptionPlanItem[] })),
      ]);
      setSubs(subRes.data.subscriptions || []);
      setSummary(subRes.data.summary || { totalActive: 0, overdueCount: 0, dueSoonCount: 0, monthlyRecurring: 0 });
      setClients(cliRes.data.clients || []);
      setPlans(Array.isArray(planRes.data) ? planRes.data : []);
    } catch {
      toast.error('Error al cargar abonos y cuotas');
    } finally {
      setLoading(false);
    }
  }, [filter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      clientId: clients[0]?.id ?? '',
      planId: '',
      name: '',
      amount: '',
      billingDay: '10',
      frequency: 'MONTHLY',
      weeklyLimit: '',
      monthlyLimit: '',
      nextDueDate: new Date().toISOString().slice(0, 10),
      alertDaysBefore: '5',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (s: ClientSub) => {
    setEditing(s);
    setForm({
      clientId: s.clientId,
      planId: s.planId ?? '',
      name: s.name,
      amount: String(s.amount),
      billingDay: String(s.billingDay),
      frequency: s.frequency,
      weeklyLimit: s.weeklyLimit ? String(s.weeklyLimit) : '',
      monthlyLimit: s.monthlyLimit ? String(s.monthlyLimit) : '',
      nextDueDate: String(s.nextDueDate).slice(0, 10),
      alertDaysBefore: String(s.alertDaysBefore),
      notes: s.notes ?? '',
    });
    setModalOpen(true);
  };

  const selectCatalogPlan = (plan: SubscriptionPlanItem) => {
    setForm((prev) => ({
      ...prev,
      planId: plan.id,
      name: plan.name,
      amount: String(plan.amount),
      frequency: plan.frequency,
      weeklyLimit: plan.weeklyLimit ? String(plan.weeklyLimit) : '',
      monthlyLimit: plan.monthlyLimit ? String(plan.monthlyLimit) : '',
    }));
    setPlanSuggestOpen(false);
  };

  const openCreatePlan = () => {
    setEditingPlan(null);
    setPlanForm({ name: '', description: '', amount: '', frequency: 'MONTHLY', weeklyLimit: '', monthlyLimit: '' });
    setPlanModalOpen(true);
  };

  const openEditPlan = (p: SubscriptionPlanItem) => {
    setEditingPlan(p);
    setPlanForm({
      name: p.name,
      description: p.description ?? '',
      amount: String(p.amount),
      frequency: p.frequency,
      weeklyLimit: p.weeklyLimit ? String(p.weeklyLimit) : '',
      monthlyLimit: p.monthlyLimit ? String(p.monthlyLimit) : '',
    });
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlan(true);
    try {
      const payload = {
        name: planForm.name.trim(),
        description: planForm.description.trim() || null,
        amount: Number(planForm.amount),
        frequency: planForm.frequency,
        weeklyLimit: planForm.weeklyLimit ? Number(planForm.weeklyLimit) : null,
        monthlyLimit: planForm.monthlyLimit ? Number(planForm.monthlyLimit) : null,
      };
      if (editingPlan) {
        await api.patch(`/abonos/plans/${editingPlan.id}`, payload);
        toast.success('Plan actualizado');
      } else {
        await api.post('/abonos/plans', payload);
        toast.success('Plan agregado al catálogo');
      }
      setPlanModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar el plan');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleDeletePlan = async (p: SubscriptionPlanItem) => {
    if (!(await confirmDialog({ title: 'Eliminar plan', message: `¿Eliminar el plan "${p.name}" del catálogo? Los abonos ya asignados no se borrarán.`, confirmLabel: 'Eliminar' }))) return;
    try {
      await api.delete(`/abonos/plans/${p.id}`);
      toast.success('Plan eliminado del catálogo');
      loadData();
    } catch {
      toast.error('Error al eliminar plan');
    }
  };

  const openCheckInModal = async (s: ClientSub) => {
    setCheckInSub(s);
    setCheckInNotes('');
    setLoadingAtt(true);
    try {
      const { data } = await api.get<AttendanceRecord[]>(`/abonos/${s.id}/attendances`);
      setAttendances(Array.isArray(data) ? data : []);
    } catch {
      setAttendances([]);
    } finally {
      setLoadingAtt(false);
    }
  };

  const handleCheckIn = async () => {
    if (!checkInSub) return;
    setCheckingIn(true);
    try {
      const { data } = await api.post(`/abonos/${checkInSub.id}/check-in`, { notes: checkInNotes || undefined });
      if (data.warnings?.length > 0) {
        toast.warning(`Ingreso registrado con aviso: ${data.warnings.join(' · ')}`);
      } else {
        toast.success(`Check-in registrado para ${checkInSub.client.name}`);
      }
      setCheckInNotes('');
      const attRes = await api.get<AttendanceRecord[]>(`/abonos/${checkInSub.id}/attendances`);
      setAttendances(Array.isArray(attRes.data) ? attRes.data : []);
      setCheckInSub((prev) =>
        prev
          ? {
              ...prev,
              weekCheckIns: data.weekCheckIns,
              monthCheckIns: data.monthCheckIns,
              checkedInToday: true,
            }
          : null,
      );
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al registrar asistencia');
    } finally {
      setCheckingIn(false);
    }
  };

  const handleDeleteAttendance = async (attendanceId: string) => {
    if (!checkInSub) return;
    try {
      await api.delete(`/abonos/attendances/${attendanceId}`);
      setAttendances((prev) => prev.filter((a) => a.id !== attendanceId));
      toast.success('Asistencia eliminada');
      loadData();
    } catch {
      toast.error('No se pudo eliminar');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        clientId: form.clientId,
        planId: form.planId || null,
        name: form.name.trim(),
        amount: Number(form.amount),
        billingDay: Number(form.billingDay) || 1,
        frequency: form.frequency,
        weeklyLimit: form.weeklyLimit ? Number(form.weeklyLimit) : null,
        monthlyLimit: form.monthlyLimit ? Number(form.monthlyLimit) : null,
        nextDueDate: form.nextDueDate,
        alertDaysBefore: Number(form.alertDaysBefore) || 5,
        notes: form.notes.trim() || null,
        autoCreatePlan: true,
      };
      if (editing) {
        await api.patch(`/abonos/${editing.id}`, payload);
        toast.success('Abono actualizado');
      } else {
        await api.post('/abonos', payload);
        toast.success('Abono creado');
      }
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar abono');
    } finally {
      setSaving(false);
    }
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingSub) return;
    setPaying(true);
    try {
      await api.post(`/abonos/${payingSub.id}/pay`, {
        amount: payAmount ? Number(payAmount) : payingSub.amount,
        paymentMethod: payMethod,
        notes: payNotes.trim() || null,
      });
      toast.success(`Pago registrado para ${payingSub.client.name}. Próximo vencimiento actualizado.`);
      setPayingSub(null);
      setPayNotes('');
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al registrar el pago');
    } finally {
      setPaying(false);
    }
  };

  const togglePause = async (s: ClientSub) => {
    try {
      const nextStatus = s.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
      await api.patch(`/abonos/${s.id}`, { status: nextStatus });
      toast.success(nextStatus === 'PAUSED' ? 'Abono pausado' : 'Abono reactivado');
      loadData();
    } catch {
      toast.error('Error al cambiar estado');
    }
  };

  const handleDelete = async (s: ClientSub) => {
    if (!(await confirmDialog({ title: 'Eliminar abono', message: `¿Eliminar el abono "${s.name}" de ${s.client.name}?`, confirmLabel: 'Eliminar' }))) return;
    try {
      await api.delete(`/abonos/${s.id}`);
      toast.success('Abono eliminado');
      loadData();
    } catch {
      toast.error('Error al eliminar');
    }
  };

  const buildWhatsappUrl = (s: ClientSub) => {
    const cleanPhone = (s.client.phone || '').replace(/\D/g, '');
    const dueStr = new Date(s.nextDueDate).toLocaleDateString('es-AR');
    const statusText = s.dueStatus === 'OVERDUE'
      ? `venció el ${dueStr}`
      : `vence el ${dueStr}`;
    const msg = `Hola ${s.client.name}! Te recordamos que tu cuota de "${s.name}" por ${fmt(s.amount)} ${statusText}. ¡Muchas gracias!`;
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
  };

  const alertSubs = subs.filter((s) => s.dueStatus === 'OVERDUE' || s.dueStatus === 'DUE_SOON');

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
            <CalendarCheck className="w-5 h-5 text-gold" /> Abonos y Cuotas Mensuales
          </h1>
          <p className="text-sm text-ivory/50 mt-0.5">
            Controlá vencimientos, cobros recurrentes y avisos a clientes de servicios
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex p-1 rounded-xl bg-navy-light border border-ivory/10">
            <button
              type="button"
              onClick={() => setActiveTab('subs')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${activeTab === 'subs' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'}`}
            >
              Abonos ({subs.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('plans')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${activeTab === 'plans' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'}`}
            >
              <Layers className="w-3.5 h-3.5" /> Catálogo de Planes ({plans.length})
            </button>
          </div>
          {activeTab === 'plans' ? (
            <button
              onClick={openCreatePlan}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gold hover:bg-gold-light text-navy font-bold text-sm rounded-xl transition-colors"
            >
              <Plus className="w-4 h-4" /> Nuevo Plan
            </button>
          ) : (
            <button
              onClick={openCreate}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gold hover:bg-gold-light text-navy font-bold text-sm rounded-xl transition-colors"
            >
              <Plus className="w-4 h-4" /> Nuevo Abono
            </button>
          )}
        </div>
      </div>

      {activeTab === 'plans' ? (
        <div className="space-y-4">
          <div className="bg-navy-light border border-gold/15 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-sm font-bold text-ivory">Planes reutilizables</h2>
                <p className="text-xs text-ivory/50">Definí precios, frecuencia y límite de clases (ej. 3x semana o Pase Libre) para reutilizar al crear abonos.</p>
              </div>
            </div>
            {plans.length === 0 ? (
              <div className="text-center py-12 space-y-2">
                <Layers className="w-9 h-9 text-ivory/20 mx-auto" />
                <p className="text-sm text-ivory/45">Todavía no creaste planes en el catálogo.</p>
                <button onClick={openCreatePlan} className="px-4 py-2 rounded-xl bg-gold/15 border border-gold/30 text-gold text-xs font-semibold">
                  Crear primer plan
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {plans.map((p) => (
                  <div key={p.id} className="rounded-2xl bg-navy border border-ivory/10 hover:border-gold/30 p-4 flex flex-col justify-between gap-3 transition-colors">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-ivory">{p.name}</h3>
                        <span className="text-sm font-extrabold text-gold tabular-nums">{fmt(p.amount)}</span>
                      </div>
                      {p.description && <p className="text-xs text-ivory/50 mt-1">{p.description}</p>}
                      <div className="flex flex-wrap gap-1.5 mt-3">
                        <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-ivory/10 text-[11px] text-ivory/70">
                          {FREQ_LABEL[p.frequency]}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-gold/10 border border-gold/25 text-[11px] text-gold font-medium">
                          {p.weeklyLimit ? `${p.weeklyLimit}x semana` : p.monthlyLimit ? `${p.monthlyLimit}x mes` : 'Pase Libre'}
                        </span>
                        {p._count && (
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-[11px] text-emerald-300">
                            {p._count.subscriptions} cliente(s)
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-ivory/10">
                      <button
                        onClick={() => openEditPlan(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-gold/15 text-xs text-ivory/70 hover:text-gold"
                      >
                        <Pencil className="w-3 h-3" /> Editar
                      </button>
                      <button
                        onClick={() => handleDeletePlan(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-xs text-red-400"
                      >
                        <Trash2 className="w-3 h-3" /> Eliminar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-gold/10 border border-gold/25 rounded-2xl p-4">
          <DollarSign className="w-4 h-4 text-gold mb-1.5" />
          <p className="text-xl font-bold text-gold">{fmt(summary.monthlyRecurring)}</p>
          <p className="text-xs text-ivory/50">Recurrente mensual est.</p>
        </div>
        <div className="bg-navy-light border border-gold/10 rounded-2xl p-4">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 mb-1.5" />
          <p className="text-xl font-bold text-ivory">{summary.totalActive}</p>
          <p className="text-xs text-ivory/50">Abonos activos</p>
        </div>
        <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4">
          <Clock className="w-4 h-4 text-amber-400 mb-1.5" />
          <p className="text-xl font-bold text-amber-300">{summary.dueSoonCount}</p>
          <p className="text-xs text-ivory/50">Por vencer pronto</p>
        </div>
        <div className="bg-red-500/10 border border-red-500/25 rounded-2xl p-4">
          <AlertTriangle className="w-4 h-4 text-red-400 mb-1.5" />
          <p className="text-xl font-bold text-red-300">{summary.overdueCount}</p>
          <p className="text-xs text-ivory/50">Cuotas vencidas</p>
        </div>
      </div>

      {/* Alert Banner for overdue / due soon */}
      {alertSubs.length > 0 && filter === 'ALL' && (
        <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-200">
                Tenés {summary.overdueCount} vencido(s) y {summary.dueSoonCount} por vencer
              </p>
              <p className="text-xs text-ivory/55">
                Podés enviar un recordatorio por WhatsApp con un clic o registrar el cobro directamente.
              </p>
            </div>
          </div>
          <button
            onClick={() => setFilter(summary.overdueCount > 0 ? 'OVERDUE' : 'DUE_SOON')}
            className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-200 text-xs font-semibold whitespace-nowrap"
          >
            Ver alertas
          </button>
        </div>
      )}

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'ALL', label: 'Todos' },
            { id: 'OVERDUE', label: 'Vencidos' },
            { id: 'DUE_SOON', label: 'Por vencer' },
            { id: 'UP_TO_DATE', label: 'Al día' },
            { id: 'PAUSED', label: 'Pausados' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                filter === f.id
                  ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                  : 'bg-navy-light text-ivory/70 border-ivory/20 hover:border-indigo-500/45 hover:text-ivory'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/35" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente o abono..."
            className="w-full pl-9 pr-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory placeholder:text-ivory/30 focus:outline-none focus:border-gold/50"
          />
        </div>
      </div>

      {/* Lista responsive: Tarjetas en mobile + Tabla en escritorio */}
      <div className="md:bg-navy-light md:border md:border-gold/10 md:rounded-2xl overflow-hidden">
        {/* Vista mobile en tarjetas */}
        <div className="md:hidden space-y-2.5">
          {loading ? (
            <div className="bg-navy-light border border-gold/10 rounded-2xl py-10 flex items-center justify-center">
              <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin" />
            </div>
          ) : subs.length === 0 ? (
            <div className="bg-navy-light border border-gold/10 rounded-2xl px-4 py-10 text-center text-ivory/45 text-xs">
              No hay abonos registrados con este filtro. Creá el primero con &quot;Nuevo Abono&quot;.
            </div>
          ) : (
            subs.map((s) => {
              const badge = DUE_BADGE[s.dueStatus] ?? DUE_BADGE.UP_TO_DATE;
              return (
                <div key={`mob-${s.id}`} className="bg-navy-light border border-ivory/15 rounded-2xl p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-ivory truncate">{s.client.name}</p>
                      <p className="text-xs text-ivory/50 truncate">
                        {s.name} · {FREQ_LABEL[s.frequency]} (día {s.billingDay})
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-base font-extrabold text-gold tabular-nums">{fmt(s.amount)}</p>
                      <span className={`inline-flex px-2 py-0.5 text-[10px] rounded-lg border font-semibold mt-0.5 ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-ivory/60 pt-1.5 border-t border-ivory/10">
                    <span>
                      Vto: <strong className="text-ivory/85">{new Date(s.nextDueDate).toLocaleDateString('es-AR')}</strong>
                    </span>
                    <span className="tabular-nums">
                      {s.weeklyLimit
                        ? `${s.weekCheckIns ?? 0}/${s.weeklyLimit} sem`
                        : s.monthlyLimit
                          ? `${s.monthCheckIns ?? 0}/${s.monthlyLimit} mes`
                          : `Pase Libre (${s.monthCheckIns ?? 0} mes)`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1.5 flex-wrap pt-1">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => openCheckInModal(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-semibold"
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Check-in
                      </button>
                      <button
                        onClick={() => { setPayingSub(s); setPayAmount(String(s.amount)); }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold"
                      >
                        Cobrar
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      {s.client.phone && (
                        <a
                          href={buildWhatsappUrl(s)}
                          target="_blank"
                          rel="noreferrer"
                          title="Enviar recordatorio por WhatsApp"
                          className="p-1.5 rounded-lg bg-green-500/10 hover:bg-green-500/20 text-green-400 border border-green-500/20"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button onClick={() => setHistorySub(s)} title="Historial de pagos" className="p-1.5 rounded-lg bg-white/5 text-ivory/60 hover:text-ivory">
                        <History className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => openEdit(s)} title="Editar abono" className="p-1.5 rounded-lg bg-white/5 text-ivory/60 hover:text-gold">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => togglePause(s)} title={s.status === 'ACTIVE' ? 'Pausar' : 'Reactivar'} className="p-1.5 rounded-lg bg-white/5 text-ivory/60 hover:text-ivory">
                        {s.status === 'ACTIVE' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <button onClick={() => handleDelete(s)} title="Eliminar" className="p-1.5 rounded-lg bg-white/5 text-ivory/40 hover:text-red-400">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Vista escritorio en tabla */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10 text-xs text-ivory/45">
                <th className="text-left px-5 py-3 font-medium">Cliente / Abono</th>
                <th className="text-right px-5 py-3 font-medium">Cuota</th>
                <th className="text-left px-5 py-3 font-medium">Próximo Vencimiento</th>
                <th className="text-left px-5 py-3 font-medium">Asistencias</th>
                <th className="text-left px-5 py-3 font-medium">Estado</th>
                <th className="text-right px-5 py-3 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center">
                    <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" />
                  </td>
                </tr>
              ) : subs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-ivory/40 text-sm">
                    No hay abonos registrados con este filtro. Creá el primero con &quot;Nuevo Abono&quot;.
                  </td>
                </tr>
              ) : (
                subs.map((s) => {
                  const badge = DUE_BADGE[s.dueStatus] ?? DUE_BADGE.UP_TO_DATE;
                  return (
                    <tr key={s.id} className="border-b border-gold/5 hover:bg-white/[2%]">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-ivory">{s.client.name}</p>
                        <p className="text-xs text-ivory/50">
                          {s.name} · {FREQ_LABEL[s.frequency]} (día {s.billingDay})
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-right font-bold text-gold tabular-nums">
                        {fmt(s.amount)}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="text-xs text-ivory/80 font-medium">
                          {new Date(s.nextDueDate).toLocaleDateString('es-AR')}
                        </p>
                        {s.daysUntilDue !== null && (
                          <p className="text-[11px] text-ivory/40">
                            {s.daysUntilDue < 0
                              ? `Venció hace ${Math.abs(s.daysUntilDue)} día(s)`
                              : s.daysUntilDue === 0
                                ? 'Vence hoy'
                                : `En ${s.daysUntilDue} día(s)`}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <div className="text-xs">
                            <p className="text-ivory/80 font-semibold tabular-nums">
                              {s.weeklyLimit
                                ? `${s.weekCheckIns ?? 0}/${s.weeklyLimit} sem`
                                : s.monthlyLimit
                                  ? `${s.monthCheckIns ?? 0}/${s.monthlyLimit} mes`
                                  : `Pase Libre (${s.monthCheckIns ?? 0} mes)`}
                            </p>
                            {s.checkedInToday && (
                              <span className="text-[10px] text-emerald-400 font-medium">Ingresó hoy ✓</span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={`px-2 py-0.5 text-xs rounded-lg border font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            onClick={() => openCheckInModal(s)}
                            title="Registrar asistencia / check-in"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-semibold"
                          >
                            <UserCheck className="w-3.5 h-3.5" /> Check-in
                          </button>
                          <button
                            onClick={() => { setPayingSub(s); setPayAmount(String(s.amount)); }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold"
                          >
                            Cobrar
                          </button>
                          {s.client.phone && (
                            <a
                              href={buildWhatsappUrl(s)}
                              target="_blank"
                              rel="noreferrer"
                              title="Enviar recordatorio por WhatsApp"
                              className="p-1.5 rounded-lg bg-green-500/10 hover:bg-green-500/20 text-green-400 border border-green-500/20"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            onClick={() => setHistorySub(s)}
                            title="Historial de pagos"
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-ivory/60 hover:text-ivory"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => openEdit(s)}
                            title="Editar abono"
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-ivory/60 hover:text-gold"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => togglePause(s)}
                            title={s.status === 'ACTIVE' ? 'Pausar' : 'Reactivar'}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-ivory/60 hover:text-ivory"
                          >
                            {s.status === 'ACTIVE' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            onClick={() => handleDelete(s)}
                            title="Eliminar"
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/15 text-ivory/40 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
      </div>
        </>
      )}

      {/* Modal Crear/Editar Abono */}
      {modalOpen && (
        <>
          <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm" onClick={() => setModalOpen(false)} />
          <div className="fixed inset-0 z-[101] flex items-center justify-center p-4">
            <form
              onSubmit={handleSave}
              className="bg-navy border border-gold/20 rounded-3xl p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-ivory">
                  {editing ? 'Editar Abono' : 'Nuevo Abono / Cuota Mensual'}
                </h3>
                <button type="button" onClick={() => setModalOpen(false)} className="text-ivory/40 hover:text-ivory">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Cliente *</label>
                  <CustomSelect
                    disabled={!!editing}
                    value={form.clientId}
                    onChange={(val) => setForm({ ...form, clientId: val })}
                    placeholder="Seleccionar cliente..."
                    searchable
                    options={clients.map((c) => ({
                      value: c.id,
                      label: c.name,
                      sublabel: c.phone ?? undefined,
                    }))}
                  />
                </div>
                <div className="relative">
                  <label className="block text-xs text-ivory/50 mb-1">
                    Plan / Nombre del abono * <span className="text-gold/70">(elegí del catálogo o escribí uno nuevo)</span>
                  </label>
                  <input
                    required
                    value={form.name}
                    onFocus={() => setPlanSuggestOpen(true)}
                    onBlur={() => setTimeout(() => setPlanSuggestOpen(false), 160)}
                    onChange={(e) => setForm({ ...form, name: e.target.value, planId: '' })}
                    placeholder="Ej: Pase Libre Mensual, Clases 3x semana..."
                    className="w-full px-3 py-2.5 bg-navy-light border border-gold/20 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                  />
                  {planSuggestOpen && plans.length > 0 && (
                    <div className="absolute z-40 mt-1 w-full rounded-xl bg-navy-light border border-gold/25 shadow-2xl max-h-48 overflow-y-auto p-1">
                      {plans
                        .filter((p) => !form.name.trim() || p.name.toLowerCase().includes(form.name.toLowerCase()))
                        .map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onMouseDown={() => selectCatalogPlan(p)}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs hover:bg-gold/15 text-ivory"
                          >
                            <div>
                              <p className="font-semibold text-ivory">{p.name}</p>
                              <p className="text-[10px] text-ivory/45">
                                {FREQ_LABEL[p.frequency]} · {p.weeklyLimit ? `${p.weeklyLimit}x semana` : p.monthlyLimit ? `${p.monthlyLimit}x mes` : 'Pase Libre'}
                              </p>
                            </div>
                            <span className="font-bold text-gold tabular-nums">{fmt(p.amount)}</span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Monto de cuota (ARS) *</label>
                    <input
                      required
                      type="number"
                      min={1}
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: e.target.value })}
                      placeholder="25000"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Frecuencia</label>
                    <CustomSelect
                      value={form.frequency}
                      onChange={(val) => setForm({ ...form, frequency: val as any })}
                      options={[
                        { value: 'MONTHLY', label: 'Mensual' },
                        { value: 'QUARTERLY', label: 'Trimestral' },
                        { value: 'ANNUAL', label: 'Anual' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Límite semanal (vacío = Pase Libre)</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={form.weeklyLimit}
                      onChange={(e) => setForm({ ...form, weeklyLimit: e.target.value })}
                      placeholder="Ej: 3"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Límite mensual (opcional)</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={form.monthlyLimit}
                      onChange={(e) => setForm({ ...form, monthlyLimit: e.target.value })}
                      placeholder="Ej: 12"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Día de vencimiento (1-31)</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={form.billingDay}
                      onChange={(e) => setForm({ ...form, billingDay: e.target.value })}
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Próximo vencimiento *</label>
                    <input
                      required
                      type="date"
                      value={form.nextDueDate}
                      onChange={(e) => setForm({ ...form, nextDueDate: e.target.value })}
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Avisar cuántos días antes del vencimiento</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={form.alertDaysBefore}
                    onChange={(e) => setForm({ ...form, alertDaysBefore: e.target.value })}
                    className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Notas (opcional)</label>
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50 resize-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-gold/10">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl bg-white/5 text-ivory/60 text-sm">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-40"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {editing ? 'Guardar' : 'Crear Abono'}
                </button>
              </div>
            </form>
          </div>
        </>
      )}

      {/* Modal Cobrar Cuota */}
      {planModalOpen && (
        <>
          <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm" onClick={() => setPlanModalOpen(false)} />
          <div className="fixed inset-0 z-[101] flex items-center justify-center p-4">
            <form
              onSubmit={handleSavePlan}
              className="bg-navy border border-gold/20 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-ivory">{editingPlan ? 'Editar Plan' : 'Nuevo Plan Reutilizable'}</h3>
                <button type="button" onClick={() => setPlanModalOpen(false)} className="text-ivory/40 hover:text-ivory">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Nombre del plan *</label>
                  <input
                    required
                    value={planForm.name}
                    onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                    placeholder="Ej: Pase Libre, Musculación 3x semana"
                    className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory outline-none focus:border-gold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Monto (ARS) *</label>
                    <input
                      required
                      type="number"
                      min={1}
                      value={planForm.amount}
                      onChange={(e) => setPlanForm({ ...planForm, amount: e.target.value })}
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory outline-none focus:border-gold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Frecuencia</label>
                    <CustomSelect
                      value={planForm.frequency}
                      onChange={(val) => setPlanForm({ ...planForm, frequency: val as any })}
                      options={[
                        { value: 'MONTHLY', label: 'Mensual' },
                        { value: 'QUARTERLY', label: 'Trimestral' },
                        { value: 'ANNUAL', label: 'Anual' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Límite semanal</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={planForm.weeklyLimit}
                      onChange={(e) => setPlanForm({ ...planForm, weeklyLimit: e.target.value })}
                      placeholder="Vacío = Libre"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory outline-none focus:border-gold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Límite mensual</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={planForm.monthlyLimit}
                      onChange={(e) => setPlanForm({ ...planForm, monthlyLimit: e.target.value })}
                      placeholder="Opcional"
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory outline-none focus:border-gold"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Descripción (opcional)</label>
                  <input
                    value={planForm.description}
                    onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
                    placeholder="Detalle de lo que incluye el plan"
                    className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory outline-none focus:border-gold"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-gold/10">
                <button type="button" onClick={() => setPlanModalOpen(false)} className="px-4 py-2 rounded-xl bg-white/5 text-ivory/60 text-sm">
                  Cancelar
                </button>
                <button type="submit" disabled={savingPlan} className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-gold text-navy font-bold text-sm disabled:opacity-50">
                  {savingPlan ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Guardar Plan
                </button>
              </div>
            </form>
          </div>
        </>
      )}

      {/* Modal Control de Asistencias / Check-in (#01) */}
      {checkInSub && (
        <>
          <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm" onClick={() => setCheckInSub(null)} />
          <div className="fixed inset-0 z-[101] flex items-center justify-center p-4">
            <div className="bg-navy border border-gold/25 rounded-3xl p-6 max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-gold" /> Control de Asistencias
                  </h3>
                  <p className="text-xs text-ivory/55 mt-0.5">{checkInSub.client.name} · {checkInSub.name}</p>
                </div>
                <button type="button" onClick={() => setCheckInSub(null)} className="text-ivory/40 hover:text-ivory">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Validación visual del estado de la cuota */}
              <div
                className={`rounded-2xl p-3.5 border flex items-center justify-between gap-3 ${
                  checkInSub.dueStatus === 'OVERDUE'
                    ? 'bg-red-500/15 border-red-500/35 text-red-200'
                    : checkInSub.dueStatus === 'DUE_SOON'
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                      : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {checkInSub.dueStatus === 'OVERDUE' ? (
                    <ShieldAlert className="w-5 h-5 text-red-400 flex-shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                  )}
                  <div className="text-xs">
                    <p className="font-bold">
                      Estado de cuota: {(DUE_BADGE[checkInSub.dueStatus] ?? DUE_BADGE.UP_TO_DATE).label}
                    </p>
                    <p className="opacity-80">
                      Vence: {new Date(checkInSub.nextDueDate).toLocaleDateString('es-AR')}
                    </p>
                  </div>
                </div>
                <div className="text-right text-xs">
                  <p className="font-bold tabular-nums">
                    {checkInSub.weeklyLimit
                      ? `${checkInSub.weekCheckIns ?? 0}/${checkInSub.weeklyLimit} sem`
                      : `${checkInSub.monthCheckIns ?? 0} este mes`}
                  </p>
                  <p className="text-[10px] opacity-75">{checkInSub.weeklyLimit ? 'Límite semanal' : 'Pase Libre'}</p>
                </div>
              </div>

              <div className="space-y-2">
                <input
                  value={checkInNotes}
                  onChange={(e) => setCheckInNotes(e.target.value)}
                  placeholder="Nota opcional (ej: Clase 19hs, Musculación)..."
                  className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-xs text-ivory outline-none focus:border-gold"
                />
                <button
                  type="button"
                  disabled={checkingIn}
                  onClick={handleCheckIn}
                  className="w-full py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {checkingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                  Registrar Check-in de hoy
                </button>
              </div>

              <div className="space-y-2 pt-2 border-t border-ivory/10">
                <p className="text-xs font-semibold text-ivory/60">Últimos ingresos registrados</p>
                {loadingAtt ? (
                  <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-gold" /></div>
                ) : attendances.length === 0 ? (
                  <p className="text-xs text-ivory/40 text-center py-4">Sin asistencias registradas aún</p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {attendances.map((a) => (
                      <div key={a.id} className="flex items-center justify-between gap-2 bg-white/5 rounded-xl px-3 py-2 text-xs">
                        <div>
                          <p className="text-ivory font-medium">
                            {new Date(a.checkedInAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}
                          </p>
                          {a.notes && <p className="text-[11px] text-ivory/45">{a.notes}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteAttendance(a.id)}
                          className="p-1 text-ivory/35 hover:text-red-400"
                          title="Eliminar ingreso"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modal Cobrar Cuota */}
      {payingSub && (
        <>
          <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm" onClick={() => setPayingSub(null)} />
          <div className="fixed inset-0 z-[101] flex items-center justify-center p-4">
            <form
              onSubmit={handlePay}
              className="bg-navy border border-gold/20 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-ivory">Registrar Pago de Cuota</h3>
                <button type="button" onClick={() => setPayingSub(null)} className="text-ivory/40 hover:text-ivory">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-ivory/60">
                Cliente: <strong className="text-ivory">{payingSub.client.name}</strong> · {payingSub.name}
              </p>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Monto cobrado (ARS)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Método de pago</label>
                  <CustomSelect
                    value={payMethod}
                    onChange={(val) => setPayMethod(val as any)}
                    options={[
                      { value: 'TRANSFER', label: 'Transferencia' },
                      { value: 'CASH', label: 'Efectivo' },
                      { value: 'CARD', label: 'Tarjeta' },
                    ]}
                    buttonClassName="!py-2 !px-3"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Nota (opcional)</label>
                  <input
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Ej: Comprobante #1234"
                    className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-gold/10">
                <button type="button" onClick={() => setPayingSub(null)} className="px-4 py-2 rounded-xl bg-white/5 text-ivory/60 text-sm">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={paying}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-navy font-bold text-sm disabled:opacity-40"
                >
                  {paying ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  Confirmar Cobro
                </button>
              </div>
            </form>
          </div>
        </>
      )}

      {/* Modal Historial de Pagos */}
      {historySub && (
        <>
          <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm" onClick={() => setHistorySub(null)} />
          <div className="fixed inset-0 z-[101] flex items-center justify-center p-4">
            <div className="bg-navy border border-gold/20 rounded-3xl p-6 max-w-md w-full max-h-[80vh] overflow-y-auto shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-ivory">Historial de Cuotas</h3>
                  <p className="text-xs text-ivory/50">{historySub.client.name} · {historySub.name}</p>
                </div>
                <button onClick={() => setHistorySub(null)} className="text-ivory/40 hover:text-ivory">
                  <X className="w-5 h-5" />
                </button>
              </div>
              {historySub.payments.length === 0 ? (
                <p className="text-sm text-ivory/40 text-center py-6">Aún no hay pagos registrados</p>
              ) : (
                <div className="space-y-2">
                  {historySub.payments.map((p) => (
                    <div key={p.id} className="flex items-center justify-between p-3 rounded-xl bg-navy-light border border-gold/10">
                      <div>
                        <p className="text-sm font-semibold text-ivory">{fmt(p.amount)}</p>
                        <p className="text-xs text-ivory/45">
                          Período {p.periodLabel} · {p.paymentMethod} · {new Date(p.paidAt).toLocaleDateString('es-AR')}
                        </p>
                      </div>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </motion.div>
  );
}
