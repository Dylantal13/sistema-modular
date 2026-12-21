export interface SpecialDateHourEntry {
  date: string;
  label?: string;
  closed: boolean;
  shifts: Array<{ open: string; close: string }>;
}

const FIXED_AR_HOLIDAYS: Array<{ mmdd: string; label: string }> = [
  { mmdd: '01-01', label: 'Año Nuevo' },
  { mmdd: '03-24', label: 'Día de la Memoria' },
  { mmdd: '04-02', label: 'Día de Malvinas' },
  { mmdd: '05-01', label: 'Día del Trabajador' },
  { mmdd: '05-25', label: 'Revolución de Mayo' },
  { mmdd: '06-20', label: 'Día de la Bandera' },
  { mmdd: '07-09', label: 'Día de la Independencia' },
  { mmdd: '12-08', label: 'Inmaculada Concepción' },
  { mmdd: '12-25', label: 'Navidad' },
];

/**
 * Devuelve los feriados nacionales fijos de Argentina (cerrados por defecto)
 * para el año indicado y el siguiente.
 */
export function getDefaultArgentineHolidays(baseYear = new Date().getFullYear()): SpecialDateHourEntry[] {
  const out: SpecialDateHourEntry[] = [];
  for (const year of [baseYear, baseYear + 1]) {
    for (const h of FIXED_AR_HOLIDAYS) {
      out.push({
        date: `${year}-${h.mmdd}`,
        label: h.label,
        closed: true,
        shifts: [],
      });
    }
  }
  return out;
}

/**
 * Resuelve la lista efectiva de fechas especiales:
 * - Si el comercio ya guardó su propia lista (Array, incluso vacío), respeta esa configuración.
 * - Si aún es null/undefined, preconfigura automáticamente los feriados argentinos cerrados por defecto.
 */
export function resolveEffectiveSpecialHours(raw: unknown, baseYear = new Date().getFullYear()): SpecialDateHourEntry[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((item: any) => item && typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date))
      .map((item: any) => ({
        date: String(item.date),
        label: typeof item.label === 'string' ? item.label.trim() : undefined,
        closed: Boolean(item.closed),
        shifts: Array.isArray(item.shifts)
          ? item.shifts
              .filter((s: any) => s?.open && s?.close)
              .map((s: any) => ({ open: String(s.open), close: String(s.close) }))
          : [],
      }));
  }
  return getDefaultArgentineHolidays(baseYear);
}
