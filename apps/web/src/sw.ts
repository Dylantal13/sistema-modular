// @ts-nocheck
import { defaultCache } from '@serwist/next/worker';
import { NetworkOnly, Serwist } from 'serwist';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/**
 * Service Worker de Prisma POS (Serwist).
 *
 * Reglas de seguridad multi-tenant:
 * - Nunca cachea llamadas `/api/` (autenticación, ventas, caja, ARCA ni datos de comercios)
 *   para evitar filtrar datos entre sesiones o comercios distintos.
 * - Precachea el shell estático y la página `/offline`.
 * - Espera confirmación (`SKIP_WAITING`) antes de reemplazar una versión activa para no
 *   interrumpir una venta en curso en el mostrador.
 */
const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // Nunca cachear API ni eventos SSE (multi-tenant seguro)
    {
      matcher: ({ url }) =>
        url.pathname.startsWith('/api/') || url.hostname.startsWith('api-'),
      handler: new NetworkOnly(),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: '/offline',
        matcher({ request }) {
          return request.destination === 'document';
        },
      },
    ],
  },
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

serwist.addEventListeners();
