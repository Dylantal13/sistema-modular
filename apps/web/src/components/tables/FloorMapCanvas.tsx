'use client';

import { useEffect, useRef, useState } from 'react';
import { Clock, Users, Receipt, ChefHat, CalendarClock, Move, Maximize2 } from 'lucide-react';
import { clsx } from 'clsx';

export interface TableOrderItemDTO {
  id: string;
  productId: string | null;
  name: string;
  unitPrice: string;
  quantity: number;
  notes: string | null;
  courseBatch: number;
  kdsStatus: 'DRAFT' | 'SENT' | 'PREPARING' | 'READY' | 'SERVED' | 'VOIDED';
  isPaid: boolean;
}

export interface TableSessionDTO {
  id: string;
  tableId: string;
  waiterId: string | null;
  waiter: { id: string; name: string } | null;
  status: 'OPEN' | 'WAITING_BILL' | 'CLOSED';
  guestsCount: number;
  mergedTableIds: string[];
  notes: string | null;
  openedAt: string;
  items: TableOrderItemDTO[];
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  draftCount: number;
  sentCount: number;
}

export interface RestaurantTableDTO {
  id: string;
  zoneId: string;
  number: string;
  label: string | null;
  capacity: number;
  shape: 'SQUARE' | 'ROUND' | 'RECT';
  posX: number;
  posY: number;
  width: number;
  height: number;
  status: 'FREE' | 'OCCUPIED' | 'WAITING_BILL' | 'RESERVED';
  reservedFor: string | null;
  reservedAt: string | null;
  version: number;
  activeSession: TableSessionDTO | null;
}

interface FloorMapCanvasProps {
  tables: RestaurantTableDTO[];
  editMode: boolean;
  onSelectTable: (table: RestaurantTableDTO) => void;
  onMoveOrResize: (table: RestaurantTableDTO, patch: { posX: number; posY: number; width: number; height: number }) => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

function elapsedLabel(iso: string) {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

export default function FloorMapCanvas({
  tables,
  editMode,
  onSelectTable,
  onMoveOrResize,
}: FloorMapCanvasProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const suppressClickRef = useRef(false);
  const [ctrlPressed, setCtrlPressed] = useState(false);
  const [dragging, setDragging] = useState<{
    id: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    curX: number;
    curY: number;
    curW: number;
    curH: number;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') setCtrlPressed(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') setCtrlPressed(false);
    };
    const onBlur = () => setCtrlPressed(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const startDrag = (
    e: React.PointerEvent,
    t: RestaurantTableDTO,
    mode: 'move' | 'resize',
  ) => {
    const quickCtrlMove = !editMode && mode === 'move' && (e.ctrlKey || e.metaKey);
    if (!editMode && !quickCtrlMove) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (quickCtrlMove) {
      suppressClickRef.current = true;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging({
      id: t.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: t.posX,
      origY: t.posY,
      origW: t.width,
      origH: t.height,
      curX: t.posX,
      curY: t.posY,
      curW: t.width,
      curH: t.height,
    });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - dragging.startX;
    const dy = e.clientY - dragging.startY;
    if (dragging.mode === 'move') {
      const snap = (v: number) => Math.max(8, Math.round(v / 8) * 8);
      setDragging((d) => (d ? { ...d, curX: snap(d.origX + dx), curY: snap(d.origY + dy) } : null));
    } else {
      const snapSize = (v: number) => Math.min(280, Math.max(76, Math.round(v / 8) * 8));
      setDragging((d) => (d ? { ...d, curW: snapSize(d.origW + dx), curH: snapSize(d.origH + dy) } : null));
    }
  };

  const onPointerUp = () => {
    if (!dragging) return;
    const tbl = tables.find((x) => x.id === dragging.id);
    const { curX, curY, curW, curH, origX, origY, origW, origH } = dragging;
    setDragging(null);
    if (suppressClickRef.current) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 80);
    }
    if (tbl && (curX !== origX || curY !== origY || curW !== origW || curH !== origH)) {
      onMoveOrResize(tbl, { posX: curX, posY: curY, width: curW, height: curH });
    }
  };

  const statusStyles: Record<RestaurantTableDTO['status'], { box: string; badge: string; amount: string; label: string }> = {
    FREE: {
      box: 'bg-emerald-500/15 border-emerald-600/65 hover:border-emerald-500 text-ivory shadow-sm',
      badge: 'bg-emerald-600 text-white',
      amount: 'text-emerald-400',
      label: 'Libre',
    },
    OCCUPIED: {
      box: 'bg-indigo-500/15 border-indigo-600/70 hover:border-indigo-500 text-ivory shadow-md shadow-indigo-500/15',
      badge: 'bg-indigo-600 text-white',
      amount: 'text-indigo-300',
      label: 'Ocupada',
    },
    WAITING_BILL: {
      box: 'bg-rose-500/18 border-rose-600/75 hover:border-rose-500 text-ivory shadow-md shadow-rose-500/20 animate-pulse',
      badge: 'bg-rose-600 text-white',
      amount: 'text-rose-300',
      label: 'Cuenta',
    },
    RESERVED: {
      box: 'bg-sky-500/18 border-sky-600/65 hover:border-sky-500 text-ivory shadow-sm',
      badge: 'bg-sky-600 text-white',
      amount: 'text-sky-300',
      label: 'Reservada',
    },
  };

  return (
    <div className="rounded-2xl bg-navy-light border border-ivory/10 overflow-auto">
      <div
        ref={canvasRef}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative min-w-[780px] min-h-[540px] select-none touch-none"
        style={{
          backgroundImage:
            'radial-gradient(circle, rgb(var(--color-ivory) / 0.14) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      >
        {tables.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-ivory/40 text-sm p-8 text-center">
            <p className="font-semibold">Este sector todavía no tiene mesas</p>
            <p className="text-xs mt-1">Activá “Editar mapa” o hacé clic en “+ Nueva Mesa” para agregar mesas.</p>
          </div>
        )}

        {tables.map((t) => {
          const isDrag = dragging?.id === t.id;
          const x = isDrag ? dragging.curX : t.posX;
          const y = isDrag ? dragging.curY : t.posY;
          const w = isDrag ? dragging.curW : t.width;
          const h = isDrag ? dragging.curH : t.height;
          const st = statusStyles[t.status] ?? statusStyles.FREE;
          const sess = t.activeSession;

          return (
            <div
              key={t.id}
              onPointerDown={(e) => (editMode || e.ctrlKey || e.metaKey ? startDrag(e, t, 'move') : undefined)}
              onClick={(e) => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                if (e.ctrlKey || e.metaKey) return;
                if (!editMode) onSelectTable(t);
              }}
              style={{
                left: x,
                top: y,
                width: w,
                height: h,
              }}
              className={clsx(
                'absolute border-2 flex flex-col items-center justify-center p-2 transition-shadow select-none',
                t.shape === 'ROUND' ? 'rounded-full' : 'rounded-2xl',
                st.box,
                editMode
                  ? 'cursor-grab active:cursor-grabbing ring-1 ring-gold/40'
                  : ctrlPressed
                    ? 'cursor-grab active:cursor-grabbing ring-1 ring-gold/35'
                    : 'cursor-pointer active:scale-[0.98]',
                isDrag && 'z-30 shadow-2xl opacity-95',
              )}
            >
              {/* Número + badge estado */}
              <div className="flex items-center gap-1.5">
                <span className="text-base font-extrabold leading-none">
                  M{t.number}
                </span>
                <span className={clsx('px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase', st.badge)}>
                  {st.label}
                </span>
              </div>

              {t.label && (
                <span className="text-[10px] text-ivory/60 truncate max-w-full mt-0.5">{t.label}</span>
              )}

              {/* Datos en tiempo real según estado */}
              {sess ? (
                <div className="mt-1 flex flex-col items-center gap-0.5 text-[10px]">
                  <span className={clsx('font-extrabold tabular-nums text-xs', st.amount)}>
                    {fmtARS(sess.remainingAmount)}
                  </span>
                  <div className="flex items-center gap-2 text-ivory/80 font-semibold">
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="w-2.5 h-2.5" /> {elapsedLabel(sess.openedAt)}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Users className="w-2.5 h-2.5" /> {sess.guestsCount}
                    </span>
                  </div>
                  {sess.draftCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-amber-500/25 text-amber-300 text-[9px] font-bold">
                      <ChefHat className="w-2.5 h-2.5" /> {sess.draftCount} sin enviar
                    </span>
                  )}
                  {t.status === 'WAITING_BILL' && (
                    <span className="inline-flex items-center gap-0.5 text-rose-300 text-[9px] font-bold">
                      <Receipt className="w-2.5 h-2.5" /> Pide cuenta
                    </span>
                  )}
                </div>
              ) : t.status === 'RESERVED' ? (
                <div className="mt-1 text-[10px] text-sky-300 text-center truncate max-w-full">
                  <CalendarClock className="w-3 h-3 inline mr-0.5" />
                  {t.reservedFor || 'Reservada'}
                </div>
              ) : (
                <span className="mt-1 text-[10px] text-ivory/45 inline-flex items-center gap-1">
                  <Users className="w-2.5 h-2.5" /> {t.capacity} pers.
                </span>
              )}

              {/* Controles de modo edición (mover / redimensionar) */}
              {editMode && (
                <>
                  <span className="absolute top-1.5 left-1.5 text-gold/70 pointer-events-none">
                    <Move className="w-3 h-3" />
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectTable(t);
                    }}
                    title="Editar propiedades"
                    className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-navy/90 border border-gold/30 text-[9px] font-bold text-gold hover:bg-gold hover:text-navy"
                  >
                    Edit
                  </button>
                  <div
                    onPointerDown={(e) => startDrag(e, t, 'resize')}
                    title="Arrastrar para redimensionar"
                    className="absolute bottom-1 right-1 w-5 h-5 rounded-md bg-gold/25 border border-gold/50 flex items-center justify-center cursor-nwse-resize"
                  >
                    <Maximize2 className="w-2.5 h-2.5 text-gold" />
                  </div>
                </>
              )}
            </div>
          );
        })}
        {!editMode && tables.length > 0 && (
          <div className="pointer-events-none absolute bottom-2.5 right-3.5 text-[11px] text-ivory/40">
            Mantené <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-ivory/15 text-[10px] font-mono text-ivory/60">Ctrl</kbd> + arrastrá una mesa para moverla rápido
          </div>
        )}
      </div>
    </div>
  );
}
