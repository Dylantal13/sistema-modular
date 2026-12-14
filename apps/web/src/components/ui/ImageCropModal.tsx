'use client';

import { useState, useRef, useEffect } from 'react';
import { X, ZoomIn, ZoomOut, RotateCw, Check, Move, Crop } from 'lucide-react';

interface ImageCropModalProps {
  imageSrc: string;
  aspectRatio: number; // e.g., 4/3 for products, 3/1 for cover banner
  outputWidth: number;
  outputHeight: number;
  title?: string;
  recommendedLabel?: string;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}

export default function ImageCropModal({
  imageSrc,
  aspectRatio,
  outputWidth,
  outputHeight,
  title = 'Recortar imagen',
  recommendedLabel,
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef({ x: 0, y: 0, ox: 0, oy: 0 });

  // Viewport size in CSS px, bounded nicely for both desktop and mobile
  const viewW = aspectRatio >= 2 ? 360 : 320;
  const viewH = Math.round(viewW / aspectRatio);

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
      setImgDims({ w: img.naturalWidth, h: img.naturalHeight });
      setZoom(1);
      setRotation(0);
      setOffset({ x: 0, y: 0 });
    };
    img.src = imageSrc;
  }, [imageSrc]);

  const isSwapped = rotation % 180 !== 0;
  const effW = imgDims ? (isSwapped ? imgDims.h : imgDims.w) : 1;
  const effH = imgDims ? (isSwapped ? imgDims.w : imgDims.h) : 1;

  // Base scale so the image always covers the entire crop frame
  const baseScale = imgDims ? Math.max(viewW / effW, viewH / effH) : 1;
  const effectiveScale = baseScale * zoom;

  const clampOffset = (nx: number, ny: number, z = zoom, rot = rotation) => {
    if (!imgDims) return { x: 0, y: 0 };
    const swapped = rot % 180 !== 0;
    const w = swapped ? imgDims.h : imgDims.w;
    const h = swapped ? imgDims.w : imgDims.h;
    const bScale = Math.max(viewW / w, viewH / h);
    const drawW = w * bScale * z;
    const drawH = h * bScale * z;
    const maxX = Math.max(0, (drawW - viewW) / 2);
    const maxY = Math.max(0, (drawH - viewH) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, nx)),
      y: Math.min(maxY, Math.max(-maxY, ny)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setOffset(clampOffset(dragStartRef.current.ox + dx, dragStartRef.current.oy + dy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setDragging(false);
    }
  };

  const handleZoomChange = (nextZoom: number) => {
    const z = Math.min(3, Math.max(1, nextZoom));
    setZoom(z);
    setOffset((prev) => clampOffset(prev.x, prev.y, z, rotation));
  };

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360;
    setRotation(nextRot);
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom, nextRot));
  };

  const handleConfirm = () => {
    const img = imgRef.current;
    if (!img || !imgDims) return;

    const canvas = document.createElement('canvas');
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, outputWidth, outputHeight);

    const ratioX = outputWidth / viewW;
    const ratioY = outputHeight / viewH;

    ctx.save();
    ctx.translate(outputWidth / 2 + offset.x * ratioX, outputHeight / 2 + offset.y * ratioY);
    ctx.rotate((rotation * Math.PI) / 180);
    const drawW = imgDims.w * effectiveScale * ratioX;
    const drawH = imgDims.h * effectiveScale * ratioY;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    onConfirm(dataUrl);
  };

  return (
    <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-navy-light border border-gold/30 rounded-3xl shadow-2xl overflow-hidden animate-scale-in">
        {/* Header */}
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold flex-shrink-0">
              <Crop className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-ivory truncate">{title}</h3>
              {recommendedLabel && (
                <p className="text-[11px] text-gold/85 font-medium truncate">
                  Encuadre ideal: {recommendedLabel}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-ivory/45 hover:text-ivory hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Crop viewport */}
        <div className="p-5 flex flex-col items-center gap-4">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ width: viewW, height: viewH }}
            className="relative max-w-full rounded-2xl overflow-hidden bg-navy border-2 border-gold/60 shadow-inner select-none touch-none cursor-grab active:cursor-grabbing"
          >
            {imgDims && (
              <img
                src={imageSrc}
                alt="Recorte"
                draggable={false}
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: imgDims.w * effectiveScale,
                  height: imgDims.h * effectiveScale,
                  maxWidth: 'none',
                  transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) rotate(${rotation}deg)`,
                  transformOrigin: 'center center',
                  pointerEvents: 'none',
                }}
              />
            )}

            {/* Guías sutiles de encuadre (regla de tercios) */}
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/15" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-white/15" />
              <div className="absolute inset-x-0 top-1/3 h-px bg-white/15" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-white/15" />
            </div>
          </div>

          <p className="text-[11px] text-ivory/50 inline-flex items-center gap-1.5">
            <Move className="w-3.5 h-3.5 text-gold/75" />
            Arrastrá la imagen para encuadrarla y ajustá el zoom
          </p>

          {/* Controles de zoom y rotación */}
          <div className="w-full flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleZoomChange(zoom - 0.15)}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/75 hover:text-ivory"
              title="Alejar"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <input
              type="range"
              min={1}
              max={3}
              step={0.02}
              value={zoom}
              onChange={(e) => handleZoomChange(Number(e.target.value))}
              className="flex-1 accent-gold cursor-pointer"
            />
            <button
              type="button"
              onClick={() => handleZoomChange(zoom + 0.15)}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/75 hover:text-ivory"
              title="Acercar"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRotate}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/75 hover:text-gold"
              title="Rotar 90°"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-ivory/10 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-xs font-semibold text-ivory/70 hover:text-ivory"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!imgDims}
            onClick={handleConfirm}
            className="px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            <Check className="w-4 h-4" />
            Aplicar recorte
          </button>
        </div>
      </div>
    </div>
  );
}
