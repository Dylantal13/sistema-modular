'use client';

export const DEFAULT_THEME_ACCENT = '#f5ba46';
const STORAGE_KEY = 'sm_theme_accent_v1';

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Aplica el color de acento elegido a las variables CSS globales del sistema
 * (--color-gold, --color-gold-dark, --color-gold-light) para re-tematizar toda la app.
 */
export function applyThemeAccentColor(hex?: string | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const clean = hex && /^#[0-9a-f]{6}$/i.test(hex.trim()) ? hex.trim() : null;

  if (!clean) {
    root.style.removeProperty('--color-gold');
    root.style.removeProperty('--color-gold-dark');
    root.style.removeProperty('--color-gold-light');
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    return;
  }

  const rgb = hexToRgb(clean);
  if (!rgb) return;
  const [r, g, b] = rgb;
  const dark: [number, number, number] = [clampByte(r * 0.78), clampByte(g * 0.78), clampByte(b * 0.78)];
  const light: [number, number, number] = [
    clampByte(r + (255 - r) * 0.35),
    clampByte(g + (255 - g) * 0.35),
    clampByte(b + (255 - b) * 0.35),
  ];

  root.style.setProperty('--color-gold', `${r} ${g} ${b}`);
  root.style.setProperty('--color-gold-dark', `${dark[0]} ${dark[1]} ${dark[2]}`);
  root.style.setProperty('--color-gold-light', `${light[0]} ${light[1]} ${light[2]}`);

  try { localStorage.setItem(STORAGE_KEY, clean); } catch {}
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
