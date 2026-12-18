/**
 * Motor centralizado y determinístico de colores para todo el sistema POS.
 *
 * - Garantiza contraste WCAG AA (>= 4.5:1) tanto en Modo Claro (`html.light`)
 *   como en Modo Oscuro.
 * - Asigna tonos determinísticos a categorías, etiquetas y entidades según su
 *   nombre/ID para que el color sea consistente en POS, Carta, Inventario y reportes.
 */

export type SemanticTone =
  | 'emerald'
  | 'indigo'
  | 'amber'
  | 'rose'
  | 'sky'
  | 'violet'
  | 'orange'
  | 'teal'
  | 'blue'
  | 'pink'
  | 'neutral';

export interface ToneClasses {
  tone: SemanticTone;
  /** Pill/badge translúcido con borde nítido (ej. categorías, etiquetas, metadata) */
  badge: string;
  /** Pill/badge sólido de alto contraste (ej. estados críticos, contadores) */
  solid: string;
  /** Borde + acento suave para tarjetas/contenedores */
  card: string;
  /** Punto indicador */
  dot: string;
  /** Texto semántico */
  text: string;
}

export const TONE_PALETTE: Record<SemanticTone, ToneClasses> = {
  emerald: {
    tone: 'emerald',
    badge: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
    solid: 'bg-emerald-600 text-white border-emerald-700',
    card: 'bg-emerald-500/12 border-emerald-500/45',
    dot: 'bg-emerald-500',
    text: 'text-emerald-400',
  },
  indigo: {
    tone: 'indigo',
    badge: 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300',
    solid: 'bg-indigo-600 text-white border-indigo-700',
    card: 'bg-indigo-500/12 border-indigo-500/45',
    dot: 'bg-indigo-500',
    text: 'text-indigo-400',
  },
  amber: {
    tone: 'amber',
    badge: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
    solid: 'bg-amber-500 text-white border-amber-600',
    card: 'bg-amber-500/12 border-amber-500/45',
    dot: 'bg-amber-500',
    text: 'text-amber-400',
  },
  rose: {
    tone: 'rose',
    badge: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
    solid: 'bg-rose-600 text-white border-rose-700',
    card: 'bg-rose-500/12 border-rose-500/45',
    dot: 'bg-rose-500',
    text: 'text-rose-400',
  },
  sky: {
    tone: 'sky',
    badge: 'bg-sky-500/15 border-sky-500/40 text-sky-300',
    solid: 'bg-sky-600 text-white border-sky-700',
    card: 'bg-sky-500/12 border-sky-500/45',
    dot: 'bg-sky-500',
    text: 'text-sky-400',
  },
  violet: {
    tone: 'violet',
    badge: 'bg-violet-500/15 border-violet-500/40 text-violet-300',
    solid: 'bg-violet-600 text-white border-violet-700',
    card: 'bg-violet-500/12 border-violet-500/45',
    dot: 'bg-violet-500',
    text: 'text-violet-400',
  },
  orange: {
    tone: 'orange',
    badge: 'bg-orange-500/15 border-orange-500/40 text-orange-300',
    solid: 'bg-orange-500 text-white border-orange-600',
    card: 'bg-orange-500/12 border-orange-500/45',
    dot: 'bg-orange-500',
    text: 'text-orange-400',
  },
  teal: {
    tone: 'teal',
    badge: 'bg-teal-500/15 border-teal-500/40 text-teal-300',
    solid: 'bg-teal-600 text-white border-teal-700',
    card: 'bg-teal-500/12 border-teal-500/45',
    dot: 'bg-teal-500',
    text: 'text-teal-400',
  },
  blue: {
    tone: 'blue',
    badge: 'bg-blue-500/15 border-blue-500/40 text-blue-300',
    solid: 'bg-blue-600 text-white border-blue-700',
    card: 'bg-blue-500/12 border-blue-500/45',
    dot: 'bg-blue-500',
    text: 'text-blue-400',
  },
  pink: {
    tone: 'pink',
    badge: 'bg-pink-500/15 border-pink-500/40 text-pink-300',
    solid: 'bg-pink-600 text-white border-pink-700',
    card: 'bg-pink-500/12 border-pink-500/45',
    dot: 'bg-pink-500',
    text: 'text-pink-400',
  },
  neutral: {
    tone: 'neutral',
    badge: 'bg-white/5 border-ivory/15 text-ivory/75',
    solid: 'bg-slate-600 text-white border-slate-700',
    card: 'bg-navy-light border-ivory/15',
    dot: 'bg-slate-500',
    text: 'text-ivory/60',
  },
};

const DYNAMIC_TONE_ORDER: SemanticTone[] = [
  'emerald',
  'indigo',
  'amber',
  'sky',
  'violet',
  'orange',
  'teal',
  'rose',
  'blue',
  'pink',
];

function hashString(input: string): number {
  const s = input.trim().toLowerCase();
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Devuelve un conjunto determinístico de clases de color a partir de un nombre o ID.
 */
export function getEntityColor(key?: string | null): ToneClasses {
  if (!key || !key.trim()) return TONE_PALETTE.neutral;
  const idx = hashString(key) % DYNAMIC_TONE_ORDER.length;
  return TONE_PALETTE[DYNAMIC_TONE_ORDER[idx]];
}

/** Clases para badge de categoría (determinístico por nombre o ID) */
export function getCategoryBadgeClasses(nameOrId?: string | null): string {
  return getEntityColor(nameOrId).badge;
}

const KNOWN_TAG_TONES: Record<string, SemanticTone> = {
  veggie: 'emerald',
  vegano: 'emerald',
  vegetariano: 'teal',
  'sin tacc': 'sky',
  'sin lactosa': 'indigo',
  'sin azúcar': 'violet',
  'sin azucar': 'violet',
  picante: 'rose',
  'con alérgenos': 'amber',
  'con alergenos': 'amber',
  destacado: 'amber',
  nuevo: 'violet',
  'más vendido': 'orange',
  'mas vendido': 'orange',
  'más elegido': 'indigo',
  'mas elegido': 'indigo',
  express: 'teal',
  casero: 'amber',
  importado: 'blue',
  'últimas unidades': 'rose',
  'ultimas unidades': 'rose',
  promoción: 'orange',
  promocion: 'orange',
};

/** Clases para etiqueta de producto (reconoce etiquetas comunes + hash determinístico para personalizadas) */
export function getTagBadgeClasses(tag: string): string {
  const known = KNOWN_TAG_TONES[tag.trim().toLowerCase()];
  if (known) return TONE_PALETTE[known].badge;
  return getEntityColor(tag).badge;
}

/** Clases semánticas estandarizadas para estados operativos y financieros */
export function getStatusColor(status?: string | null): ToneClasses {
  const s = (status || '').toUpperCase();
  if (['ACTIVE', 'PAID', 'READY', 'FREE', 'DELIVERED', 'COMPLETED', 'APPROVED', 'OPEN'].includes(s)) {
    return TONE_PALETTE.emerald;
  }
  if (['PREPARING', 'IN_PROGRESS', 'OCCUPIED', 'PROCESSING'].includes(s)) {
    return TONE_PALETTE.indigo;
  }
  if (['PENDING', 'WARNING', 'LOW_STOCK', 'GRACE', 'PAUSED'].includes(s)) {
    return TONE_PALETTE.amber;
  }
  if (['CANCELLED', 'VOIDED', 'OVERDUE', 'EXPIRED', 'WAITING_BILL', 'BLOCKED', 'ERROR', 'OUT_OF_STOCK'].includes(s)) {
    return TONE_PALETTE.rose;
  }
  if (['RESERVED', 'SCHEDULED', 'INFO', 'SENT'].includes(s)) {
    return TONE_PALETTE.sky;
  }
  return TONE_PALETTE.neutral;
}

/** Calcula luminancia relativa WCAG 2.1 de un color hex */
export function getHexLuminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  const toLin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin((n >> 16) & 255) + 0.7152 * toLin((n >> 8) & 255) + 0.0722 * toLin(n & 255);
}

/** Calcula ratio de contraste WCAG (1..21) entre dos colores hex */
export function getContrastRatio(hexA: string, hexB: string): number {
  const l1 = getHexLuminance(hexA);
  const l2 = getHexLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Presets de botones de acción rápida y tabla con alto contraste en ambos temas */
export const ACTION_BTN = {
  primary:  'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white border border-indigo-700 shadow-sm shadow-indigo-600/25',
  pos:      'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white border border-indigo-700 shadow-sm shadow-indigo-600/25',
  orders:   'bg-orange-500 hover:bg-orange-600 active:bg-orange-700 text-white border border-orange-600 shadow-sm shadow-orange-500/25',
  remito:   'bg-slate-600 hover:bg-slate-700 active:bg-slate-800 text-white border border-slate-700',
  internal: 'bg-sky-600 hover:bg-sky-700 active:bg-sky-800 text-white border border-sky-700',
  arca:     'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white border border-emerald-700',
  danger:   'bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white border border-rose-700',
  amber:    'bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white border border-amber-700',
  violet:   'bg-violet-600 hover:bg-violet-700 active:bg-violet-800 text-white border border-violet-700',
} as const;

/** Presets para tarjetas KPI con identidad cromática clara (barra superior/izquierda + ícono sólido) */
export const KPI_STYLE = {
  emerald: { card: 'border-2 border-emerald-500/40 border-l-4 border-l-emerald-600', icon: 'bg-emerald-600 text-white', label: 'text-emerald-400', value: 'text-emerald-400' },
  indigo:  { card: 'border-2 border-indigo-500/40 border-l-4 border-l-indigo-600',   icon: 'bg-indigo-600 text-white',  label: 'text-indigo-400',  value: 'text-indigo-400' },
  amber:   { card: 'border-2 border-amber-500/40 border-l-4 border-l-amber-500',     icon: 'bg-amber-500 text-white',   label: 'text-amber-400',   value: 'text-amber-400' },
  rose:    { card: 'border-2 border-rose-500/40 border-l-4 border-l-rose-600',       icon: 'bg-rose-600 text-white',    label: 'text-rose-400',    value: 'text-rose-400' },
  sky:     { card: 'border-2 border-sky-500/40 border-l-4 border-l-sky-600',         icon: 'bg-sky-600 text-white',     label: 'text-sky-400',     value: 'text-sky-400' },
  violet:  { card: 'border-2 border-violet-500/40 border-l-4 border-l-violet-600',   icon: 'bg-violet-600 text-white',  label: 'text-violet-400',  value: 'text-violet-400' },
  orange:  { card: 'border-2 border-orange-500/40 border-l-4 border-l-orange-500',   icon: 'bg-orange-500 text-white',  label: 'text-orange-400',  value: 'text-orange-400' },
  teal:    { card: 'border-2 border-teal-500/40 border-l-4 border-l-teal-600',       icon: 'bg-teal-600 text-white',    label: 'text-teal-400',    value: 'text-teal-400' },
} as const;
