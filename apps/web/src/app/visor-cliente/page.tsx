'use client';

import { useEffect, useState } from 'react';
import { ShoppingBag, CheckCircle2, QrCode, CreditCard, Banknote, ArrowLeftRight, Sparkles } from 'lucide-react';
import {
  readCustomerDisplayState,
  subscribeCustomerDisplay,
  type CustomerDisplayState,
} from '@/lib/customer-display';

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function VisorClientePage() {
  const [state, setState] = useState<CustomerDisplayState | null>(null);

  useEffect(() => {
    setState(readCustomerDisplayState());
    return subscribeCustomerDisplay((next) => setState(next));
  }, []);

  if (!state || state.status === 'IDLE' || (state.status === 'CART' && state.items.length === 0)) {
    return (
      <div className="min-h-screen bg-navy text-ivory flex flex-col items-center justify-center p-8 text-center">
        <div className="w-20 h-20 rounded-3xl bg-gold/15 border border-gold/30 flex items-center justify-center mb-6">
          <Sparkles className="w-10 h-10 text-gold" />
        </div>
        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-ivory">
          {state?.tenantName || '¡Bienvenido!'}
        </h1>
        <p className="text-base sm:text-xl text-ivory/55 mt-3 max-w-md">
          Tu pedido y el total a pagar aparecerán aquí en tiempo real.
        </p>
      </div>
    );
  }

  if (state.status === 'THANK_YOU') {
    return (
      <div className="min-h-screen bg-navy text-ivory flex flex-col items-center justify-center p-8 text-center">
        <div className="w-24 h-24 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mb-6">
          <CheckCircle2 className="w-12 h-12 text-emerald-400" />
        </div>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-ivory">¡Gracias por tu compra!</h1>
        <p className="text-lg text-ivory/60 mt-3">{state.tenantName}</p>
        {state.total > 0 && (
          <p className="text-2xl font-extrabold text-gold tabular-nums mt-6">
            Total abonado: {fmt(state.total)}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-navy text-ivory flex flex-col lg:flex-row">
      {/* Izquierda: Detalle del ticket */}
      <div className="flex-1 flex flex-col p-6 sm:p-10 border-b lg:border-b-0 lg:border-r border-ivory/10">
        <div className="flex items-center justify-between pb-5 border-b border-ivory/10">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gold/15 border border-gold/30 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5 text-gold" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-widest text-ivory/45 font-bold">Detalle de tu compra</p>
              <h1 className="text-xl sm:text-2xl font-extrabold text-ivory">{state.tenantName}</h1>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-white/5 border border-ivory/15 text-xs font-bold text-ivory/70">
            {state.items.length} {state.items.length === 1 ? 'ítem' : 'ítems'}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto py-5 space-y-3">
          {state.items.map((item, idx) => (
            <div
              key={`${item.name}-${idx}`}
              className="flex items-start justify-between gap-4 p-4 rounded-2xl bg-navy-light border border-ivory/10"
            >
              <div className="min-w-0">
                <p className="text-base sm:text-lg font-bold text-ivory leading-snug">
                  <span className="text-gold mr-2 tabular-nums">{item.qtyLabel}</span>
                  {item.name}
                </p>
                {item.modifiers && item.modifiers.length > 0 && (
                  <p className="text-xs text-ivory/55 mt-1">{item.modifiers.join(' · ')}</p>
                )}
              </div>
              <p className="text-base sm:text-lg font-extrabold text-ivory tabular-nums shrink-0">
                {fmt(item.subtotal)}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Derecha: Total + QR / Medio de pago */}
      <div className="w-full lg:w-[420px] xl:w-[460px] bg-navy-light p-6 sm:p-10 flex flex-col justify-between gap-6">
        <div className="space-y-4">
          <p className="text-xs uppercase tracking-widest text-ivory/50 font-bold">Resumen</p>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between text-ivory/65">
              <span>Subtotal</span>
              <span className="tabular-nums font-semibold">{fmt(state.subtotal)}</span>
            </div>
            {state.discount > 0 && (
              <div className="flex justify-between text-emerald-400">
                <span>Descuentos</span>
                <span className="tabular-nums font-bold">-{fmt(state.discount)}</span>
              </div>
            )}
          </div>
          <div className="pt-4 border-t border-ivory/15">
            <p className="text-xs uppercase tracking-wider text-ivory/50 font-bold">Total a pagar</p>
            <p className="text-5xl sm:text-6xl font-black text-gold tabular-nums mt-1">
              {fmt(state.total)}
            </p>
          </div>
        </div>

        {/* QR dinámico / Medio de pago */}
        <div className="rounded-3xl bg-navy border border-ivory/15 p-6 text-center space-y-3">
          {state.qrData ? (
            <>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-400 uppercase tracking-wider">
                <QrCode className="w-4 h-4" /> Escaneá para pagar con QR
              </div>
              <div className="bg-white p-3 rounded-2xl inline-block shadow-lg">
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(state.qrData)}`}
                  alt="QR de pago"
                  width={200}
                  height={200}
                  className="block"
                />
              </div>
              <p className="text-xs text-ivory/55">Monto exacto cargado automáticamente</p>
            </>
          ) : (
            <div className="py-4 space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-gold/15 text-gold flex items-center justify-center mx-auto">
                {state.paymentMethod === 'CARD' ? (
                  <CreditCard className="w-6 h-6" />
                ) : state.paymentMethod === 'TRANSFER' ? (
                  <ArrowLeftRight className="w-6 h-6" />
                ) : (
                  <Banknote className="w-6 h-6" />
                )}
              </div>
              <p className="text-sm font-bold text-ivory">
                {state.paymentMethod === 'CARD'
                  ? 'Pago con Tarjeta'
                  : state.paymentMethod === 'TRANSFER'
                    ? 'Pago por Transferencia'
                    : 'Pago en Efectivo'}
              </p>
              {state.transferAlias && state.paymentMethod === 'TRANSFER' && (
                <p className="text-xs font-mono text-gold bg-gold/10 border border-gold/25 rounded-xl px-3 py-1.5 inline-block">
                  Alias: {state.transferAlias}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
