import type { MetadataRoute } from 'next';

const BASE_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'https://pos.crmprisma.com.ar').replace(/\/$/, '');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/pos-por-rubro', '/pos/', '/sobre-nosotros', '/contacto', '/privacidad', '/terminos', '/pricing', '/carta/', '/tienda/', '/reservas/'],
        disallow: [
          '/platform',
          '/dashboard',
          '/pos',
          '/caja',
          '/ventas',
          '/billing',
          '/inventory',
          '/settings',
          '/employees',
          '/clients',
          '/clientes',
          '/audit',
          '/financiero',
          '/reportes',
          '/stats',
          '/login',
          '/signup',
          '/forgot-password',
          '/reset-password',
          '/visor-cliente',
          '/pedido-rapido',
          '/api/',
        ],
      },
    ],
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
