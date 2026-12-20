import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Prisma POS — Sistema Modular',
    short_name: 'Prisma POS',
    description: 'Sistema de gestión y punto de venta para comercios argentinos',
    start_url: '/dashboard?source=pwa',
    scope: '/',
    display: 'standalone',
    display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
    background_color: '#090d16',
    theme_color: '#090d16',
    orientation: 'any',
    lang: 'es-AR',
    categories: ['business', 'finance', 'productivity'],
    icons: [
      {
        src: '/icons/icon-72.png',
        sizes: '72x72',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-96.png',
        sizes: '96x96',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-128.png',
        sizes: '128x128',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-144.png',
        sizes: '144x144',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-152.png',
        sizes: '152x152',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-384.png',
        sizes: '384x384',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-192-maskable.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icons/icon-512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: 'Punto de Venta',
        short_name: 'POS',
        description: 'Abrir caja rápida y cobrar ventas',
        url: '/pos?source=pwa-shortcut',
        icons: [{ src: '/icons/icon-96.png', sizes: '96x96', type: 'image/png' }],
      },
      {
        name: 'Pedidos',
        short_name: 'Pedidos',
        description: 'Ver pedidos entrantes y cocina',
        url: '/pedidos?source=pwa-shortcut',
        icons: [{ src: '/icons/icon-96.png', sizes: '96x96', type: 'image/png' }],
      },
      {
        name: 'Control de Caja',
        short_name: 'Caja',
        description: 'Movimientos, arqueo y cierre de turno',
        url: '/caja?source=pwa-shortcut',
        icons: [{ src: '/icons/icon-96.png', sizes: '96x96', type: 'image/png' }],
      },
      {
        name: 'Inventario',
        short_name: 'Stock',
        description: 'Gestionar productos y precios',
        url: '/inventory?source=pwa-shortcut',
        icons: [{ src: '/icons/icon-96.png', sizes: '96x96', type: 'image/png' }],
      },
    ],
    screenshots: [
      {
        src: '/screenshots/pos.png',
        sizes: '1440x900',
        type: 'image/png',
        form_factor: 'wide',
        label: 'Punto de Venta ágil con cálculo de vuelto y medios de pago',
      },
      {
        src: '/screenshots/dashboard.png',
        sizes: '1440x900',
        type: 'image/png',
        form_factor: 'wide',
        label: 'Panel general de ventas, caja e inventario en tiempo real',
      },
    ],
  };
}
