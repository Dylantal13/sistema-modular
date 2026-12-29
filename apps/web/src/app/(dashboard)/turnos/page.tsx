'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarCheck, Plus, X, Clock, UserRound, Scissors, ChevronLeft, ChevronRight,
  CheckCircle2, XCircle, Loader2, Calendar as CalendarIcon, Briefcase, ExternalLink, Copy, Check, Search,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { toast } from 'sonner';
import { CustomSelect } from '@/components/ui/CustomSelect';
import SpanishDatePicker from '@/components/ui/SpanishDatePicker';
import BookingConfigCard from '@/components/settings/BookingConfigCard';
import { resolveClientSpecialHours } from '@/lib/argentine-holidays';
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
  service: { id: string; name: string; duration: number; color: string; price: number | string } | null;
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
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(() => toDateISO(new Date()));

  // Modal create / edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [saving, setSaving] = useState(false);
  const [includeService, setIncludeService] = useState(false);
  const [serviceSearch, setServiceSearch] = useState('');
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

  // Grilla mensual de 35 o 42 días (Lun..Dom) para vista minimalista en 1 viewport
  const monthGridDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const offset = (firstOfMonth.getDay() + 6) % 7; // Lun = 0 .. Dom = 6
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = offset + daysInMonth > 35 ? 42 : 35;
    const gridStart = new Date(year, month, 1 - offset);
    return Array.from({ length: totalCells }, (_, i) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      return {
        date: d,
        iso: toDateISO(d),
        dayNum: d.getDate(),
        inCurrentMonth: d.getMonth() === month,
      };
    });
  }, [viewMonth]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const first = monthGridDays[0].date;
      const last = monthGridDays[monthGridDays.length - 1].date;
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
  }, [monthGridDays]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const appointmentsByDay = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const a of appointments) {
      const key = toDateISO(new Date(a.date));
      const list = map.get(key) ?? [];
      list.push(a);
      map.set(key, list);
    }
    for (const [k, list] of map.entries()) {
      list.sort((x, y) => new Date(x.date).getTime() - new Date(y.date).getTime());
      map.set(k, list);
    }
    return map;
  }, [appointments]);

  const selectedDayAppointments = appointmentsByDay.get(selectedDate) ?? [];

  const shiftMonth = (delta: number) => {
    setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1));
  };

  const handleQuickStatus = async (id: string, status: Appointment['status']) => {
    try {
      await api.put(`/appointments/appointments/${id}`, { status });
      toast.success(
        status === 'confirmed'
          ? 'Turno confirmado'
          : status === 'completed'
            ? 'Turno completado'
            : 'Turno cancelado',
      );
      await fetchData();
    } catch {
      toast.error('No se pudo actualizar el estado del turno');
    }
  };

  const openNewAt = (dayIso: string, hourStr: string) => {
    const defaultInclude = Boolean(tenant?.bookingConfig?.includeServices);
    const defaultSlotMin = tenant?.bookingConfig?.slotIntervalMin ?? 30;
    setEditing(null);
    setIncludeService(defaultInclude);
    setServiceSearch('');
    setForm({
      clientId: '',
      serviceId: '',
      date: dayIso,
      time: hourStr,
      duration: String(defaultSlotMin),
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
    setIncludeService(Boolean(a.service));
    setServiceSearch('');
    setForm({
      clientId: a.client?.id ?? '',
      serviceId: a.service?.id ?? '',
      date: toDateISO(dt),
      time: `${hh}:${mm}`,
      duration: String(a.duration ?? a.service?.duration ?? tenant?.bookingConfig?.slotIntervalMin ?? 30),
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

  const filteredServices = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    if (!q) return services;
    return services.filter((s) => s.name.toLowerCase().includes(q));
  }, [services, serviceSearch]);

  const formSpecialHour = useMemo(() => {
    const list = resolveClientSpecialHours(tenant?.specialHours);
    return list.find((sp) => sp.date === form.date) ?? null;
  }, [tenant?.specialHours, form.date]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.date || !form.time) {
      toast.error('Completá fecha y hora de inicio');
      return;
    }
    if (includeService && services.length > 0 && !form.serviceId) {
      toast.error('Seleccioná un servicio o destildá "Incluir servicio"');
      return;
    }
    setSaving(true);
    try {
      const appDate = new Date(`${form.date}T${form.time}:00`);
      const payload = {
        serviceId: includeService && form.serviceId ? form.serviceId : null,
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
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
      {/* Header compacto con grilla pareja de botones en mobile */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-ivory flex items-center gap-2">
            <CalendarCheck className="w-5 h-5 text-gold shrink-0" /> Turnos y Agenda
          </h1>
          <p className="text-[11px] sm:text-xs text-ivory/50 mt-0.5">
            Tocá un día del calendario para ver o agendar turnos al instante.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:gap-2">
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
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 font-semibold text-xs rounded-xl transition-colors whitespace-nowrap"
              >
                {copiedBookingLink ? <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                Copiar link
              </button>
              <button
                type="button"
                onClick={() => setConfigModalOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 font-semibold text-xs rounded-xl transition-colors whitespace-nowrap"
              >
                Configurar agenda
              </button>
              <a
                href={`/reservas/${tenant.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 bg-gold/15 hover:bg-gold/25 border border-gold/35 text-gold font-bold text-xs rounded-xl transition-colors whitespace-nowrap"
              >
                Web reservas <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </>
          )}
          <button
            onClick={() => openNewAt(selectedDate, '09:00')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-gold hover:bg-gold-light text-navy font-extrabold text-xs rounded-xl transition-colors shadow-sm whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" /> Nuevo turno
          </button>
        </div>
      </div>

      {/* Calendario mensual minimalista (izq.) + Panel de turnos del día (der.) en 1 viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Columna izquierda: Calendario mensual minimalista */}
        <div className="lg:col-span-8 bg-navy-light border border-ivory/10 rounded-2xl p-2.5 sm:p-3.5 flex flex-col gap-2">
          {/* Header del mes */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-ivory capitalize">
                {viewMonth.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })}
              </h2>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setViewMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                  setSelectedDate(todayIso);
                }}
                className="px-2 py-0.5 rounded-full bg-white/5 hover:bg-gold/15 border border-ivory/15 text-[11px] font-semibold text-ivory/75 hover:text-gold transition-colors"
              >
                Hoy
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/70 hover:text-gold transition-colors"
                title="Mes anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/70 hover:text-gold transition-colors"
                title="Mes siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Cabecera LUN..DOM */}
          <div className="grid grid-cols-7 gap-1">
            {['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'].map((d) => (
              <div key={d} className="text-center text-[10px] font-bold tracking-wider text-ivory/40">
                {d}
              </div>
            ))}
          </div>

          {/* Celdas del mes */}
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-6 h-6 text-gold animate-spin" />
            </div>
          ) : (
            <div className="grid grid-cols-7 gap-1 flex-1">
              {monthGridDays.map((cell) => {
                const dayApps = (appointmentsByDay.get(cell.iso) ?? []).filter((a) => a.status !== 'cancelled');
                const isToday = cell.iso === todayIso;
                const isSelected = cell.iso === selectedDate;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setSelectedDate(cell.iso)}
                    className={clsx(
                      'min-h-[38px] sm:min-h-[50px] rounded-lg sm:rounded-xl p-1 sm:p-1.5 border text-left flex flex-col justify-between transition-all',
                      isSelected
                        ? 'bg-gold/12 border-gold/70 shadow-sm'
                        : isToday
                          ? 'bg-navy border-ivory/35 hover:border-gold/50'
                          : cell.inCurrentMonth
                            ? 'bg-navy/60 border-ivory/10 hover:border-ivory/25'
                            : 'bg-navy/25 border-ivory/5 opacity-40 hover:opacity-65',
                    )}
                  >
                    <div className="flex items-center justify-between gap-0.5">
                      <span
                        className={clsx(
                          'w-5 h-5 sm:w-6 sm:h-6 rounded-full inline-flex items-center justify-center text-[11px] sm:text-xs font-bold tabular-nums',
                          isToday
                            ? 'bg-sky-500 text-white'
                            : isSelected
                              ? 'bg-gold text-navy'
                              : cell.inCurrentMonth
                                ? 'text-ivory/85'
                                : 'text-ivory/45',
                        )}
                      >
                        {cell.dayNum}
                      </span>
                      {dayApps.length > 0 && (
                        <span className="text-[10px] font-bold text-gold tabular-nums">
                          {dayApps.length}
                        </span>
                      )}
                    </div>

                    {dayApps.length > 0 && (
                      <div className="flex items-center gap-0.5 flex-wrap mt-0.5">
                        {dayApps.slice(0, 4).map((a) => (
                          <span
                            key={a.id}
                            className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full"
                            style={{ backgroundColor: a.service?.color || '#f5ba46' }}
                            title={`${new Date(a.date).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} · ${a.service?.name ?? 'Turno general'}`}
                          />
                        ))}
                        {dayApps.length > 4 && (
                          <span className="text-[9px] text-ivory/55 font-semibold">+{dayApps.length - 4}</span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Columna derecha: Detalle de turnos del día seleccionado */}
        <div className="lg:col-span-4 bg-navy-light border border-ivory/10 rounded-2xl p-3 flex flex-col justify-between gap-2 lg:max-h-[420px]">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-ivory/10">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gold">Agenda del día</p>
              <h3 className="text-xs sm:text-sm font-extrabold text-ivory capitalize truncate">
                {new Date(`${selectedDate}T12:00:00`).toLocaleDateString('es-AR', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
              </h3>
              <p className="text-[10px] text-ivory/45">
                {selectedDayAppointments.filter((a) => a.status !== 'cancelled').length} turno(s) agendado(s)
              </p>
            </div>
            <button
              type="button"
              onClick={() => openNewAt(selectedDate, '09:00')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors flex-shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Agendar
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
            {selectedDayAppointments.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center py-4 sm:py-6 px-3 space-y-1.5">
                <div className="w-9 h-9 rounded-xl bg-white/5 border border-ivory/10 flex items-center justify-center text-ivory/35">
                  <CalendarIcon className="w-4 h-4" />
                </div>
                <p className="text-xs font-semibold text-ivory/70">Sin turnos para este día</p>
                <p className="text-[11px] text-ivory/45">
                  Tocá <strong>Agendar</strong> o compartí tu link de reservas.
                </p>
              </div>
            ) : (
              selectedDayAppointments.map((a) => {
                const dur = a.duration ?? a.service?.duration ?? 30;
                const st = STATUS_META[a.status] ?? STATUS_META.pending;
                const timeStr = new Date(a.date).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
                return (
                  <div
                    key={a.id}
                    onClick={() => openEdit(a)}
                    className="rounded-xl p-3 border border-ivory/10 bg-navy/70 hover:border-gold/45 transition-all cursor-pointer space-y-2"
                    style={{ borderLeftWidth: 3, borderLeftColor: a.service?.color || '#f5ba46' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ivory truncate">{a.service?.name ?? 'Turno general'}</p>
                        <p className="text-[11px] text-gold font-semibold tabular-nums mt-0.5 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {timeStr} hs · {dur} min
                        </p>
                      </div>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex-shrink-0 ${st.badge}`}>
                        {st.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ivory/65">
                      {a.client && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <UserRound className="w-3 h-3 text-ivory/40" /> {a.client.name}
                        </span>
                      )}
                      {a.user && (
                        <span className="inline-flex items-center gap-1 truncate text-ivory/50">
                          <Briefcase className="w-3 h-3 text-ivory/40" /> {a.user.name}
                        </span>
                      )}
                    </div>

                    {a.notes && (
                      <p className="text-[11px] text-ivory/50 line-clamp-2">{a.notes}</p>
                    )}

                    {a.status !== 'completed' && a.status !== 'cancelled' && (
                      <div className="flex items-center gap-1.5 pt-1 border-t border-ivory/10">
                        {a.status === 'pending' && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); void handleQuickStatus(a.id, 'confirmed'); }}
                            className="flex-1 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold transition-colors"
                          >
                            Confirmar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); void handleQuickStatus(a.id, 'completed'); }}
                          className="flex-1 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-[10px] font-bold transition-colors"
                        >
                          Completar
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); void handleQuickStatus(a.id, 'cancelled'); }}
                          className="px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 text-[10px] font-bold transition-colors"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Modal de Configuración de Agenda y Web de Reservas */}
      {configModalOpen && (
        <div
          onClick={() => setConfigModalOpen(false)}
          className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-navy border border-gold/25 rounded-2xl shadow-2xl p-5 space-y-3 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-ivory/10">
              <h2 className="text-base font-bold text-ivory">Configurar agenda y web de reservas</h2>
              <button
                type="button"
                onClick={() => setConfigModalOpen(false)}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <BookingConfigCard hideHeaderLinks />
          </div>
        </div>
      )}

      {/* Structured Appointment Modal (#13) */}
      {modalOpen && (
        <div
          onClick={() => setModalOpen(false)}
          className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmit}
            className={`w-full ${includeService ? 'max-w-2xl' : 'max-w-lg'} bg-navy border border-gold/25 rounded-2xl shadow-2xl p-5 space-y-3.5 max-h-[92vh] overflow-y-auto animate-scale-in transition-all`}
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
                  <p className="text-[11px] text-ivory/45">Cargá cliente, fecha y horario en segundos.</p>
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

            {formSpecialHour && (
              <div
                className={`rounded-xl px-3 py-2 text-xs border ${
                  formSpecialHour.closed
                    ? 'bg-red-500/10 border-red-500/30 text-red-300'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                }`}
              >
                {formSpecialHour.closed ? (
                  <span>
                    <strong>Día cerrado{formSpecialHour.label ? ` (${formSpecialHour.label})` : ''}:</strong> no se pueden agendar turnos en esta fecha.
                  </span>
                ) : (
                  <span>
                    <strong>Horario especial{formSpecialHour.label ? ` (${formSpecialHour.label})` : ''}:</strong>{' '}
                    {formSpecialHour.shifts.map((s) => `${s.open} – ${s.close}`).join(' · ')}
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Cliente */}
              <div>
                <label className="block text-xs font-semibold text-ivory/65 mb-1">Cliente</label>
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

              {/* Fecha (Calendario Prisma POS en español) */}
              <div>
                <label className="block text-xs font-semibold text-ivory/65 mb-1">Fecha *</label>
                <SpanishDatePicker
                  value={form.date}
                  onChange={(iso) => setForm((f) => ({ ...f, date: iso }))}
                />
              </div>

              {/* Hora de inicio + Duración */}
              <div className={`grid grid-cols-2 gap-2 ${employees.length <= 1 ? 'sm:col-span-2' : ''}`}>
                <div>
                  <label className="block text-xs font-semibold text-ivory/65 mb-1">Hora inicio *</label>
                  <input
                    type="time"
                    required
                    value={form.time}
                    onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))}
                    className="w-full px-3 py-2 bg-white/5 border border-ivory/15 rounded-xl text-sm text-ivory outline-none focus:border-gold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/65 mb-1">Duración (min)</label>
                  <input
                    type="number"
                    min={5}
                    max={480}
                    step={5}
                    value={form.duration}
                    onChange={(e) => setForm((f) => ({ ...f, duration: e.target.value }))}
                    className="w-full px-3 py-2 bg-white/5 border border-ivory/15 rounded-xl text-sm text-ivory outline-none focus:border-gold tabular-nums"
                  />
                </div>
              </div>

              {/* Profesional / Empleado asignado (solo si hay más de 1 usuario/empleado cargado) */}
              {employees.length > 1 && (
                <div>
                  <label className="block text-xs font-semibold text-ivory/65 mb-1">Profesional (opcional)</label>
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
              )}
            </div>

            {/* Checkbox opcional: Incluir servicio de Inventario */}
            <div className="rounded-xl border border-ivory/10 bg-white/[0.02] p-3 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-2 text-xs font-semibold text-ivory">
                  <input
                    type="checkbox"
                    checked={includeService}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIncludeService(next);
                      if (!next) setForm((f) => ({ ...f, serviceId: '' }));
                    }}
                    className="w-4 h-4 rounded border-ivory/30 bg-navy accent-[var(--color-gold)] cursor-pointer"
                  />
                  Incluir servicio
                </span>
                <span className="text-[11px] text-ivory/45">
                  {services.length > 0 ? `${services.length} servicio(s) en Inventario` : 'Sin servicios en Inventario'}
                </span>
              </label>

              {includeService && (
                services.length === 0 ? (
                  <p className="text-[11px] text-amber-300/80 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-2">
                    No tenés ítems marcados como <strong>Servicio</strong> en Inventario. Podés agendar el turno igual destildando esta opción.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {services.length > 4 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={serviceSearch}
                          onChange={(e) => setServiceSearch(e.target.value)}
                          placeholder="Buscar servicio..."
                          className="w-full pl-8 pr-3 py-1.5 bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-lg text-xs text-ivory placeholder:text-ivory/35 outline-none"
                        />
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[148px] overflow-y-auto pr-0.5">
                      {filteredServices.map((s) => {
                        const active = form.serviceId === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleServiceChange(s.id)}
                            className={clsx(
                              'flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left transition-all',
                              active
                                ? 'bg-gold/15 border-gold text-ivory'
                                : 'bg-navy-light/70 border-ivory/10 text-ivory/80 hover:border-gold/40',
                            )}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{s.name}</p>
                              <p className="text-[10px] text-ivory/50">{s.duration} min</p>
                            </div>
                            <span className="text-xs font-bold text-gold tabular-nums flex-shrink-0">
                              ${Number(s.price).toLocaleString('es-AR')}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )
              )}
            </div>

            {/* Estado + Notas en la misma fila */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-ivory/65 mb-1">Estado</label>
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
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-ivory/65 mb-1">Notas / Observaciones</label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Indicaciones especiales, recordatorios..."
                  className="w-full px-3 py-2 bg-white/5 border border-ivory/15 rounded-xl text-sm text-ivory placeholder:text-ivory/25 outline-none focus:border-gold"
                />
              </div>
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
                disabled={saving || Boolean(formSpecialHour?.closed)}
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
