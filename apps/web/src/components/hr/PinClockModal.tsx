'use client';

import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Clock, X, Delete, CheckCircle2, Loader2, LogIn, LogOut } from 'lucide-react';
import api from '@/lib/api';
import { TENANT_THEME_ROOT_ID } from '@/lib/theme-accent';

interface PinClockModalProps {
  onClose: () => void;
  onSuccess?: () => void;
}

interface PunchResult {
  action: 'CLOCK_IN' | 'CLOCK_OUT';
  employeeName: string;
  clockIn: string;
  clockOut?: string;
  regularHours?: number;
  overtimeHours?: number;
}

export default function PinClockModal({ onClose, onSuccess }: PinClockModalProps) {
  const [pin, setPin] = useState('');
  const [breakMinutes, setBreakMinutes] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PunchResult | null>(null);

  const submitPin = useCallback(async (fullPin: string) => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.post<PunchResult>('/hr/attendance/pin-punch', {
        pin: fullPin,
        breakMinutes,
      });
      setResult(data);
      onSuccess?.();
      setTimeout(() => {
        onClose();
      }, 2600);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'PIN incorrecto');
      setPin('');
    } finally {
      setLoading(false);
    }
  }, [breakMinutes, onClose, onSuccess]);

  const appendDigit = useCallback((d: string) => {
    if (loading || result) return;
    setError(null);
    setPin((prev) => {
      if (prev.length >= 4) return prev;
      const next = `${prev}${d}`;
      if (next.length === 4) {
        setTimeout(() => submitPin(next), 80);
      }
      return next;
    });
  }, [loading, result, submitPin]);

  const backspace = useCallback(() => {
    if (loading || result) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }, [loading, result]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, backspace, onClose]);

  const portalRoot =
    typeof document !== 'undefined'
      ? document.getElementById(TENANT_THEME_ROOT_ID) ?? document.body
      : null;

  if (!portalRoot) return null;

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-navy-light border border-gold/25 rounded-3xl w-full max-w-sm p-6 shadow-2xl space-y-5 animate-scale-in">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 text-gold flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-ivory">Reloj Fichador</h3>
              <p className="text-[11px] text-ivory/50">Ingresá tu PIN de 4 dígitos para marcar entrada o salida</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {result ? (
          <div className="py-6 text-center space-y-3">
            <div className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center border ${
              result.action === 'CLOCK_IN'
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                : 'bg-sky-500/15 border-sky-500/35 text-sky-400'
            }`}>
              {result.action === 'CLOCK_IN' ? <LogIn className="w-7 h-7" /> : <LogOut className="w-7 h-7" />}
            </div>
            <div>
              <p className="text-base font-extrabold text-ivory">
                {result.action === 'CLOCK_IN'
                  ? `¡Buen turno, ${result.employeeName}!`
                  : `¡Hasta mañana, ${result.employeeName}!`}
              </p>
              <p className="text-xs text-ivory/65 mt-1">
                {result.action === 'CLOCK_IN'
                  ? `Entrada registrada a las ${new Date(result.clockIn).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}`
                  : `Salida registrada · ${Number(result.regularHours ?? 0).toFixed(2)}h normales${Number(result.overtimeHours ?? 0) > 0 ? ` + ${Number(result.overtimeHours).toFixed(2)}h extras` : ''}`}
              </p>
            </div>
            <div className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" /> Guardado en Asistencia
            </div>
          </div>
        ) : (
          <>
            {/* Indicador de 4 dígitos */}
            <div className="flex justify-center gap-3 py-1">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`w-12 h-12 rounded-2xl border flex items-center justify-center text-xl font-extrabold transition-all ${
                    pin.length > idx
                      ? 'bg-gold/15 border-gold text-gold'
                      : 'bg-navy border-ivory/15 text-ivory/25'
                  }`}
                >
                  {pin.length > idx ? '•' : ''}
                </div>
              ))}
            </div>

            {error && (
              <p className="text-center text-xs text-red-400 bg-red-500/10 border border-red-500/25 rounded-xl px-3 py-2">
                {error}
              </p>
            )}

            {/* Descanso opcional (solo aplica si está marcando salida) */}
            <div className="space-y-1.5">
              <p className="text-[11px] text-ivory/50 text-center">
                Si estás marcando <strong>salida</strong>, elegí tu descanso (opcional):
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {[0, 30, 45, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBreakMinutes(m)}
                    className={`py-1.5 rounded-xl text-[11px] font-bold border transition-colors ${
                      breakMinutes === m
                        ? 'bg-gold/15 border-gold text-gold'
                        : 'bg-navy border-ivory/10 text-ivory/60 hover:text-ivory'
                    }`}
                  >
                    {m === 0 ? 'Sin desc.' : `${m} min`}
                  </button>
                ))}
              </div>
            </div>

            {/* Teclado numérico táctil */}
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={loading}
                  onClick={() => appendDigit(d)}
                  className="h-12 rounded-xl bg-navy hover:bg-gold/15 border border-ivory/10 hover:border-gold/40 text-lg font-bold text-ivory transition-colors disabled:opacity-50"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                disabled={loading}
                onClick={() => setPin('')}
                className="h-12 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-xs font-bold text-ivory/60"
              >
                Limpiar
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => appendDigit('0')}
                className="h-12 rounded-xl bg-navy hover:bg-gold/15 border border-ivory/10 hover:border-gold/40 text-lg font-bold text-ivory transition-colors disabled:opacity-50"
              >
                0
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={backspace}
                aria-label="Borrar dígito"
                className="h-12 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/70 flex items-center justify-center"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin text-gold" /> : <Delete className="w-5 h-5" />}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    portalRoot,
  );
}
