'use client';

import { useState, useRef, useEffect } from 'react';
import { X, ZoomIn, ZoomOut, RotateCw, Check, Move } from 'lucide-react';

interface AvatarCropModalProps {
  imageSrc: string;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}

const CROP_VIEW_SIZE = 260;
const OUTPUT_SIZE = 256;

export default function AvatarCropModal({ imageSrc, onCancel, onConfirm }: AvatarCropModalProps) {
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef({ x: 0, y: 0, ox: 0, oy: 0 });

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setImgDims({ w: img.naturalWidth, h: img.naturalHeight });
      setZoom(1);
      setRotation(0);
      setOffset({ x: 0, y: 0 });
    };
    img.src = imageSrc;
  }, [imageSrc]);

  // Base scale so the shortest side fills the 260x260 crop circle
  const baseScale = imgDims
    ? CROP_VIEW_SIZE / Math.min(imgDims.w, imgDims.h)
    : 1;
  const effectiveScale = baseScale * zoom;

  const clampOffset = (nx: number, ny: number, z = zoom, rot = rotation) => {
    if (!imgDims) return { x: 0, y: 0 };
    const isSwapped = rot % 180 !== 0;
    const drawW = (isSwapped ? imgDims.h : imgDims.w) * baseScale * z;
    const drawH = (isSwapped ? imgDims.w : imgDims.h) * baseScale * z;
    const maxX = Math.max(0, (drawW - CROP_VIEW_SIZE) / 2);
    const maxY = Math.max(0, (drawH - CROP_VIEW_SIZE) / 2);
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

  const handlePointerUp = () => {
    setDragging(false);
  };

  const handleZoomChange = (nextZoom: number) => {
    const clampedZ = Math.min(3, Math.max(1, Number(nextZoom.toFixed(2))));
    setZoom(clampedZ);
    setOffset((prev) => clampOffset(prev.x, prev.y, clampedZ, rotation));
  };

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360;
    setRotation(nextRot);
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom, nextRot));
  };

  const handleExport = () => {
    const img = imgRef.current;
    if (!img || !imgDims) return;

    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ratio = OUTPUT_SIZE / CROP_VIEW_SIZE;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

    ctx.save();
    ctx.translate(OUTPUT_SIZE / 2 + offset.x * ratio, OUTPUT_SIZE / 2 + offset.y * ratio);
    ctx.rotate((rotation * Math.PI) / 180);
    const scaleOut = effectiveScale * ratio;
    ctx.drawImage(
      img,
      (-imgDims.w * scaleOut) / 2,
      (-imgDims.h * scaleOut) / 2,
      imgDims.w * scaleOut,
      imgDims.h * scaleOut,
    );
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    onConfirm(dataUrl);
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-navy-light border border-gold/25 rounded-3xl shadow-2xl p-6 space-y-5 animate-scale-in">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-ivory">Recortar foto de perfil</h3>
            <p className="text-xs text-ivory/50">Arrastrá y ajustá el zoom para encuadrar</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Crop interactive area */}
        <div className="flex flex-col items-center gap-2">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ width: CROP_VIEW_SIZE, height: CROP_VIEW_SIZE }}
            className="relative rounded-2xl overflow-hidden bg-navy border border-gold/25 select-none touch-none cursor-grab active:cursor-grabbing"
          >
            {imgDims && (
              <img
                src={imageSrc}
                alt="Vista previa de recorte"
                draggable={false}
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  width: imgDims.w,
                  height: imgDims.h,
                  maxWidth: 'none',
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${effectiveScale})`,
                  transformOrigin: 'center center',
                }}
              />
            )}

            {/* Circular guide mask */}
            <div
              className="pointer-events-none absolute inset-0 rounded-full border-2 border-gold shadow-[0_0_0_9999px_rgba(8,12,24,0.62)]"
            />
          </div>

          <span className="inline-flex items-center gap-1 text-[11px] text-ivory/40">
            <Move className="w-3 h-3" /> Arrastrá la imagen para centrar tu rostro
          </span>
        </div>

        {/* Zoom & Rotate controls */}
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleZoomChange(zoom - 0.15)}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-ivory/60 hover:text-gold transition-colors"
              title="Alejar"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
              className="flex-1 accent-gold cursor-pointer"
            />
            <button
              type="button"
              onClick={() => handleZoomChange(zoom + 0.15)}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-ivory/60 hover:text-gold transition-colors"
              title="Acercar"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRotate}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/70 hover:text-gold transition-colors"
              title="Rotar 90°"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-sm text-ivory/65"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={!imgDims}
            className="flex-1 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Check className="w-4 h-4" /> Aplicar recorte
          </button>
        </div>
      </div>
    </div>
  );
}
