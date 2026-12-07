import Link from 'next/link';
import { ArrowLeft, Phone, Mail, MapPin, MessageCircle } from 'lucide-react';

export default function ContactoPage() {
  const wa = 'https://wa.me/5491178149813?text=Hola%2C%20quiero%20m%C3%A1s%20informaci%C3%B3n%20sobre%20Sistema%20Modular';
  return (
    <div className="min-h-screen bg-navy text-ivory">
      <nav className="border-b border-gold/10 px-6 py-3">
        <Link href="/" className="flex items-center gap-2 text-sm text-ivory/50 hover:text-ivory transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio
        </Link>
      </nav>
      <div className="max-w-2xl mx-auto px-6 py-16">
        <h1 className="text-3xl font-extrabold text-ivory mb-6">Contacto</h1>
        <p className="text-sm text-ivory/50 mb-10">Estamos para ayudarte. Elegí el canal que prefieras.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            { i: MessageCircle, t: 'WhatsApp', v: '+54 9 11 7814-9813', href: wa, color: 'text-green-400' },
            { i: Mail, t: 'Email', v: 'consultas@helmdevs.com.ar', href: 'mailto:consultas@helmdevs.com.ar', color: 'text-blue-400' },
            { i: Phone, t: 'Teléfono', v: '+54 9 11 7814-9813', href: 'tel:+5491178149813', color: 'text-yellow-400' },
            { i: MapPin, t: 'Sitio web', v: 'helmdevs.com.ar', href: 'https://helmdevs.com.ar', color: 'text-gold' },
          ].map(c => (
            <div key={c.t} className="bg-navy-light border border-gold/10 rounded-xl p-5">
              <c.i className={`w-6 h-6 ${c.color} mb-3`} />
              <h3 className="text-sm font-semibold text-ivory mb-1">{c.t}</h3>
              {c.href ? (
                <a href={c.href} target="_blank" rel="noopener noreferrer" className="text-xs text-ivory/50 hover:text-gold transition-colors">
                  {c.v}
                </a>
              ) : (
                <p className="text-xs text-ivory/50">{c.v}</p>
              )}
            </div>
          ))}
        </div>
        <div className="mt-10 bg-gold/5 border border-gold/15 rounded-2xl p-6 text-center">
          <p className="text-sm text-ivory/60 mb-3">¿Preferís que te contactemos?</p>
          <a href={wa} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-xl transition-colors">
            <MessageCircle className="w-4 h-4" /> Escribinos por WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
}
