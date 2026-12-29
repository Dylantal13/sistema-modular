'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';

interface MarqueeTextProps {
  text: string;
  className?: string;
  innerClassName?: string;
}

/**
 * Muestra el texto completo en una línea y, solo cuando desborda el ancho disponible,
 * lo desplaza suavemente de ida y vuelta (usando `.sm-marquee-active` de globals.css)
 * para que nunca quede cortado con `...` ni rompa el layout en mobile.
 */
export const MarqueeText = memo(function MarqueeText({ text, className, innerClassName }: MarqueeTextProps) {
  const outerRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const [shiftPx, setShiftPx] = useState(0);

  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const measure = () => {
      const diff = inner.scrollWidth - outer.clientWidth;
      setShiftPx(diff > 3 ? diff + 8 : 0);
    };

    measure();
    const raf = requestAnimationFrame(measure);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(outer);
    }
    window.addEventListener('resize', measure);

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [text]);

  const durationSec = Math.max(4.5, Math.min(14, shiftPx / 28 + 3));

  return (
    <span
      ref={outerRef}
      className={clsx('block min-w-0 overflow-hidden whitespace-nowrap', className)}
      title={text}
    >
      <span
        ref={innerRef}
        className={clsx(shiftPx > 0 ? 'sm-marquee-active' : 'inline-block', innerClassName)}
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
});

export default MarqueeText;
