'use client';

import { useState, useEffect } from 'react';
import { Clock, Save, Loader2, Sparkles } from 'lucide-react';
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

export default function BusinessHoursCard() {
  const { tenant, refreshSession } = useAuth();
  const [autoCashEnabled, setAutoCashEnabled] = useState(Boolean(tenant?.autoCashEnabled));
  const [hours, setHours] = useState<HoursState>(() => mergeHours(tenant?.businessHours));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAutoCashEnabled(Boolean(tenant?.autoCashEnabled));
    setHours(mergeHours(tenant?.businessHours));
  }, [tenant?.autoCashEnabled, tenant?.businessHours]);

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
      await api.patch('/auth/tenant', {
        autoCashEnabled,
        businessHours: hours,
      });
      await refreshSession();
      toast.success(
        autoCashEnabled
          ? 'Horarios guardados · La caja se abrirá y cerrará automáticamente'
          : 'Horarios guardados (apertura/cierre automático desactivado)',
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar horarios');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-gold/10 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <Clock className="w-4 h-4 text-gold" />
          <div>
            <h3 className="text-sm font-semibold text-ivory">Horarios del negocio y Caja automática</h3>
            <p className="text-[11px] text-ivory/45">
              Opcional · Si lo activás, la caja se abre y cierra automáticamente según estos días y horarios (hora Argentina).
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoCashEnabled}
          onClick={() => setAutoCashEnabled((v) => !v)}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
            autoCashEnabled
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              : 'bg-white/5 border-ivory/15 text-ivory/55'
          }`}
        >
          <span>{autoCashEnabled ? 'Automático: Activado' : 'Automático: Desactivado'}</span>
          <span
            className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
              autoCashEnabled ? 'bg-emerald-500' : 'bg-white/20'
            }`}
          >
            <span
              className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
                autoCashEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
              }`}
            />
          </span>
        </button>
      </div>

      <div className="p-5 space-y-4">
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
            return (
              <div
                key={d.key}
                className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                  cfg.enabled
                    ? 'bg-navy/60 border-gold/20'
                    : 'bg-white/[0.02] border-ivory/10 opacity-60'
                }`}
              >
                <label className="flex items-center gap-2.5 cursor-pointer select-none min-w-[120px]">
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
                  <div className="flex items-center gap-2 text-xs">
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
