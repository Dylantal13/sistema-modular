import Link from 'next/link';
import { Store, MessageCircle, Phone, Mail, MapPin, ArrowRight } from 'lucide-react';

const SALES_CTA = 'https://wa.me/5492215951728?text=Hola%2C%20quiero%20contratar%20un%20plan%20de%20Sistema%20Modular';

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-navy text-ivory">
      {/* Navbar */}
      <nav className="sticky top-0 z-50 bg-navy/95 backdrop-blur-sm border-b border-gold/10">
        <div className="flex items-center justify-between px-6 py-3 max-w-6xl mx-auto">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-7 h-7 bg-gold/15 border border-gold/30 rounded-lg flex items-center justify-center">
              <Store className="w-3.5 h-3.5 text-gold" />
            </div>
            <span className="font-bold text-ivory text-xs">Sistema Modular</span>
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
      <footer className="border-t border-gold/10 bg-navy-light">
        <div className="max-w-5xl mx-auto px-4 py-10">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <div className="w-7 h-7 bg-gold/15 border border-gold/30 rounded-lg flex items-center justify-center">
                  <Store className="w-3.5 h-3.5 text-gold" />
                </div>
                <span className="font-bold text-ivory text-xs">Sistema Modular</span>
              </div>
              <p className="text-[10px] text-ivory/30 leading-relaxed">Plataforma de gestión integral para comercios argentinos.</p>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-ivory/60 mb-3">Producto</h4>
              <ul className="space-y-1.5">
                <li><Link href="/#planes" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">Planes</Link></li>
                <li><Link href="/pos-por-rubro" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">POS por Rubro</Link></li>
                <li><Link href="/#modulos" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">Módulos</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-ivory/60 mb-3">Empresa</h4>
              <ul className="space-y-1.5">
                <li><Link href="/sobre-nosotros" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">Sobre Nosotros</Link></li>
                <li><Link href="/contacto" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">Contacto</Link></li>
                <li><Link href="/terminos" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">Términos</Link></li>
                <li><Link href="/privacidad" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">Privacidad</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-ivory/60 mb-3">Contacto</h4>
              <ul className="space-y-1.5">
                <li className="flex items-center gap-1.5 text-[11px] text-ivory/30"><Phone className="w-3 h-3 text-ivory/20" /> +54 9 221 595-1728</li>
                <li className="flex items-center gap-1.5 text-[11px] text-ivory/30"><Mail className="w-3 h-3 text-ivory/20" /> hola@sistema-modular.com</li>
                <li className="flex items-center gap-1.5 text-[11px] text-ivory/30"><MapPin className="w-3 h-3 text-ivory/20" /> Buenos Aires, Argentina</li>
                <li>
                  <a href={SALES_CTA} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[11px] text-gold hover:text-gold-light transition-colors">
                    <MessageCircle className="w-3 h-3" /> WhatsApp
                  </a>
                </li>
              </ul>
            </div>
          </div>
          <div className="border-t border-gold/5 mt-8 pt-5 text-center">
            <p className="text-[10px] text-ivory/15">
              © {new Date().getFullYear()} Sistema Modular. Hecho en Argentina por{' '}
              <a href="https://helmdevs.framer.website/" target="_blank" rel="noopener noreferrer" className="text-gold hover:text-gold-light transition-colors font-medium">
                Helm devs
              </a>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
