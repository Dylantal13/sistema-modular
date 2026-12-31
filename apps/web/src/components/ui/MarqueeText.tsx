'use client';

import { forwardRef, memo, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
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
      const rectDiff = inner.getBoundingClientRect().width - outer.getBoundingClientRect().width;
      const scrollDiff = inner.scrollWidth - outer.clientWidth;
      const diff = Math.max(rectDiff, scrollDiff);
      setShiftPx(diff > 0.5 ? Math.ceil(diff) + 10 : 0);
    };

    measure();
    const raf = requestAnimationFrame(measure);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(measure).catch(() => {});
    }

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(outer);
      ro.observe(inner);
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

export interface MarqueeInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'placeholder'> {
  placeholder?: string;
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
  wrapperClassName?: string;
  placeholderClassName?: string;
  inputClassName?: string;
}

/**
 * Input con placeholder inteligente: si el placeholder no entra en el ancho disponible
 * (típico en buscadores mobile), se desplaza suavemente con `MarqueeText` cuando el
 * campo está vacío para que nunca quede cortado.
 */
export const MarqueeInput = forwardRef<HTMLInputElement, MarqueeInputProps>(function MarqueeInput(
  {
    placeholder,
    leftIcon,
    rightSlot,
    wrapperClassName,
    placeholderClassName,
    inputClassName,
    className,
    value,
    defaultValue,
    id,
    name,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const resolvedId = id ?? autoId;
  const resolvedName = name ?? resolvedId;
  const hasValue = value !== undefined
    ? String(value).length > 0
    : defaultValue !== undefined
      ? String(defaultValue).length > 0
      : false;

  return (
    <div className={clsx('relative min-w-0', wrapperClassName)}>
      {leftIcon && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 z-10 flex items-center">
          {leftIcon}
        </span>
      )}
      <input
        ref={ref}
        id={resolvedId}
        name={resolvedName}
        value={value}
        defaultValue={defaultValue}
        placeholder=""
        aria-label={rest['aria-label'] || placeholder}
        className={clsx(
          'w-full',
          leftIcon ? 'pl-10' : 'pl-3.5',
          rightSlot ? 'pr-10' : 'pr-4',
          className,
          inputClassName,
        )}
        {...rest}
      />
      {placeholder && !hasValue && (
        <span
          aria-hidden="true"
          className={clsx(
            'pointer-events-none absolute inset-y-0 flex items-center min-w-0 overflow-hidden text-sm text-ivory/35',
            leftIcon ? 'left-10' : 'left-3.5',
            rightSlot ? 'right-10' : 'right-3.5',
            placeholderClassName,
          )}
        >
          <MarqueeText text={placeholder} className="w-full" />
        </span>
      )}
      {rightSlot && (
        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 flex items-center">
          {rightSlot}
        </span>
      )}
    </div>
  );
});

export default MarqueeText;
