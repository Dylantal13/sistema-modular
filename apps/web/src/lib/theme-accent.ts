'use client';

export const DEFAULT_THEME_ACCENT = '#f5ba46';
export const TENANT_THEME_ROOT_ID = 'tenant-dashboard-root';
const STORAGE_KEY = 'sm_theme_accent_v1';

function getTenantThemeRoot(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.getElementById(TENANT_THEME_ROOT_ID);
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      default: h = (rn - gn) / d + 4; break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = clampByte(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    clampByte(hue2rgb(p, q, h) * 255),
    clampByte(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

/**
 * Oscurece y satura colores pastel/apagados en Modo Claro para garantizar contraste WCAG AA+ (>= 5.5:1)
 * evitando tonos gris petróleo lavados tanto en texto (`text-gold`) como en botones (`bg-gold`).
 */
function ensureLightModeContrast(rgb: [number, number, number]): [number, number, number] {
  let [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  // Si el color no es gris puro, elevar saturación para evitar aspecto lavado/apagado sin oscurecerlo de más
  if (s > 0.06) {
    s = Math.min(0.84, Math.max(0.64, s + 0.22));
  }
  l = Math.min(l, 0.38);
  let out = hslToRgb(h, s, l);
  // Asegurar luminancia relativa <= 0.155 (>= 5.0:1 contra blanco #ffffff) sin caer en tonos pantanosos muy oscuros
  let guard = 0;
  while (relativeLuminance(out[0], out[1], out[2]) > 0.155 && l > 0.24 && guard < 16) {
    l -= 0.02;
    out = hslToRgb(h, s, l);
    guard++;
  }
  return out;
}

/**
 * Calcula el mapa de variables CSS (`--color-gold`, `--color-gold-dark`, `--color-gold-light`)
 * para aplicar en un contenedor aislado (ej. Carta Pública) sin tocar `:root` ni `localStorage`.
 */
export function computeThemeAccentCssVars(
  hex?: string | null,
  isLight = false,
): Record<string, string> {
  const clean = hex && /^#[0-9a-f]{6}$/i.test(hex.trim()) ? hex.trim() : null;
  if (!clean) return {};
  const rawRgb = hexToRgb(clean);
  if (!rawRgb) return {};

  const [r, g, b] = isLight ? ensureLightModeContrast(rawRgb) : rawRgb;
  const dark: [number, number, number] = [clampByte(r * 0.78), clampByte(g * 0.78), clampByte(b * 0.78)];
  const light: [number, number, number] = isLight
    ? [clampByte(r * 0.88), clampByte(g * 0.88), clampByte(b * 0.88)]
    : [
        clampByte(r + (255 - r) * 0.35),
        clampByte(g + (255 - g) * 0.35),
        clampByte(b + (255 - b) * 0.35),
      ];

  return {
    '--color-gold': `${r} ${g} ${b}`,
    '--color-gold-dark': `${dark[0]} ${dark[1]} ${dark[2]}`,
    '--color-gold-light': `${light[0]} ${light[1]} ${light[2]}`,
  };
}

/**
 * Aplica el color de acento personalizado exclusivamente al contenedor raíz del panel del comercio
 * (`#tenant-dashboard-root`), sin tocar nunca `:root` ni el DOM global (landing, login, registro, carta pública, platform).
 */
export function applyThemeAccentColor(hex?: string | null): void {
  if (typeof document === 'undefined') return;
  const target = getTenantThemeRoot();
  const clean = hex && /^#[0-9a-f]{6}$/i.test(hex.trim()) ? hex.trim() : null;

  if (!clean) {
    if (target) {
      target.style.removeProperty('--color-gold');
      target.style.removeProperty('--color-gold-dark');
      target.style.removeProperty('--color-gold-light');
    }
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    return;
  }

  try { localStorage.setItem(STORAGE_KEY, clean); } catch {}
  if (!target) return;

  const rawRgb = hexToRgb(clean);
  if (!rawRgb) return;

  const isLight = document.documentElement.classList.contains('light');
  const [r, g, b] = isLight ? ensureLightModeContrast(rawRgb) : rawRgb;

  const dark: [number, number, number] = [clampByte(r * 0.78), clampByte(g * 0.78), clampByte(b * 0.78)];
  const light: [number, number, number] = isLight
    ? [clampByte(r * 0.88), clampByte(g * 0.88), clampByte(b * 0.88)]
    : [
        clampByte(r + (255 - r) * 0.35),
        clampByte(g + (255 - g) * 0.35),
        clampByte(b + (255 - b) * 0.35),
      ];

  target.style.setProperty('--color-gold', `${r} ${g} ${b}`);
  target.style.setProperty('--color-gold-dark', `${dark[0]} ${dark[1]} ${dark[2]}`);
  target.style.setProperty('--color-gold-light', `${light[0]} ${light[1]} ${light[2]}`);
}

export function getSavedThemeAccent(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v && /^#[0-9a-f]{6}$/i.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function reapplySavedThemeAccent(): void {
  if (!getTenantThemeRoot()) return;
  const saved = getSavedThemeAccent();
  if (saved) applyThemeAccentColor(saved);
}
