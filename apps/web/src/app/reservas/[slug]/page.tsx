'use client';

import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import {
  Calendar as CalendarIcon, Clock, MapPin, Phone, CheckCircle2, ChevronLeft, ChevronRight,
  Loader2, User, Scissors, MessageCircle, Sun, Moon, AlertCircle,
} from 'lucide-react';
import { computeThemeAccentCssVars } from '@/lib/theme-accent';

type DayKey = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
const DAY_KEYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_HEADERS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

interface ServiceItem {
  id: string;
  name: string;
  duration: number;
  price: string | number;
  color: string;
}

interface ProfessionalItem {
  id: string;
  name: string;
}

interface BookingTenant {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  phone: string | null;
  logoUrl: string | null;
  menuBannerUrl: string | null;
  menuSubtitle: string | null;
  menuAccentColor: string | null;
  themeAccentColor: string | null;
  menuTheme: 'DARK' | 'LIGHT';
  businessHours: Record<DayKey, { enabled: boolean; shifts: Array<{ open: string; close: string }> }>;
}

interface SlotItem {
  time: string;
  iso: string;
  available: boolean;
}

interface ConfirmedBooking {
  id: string;
  date: string;
  time: string;
  service: { id: string; name: string; duration: number; price: string | number };
  professional: string | null;
  customerName: string;
}

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n));

function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatReadableDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
}

export default function PublicBookingPage() {
  const params = useParams();
  const slug = String(params?.slug || '');
  const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [tenant, setTenant] = useState<BookingTenant | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [professionals, setProfessionals] = useState<ProfessionalItem[]>([]);
  const [publicTheme, setPublicTheme] = useState<'DARK' | 'LIGHT'>('DARK');

  // Selection state
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const todayStr = useMemo(() => toDateStr(new Date()), []);
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [dayClosed, setDayClosed] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedTime, setSelectedTime] = useState<string>('');

  // Customer info
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmedBooking | null>(null);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    fetch(`${apiBase}/public-booking/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        if (!res.ok) {
          setNotFound(true);
          return;
        }
        const json = await res.json();
        setTenant(json.tenant);
        setPublicTheme(json.tenant?.menuTheme === 'LIGHT' ? 'LIGHT' : 'DARK');
        const svcs: ServiceItem[] = Array.isArray(json.services) ? json.services : [];
        setServices(svcs);
        setProfessionals(Array.isArray(json.professionals) ? json.professionals : []);
        if (svcs.length > 0) setSelectedServiceId(svcs[0].id);

        // Elegir el primer día abierto a partir de hoy
        const hours = json.tenant?.businessHours;
        if (hours) {
          const probe = new Date();
          for (let i = 0; i < 14; i++) {
            const dk = DAY_KEYS[probe.getDay()];
            if (hours[dk]?.enabled) {
              setSelectedDate(toDateStr(probe));
              setViewMonth(new Date(probe.getFullYear(), probe.getMonth(), 1));
              break;
            }
            probe.setDate(probe.getDate() + 1);
          }
        }
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [slug, apiBase]);

  // Cargar disponibilidad cada vez que cambia fecha, servicio o profesional
  useEffect(() => {
    if (!tenant || !selectedDate || !selectedServiceId) return;
    let cancelled = false;
    setLoadingSlots(true);
    setSelectedTime('');
    setErrorMsg(null);
    const qs = new URLSearchParams({
      date: selectedDate,
      serviceId: selectedServiceId,
      ...(selectedUserId ? { userId: selectedUserId } : {}),
    });
    fetch(`${apiBase}/public-booking/${encodeURIComponent(slug)}/availability?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        setDayClosed(Boolean(json.closed));
        setSlots(Array.isArray(json.slots) ? json.slots : []);
      })
      .catch(() => {
        if (!cancelled) setSlots([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tenant, slug, apiBase, selectedDate, selectedServiceId, selectedUserId]);

  const selectedService = services.find((s) => s.id === selectedServiceId) ?? null;

  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    // Lunes = 0, ..., Domingo = 6
    const offset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateStr: string; dayNum: number; disabled: boolean; closed: boolean } | null> = [];
    for (let i = 0; i < offset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(year, month, d);
      const dateStr = toDateStr(dt);
      const isPast = dateStr < todayStr;
      const dk = DAY_KEYS[dt.getDay()];
      const closed = tenant?.businessHours ? !tenant.businessHours[dk]?.enabled : false;
      cells.push({ dateStr, dayNum: d, disabled: isPast || closed, closed });
    }
    return cells;
  }, [viewMonth, todayStr, tenant?.businessHours]);

  const accentHex = tenant?.themeAccentColor || tenant?.menuAccentColor || null;
  const accentStyle = useMemo(
    () => computeThemeAccentCssVars(accentHex, publicTheme === 'LIGHT') as React.CSSProperties,
    [accentHex, publicTheme],
  );

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!selectedServiceId || !selectedDate || !selectedTime) {
      setErrorMsg('Elegí un servicio, un día y un horario disponible.');
      return;
    }
    if (customerName.trim().length < 2) {
      setErrorMsg('Ingresá tu nombre completo.');
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 8) {
      setErrorMsg('Ingresá un número de WhatsApp válido (al menos 8 dígitos).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase}/public-booking/${encodeURIComponent(slug)}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: selectedServiceId,
          date: selectedDate,
          time: selectedTime,
          userId: selectedUserId || null,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          notes: notes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo confirmar tu turno');
      setConfirmed(json);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al reservar turno');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-gold animate-spin" />
      </div>
    );
  }

  if (notFound || !tenant) {
    return (
      <div className="min-h-screen bg-navy text-ivory flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-3 bg-navy-light border border-ivory/10 rounded-2xl p-8">
          <Scissors className="w-10 h-10 text-gold mx-auto" />
          <h1 className="text-xl font-bold">Agenda no encontrada</h1>
          <p className="text-sm text-ivory/60">Verificá el enlace con el comercio para reservar tu turno.</p>
        </div>
      </div>
    );
  }

  const isLight = publicTheme === 'LIGHT';

  return (
    <div
      style={accentStyle}
      className={`min-h-screen transition-colors ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-navy text-ivory'}`}
    >
      {/* Header compacto */}
      <header className={`border-b ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light/90 border-ivory/10'} sticky top-0 z-30 backdrop-blur-md`}>
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {tenant.logoUrl ? (
              <img src={tenant.logoUrl} alt={tenant.name} className="w-10 h-10 rounded-xl object-cover border border-gold/25 flex-shrink-0" />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center flex-shrink-0">
                <Scissors className="w-5 h-5 text-gold" />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold truncate">{tenant.name}</h1>
              <div className={`flex items-center gap-3 text-[11px] flex-wrap ${isLight ? 'text-slate-500' : 'text-ivory/55'}`}>
                {tenant.address && (
                  <span className="inline-flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 text-gold flex-shrink-0" /> {tenant.address}
                  </span>
                )}
                {tenant.phone && (
                  <a
                    href={`https://wa.me/${tenant.phone.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-500 hover:underline"
                  >
                    <Phone className="w-3 h-3" /> {tenant.phone}
                  </a>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPublicTheme((t) => (t === 'DARK' ? 'LIGHT' : 'DARK'))}
            className={`p-2 rounded-xl border transition-colors ${isLight ? 'border-slate-200 text-slate-600 hover:bg-slate-100' : 'border-ivory/15 text-ivory/70 hover:bg-white/5'}`}
            title={isLight ? 'Modo oscuro' : 'Modo claro'}
          >
            {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6">
        {confirmed ? (
          <div className={`max-w-md mx-auto rounded-3xl border p-7 text-center space-y-4 shadow-xl ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-gold/25'}`}>
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9 text-emerald-500" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold">¡Turno reservado!</h2>
              <p className={`text-xs mt-1 ${isLight ? 'text-slate-500' : 'text-ivory/60'}`}>
                Te esperamos en <strong>{tenant.name}</strong>.
              </p>
            </div>
            <div className={`rounded-2xl p-4 text-left space-y-2 text-xs border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-navy/70 border-ivory/10'}`}>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Servicio</span>
                <span className="font-bold">{confirmed.service.name} ({confirmed.service.duration} min)</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Fecha</span>
                <span className="font-bold capitalize">{formatReadableDate(confirmed.date)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Horario</span>
                <span className="font-bold text-gold">{confirmed.time} hs</span>
              </div>
              {confirmed.professional && (
                <div className="flex justify-between gap-2">
                  <span className="opacity-65">Profesional</span>
                  <span className="font-bold">{confirmed.professional}</span>
                </div>
              )}
              <div className="flex justify-between gap-2 pt-2 border-t border-current/10">
                <span className="opacity-65">Valor estimado</span>
                <span className="font-extrabold text-gold">{fmtARS(confirmed.service.price)}</span>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {tenant.phone && (
                <a
                  href={`https://wa.me/${tenant.phone.replace(/\D/g, '')}?text=${encodeURIComponent(
                    `Hola ${tenant.name}! Reservé un turno para ${confirmed.service.name} el ${confirmed.date} a las ${confirmed.time} hs. Mi nombre es ${confirmed.customerName}.`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" /> Enviar confirmación por WhatsApp
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setConfirmed(null);
                  setSelectedTime('');
                }}
                className={`w-full py-2.5 rounded-xl font-semibold text-xs border transition-colors ${isLight ? 'border-slate-300 text-slate-700 hover:bg-slate-100' : 'border-ivory/15 text-ivory/75 hover:bg-white/5'}`}
              >
                Reservar otro turno
              </button>
            </div>
          </div>
        ) : services.length === 0 ? (
          <div className={`max-w-md mx-auto rounded-2xl border p-8 text-center space-y-2 ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-ivory/10'}`}>
            <CalendarIcon className="w-8 h-8 text-gold mx-auto" />
            <h2 className="text-base font-bold">Próximamente turnos online</h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-ivory/55'}`}>
              Este negocio aún no cargó sus servicios para reserva online.
            </p>
          </div>
        ) : (
          <form onSubmit={handleConfirmBooking} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Columna izquierda: Servicio + Profesional + Datos del cliente */}
            <div className="lg:col-span-6 space-y-4">
              {/* 1. Servicios */}
              <div className={`rounded-2xl border p-4 space-y-3 ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-ivory/10'}`}>
                <p className="text-xs font-extrabold uppercase tracking-wider text-gold">1. Elegí el servicio</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {services.map((svc) => {
                    const active = selectedServiceId === svc.id;
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => setSelectedServiceId(svc.id)}
                        className={`text-left rounded-xl p-3 border transition-all flex flex-col justify-between gap-1.5 ${
                          active
                            ? 'bg-gold/15 border-gold shadow-sm'
                            : isLight
                              ? 'bg-slate-50 border-slate-200 hover:border-slate-300'
                              : 'bg-navy/60 border-ivory/10 hover:border-gold/35'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold leading-snug">{svc.name}</span>
                          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0 mt-0.5" style={{ backgroundColor: svc.color || '#f5ba46' }} />
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="inline-flex items-center gap-1 opacity-65">
                            <Clock className="w-3 h-3" /> {svc.duration} min
                          </span>
                          <span className="font-extrabold text-gold tabular-nums">{fmtARS(svc.price)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Profesional (opcional si hay más de 1) */}
              {professionals.length > 1 && (
                <div className={`rounded-2xl border p-4 space-y-2.5 ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-ivory/10'}`}>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-gold">Profesional (opcional)</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedUserId('')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        !selectedUserId
                          ? 'bg-gold text-navy border-gold'
                          : isLight
                            ? 'bg-slate-50 border-slate-200 text-slate-700'
                            : 'bg-navy/60 border-ivory/10 text-ivory/75'
                      }`}
                    >
                      Cualquier profesional
                    </button>
                    {professionals.map((pro) => (
                      <button
                        key={pro.id}
                        type="button"
                        onClick={() => setSelectedUserId(pro.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                          selectedUserId === pro.id
                            ? 'bg-gold text-navy border-gold'
                            : isLight
                              ? 'bg-slate-50 border-slate-200 text-slate-700'
                              : 'bg-navy/60 border-ivory/10 text-ivory/75'
                        }`}
                      >
                        <User className="w-3 h-3" /> {pro.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Tus datos */}
              <div className={`rounded-2xl border p-4 space-y-3 ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-ivory/10'}`}>
                <p className="text-xs font-extrabold uppercase tracking-wider text-gold">3. Tus datos</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] opacity-70 mb-1">Tu nombre *</label>
                    <input
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Ej: Lucas Gómez"
                      className={`w-full rounded-xl px-3 py-2 text-xs sm:text-sm border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-navy/60 border-ivory/15 text-ivory'}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] opacity-70 mb-1">Tu WhatsApp *</label>
                    <input
                      required
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="Ej: 11 5544-3322"
                      className={`w-full rounded-xl px-3 py-2 text-xs sm:text-sm border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-navy/60 border-ivory/15 text-ivory'}`}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] opacity-70 mb-1">Aclaración (opcional)</label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ej: Primera vez, consulta especial..."
                    className={`w-full rounded-xl px-3 py-2 text-xs sm:text-sm border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-navy/60 border-ivory/15 text-ivory'}`}
                  />
                </div>
              </div>
            </div>

            {/* Columna derecha: Calendario interactivo + Horarios + Confirmar */}
            <div className={`lg:col-span-6 rounded-2xl border p-4 space-y-4 ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-ivory/10'}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wider text-gold">2. Elegí día y horario</p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
                    className={`p-1.5 rounded-lg border ${isLight ? 'border-slate-200 hover:bg-slate-100' : 'border-ivory/10 hover:bg-white/5'}`}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-xs font-bold min-w-[115px] text-center">
                    {MONTH_NAMES[viewMonth.getMonth()]} {viewMonth.getFullYear()}
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
                    className={`p-1.5 rounded-lg border ${isLight ? 'border-slate-200 hover:bg-slate-100' : 'border-ivory/10 hover:bg-white/5'}`}
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Grilla calendario */}
              <div>
                <div className="grid grid-cols-7 gap-1 mb-1">
                  {WEEKDAY_HEADERS.map((w) => (
                    <div key={w} className="text-center text-[10px] font-bold opacity-50 py-1">
                      {w}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {calendarDays.map((cell, idx) => {
                    if (!cell) return <div key={`empty-${idx}`} className="h-9" />;
                    const isSelected = cell.dateStr === selectedDate;
                    return (
                      <button
                        key={cell.dateStr}
                        type="button"
                        disabled={cell.disabled}
                        onClick={() => setSelectedDate(cell.dateStr)}
                        title={cell.closed ? 'Cerrado' : cell.dateStr}
                        className={`h-9 rounded-xl text-xs font-bold transition-all ${
                          isSelected
                            ? 'bg-gold text-navy shadow-md shadow-gold/25'
                            : cell.disabled
                              ? 'opacity-25 cursor-not-allowed line-through'
                              : isLight
                                ? 'bg-slate-100 hover:bg-gold/20 text-slate-800'
                                : 'bg-navy/60 hover:bg-gold/20 text-ivory'
                        }`}
                      >
                        {cell.dayNum}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Horarios disponibles */}
              <div className="space-y-2 pt-3 border-t border-current/10">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold capitalize">
                    Horarios para {formatReadableDate(selectedDate)}
                  </p>
                  {selectedService && (
                    <span className="text-[11px] opacity-60">{selectedService.duration} min</span>
                  )}
                </div>

                {loadingSlots ? (
                  <div className="flex items-center justify-center py-6">
                    <Loader2 className="w-5 h-5 text-gold animate-spin" />
                  </div>
                ) : dayClosed ? (
                  <p className="text-xs opacity-60 py-4 text-center">El negocio se encuentra cerrado ese día.</p>
                ) : slots.filter((s) => s.available).length === 0 ? (
                  <p className="text-xs opacity-60 py-4 text-center">No quedan turnos disponibles para este día. Probá con otra fecha.</p>
                ) : (
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 max-h-44 overflow-y-auto pr-1">
                    {slots.map((s) => {
                      const active = selectedTime === s.time;
                      return (
                        <button
                          key={s.time}
                          type="button"
                          disabled={!s.available}
                          onClick={() => setSelectedTime(s.time)}
                          className={`py-2 rounded-xl text-xs font-bold tabular-nums border transition-all ${
                            active
                              ? 'bg-gold text-navy border-gold shadow'
                              : !s.available
                                ? 'opacity-25 line-through cursor-not-allowed border-transparent'
                                : isLight
                                  ? 'bg-slate-50 border-slate-200 hover:border-gold text-slate-800'
                                  : 'bg-navy/60 border-ivory/10 hover:border-gold/50 text-ivory'
                          }`}
                        >
                          {s.time}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-400">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Resumen + Botón Confirmar */}
              <div className="pt-3 border-t border-current/10 space-y-3">
                {selectedService && selectedTime && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="opacity-70">
                      {selectedService.name} · <strong className="text-gold">{selectedTime} hs</strong>
                    </span>
                    <span className="font-extrabold text-gold tabular-nums">{fmtARS(selectedService.price)}</span>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={submitting || !selectedServiceId || !selectedTime}
                  className="w-full py-3 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-45 text-navy font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-lg shadow-gold/20"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarIcon className="w-4 h-4" />}
                  Confirmar turno
                </button>
              </div>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
