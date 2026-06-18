'use client';

import { motion } from 'framer-motion';
import { Receipt, TrendingUp, AlertTriangle, Check, Clock, Package } from 'lucide-react';

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.15 } },
};

const item = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4 } },
};

export default function BentoGrid() {
  return (
    <section className="max-w-5xl mx-auto px-4 pb-20">
      <motion.div
        variants={container}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.3 }}
        className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
      >
        {/* Ticket de Venta */}
        <motion.div
          variants={item}
          className="bg-navy-light border border-gold/10 rounded-2xl p-5 hover:border-gold/25 hover:scale-[1.02] transition-all duration-300"
        >
          <div className="flex items-center gap-2 mb-4">
            <Receipt className="w-4 h-4 text-gold" />
            <span className="text-xs font-semibold text-ivory/60 uppercase tracking-wider">Ticket de Venta</span>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-xs text-ivory/50">
              <span>Caña Shimano 2.70m</span>
              <span className="text-ivory">$28.500</span>
            </div>
            <div className="flex justify-between text-xs text-ivory/50">
              <span>Reel Sienna 4000 x2</span>
              <span className="text-ivory">$52.000</span>
            </div>
            <div className="flex justify-between text-xs text-ivory/50">
              <span>Señuelo Rapala 9cm</span>
              <span className="text-ivory">$6.800</span>
            </div>
            <div className="border-t border-gold/10 pt-2 mt-2">
              <div className="flex justify-between text-xs text-ivory/40">
                <span>Subtotal</span>
                <span>$87.300</span>
              </div>
              <div className="flex justify-between text-xs text-ivory/40">
                <span>Descuento</span>
                <span className="text-red-400">-$500</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-gold mt-1">
                <span>Total</span>
                <span>$86.800</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 mt-2">
              <Check className="w-3 h-3 text-green-400" />
              <span className="text-[10px] text-green-400">Pagado · Efectivo</span>
            </div>
          </div>
        </motion.div>

        {/* Ingresos del Día */}
        <motion.div
          variants={item}
          className="bg-navy-light border border-gold/10 rounded-2xl p-5 hover:border-gold/25 hover:scale-[1.02] transition-all duration-300 lg:col-span-2"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-gold" />
              <span className="text-xs font-semibold text-ivory/60 uppercase tracking-wider">Ingresos del Día</span>
            </div>
            <span className="text-xs text-ivory/30">Hoy · 14:30</span>
          </div>
          <div className="flex items-baseline gap-2 mb-4">
            <span className="text-3xl font-extrabold text-ivory">$247.500</span>
            <span className="text-xs text-green-400 flex items-center gap-0.5">
              <TrendingUp className="w-3 h-3" /> +18% vs ayer
            </span>
          </div>
          <div className="flex items-end gap-1.5 h-20">
            {[40, 65, 35, 80, 55, 90, 70, 45, 85, 60, 95, 75].map((h, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                <div
                  className="w-full rounded-sm bg-gradient-to-t from-gold/30 to-gold/80 transition-all"
                  style={{ height: `${h}%` }}
                />
                <span className="text-[8px] text-ivory/20">{i + 8}h</span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between mt-3 text-[10px] text-ivory/30">
            <span>32 ventas hoy</span>
            <span>Promedio: $7.734</span>
          </div>
        </motion.div>

        {/* Alerta de Stock */}
        <motion.div
          variants={item}
          className="bg-navy-light border border-gold/10 rounded-2xl p-5 hover:border-gold/25 hover:scale-[1.02] transition-all duration-300"
        >
          <div className="flex items-center gap-2 mb-4">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            <span className="text-xs font-semibold text-ivory/60 uppercase tracking-wider">Alertas de Stock</span>
          </div>
          <div className="space-y-3">
            {[
              { name: 'Señuelo Rapala 9cm', stock: 3, min: 10, color: 'red' },
              { name: 'Línea Power Pro 0.28', stock: 5, min: 8, color: 'amber' },
              { name: 'Anzuelo Mustad #6', stock: 12, min: 20, color: 'amber' },
            ].map((p) => (
              <div key={p.name} className="flex items-center gap-3">
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${p.color === 'red' ? 'bg-red-400' : 'bg-amber-400'}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-ivory/70 truncate">{p.name}</p>
                  <p className="text-[10px] text-ivory/30">
                    Quedan <span className={p.color === 'red' ? 'text-red-400' : 'text-amber-400'}>{p.stock}</span> · Mínimo {p.min}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <button className="w-full mt-4 py-2 bg-amber-500/10 border border-amber-500/20 text-amber-400 text-[10px] font-semibold rounded-lg hover:bg-amber-500/20 transition-colors">
            Ver todas las alertas
          </button>
        </motion.div>

        {/* Mini POS */}
        <motion.div
          variants={item}
          className="bg-navy-light border border-gold/10 rounded-2xl p-5 hover:border-gold/25 hover:scale-[1.02] transition-all duration-300 md:col-span-2 lg:col-span-2"
        >
          <div className="flex items-center gap-2 mb-4">
            <Package className="w-4 h-4 text-gold" />
            <span className="text-xs font-semibold text-ivory/60 uppercase tracking-wider">POS en Acción</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {['Cañas', 'Reeles', 'Señuelos', 'Accesorios', 'Líneas', 'Anzuelos', 'Plomadas', 'Cajas'].map((cat) => (
              <div key={cat} className="bg-white/5 border border-gold/5 rounded-lg p-3 text-center hover:bg-gold/10 hover:border-gold/20 transition-all cursor-pointer">
                <p className="text-[10px] text-ivory/60 font-medium">{cat}</p>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 mt-3 text-[10px] text-ivory/30">
            <Clock className="w-3 h-3" />
            <span>Última venta hace 2 min · Empleado: Laura M.</span>
          </div>
        </motion.div>
      </motion.div>
    </section>
  );
}
