'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { clsx } from 'clsx';

const MONTHS_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const WEEKDAYS_ES = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

function parseIso(val?: string): { y: number; m: number; d: number } | null {
  if (!val || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return null;
  const [y, m, d] = val.split('-').map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m: m - 1, d };
}

function toIso(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatDisplay(val?: string): string {
  const p = parseIso(val);
  if (!p) return '';
  return `${String(p.d).padStart(2, '0')}/${String(p.m + 1).padStart(2, '0')}/${p.y}`;
}

export interface CustomDatePickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  className?: string;
  buttonClassName?: string;
  min?: string;
  max?: string;
}

export function CustomDatePicker({
  value,
  onChange,
  placeholder = 'Elegir fecha',
  disabled = false,
  allowClear = false,
  className = '',
  buttonClassName = '',
  min,
  max,
}: CustomDatePickerProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const today = new Date();
  const todayIso = toIso(today.getFullYear(), today.getMonth(), today.getDate());
  const parsed = parseIso(value);

  const [viewYear, setViewYear] = useState(parsed?.y ?? today.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed?.m ?? today.getMonth());
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 272 });

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (open) {
      const p = parseIso(value);
      setViewYear(p?.y ?? today.getFullYear());
      setViewMonth(p?.m ?? today.getMonth());
    }
  }, [open, value]); // eslint-disable-line react-hooks/exhaustive-deps

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const panelW = 276;
    const panelH = 324;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = rect.left;
    if (left + panelW > vw - 12) left = Math.max(12, vw - panelW - 12);
    let top = rect.bottom + 6;
    if (top + panelH > vh - 12 && rect.top - panelH - 6 >= 12) {
      top = rect.top - panelH - 6;
    } else if (top + panelH > vh - 12) {
      top = Math.max(12, vh - panelH - 12);
    }
    setPos({ top, left, width: panelW });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onResize = () => updatePosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open, updatePosition]);

  const prevMonth = () => {
    if (viewMonth === 0) { setViewMonth(11); setViewYear((y) => y - 1); }
    else setViewMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (viewMonth === 11) { setViewMonth(0); setViewYear((y) => y + 1); }
    else setViewMonth((m) => m + 1);
  };

  // Build 42-cell calendar grid starting Monday
  const firstDayJs = new Date(viewYear, viewMonth, 1).getDay(); // 0=Sun..6=Sat
  const offset = (firstDayJs + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

  const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    if (i < offset) {
      const day = prevMonthDays - offset + 1 + i;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      cells.push({ iso: toIso(py, pm, day), day, inMonth: false });
    } else if (i < offset + daysInMonth) {
      const day = i - offset + 1;
      cells.push({ iso: toIso(viewYear, viewMonth, day), day, inMonth: true });
    } else {
      const day = i - offset - daysInMonth + 1;
      const nm = viewMonth === 11 ? 0 : viewMonth + 1;
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
      cells.push({ iso: toIso(ny, nm, day), day, inMonth: false });
    }
  }

  const portalTarget =
    typeof document !== 'undefined'
      ? (document.getElementById('tenant-dashboard-root') ?? document.body)
      : null;

  const display = formatDisplay(value);

  return (
    <div className={clsx('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={clsx(
          'w-full inline-flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-navy border border-ivory/15 hover:border-gold/45 focus:border-gold text-xs text-ivory transition-colors disabled:opacity-45 disabled:cursor-not-allowed',
          buttonClassName,
        )}
      >
        <span className={clsx('tabular-nums truncate', !display && 'text-ivory/40')}>
          {display || placeholder}
        </span>
        <span className="inline-flex items-center gap-1 shrink-0">
          {allowClear && value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 rounded hover:bg-white/10 text-ivory/45 hover:text-ivory"
              title="Limpiar fecha"
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <CalendarIcon className="w-3.5 h-3.5 text-gold/80" />
        </span>
      </button>

      {mounted && open && portalTarget && createPortal(
        <div
          ref={panelRef}
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 9999 }}
          className="rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl p-3 select-none animate-scale-in"
        >
          {/* Header Mes / Año */}
          <div className="flex items-center justify-between gap-1 mb-2.5">
            <button
              type="button"
              onClick={prevMonth}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/75 hover:text-ivory transition-colors"
              aria-label="Mes anterior"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center gap-1.5 text-xs font-bold text-ivory">
              <span>{MONTHS_ES[viewMonth]}</span>
              <span className="text-gold tabular-nums">{viewYear}</span>
            </div>
            <button
              type="button"
              onClick={nextMonth}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/75 hover:text-ivory transition-colors"
              aria-label="Mes siguiente"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Días de la semana */}
          <div className="grid grid-cols-7 gap-1 mb-1">
            {WEEKDAYS_ES.map((w) => (
              <div key={w} className="text-center text-[10px] font-bold uppercase text-ivory/45 py-1">
                {w}
              </div>
            ))}
          </div>

          {/* Grilla de días */}
          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell) => {
              const selected = cell.iso === value;
              const isToday = cell.iso === todayIso;
              const isOutOfRange =
                (min && cell.iso < min) || (max && cell.iso > max);
              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={Boolean(isOutOfRange)}
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                  className={clsx(
                    'h-8 rounded-lg text-xs font-semibold tabular-nums transition-colors flex items-center justify-center',
                    selected
                      ? 'bg-gold text-navy font-extrabold shadow-xs'
                      : isToday
                        ? 'bg-gold/15 text-gold border border-gold/40 font-bold'
                        : cell.inMonth
                          ? 'text-ivory hover:bg-white/10'
                          : 'text-ivory/30 hover:bg-white/5',
                    isOutOfRange && 'opacity-30 cursor-not-allowed',
                  )}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          {/* Footer Hoy / Limpiar */}
          <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-ivory/10">
            {allowClear ? (
              <button
                type="button"
                onClick={() => { onChange(''); setOpen(false); }}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/70 hover:text-ivory transition-colors"
              >
                Limpiar
              </button>
            ) : <span />}
            <button
              type="button"
              onClick={() => { onChange(todayIso); setOpen(false); }}
              className="px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-[11px] font-bold text-gold transition-colors"
            >
              Hoy
            </button>
          </div>
        </div>,
        portalTarget,
      )}
    </div>
  );
}
