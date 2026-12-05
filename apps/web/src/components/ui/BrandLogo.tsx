import { clsx } from 'clsx';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
  className?: string;
}

const SIZES = {
  sm: { img: 'w-9 h-9', title: 'text-sm' },
  md: { img: 'w-11 h-11', title: 'text-base' },
  lg: { img: 'w-16 h-16', title: 'text-xl' },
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
        src="/LogoTransparente.svg"
        alt="Sistema Modular"
        className={clsx(s.img, 'object-contain flex-shrink-0')}
      />

      {showText && (
        <div className="min-w-0 leading-tight">
          <span className={clsx(s.title, 'font-bold tracking-tight text-ivory block truncate')}>
            Sistema <span className="text-gold">Modular</span>
          </span>
          {subtitle && (
            <span className="text-[11px] text-ivory/60 block truncate">{subtitle}</span>
          )}
        </div>
      )}
    </div>
  );
}
