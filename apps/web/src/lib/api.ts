import axios, { type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { getApiBaseUrl } from './api-base';

const API_BASE_URL = getApiBaseUrl();

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
});

// ── Caché Stale-While-Revalidate (SWR) en RAM + deduplicación de GET en vuelo ──
// Al cambiar entre módulos o volver a uno ya visitado, entrega datos en 0 ms
// sin spinners bloqueantes y revalida silenciosamente en segundo plano.
interface CacheEntry {
  response: AxiosResponse;
  freshUntil: number;
  staleUntil: number;
}

const GET_CACHE_FRESH_MS = 30_000;       // 30 s fresco sin revalidar
const GET_CACHE_STALE_MS = 5 * 60_000;   // hasta 5 min devuelve caché al instante y revalida en background
const MAX_CACHE_ENTRIES = 160;
const getCache = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<AxiosResponse>>();

function setCacheEntry(key: string, response: AxiosResponse): void {
  const now = Date.now();
  if (getCache.size >= MAX_CACHE_ENTRIES) {
    for (const [k, entry] of getCache.entries()) {
      if (entry.staleUntil <= now) getCache.delete(k);
    }
  }
  while (getCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = getCache.keys().next().value;
    if (!oldestKey) break;
    getCache.delete(oldestKey);
  }
  getCache.delete(key);
  getCache.set(key, {
    response,
    freshUntil: now + GET_CACHE_FRESH_MS,
    staleUntil: now + GET_CACHE_STALE_MS,
  });
}

function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('auth_token') || sessionStorage.getItem('auth_token');
}

function buildCacheKey(config: InternalAxiosRequestConfig): string {
  const token = getAuthToken() ?? '';
  const tokenKey = token.slice(-16);
  const url = config.url ?? '';
  let paramsStr = '';
  if (config.params) {
    try {
      paramsStr = typeof config.params === 'string'
        ? config.params
        : JSON.stringify(config.params);
    } catch {
      paramsStr = String(config.params);
    }
  }
  return `${tokenKey}|${url}|${paramsStr}`;
}

function isCacheableGet(config: InternalAxiosRequestConfig): boolean {
  if (typeof window === 'undefined') return false;
  if ((config.method ?? 'get').toLowerCase() !== 'get') return false;
  if (config.responseType && config.responseType !== 'json' && config.responseType !== 'text') return false;
  const headers = config.headers as Record<string, unknown> | undefined;
  if (headers?.['x-no-cache']) return false;
  const url = config.url ?? '';
  if (url.startsWith('/auth/') || url.startsWith('/realtime/')) return false;
  return true;
}

/** Limpia la caché GET en memoria (completa o por prefijo de ruta) */
export function invalidateApiCache(urlPrefix?: string): void {
  if (!urlPrefix) {
    getCache.clear();
    return;
  }
  for (const key of getCache.keys()) {
    const [, url] = key.split('|');
    if (url && url.startsWith(urlPrefix)) {
      getCache.delete(key);
    }
  }
}

/** Invalida selectivamente solo los prefijos afectados por una mutación (evita borrar toda la caché) */
function invalidateApiCacheForMutation(url?: string): void {
  if (!url) { invalidateApiCache(); return; }
  const clean = url.split('?')[0];
  if (clean.startsWith('/sales') || clean.startsWith('/returns') || clean.startsWith('/sync')) {
    ['/sales', '/products', '/caja', '/stats', '/financial', '/billing', '/menu', '/clients', '/returns', '/loyalty'].forEach(invalidateApiCache);
    return;
  }
  if (clean.startsWith('/caja')) {
    ['/caja', '/stats', '/financial'].forEach(invalidateApiCache);
    return;
  }
  if (clean.startsWith('/products') || clean.startsWith('/categories')) {
    ['/products', '/categories', '/menu', '/stats', '/financial'].forEach(invalidateApiCache);
    return;
  }
  if (clean.startsWith('/clients') || clean.startsWith('/credit-accounts') || clean.startsWith('/loyalty')) {
    ['/clients', '/credit-accounts', '/loyalty', '/menu'].forEach(invalidateApiCache);
    return;
  }
  if (clean.startsWith('/billing') || clean.startsWith('/afip')) {
    ['/billing', '/sales', '/afip'].forEach(invalidateApiCache);
    return;
  }
  if (clean.startsWith('/menu') || clean.startsWith('/tables')) {
    ['/menu', '/tables', '/products', '/sales', '/caja'].forEach(invalidateApiCache);
    return;
  }
  if (clean.startsWith('/franchise')) {
    ['/franchise', '/products', '/categories', '/menu', '/sales', '/stats'].forEach(invalidateApiCache);
    return;
  }
  // Fallback seguro para otras mutaciones
  const rootPrefix = '/' + (clean.split('/').filter(Boolean)[0] ?? '');
  if (rootPrefix.length > 1) invalidateApiCache(rootPrefix);
  else invalidateApiCache();
}

const defaultAdapter = axios.getAdapter(api.defaults.adapter);

api.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
  const method = (config.method ?? 'get').toLowerCase();

  // Invalida selectivamente los prefijos afectados por la escritura
  if (method !== 'get' && method !== 'head' && method !== 'options') {
    invalidateApiCacheForMutation(config.url);
    return defaultAdapter(config);
  }

  if (!isCacheableGet(config)) {
    return defaultAdapter(config);
  }

  const key = buildCacheKey(config);
  const now = Date.now();
  const cached = getCache.get(key);

  if (cached && cached.freshUntil > now) {
    getCache.delete(key);
    getCache.set(key, cached);
    return cached.response;
  }

  // Stale-While-Revalidate: devolver caché inmediatamente y refrescar en segundo plano
  if (cached && cached.staleUntil > now) {
    getCache.delete(key);
    getCache.set(key, cached);
    if (!inFlightGets.has(key)) {
      const bgPromise = defaultAdapter(config)
        .then((res) => {
          if (res.status >= 200 && res.status < 300) setCacheEntry(key, res);
          return res;
        })
        .catch(() => cached.response)
        .finally(() => {
          inFlightGets.delete(key);
        });
      inFlightGets.set(key, bgPromise);
    }
    return cached.response;
  }

  if (cached) {
    getCache.delete(key);
  }

  const pending = inFlightGets.get(key);
  if (pending) {
    return pending;
  }

  const reqPromise = defaultAdapter(config)
    .then((res) => {
      if (res.status >= 200 && res.status < 300) {
        setCacheEntry(key, res);
      }
      return res;
    })
    .finally(() => {
      inFlightGets.delete(key);
    });

  inFlightGets.set(key, reqPromise);
  return reqPromise;
};

// ── Request: inyecta el JWT en cada petición ────────────────────────────────
api.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ── Response: maneja 401 y 402 (ACCOUNT_BLOCKED) globalmente ────────────────
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (typeof window !== 'undefined') {
      if (error.response?.status === 401) {
        const reqUrl = String(error.config?.url ?? '');
        invalidateApiCache();
        localStorage.removeItem('auth_token');
        sessionStorage.removeItem('auth_token');
        sessionStorage.removeItem('sm_session_snapshot_v1');
        localStorage.removeItem('sm_session_snapshot_v1');
        document.cookie = 'sm_logged_in=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/';
        document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/';
        // Dejar que AuthContext maneje el 401 de /auth/me (evita loops en rutas públicas o /login)
        if (!reqUrl.includes('/auth/me') && !window.location.pathname.startsWith('/login')) {
          window.location.replace('/login?logged_out=1');
        }
      } else if (
        error.response?.status === 402 &&
        error.response?.data?.code === 'ACCOUNT_BLOCKED'
      ) {
        window.dispatchEvent(new CustomEvent('account-blocked'));
      }
    }
    return Promise.reject(error);
  },
);

export default api;
