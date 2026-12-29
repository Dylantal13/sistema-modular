/**
 * Motor de conversión y exhibición de precios por peso/fracción.
 * Permite cargar un producto en su unidad base (ej: $28.000 / kg) y mostrarlo
 * en Carta Digital QR / Carta Pública en otra cantidad/unidad compatible (ej: $2.800 / 100g).
 */

export type BaseWeightUnit = 'u' | 'pz' | 'kg' | 'g' | 'lt' | 'ml' | 'm' | 'cm';
export type DisplayWeightUnit = 'u' | 'pz' | 'kg' | 'g' | 'lt' | 'ml' | 'm' | 'cm';

export const PRODUCT_UNIT_OPTIONS: Array<{ value: BaseWeightUnit; label: string; shortLabel: string }> = [
  { value: 'u',  label: 'Unidad (u)',     shortLabel: 'u' },
  { value: 'pz', label: 'Pieza (precio por pieza)', shortLabel: 'pz' },
  { value: 'kg', label: 'Kilogramo (kg)', shortLabel: 'kg' },
  { value: 'g',  label: 'Gramo (g)',      shortLabel: 'g' },
  { value: 'lt', label: 'Litro (lt)',     shortLabel: 'lt' },
  { value: 'ml', label: 'Mililitro (ml)', shortLabel: 'ml' },
  { value: 'm',  label: 'Metro (m)',      shortLabel: 'm' },
  { value: 'cm', label: 'Centímetro (cm)', shortLabel: 'cm' },
];

/** Formatea una cantidad de stock con su unidad sin decimales innecesarios */
export function formatStockWithUnit(stock: number | string | null | undefined, unit?: string | null): string {
  const n = Number(stock ?? 0);
  const u = (unit || 'u').toLowerCase();
  const safe = Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;
  const isDiscrete = u === 'u' || u === 'pz';
  const formatted = isDiscrete || Number.isInteger(safe)
    ? safe.toLocaleString('es-AR', { maximumFractionDigits: 0 })
    : safe.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
  return `${formatted} ${u === 'u' ? 'u.' : u}`;
}

export interface DisplayPriceResult {
  /** Precio calculado para la unidad de exhibición (o precio base si no hay custom) */
  displayPrice: number;
  /** Etiqueta lista para mostrar después del precio, ej: "100g", "250ml", "kg" */
  unitLabel: string;
  /** True cuando el producto tiene configurada una exhibición distinta a 1×unidad base */
  isCustomDisplay: boolean;
  /** Cuántas unidades base equivalen a 1 unidad de exhibición (ej: 100g sobre kg => 0.1) */
  factorToBase: number;
  /** Etiqueta de referencia de la unidad base, ej: "kg" */
  baseUnitLabel: string;
}

const DISPLAY_UNITS_BY_BASE: Record<string, Array<{ value: DisplayWeightUnit; label: string }>> = {
  kg: [
    { value: 'g', label: 'Gramos (g)' },
    { value: 'kg', label: 'Kilogramos (kg)' },
  ],
  g: [
    { value: 'g', label: 'Gramos (g)' },
    { value: 'kg', label: 'Kilogramos (kg)' },
  ],
  lt: [
    { value: 'ml', label: 'Mililitros (ml)' },
    { value: 'lt', label: 'Litros (lt)' },
  ],
  ml: [
    { value: 'ml', label: 'Mililitros (ml)' },
    { value: 'lt', label: 'Litros (lt)' },
  ],
  m: [
    { value: 'cm', label: 'Centímetros (cm)' },
    { value: 'm', label: 'Metros (m)' },
  ],
  cm: [
    { value: 'cm', label: 'Centímetros (cm)' },
    { value: 'm', label: 'Metros (m)' },
  ],
  u: [{ value: 'u', label: 'Unidades (u)' }],
  pz: [{ value: 'pz', label: 'Piezas (pz)' }],
};

/** Devuelve las unidades de exhibición compatibles con la unidad base elegida */
export function getCompatibleDisplayUnits(baseUnit?: string | null): Array<{ value: DisplayWeightUnit; label: string }> {
  const key = (baseUnit || 'kg').toLowerCase();
  return DISPLAY_UNITS_BY_BASE[key] ?? DISPLAY_UNITS_BY_BASE.kg;
}

/** Unidad de exhibición sugerida por defecto al cambiar la unidad base */
export function getDefaultDisplayUnitForBase(baseUnit?: string | null): DisplayWeightUnit {
  const key = (baseUnit || 'kg').toLowerCase();
  if (key === 'kg' || key === 'g') return 'g';
  if (key === 'lt' || key === 'ml') return 'ml';
  if (key === 'm' || key === 'cm') return 'cm';
  return 'u';
}

/** Convierte una cantidad expresada en `fromUnit` a `toUnit` dentro de la misma familia */
export function convertWeightQuantity(qty: number, fromUnit: string, toUnit: string): number | null {
  const f = fromUnit.toLowerCase();
  const t = toUnit.toLowerCase();
  if (f === t) return qty;
  // Masa
  if (f === 'g' && t === 'kg') return qty / 1000;
  if (f === 'kg' && t === 'g') return qty * 1000;
  // Volumen
  if (f === 'ml' && t === 'lt') return qty / 1000;
  if (f === 'lt' && t === 'ml') return qty * 1000;
  // Longitud
  if (f === 'cm' && t === 'm') return qty / 100;
  if (f === 'm' && t === 'cm') return qty * 100;
  return null;
}

function formatQtyNumber(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(3)));
}

/**
 * Calcula el precio de exhibición en Carta Pública / Admin a partir del precio base.
 */
export function computeDisplayPrice(
  basePriceInput: number | string,
  baseUnitInput?: string | null,
  displayQtyInput?: number | string | null,
  displayUnitInput?: string | null,
): DisplayPriceResult {
  const basePrice = typeof basePriceInput === 'string' ? parseFloat(basePriceInput) || 0 : Number(basePriceInput) || 0;
  const baseUnit = (baseUnitInput || 'kg').toLowerCase();
  const rawQty =
    displayQtyInput === null || displayQtyInput === undefined || displayQtyInput === ''
      ? NaN
      : Number(displayQtyInput);

  if (!Number.isFinite(rawQty) || rawQty <= 0) {
    return {
      displayPrice: basePrice,
      unitLabel: baseUnit,
      isCustomDisplay: false,
      factorToBase: 1,
      baseUnitLabel: baseUnit,
    };
  }

  const displayUnit = (displayUnitInput || getDefaultDisplayUnitForBase(baseUnit)).toLowerCase();
  const factorToBase = convertWeightQuantity(rawQty, displayUnit, baseUnit);

  if (factorToBase === null || factorToBase <= 0) {
    return {
      displayPrice: basePrice,
      unitLabel: baseUnit,
      isCustomDisplay: false,
      factorToBase: 1,
      baseUnitLabel: baseUnit,
    };
  }

  const isSameAsBase = Math.abs(factorToBase - 1) < 1e-6 && displayUnit === baseUnit;
  const displayPrice = Math.round(basePrice * factorToBase * 100) / 100;
  const unitLabel = isSameAsBase ? baseUnit : `${formatQtyNumber(rawQty)}${displayUnit}`;

  return {
    displayPrice,
    unitLabel,
    isCustomDisplay: !isSameAsBase,
    factorToBase,
    baseUnitLabel: baseUnit,
  };
}

/**
 * Presets rápidos de peso para el modal de Carta Pública.
 * Devuelve siempre `baseQty` (en unidad base del producto para enviar al backend) y `label` legible.
 */
export function getPublicWeightPresets(
  baseUnitInput?: string | null,
  displayQtyInput?: number | string | null,
  displayUnitInput?: string | null,
): Array<{ baseQty: number; label: string }> {
  const baseUnit = (baseUnitInput || 'kg').toLowerCase();
  const rawQty = Number(displayQtyInput);
  const displayUnit = (displayUnitInput || '').toLowerCase();

  // Si configuró una exhibición custom en gramos sobre kg (ej: 100g, 250g, 50g), armar múltiplos prácticos
  if (Number.isFinite(rawQty) && rawQty > 0 && displayUnit) {
    const factor = convertWeightQuantity(rawQty, displayUnit, baseUnit);
    if (factor && factor > 0 && displayUnit !== baseUnit) {
      const multipliers = [1, 2, 3, 5];
      const list: Array<{ baseQty: number; label: string }> = multipliers.map((m) => {
        const q = Number((rawQty * m).toFixed(3));
        const bq = Number((factor * m).toFixed(4));
        const label =
          displayUnit === 'g' && q >= 1000 && q % 1000 === 0
            ? `${q / 1000} kg`
            : displayUnit === 'ml' && q >= 1000 && q % 1000 === 0
              ? `${q / 1000} lt`
              : `${formatQtyNumber(q)}${displayUnit}`;
        return { baseQty: bq, label };
      });
      // Agregar 1 unidad base al final si no está ya
      if (!list.some((x) => Math.abs(x.baseQty - 1) < 1e-4) && (baseUnit === 'kg' || baseUnit === 'lt' || baseUnit === 'm')) {
        list.push({ baseQty: 1, label: `1 ${baseUnit}` });
      }
      return list;
    }
  }

  if (baseUnit === 'kg') {
    return [
      { baseQty: 0.25, label: '250g' },
      { baseQty: 0.5, label: '500g' },
      { baseQty: 1, label: '1 kg' },
      { baseQty: 1.5, label: '1.5 kg' },
      { baseQty: 2, label: '2 kg' },
    ];
  }
  if (baseUnit === 'lt') {
    return [
      { baseQty: 0.25, label: '250ml' },
      { baseQty: 0.5, label: '500ml' },
      { baseQty: 1, label: '1 lt' },
      { baseQty: 1.5, label: '1.5 lt' },
      { baseQty: 2, label: '2 lt' },
    ];
  }
  if (baseUnit === 'g') {
    return [
      { baseQty: 100, label: '100g' },
      { baseQty: 250, label: '250g' },
      { baseQty: 500, label: '500g' },
      { baseQty: 1000, label: '1 kg' },
    ];
  }
  return [
    { baseQty: 0.5, label: `0.5 ${baseUnit}` },
    { baseQty: 1, label: `1 ${baseUnit}` },
    { baseQty: 2, label: `2 ${baseUnit}` },
    { baseQty: 5, label: `5 ${baseUnit}` },
  ];
}
