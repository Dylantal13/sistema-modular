'use client';

import { useState, useEffect, useRef } from 'react';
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
    src: '/screenshots/dashboard.png',
  },
  {
    id: 'pos',
    label: 'Punto de Venta',
    title: 'POS táctil con stock en vivo y modo offline',
    description: 'Catálogo por rubro (Carta o Inventario), switch rápido Disponible/Agotado, promociones acumulables y cola fiscal ARCA.',
    src: '/screenshots/pos.png',
  },
  {
    id: 'carta',
    label: 'Carta Digital QR',
    title: 'Carta Digital QR con stock numérico por plato',
    description: 'Platos con fotos, etiquetas, contador de stock opcional (− / +), pausa en 1 toque y códigos QR por mesa o retiro.',
    src: '/screenshots/carta.png',
  },
  {
    id: 'mesas',
    label: 'Mesas y Salón',
    title: 'Mapa interactivo de Mesas y marchas a cocina',
    description: 'Salones configurables, estado en vivo por mesa, unión de mesas, división de cuenta y envío directo al KDS.',
    src: '/screenshots/mesas.png',
  },
  {
    id: 'inventory',
    label: 'Inventario / Servicios',
    title: 'Control de stock, insumos internos o servicios',
    description: 'Se adapta automáticamente a Inventario para comercios o Catálogo de Servicios para peluquerías, estética y gimnasios.',
    src: '/screenshots/inventory.png',
  },
  {
    id: 'turnos',
    label: 'Turnos y Agenda',
    title: 'Agenda visual diaria y semanal',
    description: 'Franjas horarias interactivas con clic directo para agendar servicios, duraciones y profesionales.',
    src: '/screenshots/turnos.png',
  },
  {
    id: 'abonos',
    label: 'Abonos y Cuotas',
    title: 'Planes recurrentes y control de asistencias',
    description: 'Catálogo de planes reutilizables, alertas de vencimiento y check-in diario con límite de clases.',
    src: '/screenshots/abonos.png',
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
    <div className="mt-12 max-w-5xl mx-auto">
      {/* Selector de pantallas */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 mb-5">
        {SHOWCASE_ITEMS.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveIdx(idx)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all ${
              idx === activeIdx
                ? 'bg-gold text-navy border-gold shadow-md shadow-gold/20'
                : 'bg-navy-light/80 text-ivory/65 border-ivory/10 hover:text-ivory hover:border-gold/30'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Marco del navegador con captura real */}
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="rounded-2xl border border-gold/20 bg-navy-light/90 backdrop-blur-xl shadow-2xl overflow-hidden"
      >
        {/* Browser chrome bar */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-ivory/10 bg-navy/70">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/75" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400/75" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/75" />
          </div>
          <span className="text-[11px] font-mono text-ivory/50 truncate px-3">
            {SITE_DOMAIN} · {current.title}
          </span>
          <button
            type="button"
            onClick={() => openLightbox(activeIdx)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-[11px] font-semibold transition-colors flex-shrink-0"
          >
            <Maximize2 className="w-3 h-3" /> Ampliar
          </button>
        </div>

        {/* Clickable real screenshot */}
        <div
          onClick={() => openLightbox(activeIdx)}
          className="relative group cursor-zoom-in bg-navy overflow-hidden aspect-[16/10]"
        >
          <img
            src={current.src}
            alt={current.title}
            className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.015]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-navy/85 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-5">
            <div className="text-left">
              <p className="text-sm font-bold text-ivory">{current.title}</p>
              <p className="text-xs text-ivory/75">{current.description}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold text-navy text-xs font-bold shadow-lg flex-shrink-0">
              <ZoomIn className="w-3.5 h-3.5" /> Abrir con zoom
            </span>
          </div>
        </div>
      </motion.div>

      {/* Miniaturas rápidas */}
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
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
            <div className="aspect-[16/10] bg-navy overflow-hidden">
              <img
                src={item.src}
                alt={item.label}
                className="w-full h-full object-cover object-top"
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
            <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-white/10 bg-navy/85">
              <div className="min-w-0">
                <p className="text-sm font-bold text-ivory truncate">{current.title}</p>
                <p className="text-xs text-ivory/50 truncate hidden sm:block">{current.description}</p>
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => changeZoom(-0.35)}
                  disabled={zoom <= 1}
                  title="Alejar (-)"
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-ivory/80 disabled:opacity-30 transition-colors"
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
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-ivory/80 disabled:opacity-30 transition-colors"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                {zoom > 1 && (
                  <button
                    type="button"
                    onClick={resetZoom}
                    title="Restablecer zoom"
                    className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-ivory/80 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
                <div className="w-px h-5 bg-white/15 mx-1" />
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  title="Cerrar (Esc)"
                  className="p-2 rounded-xl bg-white/10 hover:bg-red-500/25 text-ivory hover:text-red-300 transition-colors"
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
