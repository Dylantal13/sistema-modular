import Link from 'next/link';
import { ArrowLeft, Store, ArrowRight } from 'lucide-react';
import { RUBRO_LIST } from '@/app/data/rubros';

export default function RubroNotFound() {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="w-16 h-16 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center mb-6">
        <Store className="w-8 h-8 text-gold" />
      </div>
      <h1 className="text-3xl font-extrabold text-ivory mb-3">Rubro no encontrado</h1>
      <p className="text-sm text-ivory/40 max-w-md mb-8">
        El rubro que buscás no existe o fue removido. Explorá nuestros rubros disponibles o volvé al inicio.
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 max-w-3xl mb-10">
        {RUBRO_LIST.slice(0, 8).map((r) => (
          <Link
            key={r.slug}
            href={`/pos/${r.slug}`}
            className="bg-navy-light border border-gold/10 rounded-xl p-3 text-center hover:border-gold/25 transition-colors"
          >
            <p className="text-xs font-medium text-ivory/70">{r.title.replace('Sistema Modular para ', '')}</p>
          </Link>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <Link
          href="/"
          className="flex items-center gap-2 px-6 py-2.5 bg-white/5 hover:bg-white/10 border border-gold/15 text-ivory font-medium rounded-xl transition-colors text-sm"
        >
          <ArrowLeft className="w-4 h-4" /> Volver al inicio
        </Link>
        <Link
          href="/pos-por-rubro"
          className="flex items-center gap-2 px-6 py-2.5 bg-gold hover:bg-gold-light text-navy font-bold rounded-xl transition-colors text-sm"
        >
          Ver todos los rubros <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}
