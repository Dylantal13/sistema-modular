'use client';

import { useState } from 'react';
import { Package, UtensilsCrossed } from 'lucide-react';
import { clsx } from 'clsx';

interface MediaThumbnailProps {
  src?: string | null;
  alt: string;
  kind?: 'product' | 'dish';
  aspect?: 'square' | '4/3' | '16/9';
  className?: string;
  iconClassName?: string;
  dimmed?: boolean;
  children?: React.ReactNode;
}

/**
 * Contenedor estandarizado de imágenes y placeholders sin foto para POS, Carta e Inventario.
 * Garantiza proporciones consistentes, bordes nítidos y buen contraste tanto en modo claro como oscuro.
 */
export default function MediaThumbnail({
  src,
  alt,
  kind = 'product',
  aspect = '4/3',
  className,
  iconClassName,
  dimmed = false,
  children,
}: MediaThumbnailProps) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src && !failed);
  const FallbackIcon = kind === 'dish' ? UtensilsCrossed : Package;

  const aspectCls =
    aspect === 'square'
      ? 'aspect-square'
      : aspect === '16/9'
        ? 'aspect-video'
        : 'aspect-[4/3]';

  return (
    <div
      className={clsx(
        'relative overflow-hidden rounded-xl border border-ivory/15 bg-navy-muted/70 flex items-center justify-center shrink-0',
        aspectCls,
        className,
      )}
    >
      {showImage ? (
        <img
          src={src!}
          alt={alt}
          loading="lazy"
          onError={() => setFailed(true)}
          className={clsx(
            'w-full h-full object-cover transition-transform duration-300 group-hover:scale-105',
            dimmed && 'grayscale opacity-60',
          )}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-gold/12 via-navy-muted/40 to-transparent">
          <FallbackIcon className={clsx('w-6 h-6 text-gold/55', iconClassName)} />
        </div>
      )}
      {children}
    </div>
  );
}
