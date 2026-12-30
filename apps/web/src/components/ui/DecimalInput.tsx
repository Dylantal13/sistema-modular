'use client';

import React, { forwardRef, useEffect, useState } from 'react';

/**
 * Parsea un string o número con coma o punto decimal a number JS.
 * Ej: "1,5" -> 1.5, "1.5" -> 1.5, "" -> NaN.
 */
export function parseDecimal(value: string | number | null | undefined): number {
  if (typeof value === 'number') return value;
  if (value === null || value === undefined) return NaN;
  const trimmed = String(value).trim();
  if (!trimmed) return NaN;
  return Number(trimmed.replace(',', '.'));
}

/**
 * Sanitiza un texto de entrada numérica permitiendo coma o punto decimal
 * y opcionalmente signo negativo. Devuelve el texto para mostrar y el normalizado con '.'.
 */
function sanitizeDecimalInput(
  raw: string,
  allowNegative: boolean,
  allowDecimals: boolean,
): { display: string; normalized: string } {
  let out = '';
  let hasSep = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (allowNegative && ch === '-' && out.length === 0) {
      out += '-';
    } else if (allowDecimals && (ch === ',' || ch === '.') && !hasSep) {
      hasSep = true;
      out += ch;
    }
  }
  return {
    display: out,
    normalized: out.replace(',', '.'),
  };
}

function normalizeForCompare(val: string | number | readonly string[] | undefined): string {
  if (val === undefined || val === null) return '';
  return String(val).replace(',', '.');
}

export interface DecimalInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  /** Callback estándar compatible con <input> donde e.target.value siempre usa '.' como separador decimal */
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  /** Callback opcional directo con el valor normalizado (con '.') */
  onValueChange?: (normalizedValue: string) => void;
  /** Permitir signo negativo (se activa automáticamente si min < 0) */
  allowNegative?: boolean;
  /** Permitir decimales (default: true). Si false, solo acepta enteros */
  allowDecimals?: boolean;
}

/**
 * Input numérico compatible con iPhone/iOS, Android y PC:
 * - Usa type="text" + inputMode="decimal" para que iOS abra el teclado numérico con coma ','
 *   sin rechazar ni borrar el valor.
 * - Acepta tanto ',' como '.' mientras se escribe y entrega el valor normalizado con '.'
 *   en e.target.value / onValueChange para total compatibilidad con Number(), parseFloat() y la API.
 */
export const DecimalInput = forwardRef<HTMLInputElement, DecimalInputProps>(function DecimalInput(
  {
    value,
    defaultValue,
    onChange,
    onValueChange,
    allowNegative,
    allowDecimals = true,
    min,
    max: _max,
    step: _step,
    inputMode,
    autoComplete = 'off',
    ...rest
  },
  ref,
) {
  const canBeNegative = allowNegative ?? (min !== undefined && Number(min) < 0);
  const isControlled = value !== undefined;

  const [localText, setLocalText] = useState<string>(() =>
    normalizeForCompare(isControlled ? value : defaultValue),
  );

  useEffect(() => {
    if (!isControlled) return;
    const propNorm = normalizeForCompare(value);
    const localNorm = normalizeForCompare(localText);
    if (propNorm !== localNorm) {
      setLocalText(propNorm);
    }
  }, [isControlled, value, localText]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { display, normalized } = sanitizeDecimalInput(
      e.target.value,
      canBeNegative,
      allowDecimals,
    );
    setLocalText(display);
    onValueChange?.(normalized);

    if (onChange) {
      // Proxy sobre el input real para que e.target.value siempre entregue el decimal normalizado con '.'
      const syntheticTarget = new Proxy(e.target, {
        get(target, prop) {
          if (prop === 'value') return normalized;
          const v = Reflect.get(target, prop, target);
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
      const syntheticEvent = {
        ...e,
        target: syntheticTarget,
        currentTarget: syntheticTarget,
      } as React.ChangeEvent<HTMLInputElement>;
      onChange(syntheticEvent);
    }
  };

  return (
    <input
      ref={ref}
      type="text"
      inputMode={inputMode ?? (allowDecimals ? 'decimal' : 'numeric')}
      autoComplete={autoComplete}
      value={localText}
      onChange={handleChange}
      {...rest}
    />
  );
});

export default DecimalInput;
