import { clsx } from 'clsx';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
  className?: string;
}

const SIZES = {
  sm: { box: 'w-8 h-8 rounded-xl', icon: 'w-5 h-5', title: 'text-sm' },
  md: { box: 'w-10 h-10 rounded-xl', icon: 'w-6 h-6', title: 'text-base' },
  lg: { box: 'w-14 h-14 rounded-2xl', icon: 'w-8 h-8', title: 'text-xl' },
};

/**
 * Isotipo geométrico vectorial de Sistema Modular:
 * 4 bloques modulares encastrados que representan módulos activables a medida.
 */
export default function BrandLogo({
  size = 'sm',
  showText = false,
  subtitle,
  className,
}: BrandLogoProps) {
  const s = SIZES[size];

  return (
    <div className={clsx('inline-flex items-center gap-2.5 select-none', className)}>
      <div
        className={clsx(
          s.box,
          'relative flex items-center justify-center flex-shrink-0',
          'bg-gradient-to-br from-gold via-amber-400 to-amber-600',
          'shadow-lg shadow-gold/20 ring-1 ring-white/20',
        )}
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={s.icon}
          aria-hidden="true"
        >
          {/* Módulo superior izquierdo (sólido) */}
          <rect x="4.5" y="4.5" width="10" height="10" rx="2.8" fill="#090D16" />
          {/* Módulo superior derecho (acento sutil) */}
          <rect x="17.5" y="4.5" width="10" height="10" rx="2.8" fill="#090D16" fillOpacity="0.45" />
          {/* Módulo inferior izquierdo (acento sutil) */}
          <rect x="4.5" y="17.5" width="10" height="10" rx="2.8" fill="#090D16" fillOpacity="0.45" />
          {/* Módulo inferior derecho (sólido con notch) */}
          <rect x="17.5" y="17.5" width="10" height="10" rx="2.8" fill="#090D16" />
          {/* Conector central */}
          <circle cx="16" cy="16" r="2.2" fill="#F5B841" />
        </svg>
      </div>

      {showText && (
        <div className="min-w-0 leading-tight">
          <span className={clsx(s.title, 'font-bold tracking-tight text-ivory block truncate')}>
            Sistema <span className="text-gold">Modular</span>
          </span>
          {subtitle && (
            <span className="text-[11px] text-ivory/45 block truncate">{subtitle}</span>
          )}
        </div>
      )}
    </div>
  );
}
