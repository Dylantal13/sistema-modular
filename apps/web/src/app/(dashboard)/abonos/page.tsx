'use client';

import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarCheck, Plus, Search, AlertTriangle, CheckCircle2, Clock,
  DollarSign, MessageCircle, X, Save, Loader2, History, Pause, Play, Trash2, Pencil,
} from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';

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

interface ClientSub {
  id: string;
  clientId: string;
  name: string;
  amount: number;
  billingDay: number;
  frequency: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED';
  nextDueDate: string;
  lastPaidAt: string | null;
  alertDaysBefore: number;
  notes: string | null;
  dueStatus: 'OVERDUE' | 'DUE_SOON' | 'UP_TO_DATE' | 'PAUSED' | 'CANCELLED';
  daysUntilDue: number | null;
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
  const [subs, setSubs] = useState<ClientSub[]>([]);
  const [summary, setSummary] = useState<Summary>({ totalActive: 0, overdueCount: 0, dueSoonCount: 0, monthlyRecurring: 0 });
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClientSub | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    clientId: '',
    name: '',
    amount: '',
    billingDay: '10',
    frequency: 'MONTHLY' as 'MONTHLY' | 'QUARTERLY' | 'ANNUAL',
    nextDueDate: new Date().toISOString().slice(0, 10),
    alertDaysBefore: '5',
    notes: '',
  });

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
      const [subRes, cliRes] = await Promise.all([
        api.get(`/abonos?${params.toString()}`),
        api.get('/clients?limit=200'),
      ]);
      setSubs(subRes.data.subscriptions || []);
      setSummary(subRes.data.summary || { totalActive: 0, overdueCount: 0, dueSoonCount: 0, monthlyRecurring: 0 });
      setClients(cliRes.data.clients || []);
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
      name: '',
      amount: '',
      billingDay: '10',
      frequency: 'MONTHLY',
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
      name: s.name,
      amount: String(s.amount),
      billingDay: String(s.billingDay),
      frequency: s.frequency,
      nextDueDate: String(s.nextDueDate).slice(0, 10),
      alertDaysBefore: String(s.alertDaysBefore),
      notes: s.notes ?? '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        clientId: form.clientId,
        name: form.name.trim(),
        amount: Number(form.amount),
        billingDay: Number(form.billingDay) || 1,
        frequency: form.frequency,
        nextDueDate: form.nextDueDate,
        alertDaysBefore: Number(form.alertDaysBefore) || 5,
        notes: form.notes.trim() || null,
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
    if (!confirm(`¿Eliminar el abono "${s.name}" de ${s.client.name}?`)) return;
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
        <button
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gold hover:bg-gold-light text-navy font-bold text-sm rounded-xl transition-colors"
        >
          <Plus className="w-4 h-4" /> Nuevo Abono
        </button>
      </div>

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
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                filter === f.id
                  ? 'bg-gold/15 text-gold border-gold/30'
                  : 'bg-navy-light text-ivory/55 border-gold/10 hover:text-ivory'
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

      {/* Table */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10 text-xs text-ivory/45">
                <th className="text-left px-5 py-3 font-medium">Cliente / Abono</th>
                <th className="text-right px-5 py-3 font-medium">Cuota</th>
                <th className="text-left px-5 py-3 font-medium">Próximo Vencimiento</th>
                <th className="text-left px-5 py-3 font-medium">Estado</th>
                <th className="text-right px-5 py-3 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center">
                    <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" />
                  </td>
                </tr>
              ) : subs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-ivory/40 text-sm">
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
                        <span className={`px-2 py-0.5 text-xs rounded-lg border font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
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
                  <select
                    required
                    disabled={!!editing}
                    value={form.clientId}
                    onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                    className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50 disabled:opacity-60"
                  >
                    <option value="">Seleccionar cliente...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} {c.phone ? `(${c.phone})` : ''}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Nombre del abono / servicio *</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Ej: Pase Libre Mensual, Abono Mantenimiento, Clases 3x semana"
                    className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                  />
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
                    <select
                      value={form.frequency}
                      onChange={(e) => setForm({ ...form, frequency: e.target.value as any })}
                      className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                    >
                      <option value="MONTHLY">Mensual</option>
                      <option value="QUARTERLY">Trimestral</option>
                      <option value="ANNUAL">Anual</option>
                    </select>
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
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as any)}
                    className="w-full px-3 py-2 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
                  >
                    <option value="TRANSFER">Transferencia</option>
                    <option value="CASH">Efectivo</option>
                    <option value="CARD">Tarjeta</option>
                  </select>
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
