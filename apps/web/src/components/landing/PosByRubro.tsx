'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, Store, ShoppingBag, Truck, Receipt, Scale, BookOpen, Scissors, Fish, Pill, Shirt, Sparkles, Anchor } from 'lucide-react';
import { RUBRO_LIST } from '@/app/data/rubros';

const RUBRO_ICONS: Record<string, React.ComponentType<any>> = {
  kiosco: Store,
  almacen: ShoppingBag,
  ferreteria: Truck,
  pescaderia: Fish,
  carniceria: Scale,
  panaderia: BookOpen,
  verduleria: Scale,
  libreria: BookOpen,
  farmacia: Pill,
  'tienda-ropa': Shirt,
  perfumeria: Sparkles,
  'casa-pesca': Anchor,
};

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08 } },
};

const item = {
  hidden: { opacity: 0, y: 15 },
  show: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

export default function PosByRubro() {
  return (
    <section className="max-w-5xl mx-auto px-4 pb-20">
      <div className="text-center mb-10">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">
          Sistema POS adaptado a tu tipo de negocio
        </h2>
        <p className="text-sm text-ivory/40">
          Cada rubro tiene sus desafíos. Sistema Modular se adapta a los tuyos.
        </p>
      </div>

      <motion.div
        variants={container}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.2 }}
        className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4"
      >
        {RUBRO_LIST.map((rubro) => {
          const Icon = RUBRO_ICONS[rubro.slug] || Store;
          return (
            <motion.div key={rubro.slug} variants={item}>
              <Link
                href={`/pos/${rubro.slug}`}
                className="group block bg-navy-light border border-gold/10 rounded-xl p-5 hover:border-gold/25 hover:bg-white/3 transition-all duration-300"
              >
                <Icon className="w-6 h-6 text-gold/60 group-hover:text-gold transition-colors mb-3" />
                <h3 className="text-sm font-semibold text-ivory mb-1.5">{rubro.title.replace('Sistema Modular para ', '')}</h3>
                <p className="text-[11px] text-ivory/40 leading-relaxed mb-3 line-clamp-2">{rubro.heroDesc}</p>
                <span className="inline-flex items-center gap-1 text-[11px] text-gold font-medium group-hover:gap-2 transition-all">
                  Ver solución <ArrowRight className="w-3 h-3" />
                </span>
              </Link>
            </motion.div>
          );
        })}
      </motion.div>
    </section>
  );
}
