'use client';

import { useState, useEffect } from 'react';
import { Clock, Save, Loader2, Sparkles, Wallet, QrCode, TimerOff } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

interface DaySchedule {
  enabled: boolean;
  open: string;
  close: string;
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
  mon: { enabled: true,  open: '09:00', close: '21:00' },
  tue: { enabled: true,  open: '09:00', close: '21:00' },
  wed: { enabled: true,  open: '09:00', close: '21:00' },
  thu: { enabled: true,  open: '09:00', close: '21:00' },
  fri: { enabled: true,  open: '09:00', close: '21:00' },
  sat: { enabled: true,  open: '09:00', close: '21:00' },
  sun: { enabled: false, open: '10:00', close: '20:00' },
};

const CUTOFF_PRESETS = [0, 15, 30, 45, 60];

function mergeHours(raw?: Record<string, { enabled: boolean; open: string; close: string }> | null): HoursState {
  const out: HoursState = { ...DEFAULT_HOURS };
  if (!raw || typeof raw !== 'object') return out;
  for (const d of DAYS) {
    const item = raw[d.key];
    if (item && typeof item.open === 'string' && typeof item.close === 'string') {
      out[d.key] = {
        enabled: Boolean(item.enabled),
        open: item.open,
        close: item.close,
      };
    }
  }
  return out;
}

function computeOrderCutoffTime(open: string, close: string, cutoffMin: number): string | null {
  const parse = (v: string) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const o = parse(open);
  const c = parse(close);
  if (o === null || c === null || o === c) return null;
  const dur = c > o ? c - o : 1440 - o + c;
  const safe = Math.max(0, Math.min(cutoffMin, dur));
  const end = ((o + dur - safe) % 1440 + 1440) % 1440;
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

export default function BusinessHoursCard() {
  const { tenant, subscription, refreshSession } = useAuth();
  const legacyBoth = Boolean(tenant?.autoCashEnabled && !tenant?.autoCashOpenEnabled && !tenant?.autoCashCloseEnabled);
  const [autoCashOpenEnabled, setAutoCashOpenEnabled] = useState(Boolean(tenant?.autoCashOpenEnabled || legacyBoth));
  const [autoCashCloseEnabled, setAutoCashCloseEnabled] = useState(Boolean(tenant?.autoCashCloseEnabled || legacyBoth));
  const [menuHoursEnabled, setMenuHoursEnabled] = useState(Boolean(tenant?.menuHoursEnabled));
  const [menuOrderCutoffMinutes, setMenuOrderCutoffMinutes] = useState<number>(
    Number(tenant?.menuOrderCutoffMinutes ?? 0),
  );
  const [hours, setHours] = useState<HoursState>(() => mergeHours(tenant?.businessHours));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const both = Boolean(tenant?.autoCashEnabled && !tenant?.autoCashOpenEnabled && !tenant?.autoCashCloseEnabled);
    setAutoCashOpenEnabled(Boolean(tenant?.autoCashOpenEnabled || both));
    setAutoCashCloseEnabled(Boolean(tenant?.autoCashCloseEnabled || both));
    setMenuHoursEnabled(Boolean(tenant?.menuHoursEnabled));
    setMenuOrderCutoffMinutes(Number(tenant?.menuOrderCutoffMinutes ?? 0));
    setHours(mergeHours(tenant?.businessHours));
  }, [
    tenant?.autoCashEnabled,
    tenant?.autoCashOpenEnabled,
    tenant?.autoCashCloseEnabled,
    tenant?.menuHoursEnabled,
    tenant?.menuOrderCutoffMinutes,
    tenant?.businessHours,
  ]);

  const applyPreset = (open: string, close: string, enabledDays: DayKey[]) => {
    const set = new Set(enabledDays);
    const next = { ...hours };
    for (const d of DAYS) {
      next[d.key] = { enabled: set.has(d.key), open, close };
    }
    setHours(next);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const clampedCutoff = Math.max(0, Math.min(240, Math.floor(Number(menuOrderCutoffMinutes) || 0)));
      await api.patch('/auth/tenant', {
        autoCashEnabled: autoCashOpenEnabled || autoCashCloseEnabled,
        autoCashOpenEnabled,
        autoCashCloseEnabled,
        menuHoursEnabled,
        menuOrderCutoffMinutes: clampedCutoff,
        businessHours: hours,
      });
      await refreshSession();
      toast.success('Horarios de funcionamiento guardados correctamente');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar horarios');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-gold/10 flex items-center gap-2.5">
        <Clock className="w-4 h-4 text-gold shrink-0" />
        <div>
          <h3 className="text-sm font-semibold text-ivory">Horarios de funcionamiento del negocio</h3>
          <p className="text-[11px] text-ivory/45">
            Opcional · Definí tus días y horarios (hora Argentina) para automatizar la caja y/o limitar pedidos en la Carta Pública.
          </p>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Switches de aplicación: Caja automática y Carta Pública */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {subscription?.hasCashRegister && (
            <>
              <div
                className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 transition-colors ${
                  autoCashOpenEnabled
                    ? 'bg-emerald-500/8 border-emerald-500/35'
                    : 'bg-navy/60 border-ivory/10'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Wallet className={`w-4 h-4 mt-0.5 shrink-0 ${autoCashOpenEnabled ? 'text-emerald-400' : 'text-ivory/45'}`} />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory">Apertura automática de caja</p>
                    <p className="text-[11px] text-ivory/50 mt-0.5">
                      Abre la caja automáticamente al comenzar el horario del día.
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
                      autoCashOpenEnabled ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div
                className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 transition-colors ${
                  autoCashCloseEnabled
                    ? 'bg-amber-500/8 border-amber-500/35'
                    : 'bg-navy/60 border-ivory/10'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Wallet className={`w-4 h-4 mt-0.5 shrink-0 ${autoCashCloseEnabled ? 'text-amber-400' : 'text-ivory/45'}`} />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory">Cierre automático de caja</p>
                    <p className="text-[11px] text-ivory/50 mt-0.5">
                      Cierra automáticamente al finalizar el horario (si preferís que cierre el cajero con arqueo, dejalo apagado).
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
                      autoCashCloseEnabled ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </>
          )}

          {subscription?.hasMenu && (
            <div
              className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 transition-colors ${
                menuHoursEnabled
                  ? 'bg-gold/10 border-gold/40'
                  : 'bg-navy/60 border-ivory/10'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <QrCode className={`w-4 h-4 mt-0.5 shrink-0 ${menuHoursEnabled ? 'text-gold' : 'text-ivory/45'}`} />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ivory">Limitar pedidos en Carta Pública</p>
                  <p className="text-[11px] text-ivory/50 mt-0.5">
                    Solo acepta pedidos online dentro del horario configurado y muestra los horarios al cliente.
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={menuHoursEnabled}
                onClick={() => setMenuHoursEnabled((v) => !v)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  menuHoursEnabled ? 'bg-gold' : 'bg-white/20'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    menuHoursEnabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}
        </div>

        {/* Corte anticipado de pedidos en Carta Pública */}
        {subscription?.hasMenu && (
          <div className="rounded-xl bg-navy/70 border border-gold/20 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-2.5">
                <TimerOff className="w-4 h-4 text-gold mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-ivory">Corte de pedidos antes del cierre (Carta Pública)</p>
                  <p className="text-[11px] text-ivory/50 mt-0.5">
                    Aceptá pedidos hasta X minutos antes de la hora de cierre para poder terminar de prepararlos a tiempo.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={240}
                  step={5}
                  value={menuOrderCutoffMinutes}
                  onChange={(e) =>
                    setMenuOrderCutoffMinutes(Math.max(0, Math.min(240, Number(e.target.value) || 0)))
                  }
                  className="w-20 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory font-mono text-center outline-none"
                />
                <span className="text-xs text-ivory/60 font-medium">min antes</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-ivory/45 mr-1">Atajos:</span>
              {CUTOFF_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMenuOrderCutoffMinutes(m)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                    menuOrderCutoffMinutes === m
                      ? 'bg-gold/20 border-gold text-gold'
                      : 'bg-white/5 border-ivory/10 text-ivory/65 hover:text-ivory hover:bg-white/10'
                  }`}
                >
                  {m === 0 ? 'Sin corte (0 min)' : `${m} min antes`}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Presets rápidos */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] text-ivory/45 inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-gold" /> Plantillas:
          </span>
          <button
            type="button"
            onClick={() => applyPreset('09:00', '18:00', ['mon', 'tue', 'wed', 'thu', 'fri'])}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-[11px] font-semibold text-ivory/75 hover:text-ivory"
          >
            Lun–Vie 09–18
          </button>
          <button
            type="button"
            onClick={() => applyPreset('09:00', '21:00', ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'])}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-[11px] font-semibold text-ivory/75 hover:text-ivory"
          >
            Lun–Sáb 09–21
          </button>
          <button
            type="button"
            onClick={() => applyPreset('19:00', '01:00', ['tue', 'wed', 'thu', 'fri', 'sat', 'sun'])}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-[11px] font-semibold text-ivory/75 hover:text-ivory"
          >
            Gastronomía noche 19–01
          </button>
        </div>

        {/* Lista de días */}
        <div className="space-y-2">
          {DAYS.map((d) => {
            const cfg = hours[d.key];
            const orderUntil =
              cfg.enabled && menuOrderCutoffMinutes > 0
                ? computeOrderCutoffTime(cfg.open, cfg.close, menuOrderCutoffMinutes)
                : null;
            return (
              <div
                key={d.key}
                className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                  cfg.enabled
                    ? 'bg-navy/60 border-gold/20'
                    : 'bg-white/[0.02] border-ivory/10 opacity-60'
                }`}
              >
                <label className="flex items-center gap-2.5 cursor-pointer select-none min-w-[115px]">
                  <input
                    type="checkbox"
                    checked={cfg.enabled}
                    onChange={(e) =>
                      setHours((prev) => ({
                        ...prev,
                        [d.key]: { ...prev[d.key], enabled: e.target.checked },
                      }))
                    }
                    className="w-4 h-4 accent-gold cursor-pointer"
                  />
                  <span className="text-xs font-bold text-ivory">{d.label}</span>
                </label>

                {cfg.enabled ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-ivory/45">Abre</span>
                    <input
                      type="time"
                      value={cfg.open}
                      onChange={(e) =>
                        setHours((prev) => ({
                          ...prev,
                          [d.key]: { ...prev[d.key], open: e.target.value },
                        }))
                      }
                      className="bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory font-mono outline-none"
                    />
                    <span className="text-ivory/45">Cierra</span>
                    <input
                      type="time"
                      value={cfg.close}
                      onChange={(e) =>
                        setHours((prev) => ({
                          ...prev,
                          [d.key]: { ...prev[d.key], close: e.target.value },
                        }))
                      }
                      className="bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory font-mono outline-none"
                    />
                    {orderUntil && (
                      <span className="px-2 py-1 rounded-lg bg-gold/10 border border-gold/25 text-[11px] font-semibold text-gold">
                        Pedidos hasta {orderUntil}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-ivory/40 italic">Cerrado</span>
                )}
              </div>
            );
          })}
        </div>

        <p className="text-[11px] text-ivory/45">
          Soporta horarios nocturnos que cruzan la medianoche (ej. 19:00 a 02:00). Siempre podés abrir o cerrar caja manualmente cuando necesites.
        </p>

        <div className="flex justify-end pt-2 border-t border-ivory/10">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-50 transition-colors"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Guardar horarios
          </button>
        </div>
      </div>
    </div>
  );
}
