'use client';

import { useState, useEffect } from 'react';
import { Clock, Save, Loader2, Wallet, QrCode, TimerOff, Plus, Trash2, Copy, CalendarDays, RotateCcw, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import SpanishDatePicker from '@/components/ui/SpanishDatePicker';
import { getDefaultArgentineHolidays, resolveClientSpecialHours } from '@/lib/argentine-holidays';

interface SpecialDateHour {
  date: string;
  label?: string;
  closed: boolean;
  shifts: ShiftRange[];
}

type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

interface ShiftRange {
  open: string;
  close: string;
}

interface DaySchedule {
  enabled: boolean;
  shifts: ShiftRange[];
}

type HoursState = Record<DayKey, DaySchedule>;

const DAYS: Array<{ key: DayKey; label: string }> = [
  { key: 'mon', label: 'Lunes' },
  { key: 'tue', label: 'Martes' },
  { key: 'wed', label: 'Miércoles' },
  { key: 'thu', label: 'Jueves' },
  { key: 'fri', label: 'Viernes' },
  { key: 'sat', label: 'Sábado' },
  { key: 'sun', label: 'Domingo' },
];

const DEFAULT_HOURS: HoursState = {
  mon: { enabled: true,  shifts: [{ open: '09:00', close: '21:00' }] },
  tue: { enabled: true,  shifts: [{ open: '09:00', close: '21:00' }] },
  wed: { enabled: true,  shifts: [{ open: '09:00', close: '21:00' }] },
  thu: { enabled: true,  shifts: [{ open: '09:00', close: '21:00' }] },
  fri: { enabled: true,  shifts: [{ open: '09:00', close: '21:00' }] },
  sat: { enabled: true,  shifts: [{ open: '09:00', close: '21:00' }] },
  sun: { enabled: false, shifts: [{ open: '10:00', close: '20:00' }] },
};

type RawBusinessHours = Record<
  string,
  { enabled: boolean; open?: string; close?: string; shifts?: ShiftRange[] }
> | null | undefined;

function mergeHours(raw?: RawBusinessHours): HoursState {
  const out: HoursState = {
    mon: { enabled: DEFAULT_HOURS.mon.enabled, shifts: DEFAULT_HOURS.mon.shifts.map((s) => ({ ...s })) },
    tue: { enabled: DEFAULT_HOURS.tue.enabled, shifts: DEFAULT_HOURS.tue.shifts.map((s) => ({ ...s })) },
    wed: { enabled: DEFAULT_HOURS.wed.enabled, shifts: DEFAULT_HOURS.wed.shifts.map((s) => ({ ...s })) },
    thu: { enabled: DEFAULT_HOURS.thu.enabled, shifts: DEFAULT_HOURS.thu.shifts.map((s) => ({ ...s })) },
    fri: { enabled: DEFAULT_HOURS.fri.enabled, shifts: DEFAULT_HOURS.fri.shifts.map((s) => ({ ...s })) },
    sat: { enabled: DEFAULT_HOURS.sat.enabled, shifts: DEFAULT_HOURS.sat.shifts.map((s) => ({ ...s })) },
    sun: { enabled: DEFAULT_HOURS.sun.enabled, shifts: DEFAULT_HOURS.sun.shifts.map((s) => ({ ...s })) },
  };
  if (!raw || typeof raw !== 'object') return out;
  for (const d of DAYS) {
    const item = raw[d.key];
    if (!item) continue;
    if (Array.isArray(item.shifts) && item.shifts.length > 0) {
      const validShifts = item.shifts
        .filter((s) => s && typeof s.open === 'string' && typeof s.close === 'string')
        .map((s) => ({ open: s.open, close: s.close }));
      if (validShifts.length > 0) {
        out[d.key] = { enabled: Boolean(item.enabled), shifts: validShifts };
        continue;
      }
    }
    if (typeof item.open === 'string' && typeof item.close === 'string') {
      out[d.key] = {
        enabled: Boolean(item.enabled),
        shifts: [{ open: item.open, close: item.close }],
      };
    }
  }
  return out;
}

function parseMinutes(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function computeOrderCutoffTime(open: string, close: string, cutoffMin: number): string | null {
  const o = parseMinutes(open);
  const c = parseMinutes(close);
  if (o === null || c === null || o === c) return null;
  const dur = c > o ? c - o : 1440 - o + c;
  const safe = Math.max(0, Math.min(cutoffMin, dur));
  const end = ((o + dur - safe) % 1440 + 1440) % 1440;
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

function suggestNextShift(existing: ShiftRange[]): ShiftRange {
  const last = existing[existing.length - 1];
  if (!last) return { open: '09:00', close: '13:00' };
  const closeMin = parseMinutes(last.close);
  if (closeMin !== null && closeMin <= 15 * 60) {
    return { open: '17:00', close: '21:00' };
  }
  if (closeMin !== null && closeMin <= 19 * 60) {
    return { open: '20:00', close: '23:30' };
  }
  return { open: '18:00', close: '22:00' };
}

export default function BusinessHoursCard() {
  const { tenant, subscription, refreshSession } = useAuth();
  const legacyBoth = Boolean(tenant?.autoCashEnabled && !tenant?.autoCashOpenEnabled && !tenant?.autoCashCloseEnabled);
  const [autoCashOpenEnabled, setAutoCashOpenEnabled] = useState(Boolean(tenant?.autoCashOpenEnabled || legacyBoth));
  const [autoCashCloseEnabled, setAutoCashCloseEnabled] = useState(Boolean(tenant?.autoCashCloseEnabled || legacyBoth));
  const [menuHoursEnabled, setMenuHoursEnabled] = useState(Boolean(tenant?.menuHoursEnabled));
  const [menuOrderCutoffMinutes, setMenuOrderCutoffMinutes] = useState<string>(
    String(Number(tenant?.menuOrderCutoffMinutes ?? 0)),
  );
  const [hours, setHours] = useState<HoursState>(() => mergeHours(tenant?.businessHours));
  const [specialHours, setSpecialHours] = useState<SpecialDateHour[]>(() =>
    resolveClientSpecialHours(tenant?.specialHours),
  );
  const [hoursTab, setHoursTab] = useState<'weekly' | 'special'>('weekly');
  const [newSpecialDate, setNewSpecialDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [newSpecialLabel, setNewSpecialLabel] = useState('');
  const [newSpecialClosed, setNewSpecialClosed] = useState(true);
  const [newSpecialOpen, setNewSpecialOpen] = useState('10:00');
  const [newSpecialClose, setNewSpecialClose] = useState('14:00');
  const [showPastSpecials, setShowPastSpecials] = useState(false);
  const [saving, setSaving] = useState(false);

  const todayIsoLocal = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const MONTHS_SHORT_ES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
  const visibleSpecialHours = showPastSpecials
    ? specialHours
    : specialHours.filter((sp) => sp.date >= todayIsoLocal);
  const pastSpecialCount = specialHours.length - specialHours.filter((sp) => sp.date >= todayIsoLocal).length;

  useEffect(() => {
    const both = Boolean(tenant?.autoCashEnabled && !tenant?.autoCashOpenEnabled && !tenant?.autoCashCloseEnabled);
    setAutoCashOpenEnabled(Boolean(tenant?.autoCashOpenEnabled || both));
    setAutoCashCloseEnabled(Boolean(tenant?.autoCashCloseEnabled || both));
    setMenuHoursEnabled(Boolean(tenant?.menuHoursEnabled));
    setMenuOrderCutoffMinutes(String(Number(tenant?.menuOrderCutoffMinutes ?? 0)));
    setHours(mergeHours(tenant?.businessHours));
    setSpecialHours(resolveClientSpecialHours(tenant?.specialHours));
  }, [
    tenant?.autoCashEnabled,
    tenant?.autoCashOpenEnabled,
    tenant?.autoCashCloseEnabled,
    tenant?.menuHoursEnabled,
    tenant?.menuOrderCutoffMinutes,
    tenant?.businessHours,
    tenant?.specialHours,
  ]);

  const handleAddSpecialDate = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newSpecialDate)) {
      toast.error('Elegí una fecha válida');
      return;
    }
    if (!newSpecialClosed) {
      const o = parseMinutes(newSpecialOpen);
      const c = parseMinutes(newSpecialClose);
      if (o === null || c === null || o >= c) {
        toast.error('La hora de cierre debe ser posterior a la de apertura');
        return;
      }
    }
    const entry: SpecialDateHour = {
      date: newSpecialDate,
      label: newSpecialLabel.trim() || (newSpecialClosed ? 'Feriado / Cerrado' : 'Horario especial'),
      closed: newSpecialClosed,
      shifts: newSpecialClosed ? [] : [{ open: newSpecialOpen, close: newSpecialClose }],
    };
    setSpecialHours((prev) =>
      [...prev.filter((x) => x.date !== entry.date), entry].sort((a, b) => a.date.localeCompare(b.date)),
    );
    setNewSpecialLabel('');
    toast.success('Fecha agregada. Tocá "Guardar horarios" para aplicar.');
  };

  const cutoffNum = Math.max(0, Math.min(240, Math.floor(Number(menuOrderCutoffMinutes) || 0)));

  const updateShift = (day: DayKey, idx: number, field: 'open' | 'close', val: string) => {
    setHours((prev) => ({
      ...prev,
      [day]: {
        ...prev[day],
        shifts: prev[day].shifts.map((s, i) => (i === idx ? { ...s, [field]: val } : s)),
      },
    }));
  };

  const addShift = (day: DayKey) => {
    setHours((prev) => {
      const current = prev[day].shifts;
      if (current.length >= 6) return prev;
      return {
        ...prev,
        [day]: {
          ...prev[day],
          shifts: [...current, suggestNextShift(current)],
        },
      };
    });
  };

  const removeShift = (day: DayKey, idx: number) => {
    setHours((prev) => {
      const current = prev[day].shifts;
      if (current.length <= 1) return prev;
      return {
        ...prev,
        [day]: {
          ...prev[day],
          shifts: current.filter((_, i) => i !== idx),
        },
      };
    });
  };

  const copyDayToEnabledDays = (sourceDay: DayKey) => {
    const sourceShifts = hours[sourceDay].shifts.map((s) => ({ ...s }));
    setHours((prev) => {
      const next = { ...prev };
      for (const d of DAYS) {
        if (d.key !== sourceDay && next[d.key].enabled) {
          next[d.key] = { ...next[d.key], shifts: sourceShifts.map((s) => ({ ...s })) };
        }
      }
      return next;
    });
    toast.success('Intervalos copiados a los demás días activos');
  };

  const handleSave = async () => {
    for (const d of DAYS) {
      const cfg = hours[d.key];
      if (!cfg.enabled) continue;
      for (const s of cfg.shifts) {
        const o = parseMinutes(s.open);
        const c = parseMinutes(s.close);
        if (o === null || c === null || o === c) {
          toast.error(`Revisá los horarios de ${d.label}: apertura y cierre deben ser distintos.`);
          return;
        }
      }
    }

    setSaving(true);
    try {
      const payloadHours: Record<string, { enabled: boolean; open: string; close: string; shifts: ShiftRange[] }> = {};
      for (const d of DAYS) {
        const cfg = hours[d.key];
        const first = cfg.shifts[0] ?? { open: '09:00', close: '21:00' };
        payloadHours[d.key] = {
          enabled: cfg.enabled,
          open: first.open,
          close: first.close,
          shifts: cfg.shifts,
        };
      }

      await api.patch('/auth/tenant', {
        autoCashEnabled: autoCashOpenEnabled || autoCashCloseEnabled,
        autoCashOpenEnabled,
        autoCashCloseEnabled,
        menuHoursEnabled,
        menuOrderCutoffMinutes: cutoffNum,
        businessHours: payloadHours,
        specialHours,
      });
      await refreshSession();
      toast.success('Horarios de funcionamiento guardados correctamente');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar horarios');
    } finally {
      setSaving(false);
    }
  };

  const isGastroOrHybrid = tenant?.businessProfile === 'GASTRONOMY' || tenant?.businessProfile === 'HYBRID';
  const showMenuHoursSwitch = Boolean(subscription?.hasMenu && isGastroOrHybrid);

  return (
    <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
      <div className="px-4 py-3 border-b border-gold/10 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Clock className="w-4 h-4 text-gold shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ivory leading-tight">Horarios de funcionamiento del negocio</h3>
            <p className="text-[11px] text-ivory/45 truncate">
              {isGastroOrHybrid
                ? 'Horarios cortados o nocturnos (hora Argentina) para caja automática y Carta Pública.'
                : 'Horarios cortados o de atención (hora Argentina) para caja automática y agenda de turnos.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-50 transition-colors flex-shrink-0"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          Guardar horarios
        </button>
      </div>

      <div className="p-4 space-y-3">
        {/* Switches de aplicación: Caja automática (y Carta Pública solo en Gastronomía) */}
        <div className={`grid grid-cols-1 md:grid-cols-2 ${showMenuHoursSwitch ? 'xl:grid-cols-3' : ''} gap-2.5`}>
          {subscription?.hasCashRegister && (
            <>
              <div
                className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                  autoCashOpenEnabled
                    ? 'bg-emerald-500/8 border-emerald-500/35'
                    : 'bg-navy/60 border-ivory/10'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <Wallet className={`w-4 h-4 mt-0.5 shrink-0 ${autoCashOpenEnabled ? 'text-emerald-400' : 'text-ivory/45'}`} />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory leading-tight">Apertura automática de caja</p>
                    <p className="text-[11px] text-ivory/50 mt-0.5 line-clamp-1">
                      Abre caja al iniciar cada intervalo horario.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoCashOpenEnabled}
                  onClick={() => setAutoCashOpenEnabled((v) => !v)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    autoCashOpenEnabled ? 'bg-emerald-500' : 'bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                      autoCashOpenEnabled ? 'translate-x-[18px]' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div
                className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                  autoCashCloseEnabled
                    ? 'bg-amber-500/8 border-amber-500/35'
                    : 'bg-navy/60 border-ivory/10'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <Wallet className={`w-4 h-4 mt-0.5 shrink-0 ${autoCashCloseEnabled ? 'text-amber-400' : 'text-ivory/45'}`} />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory leading-tight">Cierre automático de caja</p>
                    <p className="text-[11px] text-ivory/50 mt-0.5 line-clamp-1">
                      Cierra al finalizar cada intervalo (apagado = arqueo manual).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoCashCloseEnabled}
                  onClick={() => setAutoCashCloseEnabled((v) => !v)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    autoCashCloseEnabled ? 'bg-amber-500' : 'bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                      autoCashCloseEnabled ? 'translate-x-[18px]' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </>
          )}

          {showMenuHoursSwitch && (
            <div
              className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                !menuHoursEnabled
                  ? 'bg-emerald-500/10 border-emerald-500/35'
                  : 'bg-navy/60 border-ivory/10'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <QrCode className={`w-4 h-4 mt-0.5 shrink-0 ${!menuHoursEnabled ? 'text-emerald-400' : 'text-ivory/45'}`} />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ivory leading-tight">Recibir pedidos fuera de horario</p>
                  <p className="text-[11px] text-ivory/55 mt-0.5 leading-snug">
                    {!menuHoursEnabled
                      ? 'Activo: el cliente puede pedir con el local cerrado y ve un aviso de que se tratará al abrir.'
                      : 'Desactivado: la Carta Pública bloquea pedidos fuera del horario de atención.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={!menuHoursEnabled}
                onClick={() => setMenuHoursEnabled((v) => !v)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  !menuHoursEnabled ? 'bg-emerald-500' : 'bg-white/20'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    !menuHoursEnabled ? 'translate-x-[18px]' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}
        </div>

        {/* Corte anticipado de pedidos en Carta Pública */}
        {showMenuHoursSwitch && menuHoursEnabled && (
          <div className="rounded-xl bg-navy/70 border border-gold/20 px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <TimerOff className="w-4 h-4 text-gold shrink-0" />
                <p className="text-xs text-ivory/80">
                  <strong className="text-ivory">Corte anticipado en Carta Pública:</strong> aceptar pedidos hasta X min antes del cierre (0 = sin corte).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  data-vk-inline="true"
                  min={0}
                  max={240}
                  step={1}
                  value={menuOrderCutoffMinutes}
                  onChange={(e) => setMenuOrderCutoffMinutes(e.target.value)}
                  onBlur={() => setMenuOrderCutoffMinutes(String(cutoffNum))}
                  className="w-16 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory font-mono text-center outline-none"
                />
                <span className="text-xs text-ivory/60 font-medium">min antes</span>
              </div>
            </div>
          </div>
        )}

        {/* Selector compacto: Horarios semanales vs Feriados y fechas especiales */}
        <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-ivory/10">
          <div className="inline-flex p-0.5 rounded-xl bg-navy border border-ivory/15 text-xs font-bold">
            <button
              type="button"
              onClick={() => setHoursTab('weekly')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                hoursTab === 'weekly' ? 'bg-gold text-navy' : 'text-ivory/65 hover:text-ivory'
              }`}
            >
              <Clock className="w-3.5 h-3.5" /> Horarios semanales
            </button>
            <button
              type="button"
              onClick={() => setHoursTab('special')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                hoursTab === 'special' ? 'bg-gold text-navy' : 'text-ivory/65 hover:text-ivory'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" /> Feriados y fechas especiales
              {specialHours.length > 0 && (
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${hoursTab === 'special' ? 'bg-navy/20 text-navy' : 'bg-white/10 text-ivory'}`}>
                  {specialHours.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {hoursTab === 'special' ? (
          <div className="space-y-3">
            {/* Alta / edición rápida en 1 sola barra compacta */}
            <div className="rounded-xl bg-navy/60 border border-ivory/10 p-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-ivory/50 mb-1">Fecha</label>
                  <SpanishDatePicker value={newSpecialDate} onChange={setNewSpecialDate} />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-ivory/50 mb-1">Motivo (opcional)</label>
                  <input
                    type="text"
                    value={newSpecialLabel}
                    onChange={(e) => setNewSpecialLabel(e.target.value)}
                    placeholder="Ej: Navidad, Feriado..."
                    className="w-full bg-white/5 border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <div className="inline-flex p-0.5 rounded-lg bg-navy border border-ivory/15 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setNewSpecialClosed(true)}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        newSpecialClosed ? 'bg-red-500/25 text-red-300' : 'text-ivory/55 hover:text-ivory'
                      }`}
                    >
                      Cerrado
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewSpecialClosed(false)}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        !newSpecialClosed ? 'bg-emerald-500/25 text-emerald-300' : 'text-ivory/55 hover:text-ivory'
                      }`}
                    >
                      Horario especial
                    </button>
                  </div>
                  {!newSpecialClosed ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="time"
                        value={newSpecialOpen}
                        onChange={(e) => setNewSpecialOpen(e.target.value)}
                        className="flex-1 bg-navy border border-ivory/15 focus:border-gold rounded-xl px-2.5 py-1.5 text-xs text-ivory font-mono outline-none"
                      />
                      <span className="text-ivory/40">–</span>
                      <input
                        type="time"
                        value={newSpecialClose}
                        onChange={(e) => setNewSpecialClose(e.target.value)}
                        className="flex-1 bg-navy border border-ivory/15 focus:border-gold rounded-xl px-2.5 py-1.5 text-xs text-ivory font-mono outline-none"
                      />
                    </div>
                  ) : (
                    <div className="px-3 py-2 rounded-xl bg-white/[0.03] border border-ivory/10 text-[11px] text-ivory/50">
                      Local cerrado todo el día
                    </div>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddSpecialDate}
                    className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> Guardar fecha
                  </button>
                </div>
              </div>
            </div>

            {/* Header de lista + filtros */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-ivory/75">
                  Próximos feriados y fechas especiales ({visibleSpecialHours.length})
                </span>
                {pastSpecialCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowPastSpecials((v) => !v)}
                    className="text-[11px] font-medium text-ivory/45 hover:text-ivory underline underline-offset-2"
                  >
                    {showPastSpecials ? 'Ocultar pasados' : `Ver pasados (${pastSpecialCount})`}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  const defaults = getDefaultArgentineHolidays();
                  setSpecialHours((prev) => {
                    const map = new Map(prev.map((x) => [x.date, x]));
                    for (const d of defaults) {
                      if (!map.has(d.date)) map.set(d.date, d);
                    }
                    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
                  });
                  toast.success('Feriados argentinos restaurados');
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-gold hover:text-gold-light"
              >
                <RotateCcw className="w-3 h-3" /> Restaurar feriados AR
              </button>
            </div>

            {/* Grilla compacta de 3 columnas con mini-calendario visual */}
            {visibleSpecialHours.length === 0 ? (
              <div className="rounded-xl border border-dashed border-ivory/15 py-8 text-center">
                <p className="text-xs text-ivory/50">No hay feriados ni fechas especiales próximos.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 max-h-[240px] overflow-y-auto pr-0.5">
                {visibleSpecialHours.map((sp) => {
                  const [y, m, d] = sp.date.split('-');
                  const monthLabel = MONTHS_SHORT_ES[Math.max(0, Number(m) - 1)] ?? m;
                  const isPast = sp.date < todayIsoLocal;
                  return (
                    <div
                      key={sp.date}
                      className={`group flex items-center gap-2.5 p-2.5 rounded-xl border transition-colors ${
                        isPast
                          ? 'bg-white/[0.02] border-ivory/5 opacity-50'
                          : 'bg-navy/70 border-ivory/10 hover:border-gold/35'
                      }`}
                    >
                      {/* Mini calendario visual */}
                      <div
                        className={`w-11 h-11 rounded-xl border flex flex-col items-center justify-center flex-shrink-0 ${
                          sp.closed
                            ? 'bg-red-500/10 border-red-500/25 text-red-300'
                            : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                        }`}
                      >
                        <span className="text-[9px] font-extrabold tracking-wider leading-none">{monthLabel}</span>
                        <span className="text-sm font-extrabold tabular-nums leading-tight mt-0.5">{d}</span>
                      </div>

                      {/* Info + pill de estado */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-ivory truncate">
                            {sp.label || (sp.closed ? 'Feriado' : 'Horario especial')}
                          </p>
                          <span className="text-[10px] text-ivory/35 tabular-nums flex-shrink-0">{y}</span>
                        </div>
                        <span
                          className={`inline-flex items-center mt-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            sp.closed
                              ? 'bg-red-500/15 text-red-300'
                              : 'bg-emerald-500/15 text-emerald-300 tabular-nums'
                          }`}
                        >
                          {sp.closed
                            ? 'Cerrado'
                            : sp.shifts.map((s) => `${s.open} – ${s.close}`).join(' · ')}
                        </span>
                      </div>

                      {/* Acciones claras: Editar / Eliminar */}
                      <div className="flex items-center gap-0.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setNewSpecialDate(sp.date);
                            setNewSpecialLabel(sp.label || '');
                            setNewSpecialClosed(sp.closed);
                            if (!sp.closed && sp.shifts[0]) {
                              setNewSpecialOpen(sp.shifts[0].open);
                              setNewSpecialClose(sp.shifts[0].close);
                            }
                          }}
                          title="Editar fecha u horario"
                          className="p-1.5 rounded-lg text-ivory/45 hover:text-gold hover:bg-gold/10 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSpecialHours((prev) => prev.filter((x) => x.date !== sp.date))}
                          title="Eliminar fecha"
                          className="p-1.5 rounded-lg text-ivory/45 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
        /* Lista compacta de días con intervalos (7 días en 1 viewport) */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
          {DAYS.map((d) => {
            const cfg = hours[d.key];
            return (
              <div
                key={d.key}
                className={`px-3 py-2 rounded-xl border transition-colors ${
                  cfg.enabled
                    ? 'bg-navy/60 border-gold/20'
                    : 'bg-white/[0.02] border-ivory/10 opacity-60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none w-[98px] pt-1 flex-shrink-0">
                    <input
                      type="checkbox"
                      checked={cfg.enabled}
                      onChange={(e) =>
                        setHours((prev) => ({
                          ...prev,
                          [d.key]: { ...prev[d.key], enabled: e.target.checked },
                        }))
                      }
                      className="w-3.5 h-3.5 accent-gold cursor-pointer"
                    />
                    <span className="text-xs font-bold text-ivory truncate">{d.label}</span>
                  </label>

                  {cfg.enabled ? (
                    <div className="flex-1 min-w-0 space-y-1.5">
                      {cfg.shifts.map((shift, idx) => {
                        const orderUntil =
                          subscription?.hasMenu && menuHoursEnabled && cutoffNum > 0
                            ? computeOrderCutoffTime(shift.open, shift.close, cutoffNum)
                            : null;
                        return (
                          <div key={idx} className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {cfg.shifts.length > 1 && (
                                <span className="text-[10px] font-semibold text-ivory/40">T{idx + 1}</span>
                              )}
                              <input
                                type="time"
                                value={shift.open}
                                onChange={(e) => updateShift(d.key, idx, 'open', e.target.value)}
                                aria-label={`${d.label} apertura`}
                                className="bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory font-mono outline-none"
                              />
                              <span className="text-ivory/35">–</span>
                              <input
                                type="time"
                                value={shift.close}
                                onChange={(e) => updateShift(d.key, idx, 'close', e.target.value)}
                                aria-label={`${d.label} cierre`}
                                className="bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory font-mono outline-none"
                              />
                              {orderUntil && (
                                <span className="px-1.5 py-0.5 rounded-md bg-gold/10 border border-gold/25 text-[10px] font-semibold text-gold">
                                  hasta {orderUntil}
                                </span>
                              )}
                              {cfg.shifts.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeShift(d.key, idx)}
                                  title="Quitar intervalo"
                                  className="p-1 rounded-lg text-ivory/40 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>

                            {idx === 0 && (
                              <div className="flex items-center gap-1 flex-shrink-0">
                                {cfg.shifts.length < 6 && (
                                  <button
                                    type="button"
                                    onClick={() => addShift(d.key)}
                                    title="Agregar otro intervalo (horario cortado)"
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/10 hover:border-gold/30 text-[10px] font-semibold text-ivory/70 hover:text-gold transition-colors"
                                  >
                                    <Plus className="w-3 h-3" />
                                    Tramo
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => copyDayToEnabledDays(d.key)}
                                  title="Copiar este horario a todos los días activos"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.03] hover:bg-white/10 border border-ivory/10 text-[10px] text-ivory/50 hover:text-ivory transition-colors"
                                >
                                  <Copy className="w-3 h-3" />
                                  Copiar
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <span className="text-xs text-ivory/40 italic pt-1">Cerrado</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>
    </div>
  );
}
