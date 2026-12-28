import path from 'path';
import { fileURLToPath } from 'url';
import withSerwistInit from '@serwist/next';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const withSerwist = withSerwistInit({
  swSrc: 'src/sw.ts',
  swDest: 'public/sw.js',
  additionalPrecacheEntries: [{ url: '/offline', revision: 'prisma-pos-offline-v1' }],
  disable: process.env.NODE_ENV !== 'production',
});

/** @type {import('next').NextConfig} */
const extraOrigins = (process.env.ALLOWED_ORIGIN ?? '')
  .split(',')
  .map((o) => o.trim().replace(/^https?:\/\//, ''))
  .filter(Boolean);

// Extraer origen de la API externa (ej: https://api-pos.crmprisma.com.ar) para connect-src
let apiOrigin = '';
try {
  if (process.env.NEXT_PUBLIC_API_URL) {
    apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL).origin;
  }
} catch {
  apiOrigin = '';
}

const connectSources = Array.from(
  new Set([
    "'self'",
    'https://api-pos.crmprisma.com.ar',
    apiOrigin,
    'https://api.qrserver.com',
    'https://cloudflareinsights.com',
    'https://static.cloudflareinsights.com',
    ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:4000', 'http://127.0.0.1:4000'] : []),
  ].filter(Boolean)),
).join(' ');

const isProd = process.env.NODE_ENV === 'production';

const cspHeader = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src ${connectSources}`,
  "frame-src 'self' https://maps.google.com https://www.google.com",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  ...(isProd ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), display-capture=(self), geolocation=(self)' },
  { key: 'Content-Security-Policy', value: cspHeader },
];

const internalApiBase = (
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4000/api'
).replace(/\/+$/, '');

const nextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '../../'),
  compress: true,
  poweredByHeader: false,
  allowedDevOrigins: ['127.0.0.1'],
  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 86400,
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'framer-motion', 'recharts', 'sonner', '@tanstack/react-query'],
    serverActions: {
      allowedOrigins: ['localhost:3001', '127.0.0.1', ...extraOrigins],
    },
  },
  async rewrites() {
    return [
      {
        source: '/backend-api/:path*',
        destination: `${internalApiBase}/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600, stale-while-revalidate=86400' },
        ],
      },
      {
        source: '/icons/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' },
        ],
      },
      {
        source: '/screenshots/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=604800, immutable' },
        ],
      },
      {
        source: '/:file(apple-touch-icon\\.png|brand-logo\\.png|favicon-clean\\.png|favicon\\.ico)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' },
        ],
      },
    ];
  },
};

export default withSerwist(nextConfig);
