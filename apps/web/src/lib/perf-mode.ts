'use client';

export type PerfModePreference = 'auto' | 'low' | 'normal';

const STORAGE_KEY = 'sm_perf_mode_v1';

/**
 * Detecta equipos antiguos o de recursos limitados (Windows 7/8, Chrome <= 109,
 * Firefox <= 115 ESR, <= 4 GB RAM o <= 2 núcleos de CPU).
 */
export function detectLegacyDevice(): { isLegacy: boolean; reasons: string[] } {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isLegacy: false, reasons: [] };
  }

  const reasons: string[] = [];
  const ua = navigator.userAgent || '';

  if (/Windows NT 6\.[0123]/.test(ua)) {
    reasons.push('Windows 7 / 8');
  }

  const chromeMatch = ua.match(/Chrome\/(\d+)/);
  if (chromeMatch && Number(chromeMatch[1]) <= 109) {
    reasons.push(`Chrome ${chromeMatch[1]}`);
  }

  const ffMatch = ua.match(/Firefox\/(\d+)/);
  if (ffMatch && Number(ffMatch[1]) <= 115) {
    reasons.push(`Firefox ${ffMatch[1]}`);
  }

  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (typeof mem === 'number' && mem <= 4) {
    reasons.push(`${mem} GB RAM`);
  }

  const cores = navigator.hardwareConcurrency;
  if (typeof cores === 'number' && cores > 0 && cores <= 2) {
    reasons.push(`${cores} núcleos CPU`);
  }

  return { isLegacy: reasons.length > 0, reasons };
}

export function getPerfModePreference(): PerfModePreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'low' || raw === 'normal' || raw === 'auto') return raw;
  } catch {}
  return 'auto';
}

export function isLowPerfActive(): boolean {
  const pref = getPerfModePreference();
  if (pref === 'low') return true;
  if (pref === 'normal') return false;
  return detectLegacyDevice().isLegacy;
}

export function setPerfModePreference(pref: PerfModePreference): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {}
  applyPerfModeClass();
  window.dispatchEvent(new CustomEvent('sm:perf-mode-changed', { detail: { pref, lowPerf: isLowPerfActive() } }));
}

export function applyPerfModeClass(): boolean {
  if (typeof document === 'undefined') return false;
  const low = isLowPerfActive();
  document.documentElement.classList.toggle('low-perf', low);
  return low;
}
