'use client';

import { useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight, Sparkles, Compass } from 'lucide-react';
import { useTour } from '@/context/TourContext';

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export default function ProductTour() {
  const {
    isOpen,
    isWelcomeMode,
    steps,
    currentStep,
    dontShowAgain,
    setDontShowAgain,
    nextStep,
    prevStep,
    closeTour,
  } = useTour();

  const [rect, setRect] = useState<HighlightRect | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024,
  );
  const step = steps[currentStep];

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!isOpen || !step?.selector) {
      setRect(null);
      return;
    }

    const el = document.querySelector(step.selector);
    if (!el) {
      setRect(null);
      return;
    }

    // Asegura que el elemento objetivo (ej. Configuración al fondo del sidebar) sea visible
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

    const updateRect = () => {
      const target = document.querySelector(step.selector!);
      if (!target) {
        setRect(null);
        return;
      }
      const r = target.getBoundingClientRect();
      // Si el elemento quedó completamente fuera de la pantalla, mostrar tarjeta centrada
      if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > window.innerHeight) {
        setRect(null);
        return;
      }
      setRect({
        top: Math.max(8, r.top - 6),
        left: Math.max(8, r.left - 6),
        width: r.width + 12,
        height: r.height + 12,
      });
    };

    updateRect();
    const t1 = setTimeout(updateRect, 180);
    const t2 = setTimeout(updateRect, 420);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [isOpen, step]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTour();
      if (e.key === 'ArrowRight') nextStep();
      if (e.key === 'ArrowLeft') prevStep();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, closeTour, nextStep, prevStep]);

  if (!isOpen || !step) return null;

  const isFirst = currentStep === 0;
  const isLast = currentStep === steps.length - 1;

  const isMobile = viewportWidth < 768;
  const useAnchoredPosition = Boolean(rect && !isMobile);

  // Position floating card near highlighted element on desktop, always clamped inside viewport
  const cardStyle: React.CSSProperties = useAnchoredPosition && rect
    ? (() => {
        const vw = viewportWidth;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const cardW = Math.min(380, vw - 32);
        const cardH = 300;
        const margin = 16;

        let top = rect.top + rect.height + margin;
        let left = rect.left;

        // Si el elemento está a la izquierda (ej. sidebar o ítem del menú) y hay espacio a la derecha, ubicar a la derecha
        if (rect.left + rect.width + margin + cardW <= vw - margin && rect.width < vw * 0.45) {
          left = rect.left + rect.width + margin;
          top = Math.min(Math.max(margin, rect.top), Math.max(margin, vh - cardH - margin));
        } else {
          if (top + cardH > vh - margin) {
            top = rect.top - cardH - margin;
          }
          top = Math.min(Math.max(margin, top), Math.max(margin, vh - cardH - margin));
          left = Math.min(Math.max(margin, left), Math.max(margin, vw - cardW - margin));
        }

        return { position: 'fixed', top, left, width: cardW, maxHeight: vh - margin * 2, overflowY: 'auto' };
      })()
    : {};

  const cardBody = (
    <div
      className={
        useAnchoredPosition
          ? 'z-[130] bg-navy-light border border-gold/35 rounded-2xl shadow-2xl shadow-black/60 p-5 animate-scale-in'
          : 'pointer-events-auto w-full max-w-md max-h-[85vh] overflow-y-auto bg-navy-light border border-gold/35 rounded-2xl shadow-2xl shadow-black/60 p-5 sm:p-6 animate-scale-in'
      }
      style={cardStyle}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold flex-shrink-0">
            {isWelcomeMode ? <Sparkles className="w-4 h-4" /> : <Compass className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-gold">
              {isWelcomeMode ? 'Guía de Bienvenida' : 'Tutorial del Módulo'} · Paso {currentStep + 1} de {steps.length}
            </span>
            <h3 className="text-sm font-bold text-ivory leading-snug">{step.title}</h3>
          </div>
        </div>
        <button
          type="button"
          onClick={closeTour}
          className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5 transition-colors flex-shrink-0"
          aria-label="Cerrar tutorial"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-xs text-ivory/75 leading-relaxed mb-3">{step.description}</p>

      {step.tip && (
        <div className="px-3 py-2 rounded-xl bg-gold/10 border border-gold/20 text-[11px] text-gold/90 mb-3 leading-relaxed">
          {step.tip}
        </div>
      )}

      {/* Step dots */}
      <div className="flex items-center gap-1.5 mb-4">
        {steps.map((_, idx) => (
          <span
            key={idx}
            className={
              idx === currentStep
                ? 'h-1.5 w-6 rounded-full bg-gold transition-all'
                : 'h-1.5 w-1.5 rounded-full bg-ivory/20 transition-all'
            }
          />
        ))}
      </div>

      {isWelcomeMode && (
        <label className="flex items-center gap-2 text-xs text-ivory/65 mb-4 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={dontShowAgain}
            onChange={(e) => setDontShowAgain(e.target.checked)}
            className="w-4 h-4 rounded border-gold/30 bg-navy accent-gold cursor-pointer"
          />
          <span>No volver a mostrar al iniciar</span>
        </label>
      )}

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-ivory/10">
        <button
          type="button"
          onClick={closeTour}
          className="text-xs text-ivory/45 hover:text-ivory px-2 py-1.5 rounded-lg transition-colors"
        >
          Cerrar
        </button>

        <div className="flex items-center gap-2">
          {!isFirst && (
            <button
              type="button"
              onClick={prevStep}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-ivory/15 text-xs font-medium text-ivory/80 hover:bg-white/5 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Anterior
            </button>
          )}
          <button
            type="button"
            onClick={nextStep}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-semibold transition-colors"
          >
            {isLast ? 'Finalizar' : 'Siguiente'}
            {!isLast && <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[120] pointer-events-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-[2px] transition-opacity"
        onClick={closeTour}
      />

      {/* Spotlight ring around target element */}
      {rect && !isMobile && (
        <div
          className="fixed rounded-2xl border-2 border-gold shadow-[0_0_0_9999px_rgba(0,0,0,0.45),0_0_28px_rgba(239,186,52,0.45)] pointer-events-none transition-all duration-300"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          }}
        />
      )}

      {/* Floating Tour Card */}
      {useAnchoredPosition ? (
        cardBody
      ) : (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 pointer-events-none">
          {cardBody}
        </div>
      )}
    </div>
  );
}
