// @ts-nocheck
import { defaultCache } from '@serwist/next/worker';
import { Serwist } from 'serwist';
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
// Envolver defaultCache para que el Service Worker NUNCA intercepte llamadas a APIs
// ni orígenes externos (evita cachear datos multi-tenant y elimina errores "no-response" de FetchEvent).
const safeDefaultCache = defaultCache.map((entry) => ({
  ...entry,
  matcher: (options) => {
    const { url } = options;
    if (
      url.origin !== self.location.origin ||
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/backend-api/')
    ) {
      return false;
    }
    return typeof entry.matcher === 'function'
      ? entry.matcher(options)
      : entry.matcher.test(url.href);
  },
}));

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: safeDefaultCache,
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

// Acciones de notificaciones de Ruta en curso (Android con botones + iOS PWA instalada)
self.addEventListener('notificationclick', (event) => {
  const data = event.notification?.data || {};
  const action = event.action;
  event.notification?.close();

  if (data.kind !== 'route-stop') return;

  const routeId = data.routeId || '';
  const stopId = data.stopId || '';

  event.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

    if (action === 'complete-stop' && routeId && stopId) {
      if (allClients.length > 0) {
        allClients.forEach((client) => {
          client.postMessage({ type: 'ROUTE_COMPLETE_STOP', routeId, stopId });
        });
        return;
      }
      await self.clients.openWindow(`/rutas?routeId=${encodeURIComponent(routeId)}&completeStop=${encodeURIComponent(stopId)}`);
      return;
    }

    // Tap principal (iOS y Android): enfocar la WebApp en la parada actual
    const targetUrl = `/rutas?routeId=${encodeURIComponent(routeId)}&stopId=${encodeURIComponent(stopId)}`;
    for (const client of allClients) {
      if ('focus' in client) {
        await client.focus();
        client.postMessage({ type: 'ROUTE_FOCUS_STOP', routeId, stopId });
        return;
      }
    }
    await self.clients.openWindow(targetUrl);
  })());
});

serwist.addEventListeners();
