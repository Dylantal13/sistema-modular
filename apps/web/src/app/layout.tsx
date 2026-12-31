import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import Providers from '@/components/providers';
import ErrorBoundary from '@/components/ErrorBoundary';
import { Toaster } from 'sonner';

const inter = Inter({ subsets: ['latin'] });

const SITE_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'https://pos.crmprisma.com.ar').replace(/\/$/, '');

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: 'Prisma POS',
  title: {
    default: 'Prisma POS — Sistema de Punto de Venta y Facturación ARCA para Comercios',
    template: '%s | Prisma POS',
  },
  description: 'Plataforma SaaS multitenant de gestión, punto de venta, control de caja, stock y facturación electrónica ARCA/AFIP para comercios argentinos.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    url: SITE_URL,
    siteName: 'Prisma POS',
    title: 'Prisma POS — Punto de Venta y Facturación Electrónica ARCA',
    description: 'Vendé más rápido con control de caja, stock, carta QR y facturación electrónica ARCA/AFIP sin comisiones por venta.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Prisma POS — Punto de Venta y Facturación Electrónica ARCA',
    description: 'Sistema de gestión y POS modular para comercios argentinos.',
  },
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Prisma POS',
  },
  formatDetection: {
    telephone: false,
  },
  other: {
    'mobile-web-app-capable': 'yes',
    'msapplication-TileColor': '#090d16',
    'msapplication-TileImage': '/icons/icon-144.png',
  },
  icons: {
    icon: [
      { url: '/icons/favicon-16.png', sizes: '16x16', type: 'image/png' },
      { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-clean.png', sizes: '64x64', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    shortcut: ['/icons/favicon-32.png'],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      { url: '/icons/icon-152.png', sizes: '152x152', type: 'image/png' },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#090d16' },
    { media: '(prefers-color-scheme: light)', color: '#090d16' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Sync theme init — runs before first paint to avoid flash (solo en rutas del panel del comercio) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var p=location.pathname||'/';var darkOnly=['/','/login','/signup','/forgot-password','/reset-password','/pricing','/pos-por-rubro','/contacto','/sobre-nosotros','/terminos','/privacidad','/offline','/visor-cliente','/401','/403'];var isDark=darkOnly.indexOf(p)!==-1||p.indexOf('/platform')===0||p.indexOf('/carta/')===0||p.indexOf('/tienda/')===0||p.indexOf('/reservas/')===0||p.indexOf('/pos/')===0||p.indexOf('/pedido-rapido/')===0;var t=localStorage.getItem('theme');if(!isDark&&t!=='dark')document.documentElement.classList.add('light');}catch(e){}})();`,
          }}
        />
      </head>
      <body className={`${inter.className} bg-navy text-ivory antialiased`}>
        <Providers>
          <ErrorBoundary>{children}</ErrorBoundary>
        </Providers>
        <Toaster
          position="bottom-right"
          closeButton
          toastOptions={{
            style: {
              background: 'rgb(var(--color-navy-light))',
              border: '1px solid rgb(var(--color-gold) / 0.15)',
              color: 'rgb(var(--color-ivory))',
              fontSize: '13px',
            },
          }}
          gap={8}
        />
      </body>
    </html>
  );
}
