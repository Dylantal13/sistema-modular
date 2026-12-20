import axios, { type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
});

// ── Caché inteligente en RAM + deduplicación de peticiones GET en vuelo ──────
// Hace que volver a cualquier módulo resuelva en 0 ms sin spinners redundantes,
// invalidándose automáticamente ante cualquier mutación (POST/PUT/PATCH/DELETE),
// evento SSE en tiempo real o cierre de sesión.
interface CacheEntry {
  response: AxiosResponse;
  expiresAt: number;
}

const GET_CACHE_TTL_MS = 15_000;
const MAX_CACHE_ENTRIES = 120;
const getCache = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<AxiosResponse>>();

function setCacheEntry(key: string, response: AxiosResponse): void {
  const now = Date.now();
  // Purgar entradas vencidas si el caché está creciendo
  if (getCache.size >= MAX_CACHE_ENTRIES) {
    for (const [k, entry] of getCache.entries()) {
      if (entry.expiresAt <= now) getCache.delete(k);
    }
  }
  // Evicción LRU: si aún supera el límite, eliminar la entrada más antigua
  while (getCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = getCache.keys().next().value;
    if (!oldestKey) break;
    getCache.delete(oldestKey);
  }
  // Re-insertar al final para mantener orden LRU
  getCache.delete(key);
  getCache.set(key, { response, expiresAt: now + GET_CACHE_TTL_MS });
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

const defaultAdapter = axios.getAdapter(api.defaults.adapter);

api.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
  const method = (config.method ?? 'get').toLowerCase();

  // Cualquier escritura invalida inmediatamente la caché GET para garantizar consistencia 100%
  if (method !== 'get' && method !== 'head' && method !== 'options') {
    invalidateApiCache();
    return defaultAdapter(config);
  }

  if (!isCacheableGet(config)) {
    return defaultAdapter(config);
  }

  const key = buildCacheKey(config);
  const now = Date.now();
  const cached = getCache.get(key);
  if (cached && cached.expiresAt > now) {
    // Promover como usada recientemente (LRU)
    getCache.delete(key);
    getCache.set(key, cached);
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
        invalidateApiCache();
        localStorage.removeItem('auth_token');
        sessionStorage.removeItem('auth_token');
        sessionStorage.removeItem('sm_session_snapshot_v1');
        document.cookie = 'sm_logged_in=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
        document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
        window.location.href = '/login';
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
