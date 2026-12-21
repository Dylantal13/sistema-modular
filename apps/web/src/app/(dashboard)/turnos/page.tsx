'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarCheck, Plus, X, Clock, UserRound, Scissors, ChevronLeft, ChevronRight,
  CheckCircle2, XCircle, Loader2, Calendar as CalendarIcon, Briefcase, ExternalLink, Copy, Check,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { toast } from 'sonner';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { clsx } from 'clsx';

interface ServiceItem {
  id: string;
  name: string;
  duration: number;
  color: string;
  price: number | string;
}

interface ClientItem {
  id: string;
  name: string;
  phone: string | null;
}

interface EmployeeItem {
  id: string;
  name: string;
  role: string;
}

interface Appointment {
  id: string;
  date: string;
  duration?: number | null;
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed';
  notes: string | null;
  client: { id: string; name: string; phone: string | null } | null;
  service: { id: string; name: string; duration: number; color: string; price: number | string };
  user: { id: string; name: string } | null;
}

const HOURS = Array.from({ length: 14 }, (_, i) => i + 8); // 08:00 a 21:00

const STATUS_META: Record<Appointment['status'], { label: string; badge: string }> = {
  pending:   { label: 'Pendiente',  badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  confirmed: { label: 'Confirmado', badge: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
  completed: { label: 'Completado', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  cancelled: { label: 'Cancelado',  badge: 'bg-red-500/20 text-red-300 border-red-500/30' },
};

function toDateISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMonday(dateStr: string): Date {
  const d = new Date(`${dateStr}T12:00:00`);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export default function AppointmentsPage() {
  const { tenant } = useAuth();
  const [copiedBookingLink, setCopiedBookingLink] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [viewMode, setViewMode] = useState<'week' | 'day'>('week');
  const [selectedDate, setSelectedDate] = useState(() => toDateISO(new Date()));

  // Modal create / edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    clientId: '',
    serviceId: '',
    date: toDateISO(new Date()),
    time: '09:00',
    duration: '30',
    userId: '',
    status: 'pending' as Appointment['status'],
    notes: '',
  });

  const visibleDays = useMemo(() => {
    if (viewMode === 'day') {
      return [new Date(`${selectedDate}T12:00:00`)];
    }
    const mon = getMonday(selectedDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      return d;
    });
  }, [viewMode, selectedDate]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const first = visibleDays[0];
      const last = visibleDays[visibleDays.length - 1];
      const from = new Date(first); from.setHours(0, 0, 0, 0);
      const to = new Date(last); to.setHours(23, 59, 59, 999);

      const [appRes, svcRes, cliRes, empRes] = await Promise.all([
        api.get(`/appointments/appointments?from=${from.toISOString()}&to=${to.toISOString()}`),
        api.get('/appointments/services'),
        api.get('/clients?limit=200').catch(() => ({ data: { clients: [] } })),
        api.get('/users').catch(() => ({ data: [] })),
      ]);

      setAppointments(Array.isArray(appRes.data) ? appRes.data : []);
      setServices(Array.isArray(svcRes.data) ? svcRes.data : []);
      setClients(cliRes.data?.clients ?? []);
      setEmployees(Array.isArray(empRes.data) ? empRes.data : []);
    } catch {
      toast.error('Error al cargar la agenda');
    } finally {
      setLoading(false);
    }
  }, [visibleDays]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const shiftDate = (deltaDays: number) => {
    const d = new Date(`${selectedDate}T12:00:00`);
    d.setDate(d.getDate() + deltaDays);
    setSelectedDate(toDateISO(d));
  };

  const openNewAt = (dayIso: string, hourStr: string) => {
    const defaultSvc = services[0];
    setEditing(null);
    setForm({
      clientId: '',
      serviceId: defaultSvc?.id ?? '',
      date: dayIso,
      time: hourStr,
      duration: String(defaultSvc?.duration ?? 30),
      userId: '',
      status: 'pending',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (a: Appointment) => {
    const dt = new Date(a.date);
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    setEditing(a);
    setForm({
      clientId: a.client?.id ?? '',
      serviceId: a.service.id,
      date: toDateISO(dt),
      time: `${hh}:${mm}`,
      duration: String(a.duration ?? a.service.duration ?? 30),
      userId: a.user?.id ?? '',
      status: a.status,
      notes: a.notes ?? '',
    });
    setModalOpen(true);
  };

  const handleServiceChange = (serviceId: string) => {
    const svc = services.find((s) => s.id === serviceId);
    setForm((prev) => ({
      ...prev,
      serviceId,
      duration: svc ? String(svc.duration) : prev.duration,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.serviceId || !form.date || !form.time) {
      toast.error('Completá servicio, fecha y hora de inicio');
      return;
    }
    setSaving(true);
    try {
      const appDate = new Date(`${form.date}T${form.time}:00`);
      const payload = {
        serviceId: form.serviceId,
        clientId: form.clientId || null,
        userId: form.userId || null,
        date: appDate.toISOString(),
        duration: Math.max(5, parseInt(form.duration) || 30),
        status: form.status,
        notes: form.notes.trim() || null,
      };
      if (editing) {
        await api.put(`/appointments/appointments/${editing.id}`, payload);
        toast.success('Turno actualizado');
      } else {
        await api.post('/appointments/appointments', payload);
        toast.success('Turno agendado correctamente');
      }
      setModalOpen(false);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al guardar el turno');
    } finally {
      setSaving(false);
    }
  };

  const quickStatus = async (id: string, status: Appointment['status']) => {
    try {
      await api.put(`/appointments/appointments/${id}`, { status });
      toast.success(`Estado actualizado a ${STATUS_META[status].label}`);
      fetchData();
    } catch {
      toast.error('No se pudo actualizar el estado');
    }
  };

  // Map appointments by dayIso + hour
  const slotMap = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const a of appointments) {
      const dt = new Date(a.date);
      const key = `${toDateISO(dt)}_${dt.getHours()}`;
      const list = map.get(key) ?? [];
      list.push(a);
      map.set(key, list);
    }
    return map;
  }, [appointments]);

  const todayIso = toDateISO(new Date());

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
            <CalendarCheck className="w-5 h-5 text-gold" /> Turnos y Agenda
          </h1>
          <p className="text-xs text-ivory/50 mt-0.5">
            Hacé clic en cualquier franja horaria disponible para agendar un turno al instante.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {tenant?.slug && (
            <>
              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/reservas/${tenant.slug}`;
                  navigator.clipboard?.writeText(url).then(() => {
                    setCopiedBookingLink(true);
                    toast.success('Link de reservas copiado');
                    setTimeout(() => setCopiedBookingLink(false), 2000);
                  }).catch(() => {});
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 font-semibold text-xs rounded-xl transition-colors"
              >
                {copiedBookingLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                Copiar link reservas
              </button>
              <a
                href={`/reservas/${tenant.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-gold/15 hover:bg-gold/25 border border-gold/35 text-gold font-bold text-xs rounded-xl transition-colors"
              >
                Web de reservas <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </>
          )}
          <button
            onClick={() => openNewAt(selectedDate, '09:00')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gold hover:bg-gold-light text-navy font-bold text-sm rounded-xl transition-colors shadow-lg shadow-gold/20"
          >
            <Plus className="w-4 h-4" /> Nuevo turno
          </button>
        </div>
      </div>

      {/* Calendar toolbar */}
      <div className="bg-navy-light border border-gold/15 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftDate(viewMode === 'week' ? -7 : -1)}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/70 hover:text-gold transition-colors"
            title="Anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(todayIso)}
            className="px-3 py-1.5 rounded-xl bg-gold/15 border border-gold/30 text-gold text-xs font-semibold hover:bg-gold/25 transition-colors"
          >
            Hoy
          </button>
          <button
            type="button"
            onClick={() => shiftDate(viewMode === 'week' ? 7 : 1)}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/70 hover:text-gold transition-colors"
            title="Siguiente"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="ml-1 px-3 py-1.5 bg-navy border border-gold/20 rounded-xl text-xs text-ivory outline-none focus:border-gold"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-ivory/45 hidden sm:inline">
            {appointments.filter((a) => a.status !== 'cancelled').length} turnos activos en vista
          </span>
          <div className="inline-flex p-1 rounded-xl bg-navy border border-ivory/10">
            <button
              type="button"
              onClick={() => setViewMode('day')}
              className={clsx(
                'px-3 py-1 rounded-lg text-xs font-semibold transition-colors',
                viewMode === 'day' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory',
              )}
            >
              Día
            </button>
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={clsx(
                'px-3 py-1 rounded-lg text-xs font-semibold transition-colors',
                viewMode === 'week' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory',
              )}
            >
              Semana
            </button>
          </div>
        </div>
      </div>

      {/* Visual Schedule Grid */}
      <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-7 h-7 text-gold animate-spin" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className={viewMode === 'week' ? 'min-w-[820px]' : 'min-w-[360px]'}>
              {/* Day headers */}
              <div
                className="grid border-b border-ivory/10 bg-navy/60"
                style={{ gridTemplateColumns: `72px repeat(${visibleDays.length}, minmax(0, 1fr))` }}
              >
                <div className="px-3 py-3 text-[10px] font-semibold uppercase tracking-wider text-ivory/35 flex items-center justify-center">
                  Hora
                </div>
                {visibleDays.map((d) => {
                  const iso = toDateISO(d);
                  const isToday = iso === todayIso;
                  return (
                    <div
                      key={iso}
                      className={clsx(
                        'px-3 py-3 text-center border-l border-ivory/10',
                        isToday && 'bg-gold/10',
                      )}
                    >
                      <p className="text-[10px] uppercase tracking-wider text-ivory/45">
                        {d.toLocaleDateString('es-AR', { weekday: 'short' })}
                      </p>
                      <p className={clsx('text-sm font-bold mt-0.5', isToday ? 'text-gold' : 'text-ivory')}>
                        {d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Hourly slots */}
              <div className="divide-y divide-ivory/5">
                {HOURS.map((hour) => {
                  const hourLabel = `${String(hour).padStart(2, '0')}:00`;
                  return (
                    <div
                      key={hour}
                      className="grid min-h-[64px]"
                      style={{ gridTemplateColumns: `72px repeat(${visibleDays.length}, minmax(0, 1fr))` }}
                    >
                      <div className="px-2 py-2 text-xs font-mono text-ivory/40 flex items-start justify-center border-r border-ivory/10 bg-navy/30">
                        {hourLabel}
                      </div>
                      {visibleDays.map((d) => {
                        const iso = toDateISO(d);
                        const slotApps = slotMap.get(`${iso}_${hour}`) ?? [];
                        return (
                          <div
                            key={`${iso}_${hour}`}
                            onClick={() => slotApps.length === 0 && openNewAt(iso, hourLabel)}
                            className={clsx(
                              'p-1.5 border-l border-ivory/5 transition-colors relative group',
                              slotApps.length === 0
                                ? 'cursor-pointer hover:bg-gold/5'
                                : 'bg-white/[0.015]',
                            )}
                          >
                            {slotApps.length === 0 ? (
                              <div className="h-full min-h-[48px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-gold/15 border border-gold/30 text-[10px] font-semibold text-gold">
                                  <Plus className="w-3 h-3" /> Agendar {hourLabel}
                                </span>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                {slotApps.map((a) => {
                                  const dur = a.duration ?? a.service.duration;
                                  const st = STATUS_META[a.status] ?? STATUS_META.pending;
                                  return (
                                    <div
                                      key={a.id}
                                      onClick={(e) => { e.stopPropagation(); openEdit(a); }}
                                      className="rounded-xl p-2 border bg-navy/90 hover:border-gold/45 transition-all cursor-pointer shadow-sm"
                                      style={{ borderLeftWidth: 3, borderLeftColor: a.service.color || '#efba34' }}
                                    >
                                      <div className="flex items-start justify-between gap-1">
                                        <p className="text-xs font-bold text-ivory truncate">{a.service.name}</p>
                                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border flex-shrink-0 ${st.badge}`}>
                                          {st.label}
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[10px] text-ivory/55">
                                        <span className="inline-flex items-center gap-0.5">
                                          <Clock className="w-2.5 h-2.5 text-gold/70" />
                                          {new Date(a.date).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} · {dur}m
                                        </span>
                                        {a.client && (
                                          <span className="inline-flex items-center gap-0.5 truncate">
                                            <UserRound className="w-2.5 h-2.5" /> {a.client.name}
                                          </span>
                                        )}
                                        {a.user && (
                                          <span className="inline-flex items-center gap-0.5 truncate text-ivory/40">
                                            <Briefcase className="w-2.5 h-2.5" /> {a.user.name}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); openNewAt(iso, hourLabel); }}
                                  className="w-full py-1 rounded-lg border border-dashed border-ivory/15 text-[10px] text-ivory/35 hover:text-gold hover:border-gold/35 transition-colors"
                                >
                                  + Sumar turno en {hourLabel}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Structured Appointment Modal (#13) */}
      {modalOpen && (
        <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg bg-navy border border-gold/25 rounded-2xl shadow-2xl p-6 space-y-4 max-h-[92vh] overflow-y-auto animate-scale-in"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
                  <CalendarIcon className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-ivory">
                    {editing ? 'Editar turno' : 'Agendar nuevo turno'}
                  </h2>
                  <p className="text-[11px] text-ivory/45">Completá los datos del servicio, horario y cliente.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Cliente */}
              <div>
                <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Cliente</label>
                <CustomSelect
                  value={form.clientId}
                  onChange={(val) => setForm((f) => ({ ...f, clientId: val }))}
                  placeholder="Sin cliente asignado"
                  searchable
                  allowClear
                  options={clients.map((c) => ({
                    value: c.id,
                    label: c.name,
                    sublabel: c.phone ?? undefined,
                  }))}
                />
              </div>

              {/* Servicio */}
              <div>
                <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Servicio *</label>
                <CustomSelect
                  value={form.serviceId}
                  onChange={handleServiceChange}
                  placeholder="Seleccionar servicio..."
                  searchable={services.length > 5}
                  options={services.map((s) => ({
                    value: s.id,
                    label: s.name,
                    sublabel: `${s.duration} min`,
                    badge: `$${Number(s.price).toLocaleString('es-AR')}`,
                  }))}
                />
              </div>

              {/* Fecha */}
              <div>
                <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Fecha *</label>
                <input
                  type="date"
                  required
                  value={form.date}
                  onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-navy-light border border-gold/20 rounded-xl text-sm text-ivory outline-none focus:border-gold"
                />
              </div>

              {/* Hora de inicio + Duración */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Hora inicio *</label>
                  <input
                    type="time"
                    required
                    value={form.time}
                    onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))}
                    className="w-full px-3 py-2.5 bg-navy-light border border-gold/20 rounded-xl text-sm text-ivory outline-none focus:border-gold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Duración (min)</label>
                  <input
                    type="number"
                    min={5}
                    max={480}
                    step={5}
                    value={form.duration}
                    onChange={(e) => setForm((f) => ({ ...f, duration: e.target.value }))}
                    className="w-full px-3 py-2.5 bg-navy-light border border-gold/20 rounded-xl text-sm text-ivory outline-none focus:border-gold tabular-nums"
                  />
                </div>
              </div>

              {/* Profesional / Empleado asignado */}
              <div>
                <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Profesional / Empleado (opcional)</label>
                <CustomSelect
                  value={form.userId}
                  onChange={(val) => setForm((f) => ({ ...f, userId: val }))}
                  placeholder="Sin asignar"
                  allowClear
                  options={employees.map((e) => ({
                    value: e.id,
                    label: e.name,
                    sublabel: e.role === 'ADMIN' ? 'Administrador' : 'Empleado',
                  }))}
                />
              </div>

              {/* Estado */}
              <div>
                <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Estado</label>
                <CustomSelect
                  value={form.status}
                  onChange={(val) => setForm((f) => ({ ...f, status: val as Appointment['status'] }))}
                  options={[
                    { value: 'pending',   label: 'Pendiente' },
                    { value: 'confirmed', label: 'Confirmado' },
                    { value: 'completed', label: 'Completado' },
                    { value: 'cancelled', label: 'Cancelado' },
                  ]}
                />
              </div>
            </div>

            {/* Notas */}
            <div>
              <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Notas / Observaciones</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Indicaciones especiales, recordatorios..."
                className="w-full px-3.5 py-2.5 bg-navy-light border border-gold/20 rounded-xl text-sm text-ivory placeholder:text-ivory/25 outline-none focus:border-gold resize-none"
              />
            </div>

            {/* Quick status buttons when editing */}
            {editing && (
              <div className="flex flex-wrap gap-2 pt-1 border-t border-ivory/10">
                {editing.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => { quickStatus(editing.id, 'confirmed'); setModalOpen(false); }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-300 text-xs font-semibold"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Confirmar
                  </button>
                )}
                {(editing.status === 'pending' || editing.status === 'confirmed') && (
                  <>
                    <button
                      type="button"
                      onClick={() => { quickStatus(editing.id, 'completed'); setModalOpen(false); }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold"
                    >
                      <Scissors className="w-3.5 h-3.5" /> Completar
                    </button>
                    <button
                      type="button"
                      onClick={() => { quickStatus(editing.id, 'cancelled'); setModalOpen(false); }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/30 text-red-400 text-xs font-semibold"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Cancelar turno
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-ivory/60 hover:text-ivory"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                {editing ? 'Guardar cambios' : 'Agendar turno'}
              </button>
            </div>
          </form>
        </div>
      )}
    </motion.div>
  );
}
