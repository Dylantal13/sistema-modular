'use client';

import { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { SITE_DOMAIN } from '@/lib/site-config';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ZoomIn, ZoomOut, RotateCcw, X, ChevronLeft, ChevronRight, Maximize2, Move,
} from 'lucide-react';

export interface ShowcaseItem {
  id: string;
  label: string;
  title: string;
  description: string;
  src: string;
}

const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: 'dashboard',
    label: 'Panel Principal',
    title: 'Dashboard general adaptado a tu rubro',
    description: 'Resumen diario de ventas, métricas clave, alertas y menú personalizable según el preset de tu negocio.',
    src: '/screenshots/dashboard.png?v=2',
  },
  {
    id: 'pos',
    label: 'Punto de Venta',
    title: 'POS táctil con stock en vivo y modo offline',
    description: 'Catálogo por rubro (Carta o Inventario), switch rápido Disponible/Agotado, promociones acumulables y cola fiscal ARCA.',
    src: '/screenshots/pos.png?v=2',
  },
  {
    id: 'carta',
    label: 'Carta Digital QR',
    title: 'Carta Digital QR con stock numérico por plato',
    description: 'Platos con fotos, etiquetas, contador de stock opcional (− / +), pausa en 1 toque y códigos QR por mesa o retiro.',
    src: '/screenshots/carta.png?v=2',
  },
  {
    id: 'mesas',
    label: 'Mesas y Salón',
    title: 'Mapa interactivo de Mesas y marchas a cocina',
    description: 'Salones configurables, estado en vivo por mesa, unión de mesas, división de cuenta y envío directo al KDS.',
    src: '/screenshots/mesas.png?v=2',
  },
  {
    id: 'inventory',
    label: 'Inventario / Servicios',
    title: 'Control de stock, insumos internos o servicios',
    description: 'Se adapta automáticamente a Inventario para comercios o Catálogo de Servicios para peluquerías, estética y gimnasios.',
    src: '/screenshots/inventory.png?v=2',
  },
  {
    id: 'turnos',
    label: 'Turnos y Agenda',
    title: 'Agenda visual diaria y semanal',
    description: 'Franjas horarias interactivas con clic directo para agendar servicios, duraciones y profesionales.',
    src: '/screenshots/turnos.png?v=2',
  },
  {
    id: 'billing',
    label: 'Facturación ARCA',
    title: 'Facturación electrónica ARCA, Proformas y Libro IVA',
    description: 'Emití Facturas A/B/C individuales o en lote, proformas, remitos y exportá tu posición fiscal y Libro IVA.',
    src: '/screenshots/abonos.png?v=2',
  },
];

export default function ScreenshotsShowcase() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Lightbox zoom & pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, px: 0, py: 0 });

  const current = SHOWCASE_ITEMS[activeIdx];

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const changeZoom = (delta: number) => {
    setZoom((prev) => {
      const next = Math.min(3, Math.max(1, Number((prev + delta).toFixed(2))));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const goPrev = () => {
    setActiveIdx((i) => (i - 1 + SHOWCASE_ITEMS.length) % SHOWCASE_ITEMS.length);
    resetZoom();
  };

  const goNext = () => {
    setActiveIdx((i) => (i + 1) % SHOWCASE_ITEMS.length);
    resetZoom();
  };

  const openLightbox = (idx = activeIdx) => {
    setActiveIdx(idx);
    resetZoom();
    setLightboxOpen(true);
  };

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
      if (e.key === 'ArrowLeft') goPrev();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === '+' || e.key === '=') changeZoom(0.35);
      if (e.key === '-') changeZoom(-0.35);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || zoom <= 1) return;
    setPan({
      x: dragStartRef.current.px + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.py + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => setDragging(false);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    changeZoom(e.deltaY < 0 ? 0.25 : -0.25);
  };

  return (
    <div className="mt-6 sm:mt-8 max-w-4xl mx-auto">
      {/* Selector de pantallas: barra horizontal de 1 sola fila con scroll táctil en mobile */}
      <div className="flex items-center sm:justify-center gap-5 overflow-x-auto border-b border-ivory/15 mb-3 no-scrollbar px-1">
        {SHOWCASE_ITEMS.map((item, idx) => {
          const active = idx === activeIdx;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`relative pb-2.5 text-xs font-semibold whitespace-nowrap transition-colors shrink-0 ${
                active ? 'text-ivory' : 'text-ivory/45 hover:text-ivory/80'
              }`}
            >
              {item.label}
              {active && <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-gold" />}
            </button>
          );
        })}
      </div>

      {/* Marco sobrio con captura real (sin semáforo macOS) */}
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="rounded-xl sm:rounded-2xl border border-ivory/15 bg-navy-light shadow-xl overflow-hidden"
      >
        {/* Barra superior minimalista */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-b border-ivory/15 bg-navy">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold text-ivory truncate sm:hidden">
              {current.label}
            </span>
            <span className="hidden sm:inline text-[11px] font-mono text-ivory/65 truncate">
              {SITE_DOMAIN} · {current.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <div className="flex sm:hidden items-center gap-1">
              <button
                type="button"
                onClick={goPrev}
                aria-label="Anterior"
                className="p-1 rounded-md bg-navy-light border border-ivory/15 text-ivory/80 hover:text-ivory"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Siguiente"
                className="p-1 rounded-md bg-navy-light border border-ivory/15 text-ivory/80 hover:text-ivory"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => openLightbox(activeIdx)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-navy-light hover:bg-white/10 border border-ivory/20 text-ivory text-[11px] font-semibold transition-colors shadow-sm"
            >
              <Maximize2 className="w-3 h-3 text-gold" /> Ampliar
            </button>
          </div>
        </div>

        {/* Clickable real screenshot */}
        <div
          onClick={() => openLightbox(activeIdx)}
          className="relative group cursor-zoom-in bg-navy overflow-hidden aspect-[16/10] sm:max-h-[56vh]"
        >
          <Image
            src={current.src}
            alt={current.title}
            fill
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 85vw, 1024px"
            priority={activeIdx === 0}
            className="object-cover object-top transition-transform duration-300 group-hover:scale-[1.015]"
          />
          <div className="hidden sm:flex absolute inset-0 bg-gradient-to-t from-navy/85 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity items-end justify-between p-5">
            <div className="text-left">
              <p className="text-sm font-bold text-ivory">{current.title}</p>
              <p className="text-xs text-ivory/75">{current.description}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gold text-navy text-xs font-bold shadow-lg flex-shrink-0">
              <ZoomIn className="w-3.5 h-3.5" /> Abrir con zoom
            </span>
          </div>
        </div>
      </motion.div>

      {/* Miniaturas rápidas (solo en tablet/desktop para no inflar mobile) */}
      <div className="hidden sm:grid mt-3 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {SHOWCASE_ITEMS.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveIdx(idx)}
            onDoubleClick={() => openLightbox(idx)}
            className={`group rounded-xl overflow-hidden border transition-all text-left bg-navy-light ${
              idx === activeIdx
                ? 'border-gold ring-2 ring-gold/30'
                : 'border-ivory/10 opacity-65 hover:opacity-100 hover:border-ivory/25'
            }`}
          >
            <div className="relative aspect-[16/10] bg-navy overflow-hidden">
              <Image
                src={item.src}
                alt={item.label}
                fill
                sizes="(max-width: 1024px) 22vw, 140px"
                loading="lazy"
                className="object-cover object-top"
              />
            </div>
            <p className="px-2 py-1 text-[10px] font-semibold text-ivory/80 truncate text-center">
              {item.label}
            </p>
          </button>
        ))}
      </div>

      {/* ═══ LIGHTBOX CON ZOOM INTERACTIVO ═══ */}
      <AnimatePresence>
        {lightboxOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[150] bg-black/90 backdrop-blur-md flex flex-col"
          >
            {/* Top controls bar */}
            <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-ivory/15 bg-navy-light">
              <div className="min-w-0">
                <p className="text-sm font-bold text-ivory truncate">{current.title}</p>
                <p className="text-xs text-ivory/60 truncate hidden sm:block">{current.description}</p>
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => changeZoom(-0.35)}
                  disabled={zoom <= 1}
                  title="Alejar (-)"
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 disabled:opacity-30 transition-colors"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="px-2.5 text-xs font-mono font-bold text-gold tabular-nums min-w-[52px] text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => changeZoom(0.35)}
                  disabled={zoom >= 3}
                  title="Acercar (+)"
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 disabled:opacity-30 transition-colors"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                {zoom > 1 && (
                  <button
                    type="button"
                    onClick={resetZoom}
                    title="Restablecer zoom"
                    className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
                <div className="w-px h-5 bg-ivory/15 mx-1" />
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  title="Cerrar (Esc)"
                  className="p-2 rounded-xl bg-white/5 hover:bg-red-500/15 border border-ivory/15 text-ivory hover:text-red-400 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Viewport */}
            <div
              onWheel={handleWheel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onDoubleClick={() => (zoom > 1 ? resetZoom() : changeZoom(0.8))}
              className={`relative flex-1 flex items-center justify-center overflow-hidden select-none touch-none p-4 ${
                zoom > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
              }`}
            >
              <img
                src={current.src}
                alt={current.title}
                draggable={false}
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transition: dragging ? 'none' : 'transform 160ms ease-out',
                }}
                className="max-h-full max-w-full rounded-xl border border-gold/25 shadow-2xl object-contain"
              />

              {/* Prev / Next arrows */}
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); goPrev(); }}
                aria-label="Captura anterior"
                className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-navy/85 hover:bg-gold text-ivory hover:text-navy border border-white/15 shadow-lg transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); goNext(); }}
                aria-label="Captura siguiente"
                className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-navy/85 hover:bg-gold text-ivory hover:text-navy border border-white/15 shadow-lg transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* Bottom hint + dots */}
            <div className="px-4 py-2.5 border-t border-white/10 bg-navy/85 flex items-center justify-between gap-3 text-[11px] text-ivory/50">
              <span className="inline-flex items-center gap-1.5">
                <Move className="w-3.5 h-3.5 text-gold" />
                Usá la rueda del mouse o doble clic para hacer zoom · Arrastrá para moverte
              </span>
              <span className="font-mono text-ivory/70">
                {activeIdx + 1} / {SHOWCASE_ITEMS.length}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
