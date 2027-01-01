'use client';

import { useState, useMemo, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Clock, Package, Wallet, Calculator, ArrowRight } from 'lucide-react';
import Link from 'next/link';

function AnimatedNumber({ value }: { value: number }) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const duration = 800;
    const steps = 30;
    const increment = value / steps;
    let current = 0;
    let step = 0;

    const interval = setInterval(() => {
      step++;
      current = Math.min(current + increment, value);
      setDisplay(Math.round(current));
      if (step >= steps) {
        setDisplay(value);
        clearInterval(interval);
      }
    }, duration / steps);

    return () => clearInterval(interval);
  }, [value]);

  return <span>{display}</span>;
}

export default function RoiCalculator() {
  const [ventasDia, setVentasDia] = useState(30);
  const [minutosRegistro, setMinutosRegistro] = useState(2);
  const [horasInventario, setHorasInventario] = useState(3);

  const results = useMemo(() => {
    const diasHabiles = 22;
    const registroHoras = Math.round((ventasDia * minutosRegistro * diasHabiles) / 60);
    const stockHoras = horasInventario * 4;
    const cajaHoras = Math.round((ventasDia * 0.5 * diasHabiles) / 60);
    const total = registroHoras + stockHoras + cajaHoras;

    return { total, registroHoras, stockHoras, cajaHoras };
  }, [ventasDia, minutosRegistro, horasInventario]);

  return (
    <section className="max-w-5xl mx-auto px-4 pb-20">
      <div className="text-center mb-10">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">
          ¿Cuánto tiempo perdés por mes?
        </h2>
        <p className="text-sm text-ivory/40 max-w-lg mx-auto">
          Mové los sliders para ver cuántas horas podrías recuperar con Prisma POS.
        </p>
      </div>

      <div className="bg-navy-light border border-gold/10 rounded-2xl p-6 sm:p-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Inputs */}
          <div className="space-y-6">
            <SliderInput
              label="Ventas por día"
              value={ventasDia}
              min={5}
              max={200}
              step={5}
              unit="ventas"
              onChange={setVentasDia}
              icon={<Calculator className="w-4 h-4 text-gold" />}
            />
            <SliderInput
              label="Minutos por registro manual"
              value={minutosRegistro}
              min={1}
              max={10}
              step={0.5}
              unit="min"
              onChange={setMinutosRegistro}
              icon={<Clock className="w-4 h-4 text-gold" />}
            />
            <SliderInput
              label="Horas semanales en inventario"
              value={horasInventario}
              min={1}
              max={20}
              step={1}
              unit="hrs"
              onChange={setHorasInventario}
              icon={<Package className="w-4 h-4 text-gold" />}
            />
          </div>

          {/* Results */}
          <div className="flex flex-col items-center justify-center text-center">
            <p className="text-xs text-ivory/40 uppercase tracking-wider mb-2">Tiempo recuperado por mes</p>
            <div className="flex items-baseline gap-2 mb-6">
              <span className="text-6xl sm:text-7xl font-extrabold text-gold">
                <AnimatedNumber value={results.total} />
              </span>
              <span className="text-xl text-ivory/40">horas</span>
            </div>

            <div className="w-full space-y-3">
              <ResultRow
                icon={<Clock className="w-3.5 h-3.5 text-ivory/40" />}
                label="Registro de ventas"
                value={results.registroHoras}
              />
              <ResultRow
                icon={<Package className="w-3.5 h-3.5 text-ivory/40" />}
                label="Reposición de stock"
                value={results.stockHoras}
              />
              <ResultRow
                icon={<Wallet className="w-3.5 h-3.5 text-ivory/40" />}
                label="Cierre de caja"
                value={results.cajaHoras}
              />
            </div>

            <Link
              href="/signup"
              className="flex items-center gap-2 mt-8 px-6 py-3 bg-gold hover:bg-gold-light text-navy text-sm font-bold rounded-xl transition-colors shadow-lg shadow-gold/20"
            >
              Recuperá esas horas <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function SliderInput({
  label, value, min, max, step, unit, onChange, icon,
}: {
  label: string; value: number; min: number; max: number; step: number;
  unit: string; onChange: (v: number) => void; icon: React.ReactNode;
}) {
  const percentage = ((value - min) / (max - min)) * 100;

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          {icon}
          <span className="text-xs font-medium text-ivory/60">{label}</span>
        </div>
        <span className="text-sm font-bold text-gold">{value} {unit}</span>
      </div>
      <div className="relative">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full h-2 rounded-full appearance-none cursor-pointer bg-white/10
            [&::-webkit-slider-thumb]:appearance-none
            [&::-webkit-slider-thumb]:w-5
            [&::-webkit-slider-thumb]:h-5
            [&::-webkit-slider-thumb]:rounded-full
            [&::-webkit-slider-thumb]:bg-gold
            [&::-webkit-slider-thumb]:shadow-lg
            [&::-webkit-slider-thumb]:shadow-gold/30
            [&::-webkit-slider-thumb]:cursor-pointer
            [&::-webkit-slider-thumb]:transition-transform
            [&::-webkit-slider-thumb]:hover:scale-110
            [&::-moz-range-thumb]:w-5
            [&::-moz-range-thumb]:h-5
            [&::-moz-range-thumb]:rounded-full
            [&::-moz-range-thumb]:bg-gold
            [&::-moz-range-thumb]:border-0
            [&::-moz-range-thumb]:cursor-pointer"
          style={{
            background: `linear-gradient(to right, rgb(var(--color-gold)) 0%, rgb(var(--color-gold)) ${percentage}%, rgb(var(--color-ivory) / 0.15) ${percentage}%, rgb(var(--color-ivory) / 0.15) 100%)`,
          }}
        />
      </div>
    </div>
  );
}

function ResultRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="flex items-center justify-between bg-white/3 rounded-xl px-4 py-3">
      <div className="flex items-center gap-2">
        {icon}
        <span className="text-xs text-ivory/50">{label}</span>
      </div>
      <span className="text-sm font-bold text-ivory">{value} hrs</span>
    </div>
  );
}
