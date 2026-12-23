'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'default';
}

type ConfirmFn = (options: string | ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);
let globalConfirmImpl: ConfirmFn | null = null;

/**
 * Invoca el diálogo de confirmación accesible montado por ConfirmProvider
 * (mismo patrón imperativo que `toast` de Sonner).
 */
export function confirmDialog(options: string | ConfirmOptions): Promise<boolean> {
  if (globalConfirmImpl) {
    return globalConfirmImpl(options);
  }
  return Promise.resolve(false);
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { open: boolean }) | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  const confirm = useCallback<ConfirmFn>((input) => {
    const opts: ConfirmOptions = typeof input === 'string' ? { message: input } : input;
    return new Promise<boolean>((resolve) => {
      // Si hubiera un diálogo previo abierto, cerrarlo como cancelado
      if (resolverRef.current) resolverRef.current(false);
      resolverRef.current = resolve;
      setState({
        open: true,
        title: opts.title ?? 'Confirmar acción',
        message: opts.message,
        confirmLabel: opts.confirmLabel ?? 'Confirmar',
        cancelLabel: opts.cancelLabel ?? 'Cancelar',
        variant: opts.variant ?? 'danger',
      });
    });
  }, []);

  const handleClose = useCallback((accepted: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setState(null);
    if (resolve) resolve(accepted);
  }, []);

  useEffect(() => {
    globalConfirmImpl = confirm;
    return () => {
      if (globalConfirmImpl === confirm) globalConfirmImpl = null;
    };
  }, [confirm]);

  useEffect(() => {
    if (!state?.open) return;
    confirmBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state?.open, handleClose]);

  const portalTarget =
    typeof document !== 'undefined'
      ? document.getElementById('tenant-dashboard-root') ?? document.body
      : null;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state?.open &&
        portalTarget &&
        createPortal(
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <div
              className="absolute inset-0 bg-black/65 backdrop-blur-sm"
              onClick={() => handleClose(false)}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-dialog-title"
              aria-describedby="confirm-dialog-message"
              className="relative w-full max-w-md rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={
                      state.variant === 'danger'
                        ? 'w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center flex-shrink-0'
                        : 'w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 text-gold flex items-center justify-center flex-shrink-0'
                    }
                  >
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 id="confirm-dialog-title" className="text-sm font-bold text-ivory">
                      {state.title}
                    </h3>
                    <p
                      id="confirm-dialog-message"
                      className="text-xs text-ivory/70 mt-1 leading-relaxed whitespace-pre-line"
                    >
                      {state.message}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleClose(false)}
                  aria-label="Cerrar diálogo"
                  className="p-1 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5 transition-colors flex-shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleClose(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-ivory/75 bg-white/5 hover:bg-white/10 border border-ivory/10 transition-colors"
                >
                  {state.cancelLabel}
                </button>
                <button
                  ref={confirmBtnRef}
                  type="button"
                  onClick={() => handleClose(true)}
                  className={
                    state.variant === 'danger'
                      ? 'px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition-colors'
                      : 'px-3.5 py-2 rounded-xl text-xs font-bold bg-gold hover:bg-gold-light text-navy transition-colors'
                  }
                >
                  {state.confirmLabel}
                </button>
              </div>
            </div>
          </div>,
          portalTarget,
        )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm debe usarse dentro de ConfirmProvider');
  }
  return ctx;
}
