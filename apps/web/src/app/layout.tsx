import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import Providers from '@/components/providers';
import ErrorBoundary from '@/components/ErrorBoundary';
import { Toaster } from 'sonner';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  applicationName: 'Prisma POS',
  title: {
    default: 'Prisma POS — Sistema Modular',
    template: '%s | Prisma POS',
  },
  description: 'Plataforma SaaS multitenant de gestión y punto de venta para comercios argentinos',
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
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Sync theme init — runs before first paint to avoid flash (solo en rutas del panel del comercio) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var p=location.pathname||'/';var darkOnly=['/','/login','/signup','/forgot-password','/reset-password','/pricing','/pos-por-rubro','/contacto','/sobre-nosotros','/terminos','/privacidad','/offline','/401','/403'];var isDark=darkOnly.indexOf(p)!==-1||p.indexOf('/platform')===0||p.indexOf('/carta/')===0||p.indexOf('/tienda/')===0||p.indexOf('/reservas/')===0||p.indexOf('/pos/')===0||p.indexOf('/pedido-rapido/')===0;var t=localStorage.getItem('theme');if(!isDark&&t==='light')document.documentElement.classList.add('light');}catch(e){}})();`,
          }}
        />
      </head>
      <body className={`${inter.className} bg-navy text-ivory antialiased`}>
        <Providers>
          <ErrorBoundary>{children}</ErrorBoundary>
        </Providers>
        <Toaster
          position="top-right"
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
