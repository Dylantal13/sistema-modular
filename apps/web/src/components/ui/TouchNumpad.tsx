'use client';

import { Delete, Check } from 'lucide-react';
import { clsx } from 'clsx';

interface TouchNumpadProps {
  value: string;
  onChange: (next: string) => void;
  onConfirm?: () => void;
  confirmLabel?: string;
  quickAmounts?: number[];
  compact?: boolean;
  className?: string;
}

/**
 * Teclado numérico táctil optimizado para Tablets (modo estándar y modo compacto para panel lateral del POS).
 */
export default function TouchNumpad({
  value,
  onChange,
  onConfirm,
  confirmLabel = 'Confirmar',
  quickAmounts = [1000, 2000, 5000, 10000, 20000],
  compact = false,
  className,
}: TouchNumpadProps) {
  const pushDigit = (d: string) => {
    if (d === '.' && value.includes('.')) return;
    if (value === '0' && d !== '.') {
      onChange(d);
    } else {
      onChange(`${value}${d}`);
    }
  };

  const backspace = () => onChange(value.slice(0, -1));
  const clear = () => onChange('');

  const keySize = compact ? 'h-10 rounded-xl text-base' : 'min-h-[50px] rounded-2xl text-lg';

  return (
    <div className={clsx(compact ? 'space-y-1.5' : 'space-y-2.5', 'select-none', className)}>
      {quickAmounts.length > 0 && (
        <div className="grid grid-cols-5 gap-1.5">
          {quickAmounts.map((amt) => (
            <button
              key={amt}
              type="button"
              onClick={() => onChange(String((Number(value) || 0) + amt))}
              className={clsx(
                'rounded-xl bg-gold/15 hover:bg-gold/25 active:scale-95 border border-gold/30 text-gold font-extrabold text-xs transition-all',
                compact ? 'h-8' : 'min-h-[44px]',
              )}
            >
              +${amt >= 1000 ? `${amt / 1000}k` : amt}
            </button>
          ))}
        </div>
      )}

      <div className={clsx('grid grid-cols-3', compact ? 'gap-1.5' : 'gap-2')}>
        {['7', '8', '9', '4', '5', '6', '1', '2', '3', 'C', '0', 'BACK'].map((k) => {
          if (k === 'C') {
            return (
              <button
                key={k}
                type="button"
                onClick={clear}
                className={clsx(
                  keySize,
                  'bg-red-500/15 hover:bg-red-500/25 active:scale-95 border border-red-500/30 text-red-300 font-extrabold',
                )}
              >
                C
              </button>
            );
          }
          if (k === 'BACK') {
            return (
              <button
                key={k}
                type="button"
                onClick={backspace}
                aria-label="Borrar"
                className={clsx(
                  keySize,
                  'bg-white/10 hover:bg-white/15 active:scale-95 border border-ivory/15 text-ivory flex items-center justify-center',
                )}
              >
                <Delete className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
              </button>
            );
          }
          return (
            <button
              key={k}
              type="button"
              onClick={() => pushDigit(k)}
              className={clsx(
                keySize,
                'bg-navy hover:bg-white/10 active:scale-95 border border-ivory/15 text-ivory font-extrabold tabular-nums',
              )}
            >
              {k}
            </button>
          );
        })}
      </div>

      {onConfirm && (
        <button
          type="button"
          onClick={onConfirm}
          className="w-full min-h-[48px] rounded-xl bg-gold hover:bg-gold-light active:scale-[0.99] text-navy font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-gold/25"
        >
          <Check className="w-4 h-4" />
          {confirmLabel}
        </button>
      )}
    </div>
  );
}
