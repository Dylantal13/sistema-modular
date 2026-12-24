'use client';

import React, { ComponentType } from 'react';
import dynamic from 'next/dynamic';
import api from '@/lib/api';

type ModuleLoader = () => Promise<{ default: ComponentType }>;

const MODULE_LOADERS: Record<string, ModuleLoader> = {
  '/pos':          () => import('@/app/(dashboard)/pos/page'),
  '/pedidos':      () => import('@/app/(dashboard)/pedidos/page'),
  '/mesas':        () => import('@/app/(dashboard)/mesas/page'),
  '/carta':        () => import('@/app/(dashboard)/carta/page'),
  '/caja':         () => import('@/app/(dashboard)/caja/page'),
  '/ventas':       () => import('@/app/(dashboard)/ventas/page'),
  '/inventory':    () => import('@/app/(dashboard)/inventory/page'),
  '/clientes':     () => import('@/app/(dashboard)/clientes/page'),
  '/promociones':  () => import('@/app/(dashboard)/promociones/page'),
  '/categories':   () => import('@/app/(dashboard)/categories/page'),
  '/billing':      () => import('@/app/(dashboard)/billing/page'),
  '/stats':        () => import('@/app/(dashboard)/stats/page'),
  '/reportes':     () => import('@/app/(dashboard)/reportes/page'),
  '/financiero':   () => import('@/app/(dashboard)/financiero/page'),
  '/devoluciones': () => import('@/app/(dashboard)/devoluciones/page'),
  '/employees':    () => import('@/app/(dashboard)/employees/page'),
  '/live':         () => import('@/app/(dashboard)/live/page'),
  '/settings':     () => import('@/app/(dashboard)/settings/page'),
};

const ROUTE_WARMUP_ENDPOINTS: Record<string, string[]> = {
  '/pos':          ['/products?forSale=true', '/categories', '/promotions/active', '/caja/current'],
  '/caja':         ['/caja/open-list', '/caja/terminals', '/caja/history'],
  '/ventas':       ['/sales?page=1&limit=20'],
  '/inventory':    ['/products?scope=INVENTORY&page=1&limit=25', '/categories'],
  '/clientes':     ['/clients?page=1&limit=20'],
  '/billing':      ['/billing/sales?page=1&limit=20'],
  '/stats':        ['/stats/overview'],
  '/reportes':     ['/stats/employee-ranking', '/stats/low-stock'],
  '/financiero':   ['/financial/pnl?months=6'],
  '/carta':        ['/menu/items'],
  '/pedidos':      ['/menu/orders'],
  '/mesas':        ['/tables/board'],
  '/devoluciones': ['/returns'],
};

function ModuleLoadingFallback() {
  return React.createElement(
    'div',
    { className: 'flex items-center justify-center py-20' },
    React.createElement('div', {
      className: 'w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin',
    }),
  );
}

// Registro Keep-Alive de módulos operativos
export const KEEP_ALIVE_MODULES: Record<string, ComponentType> = Object.fromEntries(
  Object.entries(MODULE_LOADERS).map(([route, loader]) => [
    route,
    dynamic(loader, { ssr: false, loading: ModuleLoadingFallback }),
  ]),
);

const preloadedChunks = new Set<string>();
const warmedRoutes = new Map<string, number>();

/** Pre-descarga el chunk JS de un módulo una sola vez (ideal para hover/idle). */
export function preloadModuleChunk(route: string): void {
  const loader = MODULE_LOADERS[route];
  if (!loader || preloadedChunks.has(route)) return;
  preloadedChunks.add(route);
  loader().catch(() => {
    preloadedChunks.delete(route);
  });
}

/** Pre-descarga chunk JS + pre-calienta los GET principales al pasar el mouse por el menú */
export function preloadModuleRoute(route: string): void {
  preloadModuleChunk(route);
  const endpoints = ROUTE_WARMUP_ENDPOINTS[route];
  if (!endpoints || endpoints.length === 0) return;
  const lastWarmed = warmedRoutes.get(route) ?? 0;
  if (Date.now() - lastWarmed < 20_000) return;
  warmedRoutes.set(route, Date.now());
  for (const url of endpoints) {
    api.get(url).catch(() => {});
  }
}

/** Programa la pre-descarga escalonada de chunks JS cuando el navegador está libre. */
export function preloadModulesIdle(routes: string[]): () => void {
  let cancelled = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const idleIds: number[] = [];
  const win = typeof window !== 'undefined'
    ? (window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      })
    : null;

  routes.forEach((route, idx) => {
    if (!MODULE_LOADERS[route] || preloadedChunks.has(route)) return;
    const t = setTimeout(() => {
      if (cancelled) return;
      if (win?.requestIdleCallback) {
        const id = win.requestIdleCallback(() => {
          if (!cancelled) preloadModuleChunk(route);
        }, { timeout: 2000 });
        idleIds.push(id);
      } else {
        preloadModuleChunk(route);
      }
    }, 250 + idx * 180);
    timers.push(t);
  });

  return () => {
    cancelled = true;
    timers.forEach((t) => clearTimeout(t));
    if (win?.cancelIdleCallback) {
      idleIds.forEach((id) => win.cancelIdleCallback!(id));
    }
  };
}

/**
 * Pre-calienta los GET más pesados de los módulos activos en la caché RAM de `api.ts`
 * para que la primera entrada resuelva con datos listos en memoria.
 */
export function warmupActiveModuleData(activeRoutes: string[]): () => void {
  let cancelled = false;
  const routeSet = new Set(activeRoutes);
  const endpoints: string[] = [];

  if (routeSet.has('/pos')) {
    endpoints.push('/products?forSale=true', '/categories', '/promotions/active', '/caja/current');
  }
  if (routeSet.has('/carta') || routeSet.has('/pedidos')) {
    endpoints.push('/menu/items', '/menu/orders');
  }
  if (routeSet.has('/mesas')) {
    endpoints.push('/tables/board');
  }
  if (routeSet.has('/inventory') && !routeSet.has('/pos')) {
    endpoints.push('/categories');
  }

  const uniqueEndpoints = Array.from(new Set(endpoints));
  const timer = setTimeout(() => {
    if (cancelled) return;
    uniqueEndpoints.forEach((url, idx) => {
      setTimeout(() => {
        if (cancelled) return;
        api.get(url).catch(() => {});
      }, idx * 120);
    });
  }, 450);

  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}
