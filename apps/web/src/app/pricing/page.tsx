'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Check, ArrowRight, Store, Zap, Building2, Crown,
  Package, BarChart3, Wallet, Receipt, Truck, DollarSign,
  ClipboardList, RotateCcw, Users, CreditCard, Bell,
  ShoppingBag, Globe, CalendarCheck, Radio, Smartphone,
  ScanLine, Calendar, MessageCircle, Clock, TrendingUp,
  UserRound, ShieldCheck,
} from 'lucide-react';
import api from '@/lib/api';

interface PlanData {
  id: string;
  name: string;
  description: string | null;
  monthlyPrice: number;
  annualPrice: number;
  maxUsers: number;
  hasPOS: boolean; hasBilling: boolean; hasStats: boolean; hasCashRegister: boolean;
  hasSuppliers: boolean; hasExpenses: boolean; hasQuotes: boolean; hasReturns: boolean;
  hasCRM: boolean; hasCreditAccount: boolean; hasFinancialReports: boolean; hasAutoPurchases: boolean;
  hasNotifications: boolean; hasBarcodeScanner: boolean; hasPaymentGateway: boolean; hasEcommerce: boolean;
  hasAppointments: boolean; hasMobileApp: boolean; hasLiveDashboard: boolean;
  hasWhatsapp: boolean; hasExpiry: boolean;
}

const MODULE_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  hasPOS: { label: 'Punto de Venta', icon: ShoppingBag },
  hasStats: { label: 'Estadísticas', icon: BarChart3 },
  hasCashRegister: { label: 'Control de Caja', icon: Wallet },
  hasBilling: { label: 'Facturación ARCA', icon: Receipt },
  hasSuppliers: { label: 'Proveedores', icon: Truck },
  hasExpenses: { label: 'Gastos', icon: DollarSign },
  hasQuotes: { label: 'Cotizaciones', icon: ClipboardList },
  hasReturns: { label: 'Devoluciones', icon: RotateCcw },
  hasCRM: { label: 'CRM', icon: UserRound },
  hasCreditAccount: { label: 'Cta. Corriente', icon: CreditCard },
  hasFinancialReports: { label: 'Financiero', icon: TrendingUp },
  hasAutoPurchases: { label: 'Pedidos Auto', icon: ShoppingBag },
  hasNotifications: { label: 'Notificaciones', icon: Bell },
  hasBarcodeScanner: { label: 'Escáner', icon: ScanLine },
  hasPaymentGateway: { label: 'Cobranzas', icon: DollarSign },
  hasEcommerce: { label: 'E-commerce', icon: Globe },
  hasAppointments: { label: 'Turnos', icon: CalendarCheck },
  hasMobileApp: { label: 'App Móvil', icon: Smartphone },
  hasLiveDashboard: { label: 'Dashboard Live', icon: Radio },
  hasWhatsapp: { label: 'WhatsApp', icon: MessageCircle },
  hasExpiry: { label: 'Vencimientos', icon: Clock },
};

const SALES_CTA = 'https://wa.me/5491178149813?text=Hola%2C%20quiero%20contratar%20un%20plan%20de%20Sistema%20Modular';

export default function PricingPage() {
  const [plans, setPlans] = useState<PlanData[]>([]);
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'annual'>('monthly');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/plans/public').then(({ data }) => {
      setPlans(data || []);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const formatPrice = (price: number, period: 'monthly' | 'annual') => {
    const displayPrice = period === 'annual' ? price : price;
    return new Intl.NumberFormat('es-AR', {
      style: 'currency', currency: 'ARS', maximumFractionDigits: 0,
    }).format(displayPrice).replace(/\s/g, '');
  };

  const getModules = (plan: PlanData) => {
    return Object.keys(MODULE_META).filter((key) => (plan as any)[key] === true);
  };

  const planIcons = [Building2, Zap, Crown];
  const planGradients = [
    'from-ivory/10 to-transparent border-ivory/10',
    'from-gold/10 to-transparent border-gold/20',
    'from-purple-500/10 to-transparent border-purple-500/20',
  ];

  return (
    <div className="min-h-screen bg-navy text-ivory">
      <nav className="flex items-center justify-between px-6 py-4 max-w-6xl mx-auto">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-gold/15 border border-gold/30 rounded-xl flex items-center justify-center">
            <Store className="w-4 h-4 text-gold" />
          </div>
          <span className="font-bold text-ivory text-sm tracking-tight">Sistema Modular</span>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/login" className="text-sm text-ivory/50 hover:text-ivory transition-colors">Iniciar sesión</Link>
          <Link href="/signup" className="flex items-center gap-1.5 text-sm font-semibold bg-gold hover:bg-gold-light text-navy px-4 py-2 rounded-xl transition-colors">
            Registrarse <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </nav>

      <section className="max-w-4xl mx-auto px-6 pt-16 pb-8 text-center">
        <h1 className="text-4xl sm:text-5xl font-extrabold text-ivory leading-tight mb-4">
          Elegí el plan <span className="text-gold">perfecto</span><br /> para tu comercio
        </h1>
        <p className="text-lg text-ivory/40 max-w-xl mx-auto">
          Todos los módulos que necesitás, sin costos ocultos. Cambiá de plan cuando quieras.
        </p>

        <div className="inline-flex items-center gap-2 bg-white/5 border border-gold/10 rounded-full p-1 mt-8">
          <button
            onClick={() => setBillingPeriod('monthly')}
            className={`px-5 py-2 rounded-full text-sm font-semibold transition-all ${
              billingPeriod === 'monthly'
                ? 'bg-gold text-navy shadow-lg shadow-gold/20'
                : 'text-ivory/50 hover:text-ivory/80'
            }`}
          >
            Mensual
          </button>
          <button
            onClick={() => setBillingPeriod('annual')}
            className={`px-5 py-2 rounded-full text-sm font-semibold transition-all ${
              billingPeriod === 'annual'
                ? 'bg-gold text-navy shadow-lg shadow-gold/20'
                : 'text-ivory/50 hover:text-ivory/80'
            }`}
          >
            <span className="flex items-center gap-1.5">
              Anual
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                billingPeriod === 'annual' ? 'bg-navy/30 text-navy' : 'bg-green-500/10 text-green-400'
              }`}>
                -20%
              </span>
            </span>
          </button>
        </div>
      </section>

      {loading ? (
        <div className="flex items-center justify-center py-24">
          <div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <section className="max-w-6xl mx-auto px-6 pb-24">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {plans.map((plan, idx) => {
              const Icon = planIcons[idx] || Building2;
              const modules = getModules(plan);
              const price = billingPeriod === 'monthly' ? plan.monthlyPrice : plan.annualPrice;
              const annualSaving = (plan.monthlyPrice * 12) - (plan.annualPrice * 12);
              const isPopular = idx === 1;

              return (
                <div
                  key={plan.id}
                  className={`relative bg-gradient-to-b ${planGradients[idx] || 'from-ivory/10 border-ivory/10'} rounded-3xl p-6 border flex flex-col transition-all duration-300 ${
                    isPopular ? 'md:scale-105 shadow-2xl shadow-gold/10' : ''
                  }`}
                >
                  {isPopular && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-gold text-navy text-[10px] font-bold px-3 py-1 rounded-full">
                      MÁS POPULAR
                    </div>
                  )}

                  <div className="flex items-center gap-3 mb-5">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                      isPopular ? 'bg-gold/20' : 'bg-white/5'
                    }`}>
                      <Icon className={`w-5 h-5 ${isPopular ? 'text-gold' : 'text-ivory/40'}`} />
                    </div>
                    <div>
                      <p className="text-xs text-ivory/40 uppercase tracking-wider">{plan.name}</p>
                      <p className="text-xs text-ivory/30 mt-0.5">{plan.description || ''}</p>
                    </div>
                  </div>

                  <div className="mb-6">
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-extrabold text-ivory">
                        {formatPrice(price, billingPeriod)}
                      </span>
                      <span className="text-sm text-ivory/40">/mes</span>
                    </div>
                    {billingPeriod === 'annual' && annualSaving > 0 && (
                      <p className="text-xs text-green-400 mt-1">
                        Ahorrás {new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(annualSaving).replace(/\s/g, '')}/año
                      </p>
                    )}
                    {plan.maxUsers < 999 && (
                      <p className="text-xs text-ivory/30 mt-2">
                        Hasta {plan.maxUsers} {plan.maxUsers === 1 ? 'usuario' : 'usuarios'}
                      </p>
                    )}
                    {plan.maxUsers >= 999 && (
                      <p className="text-xs text-ivory/30 mt-2">Usuarios ilimitados</p>
                    )}
                  </div>

                  <div className="space-y-2.5 flex-1 mb-6">
                    {modules.map((moduleKey) => {
                      const meta = MODULE_META[moduleKey];
                      const ModIcon = meta?.icon;
                      return (
                        <div key={moduleKey} className="flex items-center gap-2.5 text-sm">
                          <Check className="w-3.5 h-3.5 text-gold flex-shrink-0" />
                          {ModIcon && <ModIcon className="w-3.5 h-3.5 text-ivory/30" />}
                          <span className="text-ivory/60">{meta?.label || moduleKey}</span>
                        </div>
                      );
                    })}
                  </div>

                  <a
                    href={`${SALES_CTA}&plan=${encodeURIComponent(plan.name)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold transition-all ${
                      isPopular
                        ? 'bg-gold hover:bg-gold-light text-navy shadow-lg shadow-gold/20'
                        : 'bg-white/5 hover:bg-white/10 border border-white/10 text-ivory'
                    }`}
                  >
                    {isPopular ? 'Comenzar ahora' : 'Contactanos'} <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <footer className="border-t border-ivory/10 bg-navy">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <Link href="/" className="text-base font-extrabold tracking-tight text-ivory">Sistema Modular</Link>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ivory/55">
              <a href={SALES_CTA} target="_blank" rel="noopener noreferrer" className="hover:text-ivory transition-colors">WhatsApp</a>
              <a href="mailto:consultas@helmdevs.com.ar" className="hover:text-ivory transition-colors">consultas@helmdevs.com.ar</a>
              <a href="https://helmdevs.com.ar" target="_blank" rel="noopener noreferrer" className="text-ivory font-semibold hover:text-gold transition-colors">helmdevs.com.ar</a>
            </div>
          </div>
          <div className="border-t border-ivory/10 my-6" />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-mono text-[11px] text-ivory/40">
            <span>© Helm Devs {new Date().getFullYear()}. Todos los derechos reservados.</span>
            <a href="https://helmdevs.com.ar" target="_blank" rel="noopener noreferrer" className="hover:text-ivory/75 transition-colors">https://helmdevs.com.ar</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
