import Link from 'next/link';
import { Store, MessageCircle, Phone, Mail, MapPin, ArrowRight } from 'lucide-react';
import BrandLogo from '@/components/ui/BrandLogo';

const SALES_CTA = 'https://wa.me/5491178149813?text=Hola%2C%20quiero%20contratar%20un%20plan%20de%20Sistema%20Modular';

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-navy text-ivory">
      {/* Navbar */}
      <nav className="sticky top-0 z-50 bg-navy/95 backdrop-blur-sm border-b border-gold/10">
        <div className="flex items-center justify-between px-6 py-3 max-w-6xl mx-auto">
          <Link href="/" className="hover:opacity-95 transition-opacity">
            <BrandLogo size="sm" showText />
          </Link>
          <div className="flex items-center gap-2 sm:gap-4">
            <Link href="/#planes" className="text-xs text-ivory/50 hover:text-ivory transition-colors hidden sm:inline">Planes</Link>
            <Link href="/pos-por-rubro" className="text-xs text-ivory/50 hover:text-ivory transition-colors hidden sm:inline">Rubros</Link>
            <Link href="/#faq" className="text-xs text-ivory/50 hover:text-ivory transition-colors hidden sm:inline">FAQ</Link>
            <Link href="/login" className="text-xs text-ivory/50 hover:text-ivory transition-colors">Ingresar</Link>
            <Link href="/signup" className="text-xs font-semibold bg-gold hover:bg-gold-light text-navy px-3.5 py-1.5 rounded-lg transition-colors">
              Registrarse
            </Link>
          </div>
        </div>
      </nav>

      {/* Content */}
      <main>{children}</main>

      {/* Footer */}
      <footer className="border-t border-ivory/10 bg-navy">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <Link href="/" className="text-lg font-extrabold tracking-tight text-ivory hover:opacity-90 transition-opacity">
              Sistema Modular
            </Link>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ivory/55">
              <Link href="/#modulos" className="hover:text-ivory transition-colors">Módulos</Link>
              <Link href="/#planes" className="hover:text-ivory transition-colors">Planes</Link>
              <Link href="/#faq" className="hover:text-ivory transition-colors">FAQ</Link>
              <a href={SALES_CTA} target="_blank" rel="noopener noreferrer" className="hover:text-ivory transition-colors">
                WhatsApp
              </a>
              <a href="mailto:consultas@helmdevs.com.ar" className="hover:text-ivory transition-colors">
                consultas@helmdevs.com.ar
              </a>
              <a
                href="https://helmdevs.com.ar"
                target="_blank"
                rel="noopener noreferrer"
                className="text-ivory font-semibold hover:text-gold transition-colors"
              >
                helmdevs.com.ar
              </a>
            </div>
          </div>

          <div className="border-t border-ivory/10 my-7" />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-mono text-[11px] text-ivory/40">
            <span>© Helm Devs {new Date().getFullYear()}. Todos los derechos reservados.</span>
            <a
              href="https://helmdevs.com.ar"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-ivory/75 transition-colors"
            >
              https://helmdevs.com.ar
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
