'use client';

import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';

const MONTHS_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const WEEKDAYS_ES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(iso: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function formatDisplayEs(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'Seleccionar fecha';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

interface SpanishDatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (iso: string) => void;
  min?: string;
  className?: string;
  placeholder?: string;
}

export default function SpanishDatePicker({
  value,
  onChange,
  min,
  className = '',
  placeholder = 'Elegí una fecha',
}: SpanishDatePickerProps) {
  const [open, setOpen] = useState(false);
  const selectedDate = useMemo(() => parseIsoDate(value), [value]);
  const [viewYear, setViewYear] = useState(selectedDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(selectedDate.getMonth());
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setViewYear(selectedDate.getFullYear());
    setViewMonth(selectedDate.getMonth());
  }, [selectedDate]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = 280;
    const popH = 310;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < popH + 12 && rect.top > popH + 12;
    const top = openUp ? Math.max(8, rect.top - popH - 6) : Math.min(window.innerHeight - popH - 8, rect.bottom + 6);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - popW - 8));
    setCoords({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open, updatePosition]);

  const todayIso = useMemo(() => toIsoDate(new Date()), []);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];

    const prevMonthLastDay = new Date(viewYear, viewMonth, 0).getDate();
    for (let i = startWeekday - 1; i >= 0; i--) {
      const d = new Date(viewYear, viewMonth - 1, prevMonthLastDay - i);
      cells.push({ iso: toIsoDate(d), day: d.getDate(), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(viewYear, viewMonth, day);
      cells.push({ iso: toIsoDate(d), day, inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const idx = cells.length - (startWeekday + daysInMonth) + 1;
      const d = new Date(viewYear, viewMonth + 1, idx);
      cells.push({ iso: toIsoDate(d), day: d.getDate(), inMonth: false });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelect = (iso: string) => {
    if (min && iso < min) return;
    onChange(iso);
    setOpen(false);
  };

  const portalRoot =
    typeof document !== 'undefined'
      ? document.getElementById('tenant-dashboard-root') ?? document.body
      : null;

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 bg-white/5 border border-ivory/15 hover:border-gold/40 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none transition-colors"
      >
        <span className={value ? 'text-ivory font-medium tabular-nums' : 'text-ivory/40'}>
          {value ? formatDisplayEs(value) : placeholder}
        </span>
        <CalendarIcon className="w-4 h-4 text-gold/80 flex-shrink-0" />
      </button>

      {open && coords && portalRoot &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ position: 'fixed', top: coords.top, left: coords.left, width: 280 }}
            className="z-[120] rounded-2xl bg-navy-light border border-gold/25 shadow-2xl p-3 space-y-2.5 animate-fade-in"
          >
            {/* Header mes/año */}
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={goPrevMonth}
                aria-label="Mes anterior"
                className="p-1.5 rounded-lg text-ivory/65 hover:text-ivory hover:bg-white/10 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-bold text-ivory">
                {MONTHS_ES[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={goNextMonth}
                aria-label="Mes siguiente"
                className="p-1.5 rounded-lg text-ivory/65 hover:text-ivory hover:bg-white/10 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Días de semana */}
            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAYS_ES.map((w) => (
                <div key={w} className="text-[10px] font-semibold uppercase tracking-wide text-ivory/45 py-0.5">
                  {w}
                </div>
              ))}
            </div>

            {/* Grilla de días */}
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell) => {
                const isSelected = cell.iso === value;
                const isToday = cell.iso === todayIso;
                const isDisabled = Boolean(min && cell.iso < min);
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleSelect(cell.iso)}
                    className={`h-8 rounded-lg text-xs font-semibold tabular-nums transition-all ${
                      isSelected
                        ? 'bg-gold text-navy font-bold shadow-sm'
                        : isDisabled
                          ? 'text-ivory/15 cursor-not-allowed'
                          : cell.inMonth
                            ? isToday
                              ? 'bg-gold/15 text-gold border border-gold/40 hover:bg-gold/25'
                              : 'text-ivory hover:bg-white/10'
                            : 'text-ivory/30 hover:bg-white/5'
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Footer rápido */}
            <div className="flex items-center justify-between pt-2 border-t border-ivory/10">
              <button
                type="button"
                onClick={() => handleSelect(todayIso)}
                disabled={Boolean(min && todayIso < min)}
                className="text-[11px] font-bold text-gold hover:text-gold-light disabled:opacity-35 transition-colors px-1.5 py-0.5 rounded-md hover:bg-gold/10"
              >
                Hoy
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-[11px] font-medium text-ivory/50 hover:text-ivory transition-colors px-1.5 py-0.5"
              >
                Cerrar
              </button>
            </div>
          </div>,
          portalRoot,
        )}
    </div>
  );
}
