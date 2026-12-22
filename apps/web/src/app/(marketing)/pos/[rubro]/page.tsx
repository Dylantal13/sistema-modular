import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import { RUBROS } from '@/app/data/rubros';
import FaqAccordion from '@/components/landing/FaqAccordion';

export function generateStaticParams() {
  return Object.keys(RUBROS).map((rubro) => ({ rubro }));
}

export async function generateMetadata({ params }: { params: Promise<{ rubro: string }> }): Promise<Metadata> {
  const { rubro: rubroSlug } = await params;
  const rubro = RUBROS[rubroSlug];
  if (!rubro) return { title: 'Rubro no encontrado' };
  return {
    title: rubro.title,
    description: rubro.heroDesc,
    alternates: { canonical: `/pos/${rubroSlug}` },
    openGraph: {
      title: `${rubro.title} | Prisma POS`,
      description: rubro.heroDesc,
    },
  };
}

const ICON_MAP: Record<string, React.ComponentType<any>> = {
  Clock: require('lucide-react').Clock,
  AlertTriangle: require('lucide-react').AlertTriangle,
  DollarSign: require('lucide-react').DollarSign,
  Package: require('lucide-react').Package,
  Truck: require('lucide-react').Truck,
  Receipt: require('lucide-react').Receipt,
  TrendingUp: require('lucide-react').TrendingUp,
  Search: require('lucide-react').Search,
  CreditCard: require('lucide-react').CreditCard,
  BarChart3: require('lucide-react').BarChart3,
  ShoppingBag: require('lucide-react').ShoppingBag,
  ScanLine: require('lucide-react').ScanLine,
  Scale: require('lucide-react').Scale,
  ClipboardList: require('lucide-react').ClipboardList,
  UserRound: require('lucide-react').UserRound,
  Globe: require('lucide-react').Globe,
  MessageCircle: require('lucide-react').MessageCircle,
  RotateCcw: require('lucide-react').RotateCcw,
};

export default async function RubroPage({ params }: { params: Promise<{ rubro: string }> }) {
  const { rubro: rubroSlug } = await params;
  const rubro = RUBROS[rubroSlug];

  if (!rubro) {
    notFound();
  }

  return (
    <div>
      {/* Hero */}
      <section className="max-w-3xl mx-auto px-6 pt-16 sm:pt-24 pb-12 text-center">
        <h1 className="text-3xl sm:text-5xl font-extrabold text-ivory leading-tight mb-4">
          {rubro.title}
        </h1>
        <p className="text-base text-ivory/70 max-w-xl mx-auto mb-8">{rubro.heroDesc}</p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/#planes"
            className="flex items-center gap-2 px-8 py-3 bg-gold hover:bg-gold-light text-navy font-bold rounded-xl transition-colors shadow-xl shadow-gold/20 text-sm"
          >
            Ver planes y empezar <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/login"
            className="flex items-center gap-2 px-8 py-3 bg-white/5 hover:bg-white/10 border border-gold/15 text-ivory font-medium rounded-xl transition-colors text-sm"
          >
            Probar demo en vivo
          </Link>
        </div>
      </section>

      {/* Problems */}
      <section className="max-w-5xl mx-auto px-4 pb-20">
        <div className="text-center mb-10">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">
            Problemas que resolvemos
          </h2>
          <p className="text-sm text-ivory/40">Los desafíos más comunes de tu rubro, solucionados.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {rubro.problems.map((p, idx) => {
            const Icon = ICON_MAP[p.icon] || Check;
            return (
              <div key={idx} className="bg-navy-light border border-gold/10 rounded-xl p-6">
                <Icon className="w-6 h-6 text-amber-400 mb-3" />
                <h3 className="text-sm font-semibold text-ivory mb-2">{p.title}</h3>
                <p className="text-xs text-ivory/40 leading-relaxed">{p.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Features */}
      <section className="max-w-5xl mx-auto px-4 pb-20">
        <div className="text-center mb-10">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">
            Funciones más usadas
          </h2>
          <p className="text-sm text-ivory/40">Las herramientas que más usan los comercios de tu rubro.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {rubro.features.map((f, idx) => {
            const Icon = ICON_MAP[f.icon] || Check;
            return (
              <div key={idx} className="bg-navy-light border border-gold/10 rounded-xl p-6 flex items-start gap-4">
                <div className="w-10 h-10 bg-gold/10 rounded-xl flex items-center justify-center flex-shrink-0">
                  <Icon className="w-5 h-5 text-gold" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-ivory mb-1">{f.title}</h3>
                  <p className="text-xs text-ivory/40 leading-relaxed">{f.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* FAQ */}
      <section className="max-w-2xl mx-auto px-4 pb-20">
        <div className="text-center mb-10">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">
            Preguntas Frecuentes
          </h2>
          <p className="text-sm text-ivory/40">Todo lo que necesitás saber para tu rubro.</p>
        </div>
        <FaqAccordion items={rubro.faqs} />
      </section>

      {/* CTA */}
      <section className="max-w-3xl mx-auto px-4 pb-20">
        <div className="bg-gradient-to-r from-gold/10 via-gold/5 to-gold/10 border border-gold/20 rounded-2xl p-8 sm:p-10 text-center">
          <h2 className="text-xl sm:text-2xl font-extrabold text-ivory mb-2">
            ¿Listo para transformar tu {rubro.title.replace('Sistema Modular para ', '').toLowerCase()}?
          </h2>
          <p className="text-sm text-ivory/50 mb-6">Probá gratis. Sin tarjeta. Sin compromiso.</p>
          <Link
            href="/signup"
            className="inline-flex items-center gap-2 px-8 py-3 bg-gold hover:bg-gold-light text-navy font-bold rounded-xl transition-colors shadow-xl shadow-gold/20 text-sm"
          >
            Comenzar gratis <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>
    </div>
  );
}
