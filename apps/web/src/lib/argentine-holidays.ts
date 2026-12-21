export interface SpecialDateHourItem {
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

export function getDefaultArgentineHolidays(baseYear = new Date().getFullYear()): SpecialDateHourItem[] {
  const out: SpecialDateHourItem[] = [];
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

export function resolveClientSpecialHours(
  raw: SpecialDateHourItem[] | null | undefined,
): SpecialDateHourItem[] {
  if (Array.isArray(raw)) return raw;
  return getDefaultArgentineHolidays();
}
