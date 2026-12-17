import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import Providers from '@/components/providers';
import ErrorBoundary from '@/components/ErrorBoundary';
import { Toaster } from 'sonner';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Sistema Modular',
  description: 'Plataforma SaaS multitenant de gestión y punto de venta para comercios',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Sistema Modular',
  },
  other: {
    'mobile-web-app-capable': 'yes',
  },
  icons: {
    icon: [{ url: '/favicon-clean.png', sizes: '64x64', type: 'image/png' }],
    shortcut: ['/favicon-clean.png'],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#0f172a',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Sync theme init — runs before first paint only inside dashboard routes */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var p=window.location.pathname||'/';var pub=p==='/'||/^\\/(login|signup|forgot-password|reset-password|pricing|contacto|sobre-nosotros|privacidad|terminos|pos-por-rubro|ecommerce|platform|pedido-rapido)(\\/|$)/.test(p)||/^\\/carta\\/.+/.test(p)||/^\\/pos\\/.+/.test(p);if(!pub&&localStorage.getItem('theme')==='light')document.documentElement.classList.add('light');}catch(e){}})();`,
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
