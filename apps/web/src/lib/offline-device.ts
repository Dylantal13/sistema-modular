import { db } from './offline-db';

const DEVICE_ID_KEY = 'sm_device_id';
const DEVICE_NAME_KEY = 'sm_device_name';
const EMERGENCY_OVERRIDE_KEY = 'sm_offline_emergency_override';

export type OfflinePermissionMode = 'primary' | 'unrestricted' | 'emergency' | 'blocked';

export interface OfflinePermissionState {
  mode: OfflinePermissionMode;
  canSellOffline: boolean;
  thisDeviceId: string;
  primaryDeviceId: string | null;
  primaryDeviceName: string | null;
}

export interface OfflineCatalogStatus {
  productsCount: number;
  categoriesCount: number;
  pendingSalesCount: number;
  lastSyncedAt: number | null;
}

/** Devuelve un nombre legible sugerido para este equipo (ej: "Windows · Chrome", "iPhone · Safari") */
export function detectDefaultDeviceName(): string {
  if (typeof navigator === 'undefined') return 'Equipo de mostrador';
  const ua = navigator.userAgent || '';

  let os = 'PC';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Navegador';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return `${os} · ${browser}`;
}

/** Obtiene o genera un identificador estable único para este equipo/navegador */
export function getLocalDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `dev_${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'dev_ephemeral';
  }
}

export function getLocalDeviceName(): string {
  if (typeof window === 'undefined') return 'Equipo de mostrador';
  try {
    return localStorage.getItem(DEVICE_NAME_KEY) || detectDefaultDeviceName();
  } catch {
    return detectDefaultDeviceName();
  }
}

export function setLocalDeviceName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = name.trim();
    if (clean) localStorage.setItem(DEVICE_NAME_KEY, clean);
  } catch {
    /* ignore */
  }
}

export function isOfflineEmergencyActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(EMERGENCY_OVERRIDE_KEY) === '1';
  } catch {
    return false;
  }
}

export function enableOfflineEmergencyMode(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(EMERGENCY_OVERRIDE_KEY, '1');
    window.dispatchEvent(new CustomEvent('sm:offline-emergency-changed'));
  } catch {
    /* ignore */
  }
}

export function clearOfflineEmergencyMode(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(EMERGENCY_OVERRIDE_KEY);
    window.dispatchEvent(new CustomEvent('sm:offline-emergency-changed'));
  } catch {
    /* ignore */
  }
}

/**
 * Evalúa si este equipo está autorizado a cobrar sin conexión según la política del comercio:
 * - Si no hay Equipo Principal configurado → 'unrestricted' (permitido con recomendación de 1 equipo).
 * - Si este equipo ES el Equipo Principal → 'primary' (permitido).
 * - Si otro equipo es el Principal, pero el usuario confirmó Modo Emergencia → 'emergency' (permitido).
 * - Caso contrario → 'blocked' (se muestra cartel + botón de Modo Emergencia).
 */
export function evaluateOfflinePermission(tenant?: {
  offlinePrimaryDeviceId?: string | null;
  offlinePrimaryDeviceName?: string | null;
  multiOfflineEnabled?: boolean | null;
} | null): OfflinePermissionState {
  const thisDeviceId = getLocalDeviceId();
  const primaryDeviceId = tenant?.offlinePrimaryDeviceId || null;
  const primaryDeviceName = tenant?.offlinePrimaryDeviceName || null;

  if (tenant?.multiOfflineEnabled || !primaryDeviceId) {
    return {
      mode: 'unrestricted',
      canSellOffline: true,
      thisDeviceId,
      primaryDeviceId: null,
      primaryDeviceName: null,
    };
  }

  if (primaryDeviceId === thisDeviceId) {
    return {
      mode: 'primary',
      canSellOffline: true,
      thisDeviceId,
      primaryDeviceId,
      primaryDeviceName,
    };
  }

  if (isOfflineEmergencyActive()) {
    return {
      mode: 'emergency',
      canSellOffline: true,
      thisDeviceId,
      primaryDeviceId,
      primaryDeviceName,
    };
  }

  return {
    mode: 'blocked',
    canSellOffline: false,
    thisDeviceId,
    primaryDeviceId,
    primaryDeviceName,
  };
}

/** Lee de IndexedDB cuántos productos/categorías están listos localmente y ventas pendientes */
export async function getOfflineCatalogStatus(): Promise<OfflineCatalogStatus> {
  try {
    const [productsCount, categoriesCount, pendingSalesCount, sampleProduct] = await Promise.all([
      db.products.count(),
      db.categories.count(),
      db.pendingSales.where('syncStatus').anyOf('pending', 'failed').count(),
      db.products.orderBy('id').first(),
    ]);
    return {
      productsCount,
      categoriesCount,
      pendingSalesCount,
      lastSyncedAt: sampleProduct?.cachedAt ?? null,
    };
  } catch {
    return {
      productsCount: 0,
      categoriesCount: 0,
      pendingSalesCount: 0,
      lastSyncedAt: null,
    };
  }
}
