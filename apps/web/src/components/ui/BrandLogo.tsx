import { clsx } from 'clsx';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
  className?: string;
}

const SIZES = {
  sm: { img: 'w-8 h-8', title: 'text-sm' },
  md: { img: 'w-10 h-10', title: 'text-base' },
  lg: { img: 'w-14 h-14', title: 'text-xl' },
};

export default function BrandLogo({
  size = 'sm',
  showText = false,
  subtitle,
  className,
}: BrandLogoProps) {
  const s = SIZES[size];

  return (
    <div className={clsx('inline-flex items-center gap-2.5 select-none', className)}>
      <img
        src="/logo-mark.png"
        alt="Sistema Modular"
        className={clsx(s.img, 'object-contain flex-shrink-0 drop-shadow-sm')}
      />

      {showText && (
        <div className="min-w-0 leading-tight">
          <span className={clsx(s.title, 'font-bold tracking-tight text-ivory block truncate')}>
            Sistema <span className="text-gold">Modular</span>
          </span>
          {subtitle && (
            <span className="text-[11px] text-ivory/50 block truncate">{subtitle}</span>
          )}
        </div>
      )}
    </div>
  );
}
