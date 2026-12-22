import Link from 'next/link';
import { ArrowLeft, Store, Shield, Zap, Heart, Users } from 'lucide-react';

export default function SobreNosotrosPage() {
  return (
    <div className="min-h-screen bg-navy text-ivory">
      <nav className="border-b border-gold/10 px-6 py-3">
        <Link href="/" className="flex items-center gap-2 text-sm text-ivory/50 hover:text-ivory transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio
        </Link>
      </nav>
      <div className="max-w-3xl mx-auto px-6 py-16">
        <h1 className="text-3xl font-extrabold text-ivory mb-6">Sobre Nosotros</h1>
        <div className="space-y-6 text-sm text-ivory/75 leading-relaxed">
          <p>
            <span className="text-gold font-semibold">Prisma POS</span> nació de una necesidad real: los comercios argentinos merecen herramientas de gestión profesionales, accesibles y fáciles de usar, sin pagar fortunas en licencias ni depender de sistemas complicados.
          </p>
          <p>
            Somos un equipo de desarrolladores y emprendedores argentinos que entendemos los desafíos del comercio minorista: márgenes ajustados, competencia feroz, regulaciones impositivas complejas y la necesidad de tomar decisiones rápidas basadas en datos.
          </p>

          <h2 className="text-xl font-bold text-ivory mt-10 mb-4">Nuestra misión</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { i: Store, t: 'Accesible', d: 'Planes desde $8.000/mes en ARS. Sin comisiones por venta ni contratos forzosos.' },
              { i: Shield, t: 'Seguro', d: 'Tus datos están encriptados y aislados. Cumplimos con los más altos estándares de seguridad.' },
              { i: Zap, t: 'Rápido', d: 'Te registrás en 2 minutos. Interfaz intuitiva que no requiere capacitación.' },
            ].map(v => (
              <div key={v.t} className="bg-navy-light border border-gold/10 rounded-xl p-5 text-center">
                <v.i className="w-6 h-6 text-gold mx-auto mb-3" />
                <h3 className="text-sm font-semibold text-ivory mb-1">{v.t}</h3>
                <p className="text-xs text-ivory/65">{v.d}</p>
              </div>
            ))}
          </div>

          <h2 className="text-xl font-bold text-ivory mt-10 mb-4">El equipo</h2>
          <p>
            Somos <a href="https://helmdevs.com.ar" target="_blank" rel="noopener noreferrer" className="text-gold font-semibold hover:text-gold-light transition-colors">Helm Devs</a>, un estudio de desarrollo de software argentino especializado en aplicaciones web modernas y soluciones SaaS. Trabajamos con tecnologías de última generación para construir productos que realmente marquen la diferencia en el día a día de nuestros clientes.
          </p>
          <p>
            Creemos en el software bien hecho, en el soporte cercano y en construir relaciones de largo plazo con cada comercio que confía en nosotros.
          </p>
        </div>
      </div>
    </div>
  );
}
