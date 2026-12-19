'use client';

import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Search, X } from 'lucide-react';
import { clsx } from 'clsx';

interface DropdownPos {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

/**
 * Muestra el texto completo y, solo si desborda el ancho disponible,
 * lo desliza suavemente de ida y vuelta para que siempre se pueda leer entero.
 */
function ScrollingLabel({ text, className }: { text: string; className?: string }) {
  const outerRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const [shiftPx, setShiftPx] = useState(0);

  useEffect(() => {
    const measure = () => {
      const outer = outerRef.current;
      const inner = innerRef.current;
      if (!outer || !inner) return;
      const diff = inner.scrollWidth - outer.clientWidth;
      setShiftPx(diff > 3 ? diff + 8 : 0);
    };
    measure();
    const raf = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
    };
  }, [text]);

  const durationSec = Math.max(4.5, Math.min(14, shiftPx / 28 + 3));

  return (
    <span ref={outerRef} className={clsx('block overflow-hidden whitespace-nowrap', className)} title={text}>
      <span
        ref={innerRef}
        className={shiftPx > 0 ? 'sm-marquee-active' : 'inline-block'}
        style={
          shiftPx > 0
            ? ({
                '--marquee-shift': `-${shiftPx}px`,
                '--marquee-duration': `${durationSec.toFixed(1)}s`,
              } as React.CSSProperties)
            : undefined
        }
      >
        {text}
      </span>
    </span>
  );
}

function computeDropdownPos(el: HTMLElement | null, minWidth = 0): DropdownPos | null {
  if (!el || typeof window === 'undefined') return null;
  const rect = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(Math.max(rect.width, minWidth), vw - 16);
  const left = Math.min(Math.max(8, rect.left), vw - width - 8);
  const spaceBelow = vh - rect.bottom - 12;
  const spaceAbove = rect.top - 12;
  const flipUp = spaceBelow < 220 && spaceAbove > spaceBelow;
  if (flipUp) {
    return {
      bottom: vh - rect.top + 6,
      left,
      width,
      maxHeight: Math.min(280, Math.max(120, spaceAbove - 12)),
    };
  }
  return {
    top: rect.bottom + 6,
    left,
    width,
    maxHeight: Math.min(280, Math.max(120, spaceBelow - 12)),
  };
}

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
  disabled?: boolean;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  emptyText?: string;
  allowClear?: boolean;
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = 'Seleccionar...',
  searchable = false,
  searchPlaceholder = 'Buscar...',
  disabled = false,
  className,
  buttonClassName,
  emptyText = 'Sin opciones',
  allowClear = false,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<DropdownPos | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const updatePos = useCallback(() => {
    setPos(computeDropdownPos(buttonRef.current));
  }, []);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel?.toLowerCase().includes(q) ?? false) ||
        (o.badge?.toLowerCase().includes(q) ?? false),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setPos(null);
      return;
    }
    updatePos();
    if (searchable) {
      setTimeout(() => searchInputRef.current?.focus(), 30);
    }
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open, searchable, updatePos]);

  return (
    <div ref={containerRef} className={clsx('relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={clsx(
          'w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm text-left transition-all',
          'bg-navy-light/90 border border-gold/20 text-ivory',
          'hover:border-gold/40 focus:outline-none focus:border-gold/60 focus:ring-2 focus:ring-gold/15',
          open && 'border-gold/60 ring-2 ring-gold/15',
          disabled && 'opacity-50 cursor-not-allowed',
          buttonClassName,
        )}
      >
        <ScrollingLabel
          text={selected ? selected.label : placeholder}
          className={clsx('flex-1 min-w-0', !selected && 'text-ivory/40')}
        />
        <div className="flex items-center gap-1 flex-shrink-0">
          {allowClear && value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 rounded-md text-ivory/40 hover:text-ivory hover:bg-white/10 transition-colors"
              title="Limpiar"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown
            className={clsx(
              'w-4 h-4 text-ivory/45 transition-transform duration-150',
              open && 'rotate-180 text-gold',
            )}
          />
        </div>
      </button>

      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: pos.top,
            bottom: pos.bottom,
            left: pos.left,
            width: pos.width,
          }}
          className="z-[9999] rounded-xl bg-navy-light border border-gold/25 shadow-2xl shadow-black/60 overflow-hidden animate-scale-in"
        >
          {searchable && (
            <div className="p-2 border-b border-ivory/10">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ivory/35 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-navy/80 border border-ivory/10 text-xs text-ivory placeholder:text-ivory/35 focus:outline-none focus:border-gold/40"
                />
              </div>
            </div>
          )}

          <div
            style={{ maxHeight: searchable ? Math.max(100, pos.maxHeight - 48) : pos.maxHeight }}
            className="overflow-y-auto p-1.5 space-y-0.5"
          >
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-ivory/40">{emptyText}</p>
            ) : (
              filtered.map((opt) => {
                const active = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={clsx(
                      'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-sm transition-colors',
                      active
                        ? 'bg-gold/15 text-gold font-medium'
                        : 'text-ivory/85 hover:bg-white/5 hover:text-ivory',
                      opt.disabled && 'opacity-40 cursor-not-allowed',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <ScrollingLabel text={opt.label} className="leading-tight" />
                      {opt.sublabel && (
                        <p className="text-[11px] text-ivory/45 truncate mt-0.5">{opt.sublabel}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {opt.badge && (
                        <span className="px-1.5 py-0.5 rounded-md bg-gold/10 text-gold text-[10px] font-semibold">
                          {opt.badge}
                        </span>
                      )}
                      {active && <Check className="w-4 h-4 text-gold" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>,
        document.getElementById('tenant-dashboard-root') ?? document.body,
      )}
    </div>
  );
}

interface CustomMultiSelectProps {
  values: string[];
  onChange: (values: string[]) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
  emptyText?: string;
  closeOnSelect?: boolean;
}

export function CustomMultiSelect({
  values,
  onChange,
  options,
  placeholder = 'Seleccionar opciones...',
  searchable = false,
  disabled = false,
  className,
  emptyText = 'Sin opciones disponibles',
  closeOnSelect = false,
}: CustomMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<DropdownPos | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePos = useCallback(() => {
    setPos(computeDropdownPos(buttonRef.current, 220));
  }, []);

  const selectedSet = useMemo(() => new Set(values), [values]);
  const selectedOptions = useMemo(
    () => options.filter((o) => selectedSet.has(o.value)),
    [options, selectedSet],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel?.toLowerCase().includes(q) ?? false),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setPos(null);
      return;
    }
    updatePos();
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open, updatePos]);

  const toggle = (val: string) => {
    if (selectedSet.has(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
    if (closeOnSelect) {
      setOpen(false);
      setQuery('');
    }
  };

  return (
    <div ref={containerRef} className={clsx('relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={clsx(
          'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs text-left transition-all',
          'bg-navy-light/90 border border-gold/20 text-ivory',
          'hover:border-gold/40 focus:outline-none focus:border-gold/60',
          open && 'border-gold/60 ring-2 ring-gold/15',
          disabled && 'opacity-50 cursor-not-allowed',
        )}
      >
        <span className={clsx('truncate flex-1', selectedOptions.length === 0 && 'text-ivory/45')}>
          {selectedOptions.length === 0
            ? placeholder
            : `${selectedOptions.length} seleccionada${selectedOptions.length === 1 ? '' : 's'}`}
        </span>
        <ChevronDown className={clsx('w-3.5 h-3.5 text-ivory/45 transition-transform', open && 'rotate-180 text-gold')} />
      </button>

      {selectedOptions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {selectedOptions.map((opt) => (
            <span
              key={opt.value}
              className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-lg bg-gold/15 border border-gold/30 text-gold text-[11px] font-medium"
            >
              <span className="truncate max-w-[160px]">{opt.label}</span>
              {opt.badge && <span className="text-[10px] opacity-80">({opt.badge})</span>}
              <button
                type="button"
                onClick={() => toggle(opt.value)}
                className="p-0.5 rounded hover:bg-gold/20 transition-colors"
                title={`Quitar ${opt.label}`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: pos.top,
            bottom: pos.bottom,
            left: pos.left,
            width: pos.width,
          }}
          className="z-[9999] rounded-xl bg-navy-light border border-gold/25 shadow-2xl shadow-black/60 overflow-hidden animate-scale-in"
        >
          {searchable && (
            <div className="p-2 border-b border-ivory/10">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ivory/35 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-navy/80 border border-ivory/10 text-xs text-ivory placeholder:text-ivory/35 focus:outline-none focus:border-gold/40"
                />
              </div>
            </div>
          )}
          <div
            style={{ maxHeight: searchable ? Math.max(100, pos.maxHeight - 48) : pos.maxHeight }}
            className="overflow-y-auto p-1.5 space-y-0.5"
          >
            {filtered.length === 0 ? (
              <p className="px-3 py-3 text-center text-xs text-ivory/40">{emptyText}</p>
            ) : (
              filtered.map((opt) => {
                const checked = selectedSet.has(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => toggle(opt.value)}
                    className={clsx(
                      'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs transition-colors',
                      checked
                        ? 'bg-gold/15 text-gold font-medium'
                        : 'text-ivory/85 hover:bg-white/5 hover:text-ivory',
                      opt.disabled && 'opacity-40 cursor-not-allowed',
                    )}
                  >
                    <span
                      className={clsx(
                        'w-4 h-4 rounded flex items-center justify-center border flex-shrink-0 transition-colors',
                        checked ? 'bg-gold border-gold text-navy' : 'border-ivory/25 bg-navy/60',
                      )}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{opt.label}</p>
                      {opt.sublabel && <p className="text-[10px] text-ivory/45 truncate">{opt.sublabel}</p>}
                    </div>
                    {opt.badge && (
                      <span className="px-1.5 py-0.5 rounded bg-gold/10 text-gold text-[10px] font-semibold flex-shrink-0">
                        {opt.badge}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>,
        document.getElementById('tenant-dashboard-root') ?? document.body,
      )}
    </div>
  );
}

export default CustomSelect;
