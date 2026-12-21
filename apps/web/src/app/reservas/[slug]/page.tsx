'use client';

import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import {
  Calendar as CalendarIcon, Clock, MapPin, Phone, CheckCircle2, ChevronLeft, ChevronRight,
  Loader2, User, Scissors, MessageCircle, Sun, Moon, AlertCircle, Lock, Check, ArrowRight, ArrowLeft,
} from 'lucide-react';
import { computeThemeAccentCssVars } from '@/lib/theme-accent';

type DayKey = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
const DAY_KEYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_HEADERS = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const COUNTRY_CODES = [
  { iso: 'AR', dial: '54', label: 'AR +54', placeholder: '11 5544-3322', minDigits: 10, maxDigits: 10 },
  { iso: 'UY', dial: '598', label: 'UY +598', placeholder: '99 123 456', minDigits: 8, maxDigits: 9 },
  { iso: 'CL', dial: '56', label: 'CL +56', placeholder: '9 8765 4321', minDigits: 9, maxDigits: 9 },
  { iso: 'PY', dial: '595', label: 'PY +595', placeholder: '981 123 456', minDigits: 9, maxDigits: 9 },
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

function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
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
  const [publicTheme, setPublicTheme] = useState<'DARK' | 'LIGHT'>('DARK');

  // Progressive tabs state
  const [step, setStep] = useState<BookingStep>(1);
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
        setPublicTheme(json.tenant?.menuTheme === 'LIGHT' ? 'LIGHT' : 'DARK');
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
    setErrorMsg(null);
    const qs = new URLSearchParams({
      date: selectedDate,
      duration: String(totalDuration || 30),
      ...(showServicesStep && selectedServiceIds[0] ? { serviceId: selectedServiceIds[0] } : {}),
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
  }, [tenant, slug, apiBase, selectedDate, showServicesStep, selectedServiceIds, totalDuration, selectedUserId]);

  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDay = new Date(year, month, 1);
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

  const accentHex = tenant?.themeAccentColor || null;
  const accentStyle = useMemo(
    () => computeThemeAccentCssVars(accentHex, publicTheme === 'LIGHT') as React.CSSProperties,
    [accentHex, publicTheme],
  );

  // Unlocking logic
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

  const tabs: Array<{
    id: BookingStep;
    label: string;
    summary: string | null;
    unlocked: boolean;
    done: boolean;
  }> = showServicesStep
    ? [
        {
          id: 1,
          label: '1. Servicios',
          summary: selectedServices.length > 0 ? `${selectedServices.length} elegido${selectedServices.length > 1 ? 's' : ''}` : null,
          unlocked: true,
          done: selectedServiceIds.length > 0 && step > 1,
        },
        {
          id: 2,
          label: '2. Fecha',
          summary: selectedDate ? formatShortDate(selectedDate) : null,
          unlocked: step2Unlocked,
          done: Boolean(selectedDate) && step > 2,
        },
        {
          id: 3,
          label: '3. Horario',
          summary: selectedTime ? `${selectedTime} hs` : null,
          unlocked: step3Unlocked,
          done: Boolean(selectedTime) && step > 3,
        },
        {
          id: 4,
          label: '4. Tus datos',
          summary: null,
          unlocked: step4Unlocked,
          done: false,
        },
      ]
    : [
        {
          id: 2,
          label: '1. Fecha',
          summary: selectedDate ? formatShortDate(selectedDate) : null,
          unlocked: true,
          done: Boolean(selectedDate) && step > 2,
        },
        {
          id: 3,
          label: '2. Horario',
          summary: selectedTime ? `${selectedTime} hs` : null,
          unlocked: step3Unlocked,
          done: Boolean(selectedTime) && step > 3,
        },
        {
          id: 4,
          label: '3. Tus datos',
          summary: null,
          unlocked: step4Unlocked,
          done: false,
        },
      ];

  return (
    <div
      style={accentStyle}
      className={`min-h-screen transition-colors ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-navy text-ivory'}`}
    >
      {/* Header compacto */}
      <header className={`border-b ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light/90 border-ivory/10'} sticky top-0 z-30 backdrop-blur-md`}>
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {tenant.logoUrl ? (
              <img src={tenant.logoUrl} alt={tenant.name} className="w-9 h-9 rounded-xl object-cover border border-gold/25 flex-shrink-0" />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center flex-shrink-0">
                <Scissors className="w-4 h-4 text-gold" />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-base font-extrabold truncate leading-tight">{tenant.name}</h1>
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

          <div className="flex items-center gap-2 flex-shrink-0">
            {tenant.hasOnlineStore && (
              <div className={`inline-flex p-0.5 rounded-xl border text-xs font-bold ${isLight ? 'bg-slate-100 border-slate-200' : 'bg-navy border-ivory/15'}`}>
                <a
                  href={`/tienda/${encodeURIComponent(slug)}`}
                  className={`px-3 py-1.5 rounded-lg transition-colors ${isLight ? 'text-slate-600 hover:text-slate-900' : 'text-ivory/65 hover:text-ivory'}`}
                >
                  Tienda
                </a>
                <span className="px-3 py-1.5 rounded-lg bg-gold text-navy">
                  Reservar turno
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setPublicTheme((t) => (t === 'DARK' ? 'LIGHT' : 'DARK'))}
              className={`p-2 rounded-xl border transition-colors ${isLight ? 'border-slate-200 text-slate-600 hover:bg-slate-100' : 'border-ivory/15 text-ivory/70 hover:bg-white/5'}`}
              title={isLight ? 'Modo oscuro' : 'Modo claro'}
            >
              {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-4 space-y-3">
        {(tenant.menuBannerUrl || tenant.menuSubtitle) && !confirmed && (
          <div className={`rounded-2xl overflow-hidden border ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-ivory/10'}`}>
            {tenant.menuBannerUrl && (
              <img src={tenant.menuBannerUrl} alt={tenant.name} className="w-full h-24 sm:h-28 object-cover" />
            )}
            {tenant.menuSubtitle && (
              <p className={`px-4 py-2 text-xs ${isLight ? 'text-slate-600' : 'text-ivory/70'}`}>{tenant.menuSubtitle}</p>
            )}
          </div>
        )}
        {confirmed ? (
          <div className={`max-w-md mx-auto rounded-3xl border p-7 text-center space-y-4 shadow-xl ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-gold/25'}`}>
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9 text-emerald-500" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold">¡Turno solicitado!</h2>
              <p className={`text-xs mt-1 ${isLight ? 'text-slate-500' : 'text-ivory/60'}`}>
                Te avisaremos por <strong>WhatsApp</strong> cuando <strong>{tenant.name}</strong> confirme tu turno.
              </p>
            </div>
            <div className={`rounded-2xl p-4 text-left space-y-2 text-xs border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-navy/70 border-ivory/10'}`}>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Servicio(s)</span>
                <span className="font-bold text-right">{confirmed.service.name} ({confirmed.service.duration} min)</span>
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
              {Number(confirmed.service.price) > 0 && (
                <div className="flex justify-between gap-2 pt-2 border-t border-current/10">
                  <span className="opacity-65">Valor estimado</span>
                  <span className="font-extrabold text-gold">{fmtARS(confirmed.service.price)}</span>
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
                className={`w-full py-2.5 rounded-xl font-semibold text-xs border transition-colors ${isLight ? 'border-slate-300 text-slate-700 hover:bg-slate-100' : 'border-ivory/15 text-ivory/75 hover:bg-white/5'}`}
              >
                Reservar otro turno
              </button>
            </div>
          </div>
        ) : tenant.bookingConfig?.includeServices && services.length === 0 ? (
          <div className={`max-w-md mx-auto rounded-2xl border p-8 text-center space-y-2 ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-ivory/10'}`}>
            <CalendarIcon className="w-8 h-8 text-gold mx-auto" />
            <h2 className="text-base font-bold">Próximamente turnos online</h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-ivory/55'}`}>
              Este negocio aún no cargó sus servicios para reserva online.
            </p>
          </div>
        ) : (
          <>
            {/* Barra de pestañas progresivas que se van desbloqueando */}
            <div className={`grid gap-2 ${showServicesStep ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
              {tabs.map((t) => {
                const isActive = step === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={!t.unlocked}
                    onClick={() => t.unlocked && setStep(t.id)}
                    className={`rounded-xl px-3 py-2.5 border text-left transition-all flex items-center justify-between gap-2 ${
                      isActive
                        ? 'bg-gold/15 border-gold text-gold shadow-sm'
                        : t.done
                          ? isLight
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                          : t.unlocked
                            ? isLight
                              ? 'bg-white border-slate-200 text-slate-700 hover:border-gold/50'
                              : 'bg-navy-light border-ivory/15 text-ivory/80 hover:border-gold/40'
                            : isLight
                              ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-60'
                              : 'bg-navy/50 border-ivory/5 text-ivory/30 cursor-not-allowed opacity-60'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold truncate">{t.label}</p>
                      <p className="text-[10px] opacity-75 truncate">
                        {t.summary || (t.unlocked ? (isActive ? 'En curso' : 'Disponible') : 'Bloqueado')}
                      </p>
                    </div>
                    {t.done ? (
                      <Check className="w-3.5 h-3.5 flex-shrink-0 text-emerald-400" />
                    ) : !t.unlocked ? (
                      <Lock className="w-3 h-3 flex-shrink-0 opacity-50" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Contenido de la pestaña activa (entra en 1 viewport) */}
            <div className={`rounded-2xl border p-5 space-y-4 ${isLight ? 'bg-white border-slate-200' : 'bg-navy-light border-ivory/10'}`}>
              {/* ═══ PASO 1: SERVICIOS (MULTI-SELECCIÓN TENTATIVA) ═══ */}
              {step === 1 && (
                <>
                  <div className="space-y-1">
                    <h2 className="text-base font-extrabold">Elegí uno o más servicios</h2>
                    <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-ivory/60'}`}>
                      La selección es <strong>tentativa</strong> para reservar el tiempo estimado; si querés sumar o cambiar algo en el momento, lo definís en el local.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[300px] overflow-y-auto pr-0.5">
                    {services.map((svc) => {
                      const active = selectedServiceIds.includes(svc.id);
                      return (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => toggleService(svc.id)}
                          className={`text-left rounded-xl p-3 border transition-all flex flex-col justify-between gap-2 ${
                            active
                              ? 'bg-gold/15 border-gold shadow-sm'
                              : isLight
                                ? 'bg-slate-50 border-slate-200 hover:border-slate-300'
                                : 'bg-navy/60 border-ivory/10 hover:border-gold/35'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold leading-snug">{svc.name}</span>
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 ${
                                active ? 'bg-gold border-gold text-navy' : 'border-current/25'
                              }`}
                            >
                              {active && <Check className="w-3 h-3" />}
                            </span>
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

                  {professionals.length > 1 && (
                    <div className="pt-2 border-t border-current/10 space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider opacity-60">Profesional (opcional)</p>
                      <div className="flex flex-wrap gap-1.5">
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

                  <div className="pt-3 border-t border-current/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs">
                      {selectedServices.length > 0 ? (
                        <span>
                          <strong>{selectedServices.length}</strong> servicio(s) · <strong>{totalDuration} min</strong> ·{' '}
                          <strong className="text-gold">{fmtARS(totalPrice)}</strong> estimado
                        </span>
                      ) : (
                        <span className="opacity-55">Seleccioná al menos 1 servicio para continuar</span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!step2Unlocked}
                      onClick={() => setStep(2)}
                      className="px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-40 text-navy font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      Elegir fecha <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}

              {/* ═══ PASO 2: FECHA (CALENDARIO MINIMALISTA) ═══ */}
              {step === 2 && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-extrabold">Elegí el día</h2>
                      <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-ivory/55'}`}>
                        Los días tachados corresponden a días cerrados según el horario del negocio.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
                        className={`p-1.5 rounded-lg border ${isLight ? 'border-slate-200 hover:bg-slate-100' : 'border-ivory/10 hover:bg-white/5'}`}
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="text-xs font-bold min-w-[115px] text-center">
                        {MONTH_NAMES[viewMonth.getMonth()]} {viewMonth.getFullYear()}
                      </span>
                      <button
                        type="button"
                        onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
                        className={`p-1.5 rounded-lg border ${isLight ? 'border-slate-200 hover:bg-slate-100' : 'border-ivory/10 hover:bg-white/5'}`}
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="grid grid-cols-7 gap-1.5 mb-1.5">
                      {WEEKDAY_HEADERS.map((w) => (
                        <div key={w} className="text-center text-[10px] font-bold opacity-45 py-1">
                          {w}
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1.5">
                      {calendarDays.map((cell, idx) => {
                        if (!cell) return <div key={`empty-${idx}`} className="h-11" />;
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
                            title={cell.closed ? 'Cerrado' : cell.dateStr}
                            className={`h-11 rounded-xl text-xs font-bold border transition-all ${
                              isSelected
                                ? 'bg-gold text-navy border-gold shadow-md shadow-gold/25'
                                : cell.disabled
                                  ? 'opacity-25 cursor-not-allowed line-through border-transparent'
                                  : isToday
                                    ? 'border-gold/50 bg-gold/10 text-gold hover:bg-gold/20'
                                    : isLight
                                      ? 'bg-slate-50 border-slate-200 hover:border-gold text-slate-800'
                                      : 'bg-navy/60 border-ivory/10 hover:border-gold/50 text-ivory'
                            }`}
                          >
                            {cell.dayNum}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-current/10 flex items-center justify-between">
                    {showServicesStep ? (
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="inline-flex items-center gap-1 text-xs font-semibold opacity-65 hover:opacity-100"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" /> Cambiar servicios
                      </button>
                    ) : (
                      <span className="text-[11px] opacity-55">Seleccioná una fecha para ver horarios</span>
                    )}
                    {selectedDate && (
                      <button
                        type="button"
                        onClick={() => setStep(3)}
                        className="px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-xs inline-flex items-center gap-1.5"
                      >
                        Ver horarios <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </>
              )}

              {/* ═══ PASO 3: HORARIO ═══ */}
              {step === 3 && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-extrabold capitalize">
                        Horarios para {formatReadableDate(selectedDate)}
                      </h2>
                      <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-ivory/55'}`}>
                        Duración estimada: <strong>{totalDuration} min</strong>
                        {showServicesStep && selectedServices.length > 0
                          ? ` (${selectedServices.map((s) => s.name).join(' + ')})`
                          : ''}
                      </p>
                    </div>
                  </div>

                  {loadingSlots ? (
                    <div className="flex items-center justify-center py-12">
                      <Loader2 className="w-6 h-6 text-gold animate-spin" />
                    </div>
                  ) : dayClosed ? (
                    <p className="text-xs opacity-60 py-8 text-center">El negocio se encuentra cerrado ese día. Elegí otra fecha.</p>
                  ) : slots.filter((s) => s.available).length === 0 ? (
                    <p className="text-xs opacity-60 py-8 text-center">No quedan turnos disponibles para este día. Probá con otra fecha.</p>
                  ) : (
                    <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 max-h-[240px] overflow-y-auto pr-1">
                      {slots.map((s) => {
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

                  <div className="pt-2 border-t border-current/10 flex items-center justify-between">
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
                        className="px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-xs inline-flex items-center gap-1.5"
                      >
                        Cargar mis datos <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </>
              )}

              {/* ═══ PASO 4: TUS DATOS + CONFIRMACIÓN ═══ */}
              {step === 4 && (
                <form onSubmit={handleConfirmBooking} className="space-y-4">
                  {/* Resumen compacto del turno */}
                  <div className={`rounded-xl p-3.5 border text-xs flex flex-wrap items-center justify-between gap-2 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-navy/60 border-gold/25'}`}>
                    <div>
                      <p className="font-bold">
                        {showServicesStep && selectedServices.length > 0
                          ? selectedServices.map((s) => s.name).join(' + ')
                          : 'Turno general'}
                      </p>
                      <p className="opacity-65 capitalize mt-0.5">
                        {formatReadableDate(selectedDate)} · <strong className="text-gold">{selectedTime} hs</strong> · {totalDuration} min
                      </p>
                    </div>
                    {showServicesStep && totalPrice > 0 && (
                      <span className="text-base font-extrabold text-gold tabular-nums">{fmtARS(totalPrice)}</span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs opacity-70 mb-1">Tu nombre *</label>
                      <input
                        required
                        minLength={2}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Ej: Lucas Gómez"
                        className={`w-full rounded-xl px-3.5 py-2.5 text-sm border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-navy/60 border-ivory/15 text-ivory'}`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs opacity-70 mb-1">Tu WhatsApp * (te avisamos por acá)</label>
                      <div className="flex items-stretch gap-1.5">
                        <select
                          aria-label="Característica del país"
                          value={phoneDial}
                          onChange={(e) => setPhoneDial(e.target.value)}
                          className={`rounded-xl px-2 py-2.5 text-xs font-semibold border outline-none focus:border-gold ${isLight ? 'bg-slate-100 border-slate-300 text-slate-900' : 'bg-navy border-ivory/15 text-ivory'}`}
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
                          className={`flex-1 min-w-0 rounded-xl px-3 py-2.5 text-sm font-mono border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-navy/60 border-ivory/15 text-ivory'}`}
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs opacity-70 mb-1">Aclaración (opcional)</label>
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ej: Capaz sumo barba en el momento, primera vez..."
                      className={`w-full rounded-xl px-3.5 py-2.5 text-sm border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-navy/60 border-ivory/15 text-ivory'}`}
                    />
                  </div>

                  {errorMsg && (
                    <div className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-400">
                      <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-current/10 flex items-center justify-between gap-3">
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
                      className="px-6 py-3 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-45 text-navy font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-lg shadow-gold/20"
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarIcon className="w-4 h-4" />}
                      Confirmar turno
                    </button>
                  </div>
                </form>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
