'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, Delete, X, Check, Calculator, CornerDownLeft, GripHorizontal } from 'lucide-react';

type EditableEl = HTMLInputElement | HTMLTextAreaElement;
type VkMode = 'numeric' | 'text';

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox', 'radio', 'button', 'submit', 'reset', 'file',
  'color', 'date', 'datetime-local', 'month', 'week', 'time', 'range', 'hidden',
]);

function isEditableField(el: Element | null): el is EditableEl {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled;
  }
  if (el instanceof HTMLInputElement) {
    if (el.readOnly || el.disabled) return false;
    const t = (el.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(t);
  }
  return false;
}

function isStrictlyNumericField(el: EditableEl): boolean {
  const explicit = el.getAttribute('data-vk');
  if (explicit === 'numeric') return true;
  if (explicit === 'text') return false;
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase();
    const im = (el.getAttribute('data-vk-orig-inputmode') || el.inputMode || '').toLowerCase();
    const pat = el.getAttribute('pattern') || '';
    if (
      t === 'number' ||
      t === 'tel' ||
      im === 'numeric' ||
      im === 'decimal' ||
      im === 'tel' ||
      pat === '[0-9]*'
    ) {
      return true;
    }
  }
  return false;
}

function detectMode(el: EditableEl): VkMode {
  return isStrictlyNumericField(el) ? 'numeric' : 'text';
}

function getFieldLabel(el: EditableEl): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria;
  if (el.placeholder) return el.placeholder;
  if (el.id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lbl?.textContent?.trim()) return lbl.textContent.trim();
  }
  return detectMode(el) === 'numeric' ? 'Teclado numérico' : 'Teclado digital';
}

function setNativeReactValue(el: EditableEl, nextValue: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function triggerVirtualKeyboard(el: EditableEl | null, mode?: VkMode) {
  if (!el) return;
  el.focus();
  window.dispatchEvent(
    new CustomEvent('virtual-keyboard:open', { detail: { element: el, mode } }),
  );
}

const QWERTY_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ñ'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '-'],
];

const BLOCK_MOBILE_NATIVE_KEY = 'sm_vk_block_mobile_native_v3';

function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isSafariBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /safari/i.test(ua) && !/chrome|crios|android|fxios|edg/i.test(ua);
}

function isMobileTouchDevice(): boolean {
  return isAndroidDevice() || isIosDevice();
}

export function getVirtualKeyboardAutoReplace(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem(BLOCK_MOBILE_NATIVE_KEY);
    if (raw !== null) return raw === '1';
  } catch {}
  // En iOS / Safari usar teclado nativo por defecto para evitar bloqueos y desfasajes táctiles
  return isAndroidDevice() && !isIosDevice() && !isSafariBrowser();
}

export function setVirtualKeyboardAutoReplace(enabled: boolean): void {
  try {
    localStorage.setItem(BLOCK_MOBILE_NATIVE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent('virtual-keyboard:config-changed', { detail: { enabled } }));
  } catch {}
}

export default function VirtualKeyboard() {
  const [mounted, setMounted] = useState(false);
  const [activeEl, setActiveEl] = useState<EditableEl | null>(null);
  const [triggerPos, setTriggerPos] = useState<{ top: number; left: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<VkMode>('numeric');
  const [shift, setShift] = useState(false);
  const [previewVal, setPreviewVal] = useState('');
  const [pendingDecimal, setPendingDecimal] = useState(false);
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [blockAndroidText, setBlockAndroidText] = useState(false);

  const activeElRef = useRef<EditableEl | null>(null);
  const pendingDecimalRef = useRef(false);
  const blockAndroidTextRef = useRef(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const savedInputModeRef = useRef<WeakMap<EditableEl, string | null>>(new WeakMap());
  const lastTouchActionRef = useRef<number>(0);
  const dragStateRef = useRef<{ startX: number; startY: number; origX: number; origY: number; width: number; height: number } | null>(null);

  const restoreInputMode = useCallback((el: EditableEl | null) => {
    if (!el) return;
    if (savedInputModeRef.current.has(el)) {
      const orig = savedInputModeRef.current.get(el);
      if (orig === null || orig === undefined) el.removeAttribute('inputmode');
      else el.setAttribute('inputmode', orig);
      el.removeAttribute('data-vk-orig-inputmode');
      savedInputModeRef.current.delete(el);
    }
  }, []);

  const closeKeyboard = useCallback(() => {
    restoreInputMode(activeElRef.current);
    setOpen(false);
  }, [restoreInputMode]);

  const clampPanelPos = useCallback((x: number, y: number, width: number, height: number) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const maxX = Math.max(8, vw - width - 8);
    const maxY = Math.max(8, vh - height - 8);
    return {
      x: Math.min(Math.max(8, x), maxX),
      y: Math.min(Math.max(8, y), maxY),
    };
  }, []);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const panel = panelRef.current;
    if (!panel) return;
    e.preventDefault();
    const rect = panel.getBoundingClientRect();
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      width: rect.width,
      height: rect.height,
    };
    setPanelPos({ x: rect.left, y: rect.top });
    setIsDragging(true);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const next = clampPanelPos(
      drag.origX + (e.clientX - drag.startX),
      drag.origY + (e.clientY - drag.startY),
      drag.width,
      drag.height,
    );
    setPanelPos(next);
  };

  const handleHeaderPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current) return;
    dragStateRef.current = null;
    setIsDragging(false);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
  };

  // Re-ajustar posición si cambia el modo (numérico <-> texto) o el tamaño de ventana
  useEffect(() => {
    if (!open || !panelPos || !panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    const clamped = clampPanelPos(panelPos.x, panelPos.y, rect.width, rect.height);
    if (clamped.x !== panelPos.x || clamped.y !== panelPos.y) {
      setPanelPos(clamped);
    }
  }, [mode, open, panelPos, clampPanelPos]);

  const syncPortalTarget = useCallback(() => {
    if (typeof document === 'undefined') return;
    setPortalTarget(
      document.fullscreenElement ||
        document.getElementById('tenant-dashboard-root') ||
        document.body,
    );
  }, []);

  const updateTriggerPos = useCallback((el: EditableEl | null) => {
    if (!el || !document.contains(el)) {
      setTriggerPos(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (
      (rect.width === 0 && rect.height === 0) ||
      rect.width < 32 ||
      rect.bottom < 0 ||
      rect.top > vh
    ) {
      setTriggerPos(null);
      return;
    }
    const btnWidth = 28;
    const btnHeight = 26;
    // Alinear adentro del campo sobre el borde derecho, centrado verticalmente (o arriba-derecha en textarea)
    const left = Math.min(Math.max(6, rect.right - btnWidth - 6), vw - btnWidth - 6);
    const rawTop =
      el instanceof HTMLTextAreaElement
        ? rect.top + 6
        : rect.top + (rect.height - btnHeight) / 2;
    const top = Math.min(Math.max(6, rawTop), vh - btnHeight - 6);
    setTriggerPos({ top, left });
  }, []);

  const toggleBlockAndroidText = useCallback(() => {
    setBlockAndroidText((prev) => {
      const next = !prev;
      blockAndroidTextRef.current = next;
      setVirtualKeyboardAutoReplace(next);
      const el = activeElRef.current;
      if (el && isMobileTouchDevice()) {
        if (next) {
          if (!savedInputModeRef.current.has(el)) {
            const origIm = el.getAttribute('inputmode');
            savedInputModeRef.current.set(el, origIm);
            if (origIm) el.setAttribute('data-vk-orig-inputmode', origIm);
          }
          el.setAttribute('inputmode', 'none');
        } else {
          restoreInputMode(el);
        }
      }
      return next;
    });
  }, [restoreInputMode]);

  useEffect(() => {
    setMounted(true);
    syncPortalTarget();
    const initialAuto = getVirtualKeyboardAutoReplace();
    setBlockAndroidText(initialAuto);
    blockAndroidTextRef.current = initialAuto;

    // Nunca usar el.readOnly = true en iOS/Safari (causa bloqueos y desfasajes de foco)
    const suppressNativeMobile = (el: EditableEl) => {
      if (!savedInputModeRef.current.has(el)) {
        const origIm = el.getAttribute('inputmode');
        savedInputModeRef.current.set(el, origIm);
        if (origIm) el.setAttribute('data-vk-orig-inputmode', origIm);
      }
      el.setAttribute('inputmode', 'none');
    };

    const onConfigChanged = (e: Event) => {
      const enabled = Boolean((e as CustomEvent<{ enabled?: boolean }>).detail?.enabled);
      setBlockAndroidText(enabled);
      blockAndroidTextRef.current = enabled;
      if (!enabled) {
        restoreInputMode(activeElRef.current);
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as Element | null;
      if (isEditableField(target)) {
        const fieldMode = detectMode(target);
        activeElRef.current = target;
        pendingDecimalRef.current = false;
        setPendingDecimal(false);
        setActiveEl(target);
        setMode(fieldMode);
        setPreviewVal(target.value);
        setTriggerPos(null);

        // Solo reemplaza teclado nativo si está explícitamente habilitado (apagado por defecto en iOS/Safari)
        if (isMobileTouchDevice() && blockAndroidTextRef.current) {
          suppressNativeMobile(target);
          setOpen(true);
        }
      }
    };

    const onFocusOut = (e: FocusEvent) => {
      const prev = e.target as Element | null;
      if (isEditableField(prev)) {
        restoreInputMode(prev);
      }
      setTimeout(() => {
        if (!isEditableField(document.activeElement)) {
          setTriggerPos(null);
        }
      }, 120);
    };

    const onInput = (e: Event) => {
      if (e.target === activeElRef.current && activeElRef.current) {
        setPreviewVal(activeElRef.current.value);
      }
    };

    const onCustomOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ element?: EditableEl; mode?: VkMode }>).detail;
      const el = detail?.element ?? activeElRef.current;
      if (el && isEditableField(el)) {
        activeElRef.current = el;
        pendingDecimalRef.current = false;
        setPendingDecimal(false);
        setActiveEl(el);
        setMode(detail?.mode ?? detectMode(el));
        setPreviewVal(el.value);
        if (el.getAttribute('data-vk-inline') === 'true') {
          setTriggerPos(null);
        } else {
          updateTriggerPos(el);
        }
        setOpen(true);
      }
    };

    const onViewportChange = () => {
      syncPortalTarget();
      const el = activeElRef.current;
      if (
        el &&
        document.activeElement === el &&
        el.getAttribute('data-vk-inline') !== 'true'
      ) {
        updateTriggerPos(el);
      } else {
        setTriggerPos(null);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeKeyboard();
    };

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('fullscreenchange', onViewportChange);
    window.addEventListener('virtual-keyboard:open', onCustomOpen);
    window.addEventListener('virtual-keyboard:config-changed', onConfigChanged);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      restoreInputMode(activeElRef.current);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('fullscreenchange', onViewportChange);
      window.removeEventListener('virtual-keyboard:open', onCustomOpen);
      window.removeEventListener('virtual-keyboard:config-changed', onConfigChanged);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [syncPortalTarget, updateTriggerPos, restoreInputMode, closeKeyboard]);

  const guardKeyTap = (): boolean => {
    const now = performance.now();
    if (now - lastTouchActionRef.current < 35) return false;
    lastTouchActionRef.current = now;
    return true;
  };

  const focusSafely = (el: EditableEl) => {
    // En iOS/Safari no forzar focus() en cada tecla para evitar saltos de viewport y apertura del teclado nativo
    if (!isIosDevice() && !isSafariBrowser() && document.activeElement !== el) {
      try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    }
  };

  const appendChar = (char: string) => {
    if (!guardKeyTap()) return;
    const el = activeElRef.current;
    if (!el) return;
    focusSafely(el);

    const isNumberInput = el instanceof HTMLInputElement && el.type.toLowerCase() === 'number';
    const current = el.value ?? '';

    if (char === ',' && mode === 'numeric') {
      if (isNumberInput) {
        if (current.includes('.') || pendingDecimalRef.current) return;
        const base = current === '' ? '0' : current;
        if (current === '') setNativeReactValue(el, '0');
        pendingDecimalRef.current = true;
        setPendingDecimal(true);
        setPreviewVal(`${base},`);
        return;
      }
      if (current.includes(',') || current.includes('.')) return;
      const next = (current === '' ? '0' : current) + ',';
      setNativeReactValue(el, next);
      setPreviewVal(next);
      return;
    }

    if (isNumberInput) {
      const cleanDigit = char.replace(/[^0-9]/g, '');
      if (!cleanDigit) return;
      let next: string;
      if (pendingDecimalRef.current) {
        const base = current === '' ? '0' : current;
        next = `${base}.${cleanDigit}`;
        pendingDecimalRef.current = false;
        setPendingDecimal(false);
      } else {
        next = current + cleanDigit;
      }
      setNativeReactValue(el, next);
      setPreviewVal(next.replace('.', ','));
      return;
    }

    // Text / textarea input: insertar en la posición del cursor si existe
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const next = current.slice(0, start) + char + current.slice(end);
    setNativeReactValue(el, next);
    setPreviewVal(next);
    try {
      const nextCursor = start + char.length;
      el.setSelectionRange(nextCursor, nextCursor);
    } catch {}
    if (shift) setShift(false);
  };

  const handleBackspace = () => {
    if (!guardKeyTap()) return;
    const el = activeElRef.current;
    if (!el) return;
    focusSafely(el);

    if (pendingDecimalRef.current) {
      pendingDecimalRef.current = false;
      setPendingDecimal(false);
      setPreviewVal((el.value ?? '').replace('.', ','));
      return;
    }

    const current = el.value ?? '';
    if (!current) return;
    const isNumberInput = el instanceof HTMLInputElement && el.type.toLowerCase() === 'number';
    if (isNumberInput) {
      const next = current.slice(0, -1);
      setNativeReactValue(el, next);
      setPreviewVal(next.replace('.', ','));
      return;
    }

    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    let next: string;
    let nextPos: number;
    if (start !== end) {
      next = current.slice(0, start) + current.slice(end);
      nextPos = start;
    } else if (start > 0) {
      next = current.slice(0, start - 1) + current.slice(end);
      nextPos = start - 1;
    } else {
      return;
    }
    setNativeReactValue(el, next);
    setPreviewVal(next);
    try {
      el.setSelectionRange(nextPos, nextPos);
    } catch {}
  };

  const handleClear = () => {
    if (!guardKeyTap()) return;
    const el = activeElRef.current;
    if (!el) return;
    focusSafely(el);
    pendingDecimalRef.current = false;
    setPendingDecimal(false);
    setNativeReactValue(el, '');
    setPreviewVal('');
  };

  if (!mounted || !portalTarget) return null;

  const displayPreview = pendingDecimal
    ? previewVal
    : mode === 'numeric'
      ? previewVal.replace('.', ',')
      : previewVal;

  return createPortal(
    <>
      {/* Panel flotante del Teclado Digital (arrastrable desde la barra superior) */}
      {open && activeEl && (
        <div
          ref={panelRef}
          onMouseDown={(e) => e.preventDefault()}
          className={`fixed z-[10000] w-[calc(100vw-1.5rem)] bg-navy-light border border-gold/35 rounded-2xl shadow-2xl shadow-black/70 overflow-hidden touch-manipulation select-none ${
            panelPos ? '' : 'bottom-3 left-1/2 -translate-x-1/2 animate-scale-in'
          } ${isDragging ? 'ring-2 ring-gold/50' : ''}`}
          style={{
            maxWidth: mode === 'numeric' ? 320 : 660,
            ...(panelPos ? { left: panelPos.x, top: panelPos.y } : {}),
          }}
        >
          {/* Header arrastrable del teclado con vista previa */}
          <div
            onPointerDown={handleHeaderPointerDown}
            onPointerMove={handleHeaderPointerMove}
            onPointerUp={handleHeaderPointerEnd}
            onPointerCancel={handleHeaderPointerEnd}
            onDoubleClick={() => setPanelPos(null)}
            title="Arrastrá para mover el teclado (doble clic para centrar)"
            className="px-3.5 py-2.5 bg-navy/80 border-b border-ivory/10 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing touch-none select-none"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <GripHorizontal className="w-4 h-4 text-ivory/35 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ivory/45 truncate">
                  {getFieldLabel(activeEl)}
                </p>
                <p className="text-sm font-mono font-bold text-gold truncate min-h-[20px]">
                  {displayPreview || <span className="text-ivory/25 font-sans font-normal">Vacío</span>}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {isMobileTouchDevice() && (
                <button
                  type="button"
                  onClick={toggleBlockAndroidText}
                  className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                    blockAndroidText
                      ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                      : 'bg-white/5 border-ivory/15 text-ivory/55 hover:text-ivory'
                  }`}
                  title={
                    blockAndroidText
                      ? 'Usando teclado propio del sistema (clic para permitir teclado nativo)'
                      : 'Activar para reemplazar el teclado nativo por el propio'
                  }
                >
                  {blockAndroidText ? 'Teclado propio: ON' : 'Teclado propio: OFF'}
                </button>
              )}
              {!isStrictlyNumericField(activeEl) && (
                <button
                  type="button"
                  onClick={() => setMode((m) => (m === 'numeric' ? 'text' : 'numeric'))}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/15 text-[11px] font-bold text-ivory/80 hover:text-gold transition-colors"
                  title="Cambiar entre teclado numérico y completo"
                >
                  {mode === 'numeric' ? 'ABC' : '123'}
                </button>
              )}
              <button
                type="button"
                onClick={closeKeyboard}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10"
                title="Cerrar teclado"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Cuerpo del teclado */}
          {mode === 'numeric' ? (
            <div className="p-3 grid grid-cols-4 gap-2">
              {['7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => appendChar(d)}
                  className="h-12 rounded-xl bg-navy hover:bg-white/10 active:scale-95 border border-ivory/15 text-ivory text-lg font-bold transition-all"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={handleBackspace}
                className="h-12 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 active:scale-95 border border-amber-500/30 text-amber-300 flex items-center justify-center transition-all"
                title="Borrar último dígito"
              >
                <Delete className="w-5 h-5" />
              </button>

              {['4', '5', '6'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => appendChar(d)}
                  className="h-12 rounded-xl bg-navy hover:bg-white/10 active:scale-95 border border-ivory/15 text-ivory text-lg font-bold transition-all"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={handleClear}
                className="h-12 rounded-xl bg-red-500/12 hover:bg-red-500/22 active:scale-95 border border-red-500/25 text-red-300 text-xs font-bold transition-all"
              >
                Limpiar
              </button>

              {['1', '2', '3'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => appendChar(d)}
                  className="h-12 rounded-xl bg-navy hover:bg-white/10 active:scale-95 border border-ivory/15 text-ivory text-lg font-bold transition-all"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => appendChar('00')}
                className="h-12 rounded-xl bg-navy hover:bg-white/10 active:scale-95 border border-ivory/15 text-ivory/85 text-sm font-bold transition-all"
              >
                00
              </button>

              <button
                type="button"
                onClick={() => appendChar('0')}
                className="h-12 rounded-xl bg-navy hover:bg-white/10 active:scale-95 border border-ivory/15 text-ivory text-lg font-bold transition-all"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => appendChar(',')}
                className="h-12 rounded-xl bg-navy hover:bg-gold/15 active:scale-95 border border-gold/30 text-gold text-2xl font-extrabold transition-all"
                title="Separador decimal"
              >
                ,
              </button>
              <button
                type="button"
                onClick={closeKeyboard}
                className="col-span-2 h-12 rounded-xl bg-gold hover:bg-gold-light active:scale-95 text-navy text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-all shadow-md shadow-gold/20"
              >
                <Check className="w-4 h-4" />
                Listo
              </button>
            </div>
          ) : (
            <div className="p-2.5 space-y-1.5">
              {QWERTY_ROWS.map((row, rIdx) => (
                <div key={rIdx} className="grid grid-cols-10 gap-1">
                  {row.map((key) => {
                    const out = shift && /[a-zñ]/.test(key) ? key.toUpperCase() : key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => appendChar(out)}
                        className="h-10 rounded-lg bg-navy hover:bg-white/10 active:scale-95 border border-ivory/15 text-ivory text-sm font-bold transition-all"
                      >
                        {out}
                      </button>
                    );
                  })}
                </div>
              ))}
              <div className="grid grid-cols-12 gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => setShift((s) => !s)}
                  className={`col-span-2 h-10 rounded-lg border text-xs font-bold transition-all ${
                    shift
                      ? 'bg-gold text-navy border-gold'
                      : 'bg-navy hover:bg-white/10 border-ivory/15 text-ivory/80'
                  }`}
                >
                  Mayús
                </button>
                <button
                  type="button"
                  onClick={() => appendChar('@')}
                  className="col-span-1 h-10 rounded-lg bg-navy hover:bg-white/10 border border-ivory/15 text-ivory/80 text-xs font-bold"
                >
                  @
                </button>
                <button
                  type="button"
                  onClick={() => appendChar(' ')}
                  className="col-span-4 h-10 rounded-lg bg-navy hover:bg-white/10 active:scale-95 border border-ivory/15 text-ivory/75 text-xs font-semibold"
                >
                  Espacio
                </button>
                <button
                  type="button"
                  onClick={handleBackspace}
                  className="col-span-2 h-10 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 flex items-center justify-center"
                  title="Borrar"
                >
                  <Delete className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  className="col-span-1 h-10 rounded-lg bg-red-500/12 hover:bg-red-500/22 border border-red-500/25 text-red-300 text-[10px] font-bold"
                  title="Limpiar campo"
                >
                  CLR
                </button>
                <button
                  type="button"
                  onClick={closeKeyboard}
                  className="col-span-2 h-10 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold inline-flex items-center justify-center gap-1"
                >
                  <CornerDownLeft className="w-3.5 h-3.5" />
                  Listo
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>,
    portalTarget,
  );
}
