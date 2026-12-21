'use client';

import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import {
  Calendar as CalendarIcon, CalendarCheck, Clock, MapPin, Phone, CheckCircle2, ChevronLeft, ChevronRight,
  Loader2, User, MessageCircle, Sun, Moon, AlertCircle, Check, ArrowRight, ArrowLeft,
} from 'lucide-react';
import { SITE_NAME, SITE_URL } from '@/lib/site-config';

type DayKey = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
const DAY_KEYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_HEADERS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const COUNTRY_CODES = [
  { iso: 'AR', dial: '54', label: 'AR +54', placeholder: '11 5544-3322', minDigits: 10 },
  { iso: 'UY', dial: '598', label: 'UY +598', placeholder: '99 123 456', minDigits: 8 },
  { iso: 'CL', dial: '56', label: 'CL +56', placeholder: '9 8765 4321', minDigits: 9 },
  { iso: 'PY', dial: '595', label: 'PY +595', placeholder: '981 123 456', minDigits: 9 },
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
  hasOnlineStore?: boolean;
  bookingConfig?: {
    slotIntervalMin?: number;
    maxConcurrentBookings?: number;
    includeServices?: boolean;
  };
  businessHours: Record<DayKey, { enabled: boolean; shifts: Array<{ open: string; close: string }> }>;
  specialHours?: Array<{
    date: string;
    label?: string;
    closed: boolean;
    shifts: Array<{ open: string; close: string }>;
  }>;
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
  service: { id: string | null; name: string; duration: number; price: string | number };
  professional: string | null;
  customerName: string;
}

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n));

function isHexDark(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.62;
}

function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatReadableDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
}

type BookingStep = 1 | 2 | 3 | 4;

export default function PublicBookingPage() {
  const params = useParams();
  const slug = String(params?.slug || '');
  const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [tenant, setTenant] = useState<BookingTenant | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [professionals, setProfessionals] = useState<ProfessionalItem[]>([]);
  // Modo Claro por defecto (coherente con Tienda Online)
  const [publicTheme, setPublicTheme] = useState<'DARK' | 'LIGHT'>('LIGHT');

  // Stepper state
  const [step, setStep] = useState<BookingStep>(2);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const todayStr = useMemo(() => toDateStr(new Date()), []);
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [dayClosed, setDayClosed] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState(false);
  const [slotsReloadTick, setSlotsReloadTick] = useState(0);
  const [selectedTime, setSelectedTime] = useState<string>('');

  // Customer info
  const [customerName, setCustomerName] = useState('');
  const [phoneDial, setPhoneDial] = useState('54');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmedBooking | null>(null);

  const selectedCountry = COUNTRY_CODES.find((c) => c.dial === phoneDial) ?? COUNTRY_CODES[0];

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
        const svcs: ServiceItem[] = Array.isArray(json.services) ? json.services : [];
        setServices(svcs);
        setProfessionals(Array.isArray(json.professionals) ? json.professionals : []);
        const wantsServices = Boolean(json.tenant?.bookingConfig?.includeServices && svcs.length > 0);
        setStep(wantsServices ? 1 : 2);
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [slug, apiBase]);

  const showServicesStep = Boolean(tenant?.bookingConfig?.includeServices && services.length > 0);

  const selectedServices = useMemo(
    () => services.filter((s) => selectedServiceIds.includes(s.id)),
    [services, selectedServiceIds],
  );
  const totalDuration = useMemo(() => {
    if (!showServicesStep) return tenant?.bookingConfig?.slotIntervalMin || 30;
    return Math.min(480, selectedServices.reduce((acc, s) => acc + (s.duration || 30), 0)) || 30;
  }, [showServicesStep, selectedServices, tenant?.bookingConfig?.slotIntervalMin]);
  const totalPrice = useMemo(
    () => selectedServices.reduce((acc, s) => acc + Number(s.price || 0), 0),
    [selectedServices],
  );

  // Cargar disponibilidad cuando cambia fecha, duración o profesional
  useEffect(() => {
    if (!tenant || !selectedDate) return;
    if (showServicesStep && selectedServiceIds.length === 0) return;
    let cancelled = false;
    setLoadingSlots(true);
    setSlotsError(false);
    setErrorMsg(null);
    const qs = new URLSearchParams({
      date: selectedDate,
      duration: String(totalDuration || 30),
      ...(showServicesStep && selectedServiceIds[0] ? { serviceId: selectedServiceIds[0] } : {}),
      ...(selectedUserId ? { userId: selectedUserId } : {}),
    });
    fetch(`${apiBase}/public-booking/${encodeURIComponent(slug)}/availability?${qs.toString()}`)
      .then((r) => {
        if (!r.ok) throw new Error('HTTP error');
        return r.json();
      })
      .then((json) => {
        if (cancelled || !json) return;
        setDayClosed(Boolean(json.closed));
        setSlots(Array.isArray(json.slots) ? json.slots : []);
      })
      .catch(() => {
        if (!cancelled) {
          setSlots([]);
          setSlotsError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tenant, slug, apiBase, selectedDate, showServicesStep, selectedServiceIds, totalDuration, selectedUserId, slotsReloadTick]);

  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const offset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const specialMap = new Map((tenant?.specialHours ?? []).map((sp) => [sp.date, sp]));
    const cells: Array<{ dateStr: string; dayNum: number; disabled: boolean; closed: boolean; specialLabel?: string } | null> = [];
    for (let i = 0; i < offset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(year, month, d);
      const dateStr = toDateStr(dt);
      const isPast = dateStr < todayStr;
      const special = specialMap.get(dateStr);
      const dk = DAY_KEYS[dt.getDay()];
      const closed = special
        ? special.closed || special.shifts.length === 0
        : tenant?.businessHours
          ? !tenant.businessHours[dk]?.enabled
          : false;
      cells.push({ dateStr, dayNum: d, disabled: isPast || closed, closed, specialLabel: special?.label });
    }
    return cells;
  }, [viewMonth, todayStr, tenant?.businessHours, tenant?.specialHours]);

  // Horarios disponibles agrupados en Mañana / Tarde (los ocupados o pasados desaparecen automáticamente)
  const groupedSlots = useMemo(() => {
    const avail = slots.filter((s) => s.available);
    const morning = avail.filter((s) => parseInt(s.time.slice(0, 2), 10) < 13);
    const afternoon = avail.filter((s) => parseInt(s.time.slice(0, 2), 10) >= 13);
    return { morning, afternoon };
  }, [slots]);

  const isLight = publicTheme === 'LIGHT';
  // Contraste WCAG AA+ en Modo Claro: índigo vibrante por defecto (nunca amarillo pálido sobre blanco)
  const rawAccent = tenant?.menuAccentColor || tenant?.themeAccentColor || null;
  const accentHex = isLight
    ? (rawAccent && isHexDark(rawAccent) ? rawAccent : '#4f46e5')
    : (rawAccent || '#f5ba46');
  const accentFg = isHexDark(accentHex) ? '#ffffff' : '#0f172a';
  const accentSoftBg = isLight ? `${accentHex}14` : `${accentHex}22`;
  const accentTextColor = isLight ? accentHex : accentHex;

  const step2Unlocked = !showServicesStep || selectedServiceIds.length > 0;
  const step3Unlocked = step2Unlocked && Boolean(selectedDate);
  const step4Unlocked = step3Unlocked && Boolean(selectedTime);

  const toggleService = (id: string) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
    setSelectedTime('');
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if ((showServicesStep && selectedServiceIds.length === 0) || !selectedDate || !selectedTime) {
      setErrorMsg(
        showServicesStep
          ? 'Completá servicio, fecha y horario antes de confirmar.'
          : 'Elegí fecha y horario antes de confirmar.',
      );
      return;
    }
    if (customerName.trim().length < 2) {
      setErrorMsg('Ingresá tu nombre completo.');
      return;
    }
    const cleanLocalDigits = customerPhone.replace(/\D/g, '');
    if (cleanLocalDigits.length < selectedCountry.minDigits) {
      setErrorMsg(`Ingresá tu WhatsApp válido (${selectedCountry.minDigits} dígitos sin 0 ni 15).`);
      return;
    }
    const fullWhatsapp =
      phoneDial === '54' ? `+54 9 ${cleanLocalDigits}` : `+${phoneDial} ${cleanLocalDigits}`;

    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase}/public-booking/${encodeURIComponent(slug)}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(showServicesStep ? { serviceIds: selectedServiceIds, serviceId: selectedServiceIds[0] } : {}),
          date: selectedDate,
          time: selectedTime,
          userId: selectedUserId || null,
          customerName: customerName.trim(),
          customerPhone: fullWhatsapp,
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
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
      </div>
    );
  }

  if (notFound || !tenant) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-3 bg-white border border-slate-200 rounded-3xl p-8 shadow-sm">
          <CalendarCheck className="w-10 h-10 text-indigo-600 mx-auto" />
          <h1 className="text-xl font-bold">Agenda no encontrada</h1>
          <p className="text-sm text-slate-500">Verificá el enlace con el comercio para reservar tu turno.</p>
        </div>
      </div>
    );
  }

  const stepsMeta: Array<{ id: BookingStep; num: number; label: string; unlocked: boolean; done: boolean }> =
    showServicesStep
      ? [
          { id: 1, num: 1, label: 'Servicios', unlocked: true, done: selectedServiceIds.length > 0 && step > 1 },
          { id: 2, num: 2, label: 'Fecha', unlocked: step2Unlocked, done: Boolean(selectedDate) && step > 2 },
          { id: 3, num: 3, label: 'Horario', unlocked: step3Unlocked, done: Boolean(selectedTime) && step > 3 },
          { id: 4, num: 4, label: 'Tus datos', unlocked: step4Unlocked, done: false },
        ]
      : [
          { id: 2, num: 1, label: 'Fecha', unlocked: true, done: Boolean(selectedDate) && step > 2 },
          { id: 3, num: 2, label: 'Horario', unlocked: step3Unlocked, done: Boolean(selectedTime) && step > 3 },
          { id: 4, num: 3, label: 'Tus datos', unlocked: step4Unlocked, done: false },
        ];

  const renderSlotBtn = (s: SlotItem) => {
    const active = selectedTime === s.time;
    return (
      <button
        key={s.time}
        type="button"
        disabled={!s.available}
        onClick={() => {
          setSelectedTime(s.time);
          setStep(4);
        }}
        style={active ? { backgroundColor: accentHex, color: accentFg, borderColor: accentHex } : undefined}
        className={`py-2 px-2 rounded-xl text-xs font-bold tabular-nums border transition-all ${
          active
            ? 'shadow-sm'
            : !s.available
              ? isLight
                ? 'bg-slate-50 border-slate-100 text-slate-300 cursor-not-allowed line-through'
                : 'bg-white/[0.02] border-white/5 text-white/20 cursor-not-allowed line-through'
              : isLight
                ? 'bg-white border-slate-200 text-slate-800 hover:border-slate-400 hover:bg-slate-50'
                : 'bg-white/[0.04] border-white/10 text-white hover:border-white/30 hover:bg-white/[0.08]'
        }`}
      >
        {s.time}
      </button>
    );
  };

  return (
    <div
      className={`min-h-screen flex flex-col justify-between transition-colors ${
        isLight ? 'bg-slate-100/80 text-slate-900' : 'bg-[#090d16] text-slate-100'
      }`}
    >
      {/* Topbar ultra-limpia */}
      <header
        className={`border-b sticky top-0 z-30 backdrop-blur-md ${
          isLight ? 'bg-white/90 border-slate-200/80' : 'bg-[#0f1626]/90 border-white/10'
        }`}
      >
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {tenant.logoUrl ? (
              <img
                src={tenant.logoUrl}
                alt={tenant.name}
                className="w-8 h-8 rounded-xl object-cover border border-black/10 flex-shrink-0"
              />
            ) : (
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center text-xs font-extrabold flex-shrink-0"
                style={{ backgroundColor: accentHex, color: accentFg }}
              >
                {tenant.name.charAt(0).toUpperCase()}
              </div>
            )}
            <span className="text-sm font-extrabold truncate">{tenant.name}</span>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {tenant.hasOnlineStore && (
              <div
                className={`inline-flex p-0.5 rounded-xl border text-xs font-bold ${
                  isLight ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'
                }`}
              >
                <a
                  href={`/tienda/${encodeURIComponent(slug)}`}
                  className={`px-3 py-1 rounded-lg transition-colors ${
                    isLight ? 'text-slate-600 hover:text-slate-900' : 'text-white/65 hover:text-white'
                  }`}
                >
                  Tienda
                </a>
                <span
                  className="px-3 py-1 rounded-lg shadow-sm"
                  style={{ backgroundColor: accentHex, color: accentFg }}
                >
                  Turnos
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setPublicTheme((t) => (t === 'DARK' ? 'LIGHT' : 'DARK'))}
              className={`p-2 rounded-xl border transition-colors ${
                isLight
                  ? 'border-slate-200 text-slate-600 hover:bg-slate-100'
                  : 'border-white/15 text-white/75 hover:bg-white/10'
              }`}
              title={isLight ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'}
            >
              {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Contenido central: Tarjeta dividida tipo Cal.com en 1 viewport */}
      <main className="flex-1 flex items-center justify-center px-4 py-6">
        {confirmed ? (
          <div
            className={`w-full max-w-md rounded-3xl border p-7 text-center space-y-4 shadow-xl ${
              isLight ? 'bg-white border-slate-200' : 'bg-[#0f1626] border-white/10'
            }`}
          >
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9 text-emerald-500" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold">¡Turno solicitado!</h2>
              <p className={`text-xs mt-1 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                Te avisaremos por <strong>WhatsApp</strong> cuando <strong>{tenant.name}</strong> confirme tu reserva.
              </p>
            </div>
            <div
              className={`rounded-2xl p-4 text-left space-y-2 text-xs border ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.03] border-white/10'
              }`}
            >
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Reserva</span>
                <span className="font-bold text-right">
                  {confirmed.service.name} ({confirmed.service.duration} min)
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Fecha</span>
                <span className="font-bold capitalize">{formatReadableDate(confirmed.date)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Horario</span>
                <span className="font-extrabold" style={{ color: accentTextColor }}>
                  {confirmed.time} hs
                </span>
              </div>
              {confirmed.professional && (
                <div className="flex justify-between gap-2">
                  <span className="opacity-65">Profesional</span>
                  <span className="font-bold">{confirmed.professional}</span>
                </div>
              )}
              {Number(confirmed.service.price) > 0 && (
                <div className="flex justify-between gap-2 pt-2 border-t border-current/10">
                  <span className="opacity-65">Valor estimado</span>
                  <span className="font-extrabold" style={{ color: accentTextColor }}>
                    {fmtARS(confirmed.service.price)}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2 pt-1">
              {tenant.phone && (
                <a
                  href={`https://wa.me/${tenant.phone.replace(/\D/g, '')}?text=${encodeURIComponent(
                    `Hola ${tenant.name}! Solicité un turno para ${confirmed.service.name} el ${confirmed.date} a las ${confirmed.time} hs. Mi nombre es ${confirmed.customerName}.`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" /> Escribir por WhatsApp
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setConfirmed(null);
                  setSelectedServiceIds([]);
                  setSelectedDate('');
                  setSelectedTime('');
                  setStep(showServicesStep ? 1 : 2);
                }}
                className={`w-full py-2.5 rounded-xl font-semibold text-xs border transition-colors ${
                  isLight
                    ? 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    : 'border-white/15 text-slate-300 hover:bg-white/5'
                }`}
              >
                Reservar otro turno
              </button>
            </div>
          </div>
        ) : tenant.bookingConfig?.includeServices && services.length === 0 ? (
          <div
            className={`w-full max-w-md rounded-3xl border p-8 text-center space-y-2 shadow-sm ${
              isLight ? 'bg-white border-slate-200' : 'bg-[#0f1626] border-white/10'
            }`}
          >
            <CalendarCheck className="w-9 h-9 mx-auto" style={{ color: accentTextColor }} />
            <h2 className="text-base font-bold">Próximamente turnos online</h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              Este negocio aún no cargó sus servicios para reserva online.
            </p>
          </div>
        ) : (
          <div
            className={`w-full max-w-5xl rounded-3xl border shadow-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 ${
              isLight ? 'bg-white border-slate-200/90 shadow-slate-200/60' : 'bg-[#0f1626] border-white/10 shadow-black/50'
            }`}
          >
            {/* ── Columna Izquierda: Identidad + Resumen en vivo ── */}
            <aside
              className={`lg:col-span-4 flex flex-col justify-between border-b lg:border-b-0 lg:border-r ${
                isLight ? 'bg-slate-50/70 border-slate-200/80' : 'bg-white/[0.02] border-white/10'
              }`}
            >
              <div>
                {tenant.menuBannerUrl && (
                  <img
                    src={tenant.menuBannerUrl}
                    alt={tenant.name}
                    className="w-full h-32 object-cover"
                  />
                )}
                <div className="p-5 space-y-4">
                  <div className="space-y-1.5">
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold"
                      style={{ backgroundColor: accentSoftBg, color: accentTextColor }}
                    >
                      <CalendarCheck className="w-3.5 h-3.5" /> Reserva online
                    </span>
                    <h1 className="text-xl font-extrabold tracking-tight leading-snug">{tenant.name}</h1>
                    {tenant.menuSubtitle && (
                      <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                        {tenant.menuSubtitle}
                      </p>
                    )}
                  </div>

                  {/* Datos del comercio */}
                  <div className={`space-y-1.5 text-xs ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                    {tenant.address && (
                      <p className="flex items-start gap-2">
                        <MapPin className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" style={{ color: accentTextColor }} />
                        <span>{tenant.address}</span>
                      </p>
                    )}
                    {tenant.phone && (
                      <a
                        href={`https://wa.me/${tenant.phone.replace(/\D/g, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5 flex-shrink-0" />
                        {tenant.phone}
                      </a>
                    )}
                    <p className="flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 flex-shrink-0" style={{ color: accentTextColor }} />
                      <span>Duración estimada: <strong>{totalDuration} min</strong></span>
                    </p>
                  </div>

                  {/* Resumen en vivo de la selección */}
                  <div
                    className={`rounded-2xl p-3.5 border space-y-2 text-xs ${
                      isLight ? 'bg-white border-slate-200/80' : 'bg-[#090d16]/60 border-white/10'
                    }`}
                  >
                    <p className={`text-[10px] font-bold uppercase tracking-wider ${isLight ? 'text-slate-400' : 'text-slate-500'}`}>
                      Resumen de tu turno
                    </p>
                    {showServicesStep && (
                      <div className="flex items-start justify-between gap-2">
                        <span className="opacity-60">Servicios</span>
                        <span className="font-semibold text-right">
                          {selectedServices.length > 0
                            ? selectedServices.map((s) => s.name).join(' + ')
                            : 'Sin elegir'}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="opacity-60">Fecha</span>
                      <span className={`font-semibold ${selectedDate ? 'capitalize' : ''}`}>
                        {selectedDate ? formatShortDate(selectedDate) : 'Sin elegir'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="opacity-60">Horario</span>
                      <span className="font-bold" style={selectedTime ? { color: accentTextColor } : undefined}>
                        {selectedTime ? `${selectedTime} hs` : 'Sin elegir'}
                      </span>
                    </div>
                    {showServicesStep && totalPrice > 0 && (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-current/10">
                        <span className="opacity-60">Estimado</span>
                        <span className="text-sm font-extrabold tabular-nums" style={{ color: accentTextColor }}>
                          {fmtARS(totalPrice)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className={`px-5 py-3 text-[11px] border-t ${isLight ? 'border-slate-200/80 text-slate-400' : 'border-white/10 text-slate-500'}`}>
                Confirmación rápida por WhatsApp sin crear cuenta.
              </div>
            </aside>

            {/* ── Columna Derecha: Flujo interactivo minimalista ── */}
            <section className="lg:col-span-8 p-5 sm:p-6 flex flex-col justify-between gap-5">
              {/* Stepper minimalista en línea */}
              <div className="flex items-center gap-2 flex-wrap">
                {stepsMeta.map((st, idx) => {
                  const isActive = step === st.id;
                  return (
                    <div key={st.id} className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!st.unlocked}
                        onClick={() => st.unlocked && setStep(st.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all ${
                          isActive
                            ? 'shadow-sm'
                            : st.done
                              ? isLight
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                              : st.unlocked
                                ? isLight
                                  ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
                                : isLight
                                  ? 'text-slate-400 cursor-not-allowed'
                                  : 'text-slate-600 cursor-not-allowed'
                        }`}
                        style={isActive ? { backgroundColor: accentHex, color: accentFg } : undefined}
                      >
                        <span
                          className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[10px] font-extrabold ${
                            isActive
                              ? 'bg-black/15'
                              : st.done
                                ? 'bg-emerald-500 text-white'
                                : isLight
                                  ? 'bg-slate-200 text-slate-600'
                                  : 'bg-white/10 text-slate-400'
                          }`}
                        >
                          {st.done ? <Check className="w-2.5 h-2.5" /> : st.num}
                        </span>
                        {st.label}
                      </button>
                      {idx < stepsMeta.length - 1 && (
                        <span className={`text-xs ${isLight ? 'text-slate-300' : 'text-slate-700'}`}>/</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Contenido del paso activo */}
              <div className="flex-1 flex flex-col justify-between gap-4">
                {/* ═══ PASO 1: SERVICIOS (solo si includeServices está activo) ═══ */}
                {step === 1 && showServicesStep && (
                  <>
                    <div className="space-y-3">
                      <div>
                        <h2 className="text-base font-extrabold">Elegí uno o más servicios</h2>
                        <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                          Es orientativo para reservar el tiempo; si sumás algo en el local lo ajustan ahí.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[280px] overflow-y-auto pr-0.5">
                        {services.map((svc) => {
                          const active = selectedServiceIds.includes(svc.id);
                          return (
                            <button
                              key={svc.id}
                              type="button"
                              onClick={() => toggleService(svc.id)}
                              style={active ? { borderColor: accentHex, backgroundColor: accentSoftBg } : undefined}
                              className={`text-left rounded-2xl p-3.5 border transition-all flex flex-col justify-between gap-2 ${
                                active
                                  ? 'shadow-sm'
                                  : isLight
                                    ? 'bg-white border-slate-200 hover:border-slate-300'
                                    : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-bold leading-snug">{svc.name}</span>
                                <span
                                  className="w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0"
                                  style={
                                    active
                                      ? { backgroundColor: accentHex, borderColor: accentHex, color: accentFg }
                                      : undefined
                                  }
                                >
                                  {active && <Check className="w-3 h-3" />}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="inline-flex items-center gap-1 opacity-65">
                                  <Clock className="w-3 h-3" /> {svc.duration} min
                                </span>
                                <span className="font-extrabold tabular-nums" style={{ color: accentTextColor }}>
                                  {fmtARS(svc.price)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {professionals.length > 1 && (
                        <div className="pt-2 space-y-1.5">
                          <p className="text-[11px] font-bold uppercase tracking-wider opacity-55">Profesional (opcional)</p>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedUserId('')}
                              style={!selectedUserId ? { backgroundColor: accentHex, color: accentFg, borderColor: accentHex } : undefined}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                !selectedUserId
                                  ? ''
                                  : isLight
                                    ? 'bg-slate-50 border-slate-200 text-slate-700'
                                    : 'bg-white/5 border-white/10 text-slate-300'
                              }`}
                            >
                              Cualquiera
                            </button>
                            {professionals.map((pro) => (
                              <button
                                key={pro.id}
                                type="button"
                                onClick={() => setSelectedUserId(pro.id)}
                                style={selectedUserId === pro.id ? { backgroundColor: accentHex, color: accentFg, borderColor: accentHex } : undefined}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                  selectedUserId === pro.id
                                    ? ''
                                    : isLight
                                      ? 'bg-slate-50 border-slate-200 text-slate-700'
                                      : 'bg-white/5 border-white/10 text-slate-300'
                                }`}
                              >
                                <User className="w-3 h-3" /> {pro.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-current/10 flex justify-end">
                      <button
                        type="button"
                        disabled={!step2Unlocked}
                        onClick={() => setStep(2)}
                        style={{ backgroundColor: accentHex, color: accentFg }}
                        className="px-5 py-2.5 rounded-xl disabled:opacity-40 font-extrabold text-xs inline-flex items-center gap-1.5 transition-opacity hover:opacity-90"
                      >
                        Elegir fecha <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}

                {/* ═══ PASO 2: FECHA (CALENDARIO LIMPIO Y PROPORCIONADO) ═══ */}
                {step === 2 && (
                  <>
                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h2 className="text-base font-extrabold">Elegí el día</h2>
                          <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                            Tocá una fecha disponible para ver los horarios.
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
                            aria-label="Mes anterior"
                            className={`p-2 rounded-xl border transition-colors ${
                              isLight ? 'border-slate-200 hover:bg-slate-100 text-slate-700' : 'border-white/10 hover:bg-white/5 text-slate-300'
                            }`}
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <span className="text-xs font-extrabold min-w-[116px] text-center">
                            {MONTH_NAMES[viewMonth.getMonth()]} {viewMonth.getFullYear()}
                          </span>
                          <button
                            type="button"
                            onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
                            aria-label="Mes siguiente"
                            className={`p-2 rounded-xl border transition-colors ${
                              isLight ? 'border-slate-200 hover:bg-slate-100 text-slate-700' : 'border-white/10 hover:bg-white/5 text-slate-300'
                            }`}
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="max-w-md mx-auto w-full">
                        <div className="grid grid-cols-7 gap-1.5 mb-2">
                          {WEEKDAY_HEADERS.map((w) => (
                            <div
                              key={w}
                              className={`text-center text-[11px] font-bold uppercase tracking-wide py-1 ${
                                isLight ? 'text-slate-400' : 'text-slate-500'
                              }`}
                            >
                              {w}
                            </div>
                          ))}
                        </div>
                        <div className="grid grid-cols-7 gap-1.5">
                          {calendarDays.map((cell, idx) => {
                            if (!cell) return <div key={`empty-${idx}`} className="h-10" />;
                            const isSelected = cell.dateStr === selectedDate;
                            const isToday = cell.dateStr === todayStr;
                            return (
                              <button
                                key={cell.dateStr}
                                type="button"
                                disabled={cell.disabled}
                                onClick={() => {
                                  setSelectedDate(cell.dateStr);
                                  setSelectedTime('');
                                  setStep(3);
                                }}
                                title={cell.specialLabel ? `${cell.specialLabel}${cell.closed ? ' (Cerrado)' : ''}` : cell.closed ? 'Cerrado' : cell.dateStr}
                                style={
                                  isSelected
                                    ? { backgroundColor: accentHex, color: accentFg, borderColor: accentHex }
                                    : isToday && !cell.disabled
                                      ? { borderColor: accentHex, color: accentTextColor, backgroundColor: accentSoftBg }
                                      : undefined
                                }
                                className={`h-10 rounded-xl text-xs font-bold border transition-all relative flex items-center justify-center ${
                                  isSelected
                                    ? 'shadow-md'
                                    : cell.disabled
                                      ? isLight
                                        ? 'border-transparent text-slate-300 cursor-not-allowed'
                                        : 'border-transparent text-slate-700 cursor-not-allowed'
                                      : isToday
                                        ? ''
                                        : isLight
                                          ? 'bg-slate-50/80 border-slate-200/80 text-slate-800 hover:border-slate-400 hover:bg-white'
                                          : 'bg-white/[0.04] border-white/10 text-slate-100 hover:border-white/30 hover:bg-white/10'
                                }`}
                              >
                                {cell.dayNum}
                                {isToday && !isSelected && !cell.disabled && (
                                  <span
                                    className="w-1 h-1 rounded-full absolute bottom-1.5"
                                    style={{ backgroundColor: accentHex }}
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-current/10 flex items-center justify-between">
                      {showServicesStep ? (
                        <button
                          type="button"
                          onClick={() => setStep(1)}
                          className="inline-flex items-center gap-1 text-xs font-semibold opacity-65 hover:opacity-100"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" /> Cambiar servicios
                        </button>
                      ) : (
                        <span className={`text-[11px] ${isLight ? 'text-slate-400' : 'text-slate-500'}`}>
                          Los días atenuados no tienen disponibilidad
                        </span>
                      )}
                      {selectedDate && (
                        <button
                          type="button"
                          onClick={() => setStep(3)}
                          style={{ backgroundColor: accentHex, color: accentFg }}
                          className="px-4 py-2 rounded-xl font-extrabold text-xs inline-flex items-center gap-1.5 hover:opacity-90"
                        >
                          Ver horarios <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </>
                )}

                {/* ═══ PASO 3: HORARIOS (MAÑANA / TARDE) ═══ */}
                {step === 3 && (
                  <>
                    <div className="space-y-4">
                      <div>
                        <h2 className="text-base font-extrabold capitalize">
                          {formatReadableDate(selectedDate)}
                        </h2>
                        <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                          Elegí el horario que mejor te quede.
                        </p>
                      </div>

                      {loadingSlots ? (
                        <div className="flex items-center justify-center py-12">
                          <Loader2 className="w-6 h-6 animate-spin" style={{ color: accentTextColor }} />
                        </div>
                      ) : slotsError ? (
                        <div className="py-10 text-center space-y-2.5">
                          <p className="text-xs opacity-70">No pudimos consultar los horarios en este momento.</p>
                          <button
                            type="button"
                            onClick={() => setSlotsReloadTick((n) => n + 1)}
                            style={{ backgroundColor: accentHex, color: accentFg }}
                            className="px-4 py-1.5 rounded-xl text-xs font-bold hover:opacity-90"
                          >
                            Reintentar
                          </button>
                        </div>
                      ) : dayClosed ? (
                        <p className="text-xs opacity-65 py-10 text-center">
                          El negocio se encuentra cerrado ese día. Probá con otra fecha.
                        </p>
                      ) : slots.filter((s) => s.available).length === 0 ? (
                        <p className="text-xs opacity-65 py-10 text-center">
                          No quedan turnos disponibles para este día. Elegí otra fecha.
                        </p>
                      ) : (
                        <div className="space-y-4 max-h-[280px] overflow-y-auto pr-1">
                          {groupedSlots.morning.length > 0 && (
                            <div className="space-y-1.5">
                              <p className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? 'text-slate-400' : 'text-slate-500'}`}>
                                Mañana
                              </p>
                              <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                                {groupedSlots.morning.map(renderSlotBtn)}
                              </div>
                            </div>
                          )}
                          {groupedSlots.afternoon.length > 0 && (
                            <div className="space-y-1.5">
                              <p className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? 'text-slate-400' : 'text-slate-500'}`}>
                                Tarde
                              </p>
                              <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                                {groupedSlots.afternoon.map(renderSlotBtn)}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-current/10 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setStep(2)}
                        className="inline-flex items-center gap-1 text-xs font-semibold opacity-65 hover:opacity-100"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" /> Cambiar fecha
                      </button>
                      {selectedTime && (
                        <button
                          type="button"
                          onClick={() => setStep(4)}
                          style={{ backgroundColor: accentHex, color: accentFg }}
                          className="px-4 py-2 rounded-xl font-extrabold text-xs inline-flex items-center gap-1.5 hover:opacity-90"
                        >
                          Cargar mis datos <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </>
                )}

                {/* ═══ PASO 4: TUS DATOS ═══ */}
                {step === 4 && (
                  <form onSubmit={handleConfirmBooking} className="flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-3.5">
                      <div>
                        <h2 className="text-base font-extrabold">Completá tus datos</h2>
                        <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                          Te confirmamos el turno por WhatsApp al instante.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold opacity-75 mb-1">Tu nombre *</label>
                          <input
                            required
                            minLength={2}
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            placeholder="Ej: Lucas Gómez"
                            className={`w-full rounded-xl px-3.5 py-2.5 text-sm border outline-none transition-colors ${
                              isLight
                                ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-slate-500'
                                : 'bg-white/5 border-white/15 text-white focus:border-white/40'
                            }`}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold opacity-75 mb-1">Tu WhatsApp *</label>
                          <div className="flex items-stretch gap-1.5">
                            <select
                              aria-label="Característica del país"
                              value={phoneDial}
                              onChange={(e) => setPhoneDial(e.target.value)}
                              className={`rounded-xl px-2 py-2.5 text-xs font-semibold border outline-none ${
                                isLight
                                  ? 'bg-slate-100 border-slate-300 text-slate-900'
                                  : 'bg-[#090d16] border-white/15 text-white'
                              }`}
                            >
                              {COUNTRY_CODES.map((c) => (
                                <option key={c.iso} value={c.dial}>{c.label}</option>
                              ))}
                            </select>
                            <input
                              required
                              type="tel"
                              inputMode="numeric"
                              value={customerPhone}
                              onChange={(e) => setCustomerPhone(e.target.value)}
                              placeholder={selectedCountry.placeholder}
                              className={`flex-1 min-w-0 rounded-xl px-3 py-2.5 text-sm font-mono border outline-none ${
                                isLight
                                  ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-slate-500'
                                  : 'bg-white/5 border-white/15 text-white focus:border-white/40'
                              }`}
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold opacity-75 mb-1">Aclaración (opcional)</label>
                        <input
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Ej: Primera visita, consulta puntual..."
                          className={`w-full rounded-xl px-3.5 py-2.5 text-sm border outline-none ${
                            isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-slate-500'
                              : 'bg-white/5 border-white/15 text-white focus:border-white/40'
                          }`}
                        />
                      </div>

                      {errorMsg && (
                        <div className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-500">
                          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                          <span>{errorMsg}</span>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-current/10 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setStep(3)}
                        className="inline-flex items-center gap-1 text-xs font-semibold opacity-65 hover:opacity-100"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" /> Cambiar horario
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        style={{ backgroundColor: accentHex, color: accentFg }}
                        className="px-6 py-2.5 rounded-xl disabled:opacity-45 font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-opacity hover:opacity-90 shadow-md"
                      >
                        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarIcon className="w-4 h-4" />}
                        Confirmar turno
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Footer con alto contraste y link directo a Prisma POS */}
      <footer
        className={`py-4 text-center text-xs border-t ${
          isLight
            ? 'bg-white/80 border-slate-200/80 text-slate-700'
            : 'bg-[#0f1626]/80 border-white/10 text-slate-300'
        }`}
      >
        Agenda online impulsada por{' '}
        <a
          href={SITE_URL}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: accentTextColor }}
          className="font-extrabold underline underline-offset-2 hover:opacity-80 transition-opacity"
        >
          {SITE_NAME}
        </a>
      </footer>
    </div>
  );
}
