'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Check, ArrowRight, Store, Loader2, ChevronDown, ChevronUp,
  Building2, Zap, Crown, Users, CreditCard, Globe, CalendarCheck,
  MessageCircle, Smartphone, ShieldCheck, Receipt, TrendingUp,
  BarChart3, Package, Wallet, Truck, DollarSign, ClipboardList,
  RotateCcw, UserRound, Bell, ScanLine, Radio, Clock, ShoppingBag,
  Phone, Mail, MapPin, MonitorPlay
} from 'lucide-react';
import api from '@/lib/api';
import HeroTypewriter from '@/components/landing/HeroTypewriter';
import BentoGrid from '@/components/landing/BentoGrid';
import RoiCalculator from '@/components/landing/RoiCalculator';

interface PlanData {
  id: string; name: string; description: string | null;
  monthlyPrice: number; annualPrice: number; maxUsers: number;
  hasPOS: boolean; hasBilling: boolean; hasStats: boolean; hasCashRegister: boolean;
  hasSuppliers: boolean; hasExpenses: boolean; hasQuotes: boolean; hasReturns: boolean;
  hasCRM: boolean; hasCreditAccount: boolean; hasFinancialReports: boolean; hasAutoPurchases: boolean;
  hasNotifications: boolean; hasBarcodeScanner: boolean; hasPaymentGateway: boolean; hasEcommerce: boolean;
  hasAppointments: boolean; hasMobileApp: boolean; hasLiveDashboard: boolean;
  hasWhatsapp: boolean; hasExpiry: boolean;
}

const PLAN_MODULE_LABELS: Record<string, string> = {
  hasPOS: 'POS Táctil', hasStats: 'Estadísticas', hasCashRegister: 'Caja',
  hasBilling: 'Facturación ARCA', hasSuppliers: 'Proveedores', hasExpenses: 'Gastos',
  hasQuotes: 'Cotizaciones', hasReturns: 'Devoluciones', hasCRM: 'CRM',
  hasCreditAccount: 'Cta. Corriente', hasFinancialReports: 'Financiero',
  hasAutoPurchases: 'Pedidos Auto', hasNotifications: 'Notificaciones',
  hasBarcodeScanner: 'Escáner', hasPaymentGateway: 'Cobranzas',
  hasEcommerce: 'E-commerce', hasAppointments: 'Turnos',
  hasMobileApp: 'App Móvil', hasLiveDashboard: 'Dashboard Live',
  hasWhatsapp: 'WhatsApp', hasExpiry: 'Vencimientos',
};

const SALES_CTA = 'https://wa.me/5492215951728?text=Hola%2C%20quiero%20contratar%20un%20plan%20de%20Sistema%20Modular';

const FAQS = [
  { q: '¿Qué necesito para empezar?', a: 'Solo un navegador e internet. Te registrás, elegís tu plan y ya podés operar. Sin instalar nada. Tenés un mes gratis en el Plan Inicial.' },
  { q: '¿Puedo cambiar de plan después?', a: 'Sí, en cualquier momento. Al hacer upgrade los módulos se activan automáticamente. Al bajar de plan, los módulos no usados se desactivan sin perder datos.' },
  { q: '¿Mis datos están seguros?', a: 'Cada comercio tiene su base de datos aislada. HTTPS encriptado, contraseñas hasheadas, backups diarios. Nadie puede ver tus datos.' },
  { q: '¿Funciona sin internet?', a: 'El POS funciona offline. Las ventas se guardan localmente y se sincronizan al reconectar. Ideal para ferias o zonas con mala señal.' },
  { q: '¿La facturación ARCA tiene costo extra?', a: 'No. Factura electrónica A, B y C directo a ARCA sin costo adicional en Plan Profesional y Premium. También podés hacer remitos.' },
  { q: '¿Cómo es el soporte?', a: 'WhatsApp en horario comercial. Plan Profesional: soporte prioritario. Plan Premium: respuesta en < 1 hora.' },
  { q: '¿Cuántos empleados puedo tener?', a: 'Cada plan tiene un máximo de usuarios. Cada empleado tiene su acceso con rol (Admin/Empleado) y PIN opcional para POS rápido.' },
  { q: '¿Hay límite de productos?', a: 'No. Podés cargar todos los productos que quieras. El stock, precios e inventario se actualizan en tiempo real.' },
];

export default function LandingPage() {
  const [plans, setPlans] = useState<PlanData[]>([]);
  const [loading, setLoading] = useState(true);
  const [billing, setBilling] = useState<'monthly' | 'annual'>('monthly');
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  useEffect(() => {
    api.get('/plans/public').then(({ data }) => setPlans(data || [])).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const fmt = (n: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n).replace(/\s/g, '');
  const modsOf = (p: PlanData) => Object.keys(PLAN_MODULE_LABELS).filter(k => (p as any)[k] === true);
  const newMods = (p: PlanData, prev: PlanData | null) => {
    if (!prev) return modsOf(p).map(k => PLAN_MODULE_LABELS[k]);
    const prevSet = new Set(modsOf(prev));
    return modsOf(p).filter(k => !prevSet.has(k)).map(k => PLAN_MODULE_LABELS[k]);
  };

  const defaultPlans = [
    { name: 'Inicial', price: 18000, aPrice: 14400, maxUsers: 3, mods: ['POS Táctil', 'Estadísticas', 'Control de Caja'] },
    { name: 'Profesional', price: 32000, aPrice: 25600, maxUsers: 10, popular: true, mods: ['Facturación ARCA', 'Proveedores', 'Cta. Corriente', 'Devoluciones', 'Gastos', 'Vencimientos', 'Notificaciones'] },
    { name: 'Premium', price: 45000, aPrice: 36000, maxUsers: 999, mods: ['CRM', 'E-commerce', 'Turnos', 'Financiero', 'Pedidos Auto', 'WhatsApp', 'Dashboard Live'] },
  ];

  return (
    <div className="min-h-screen bg-navy text-ivory">

      {/* ═══ NAVBAR ═══ */}
      <nav className="sticky top-0 z-50 bg-navy/95 backdrop-blur-sm border-b border-gold/10">
        <div className="flex items-center justify-between px-6 py-3 max-w-6xl mx-auto">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-gold/15 border border-gold/30 rounded-lg flex items-center justify-center"><Store className="w-3.5 h-3.5 text-gold" /></div>
            <span className="font-bold text-ivory text-xs">Sistema Modular</span>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <Link href="#planes" className="text-xs text-ivory/50 hover:text-ivory transition-colors hidden sm:inline">Planes</Link>
            <Link href="#modulos" className="text-xs text-ivory/50 hover:text-ivory transition-colors hidden sm:inline">Módulos</Link>
            <Link href="/pos-por-rubro" className="text-xs text-ivory/50 hover:text-ivory transition-colors hidden sm:inline">Rubros</Link>
            <Link href="#faq" className="text-xs text-ivory/50 hover:text-ivory transition-colors hidden sm:inline">FAQ</Link>
            <Link href="/login" className="text-xs text-ivory/50 hover:text-ivory transition-colors">Ingresar</Link>
            <Link href="/signup" className="text-xs font-semibold bg-gold hover:bg-gold-light text-navy px-3.5 py-1.5 rounded-lg transition-colors">Registrarse</Link>
          </div>
        </div>
      </nav>

      {/* ═══ HERO ═══ */}
      <section className="max-w-3xl mx-auto px-6 pt-16 sm:pt-24 pb-12 text-center">
        <p className="text-sm text-gold font-semibold mb-4 tracking-wide">SISTEMA DE GESTIÓN PARA COMERCIOS</p>
        <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-ivory leading-tight mb-4">
          Gestioná tu comercio<br /><span className="text-gold">como un profesional</span>
        </h1>
        <p className="text-base text-ivory/40 max-w-xl mx-auto mb-8">
          POS, inventario, facturación ARCA, cuenta corriente y más. Todo lo que necesitás para hacer crecer tu negocio, en un solo lugar.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
          <Link href="/signup"
            className="flex items-center gap-2 px-8 py-3 bg-gold hover:bg-gold-light text-navy font-bold rounded-xl transition-colors shadow-xl shadow-gold/20 text-sm w-full sm:w-auto justify-center">
            Comenzar gratis <ArrowRight className="w-4 h-4" />
          </Link>
          <Link href="/login"
            className="flex items-center gap-2 px-8 py-3 bg-white/5 hover:bg-white/10 border border-gold/15 text-ivory font-medium rounded-xl transition-colors text-sm w-full sm:w-auto justify-center">
            <MonitorPlay className="w-4 h-4" /> Probar demo
          </Link>
        </div>
        <p className="text-xs text-ivory/30 mt-4">Sin tarjeta de crédito · Primer mes gratis · Cancelá cuando quieras</p>
      </section>

      {/* ═══ TYPEWRITER HERO ═══ */}
      <HeroTypewriter />

      {/* ═══ BENTO GRID ═══ */}
      <BentoGrid />

      {/* ═══ ROI CALCULATOR ═══ */}
      <RoiCalculator />

      {/* ═══ PRICING ═══ */}
      <section id="planes" className="max-w-5xl mx-auto px-4 pb-20">
        <div className="text-center mb-8">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">Elegí tu plan</h2>
          <p className="text-sm text-ivory/40">Sin costos ocultos. Cambiá de plan cuando quieras.</p>
          <div className="inline-flex items-center gap-1 bg-white/5 border border-gold/10 rounded-full p-1 mt-6">
            <button onClick={() => setBilling('monthly')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all ${billing === 'monthly' ? 'bg-gold text-navy' : 'text-ivory/40 hover:text-ivory/70'}`}>Mensual</button>
            <button onClick={() => setBilling('annual')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1 ${billing === 'annual' ? 'bg-gold text-navy' : 'text-ivory/40 hover:text-ivory/70'}`}>
              Anual <span className={`text-[9px] px-1 py-0.5 rounded-full ${billing === 'annual' ? 'bg-navy/30 text-navy' : 'bg-green-500/10 text-green-400'}`}>-20%</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 text-gold animate-spin" /></div>
        ) : plans.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            {plans.map((plan, idx) => {
              const price = billing === 'monthly' ? plan.monthlyPrice : plan.annualPrice;
              const pop = idx === 1;
              const prev = idx > 0 ? plans[idx - 1] : null;
              const nmods = newMods(plan, prev);
              const saving = Math.round((plan.monthlyPrice * 12 - plan.annualPrice * 12));

              return (
                <div key={plan.id} className={`bg-navy-light border ${pop ? 'border-gold/30 shadow-xl shadow-gold/5' : 'border-gold/10'} rounded-2xl p-5 flex flex-col ${pop ? 'md:-mt-2 md:mb-2' : ''}`}>
                  {pop && <div className="text-center mb-3"><span className="inline-block bg-gold text-navy text-[10px] font-bold px-3 py-1 rounded-full">Más popular</span></div>}
                  <div className="text-center mb-4">
                    <p className="text-xs text-ivory/40 uppercase tracking-wider mb-1">{plan.name}</p>
                    <div className="flex items-baseline justify-center gap-0.5">
                      <span className="text-3xl font-extrabold text-ivory">{fmt(price)}</span>
                      <span className="text-xs text-ivory/40">/mes</span>
                    </div>
                    {billing === 'annual' && saving > 0 && <p className="text-[10px] text-green-400 mt-1">Ahorrás {fmt(saving)}/año</p>}
                    {idx === 0 && <p className="text-[10px] text-green-400/60 mt-1">Primer mes GRATIS</p>}
                    <p className="text-[11px] text-ivory/30 mt-2">{plan.maxUsers >= 999 ? 'Usuarios ilimitados' : `Hasta ${plan.maxUsers} usuarios`}</p>
                  </div>
                  <div className="flex-1 space-y-1.5 mb-4">
                    {idx === 0 ? (
                      nmods.map(m => <div key={m} className="flex items-center gap-2 text-xs"><Check className="w-3 h-3 text-green-400 flex-shrink-0" /><span className="text-ivory/70">{m}</span></div>)
                    ) : (
                      <>
                        <p className="text-[10px] text-ivory/25 uppercase tracking-wider font-semibold">Todo lo del Plan {prev?.name} +</p>
                        {nmods.map(m => <div key={m} className="flex items-center gap-2 text-xs"><Check className="w-3 h-3 text-gold flex-shrink-0" /><span className="text-ivory/70">{m}</span></div>)}
                      </>
                    )}
                  </div>
                  <Link href={`/signup?plan=${plan.id}`}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all ${pop ? 'bg-gold hover:bg-gold-light text-navy' : 'bg-white/5 hover:bg-white/10 border border-gold/10 text-ivory'}`}>
                    {idx === 0 ? 'Comenzar gratis' : 'Elegir plan'} <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            {defaultPlans.map((p, idx) => {
              const price = billing === 'monthly' ? p.price : p.aPrice;
              const pop = (p as any).popular;
              const saving = Math.round((p.price * 12 - p.aPrice * 12));
              return (
                <div key={p.name} className={`bg-navy-light border ${pop ? 'border-gold/30 shadow-xl shadow-gold/5' : 'border-gold/10'} rounded-2xl p-5 flex flex-col ${pop ? 'md:-mt-2 md:mb-2' : ''}`}>
                  {pop && <div className="text-center mb-3"><span className="inline-block bg-gold text-navy text-[10px] font-bold px-3 py-1 rounded-full">Más popular</span></div>}
                  <div className="text-center mb-4">
                    <p className="text-xs text-ivory/40 uppercase tracking-wider mb-1">{p.name}</p>
                    <div className="flex items-baseline justify-center gap-0.5">
                      <span className="text-3xl font-extrabold text-ivory">{fmt(price)}</span>
                      <span className="text-xs text-ivory/40">/mes</span>
                    </div>
                    {billing === 'annual' && saving > 0 && <p className="text-[10px] text-green-400 mt-1">Ahorrás {fmt(saving)}/año</p>}
                    {idx === 0 && <p className="text-[10px] text-green-400/60 mt-1">Primer mes GRATIS</p>}
                    <p className="text-[11px] text-ivory/30 mt-2">{p.maxUsers >= 999 ? 'Usuarios ilimitados' : `Hasta ${p.maxUsers} usuarios`}</p>
                  </div>
                  <div className="flex-1 space-y-1.5 mb-4">
                    {idx === 0 ? (
                      p.mods.map(m => <div key={m} className="flex items-center gap-2 text-xs"><Check className="w-3 h-3 text-green-400 flex-shrink-0" /><span className="text-ivory/70">{m}</span></div>)
                    ) : (
                      <>
                        <p className="text-[10px] text-ivory/25 uppercase tracking-wider font-semibold">Todo lo del Plan {idx === 1 ? 'Inicial' : 'Profesional'} +</p>
                        {p.mods.map(m => <div key={m} className="flex items-center gap-2 text-xs"><Check className="w-3 h-3 text-gold flex-shrink-0" /><span className="text-ivory/70">{m}</span></div>)}
                      </>
                    )}
                  </div>
                  <Link href={`/signup?plan=${p.name.toLowerCase()}`}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all ${pop ? 'bg-gold hover:bg-gold-light text-navy' : 'bg-white/5 hover:bg-white/10 border border-gold/10 text-ivory'}`}>
                    {idx === 0 ? 'Comenzar gratis' : 'Elegir plan'} <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              );
            })}
          </div>
        )}

        <p className="text-center mt-6 text-xs text-ivory/25">
          ¿Necesitás algo a medida? <a href={SALES_CTA} target="_blank" rel="noopener noreferrer" className="text-gold hover:text-gold-light transition-colors font-medium">Hablanos</a>
        </p>
      </section>

      {/* ═══ MÓDULOS ═══ */}
      <section id="modulos" className="max-w-5xl mx-auto px-4 pb-20">
        <div className="text-center mb-8">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">Todo lo que incluye</h2>
          <p className="text-sm text-ivory/40">Más de 20 módulos integrados en una sola plataforma</p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {[
            { i: Package, t: 'POS & Ventas', s: 'Pantalla táctil, descuentos' },
            { i: BarChart3, t: 'Estadísticas', s: 'KPIs, tendencias, ranking' },
            { i: Wallet, t: 'Caja', s: 'Apertura, cierre, arqueo' },
            { i: Receipt, t: 'Facturación ARCA', s: 'Factura A/B/C, remitos' },
            { i: Truck, t: 'Proveedores', s: 'Órdenes de compra' },
            { i: DollarSign, t: 'Gastos', s: 'Egresos por categoría' },
            { i: ClipboardList, t: 'Cotizaciones', s: 'Presupuestos' },
            { i: RotateCcw, t: 'Devoluciones', s: 'Reposición de stock' },
            { i: UserRound, t: 'CRM', s: 'Clientes, historial' },
            { i: CreditCard, t: 'Cta. Corriente', s: 'Ventas a crédito' },
            { i: TrendingUp, t: 'Financiero', s: 'P&L, flujo de caja' },
            { i: ShoppingBag, t: 'Pedidos Auto', s: 'Sugerencias por stock' },
            { i: Bell, t: 'Notificaciones', s: 'Stock bajo, resúmenes' },
            { i: ScanLine, t: 'Escáner', s: 'Código de barras' },
            { i: Globe, t: 'E-commerce', s: 'Tiendanube, ML' },
            { i: CalendarCheck, t: 'Turnos', s: 'Agenda, recordatorios' },
            { i: Smartphone, t: 'App Móvil PWA', s: 'Funciona offline' },
            { i: Radio, t: 'Dashboard Live', s: 'KPIs en TV/monitor' },
            { i: MessageCircle, t: 'WhatsApp', s: 'Avisos automáticos' },
            { i: Clock, t: 'Vencimientos', s: 'Lotes, alertas' },
            { i: ShieldCheck, t: 'Auditoría', s: 'Registro de cambios' },
            { i: Users, t: 'Multi-usuario', s: 'Roles y permisos' },
          ].map(m => (
            <div key={m.t} className="bg-navy-light border border-gold/10 hover:border-gold/20 rounded-xl p-3.5 transition-all group">
              <m.i className="w-4 h-4 text-gold/60 group-hover:text-gold transition-colors mb-2" />
              <p className="text-xs font-semibold text-ivory">{m.t}</p>
              <p className="text-[10px] text-ivory/40 leading-relaxed mt-0.5">{m.s}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ═══ POR RUBRO ═══ */}
      <section className="max-w-5xl mx-auto px-4 pb-20">
        <div className="text-center mb-8">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">Para cada tipo de comercio</h2>
          <p className="text-sm text-ivory/40">Sistema Modular se adapta a cualquier rubro</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { t: 'Almacén / Kiosco', d: 'Control de stock por vencimiento, POS rápido, cuenta corriente para clientes del barrio.' },
            { t: 'Verdulería / Carnicería', d: 'Pesaje integrado, lotes con vencimiento, impresión de ticket con detalle.' },
            { t: 'Tienda de Ropa', d: 'Talles y colores, código de barras, CRM con historial de compras por cliente.' },
            { t: 'Ferretería', d: 'Miles de SKUs, búsqueda rápida, cuenta corriente para contratistas.' },
            { t: 'Farmacia / Perfumería', d: 'Control de vencimientos por lote, obra social, doble precio (contado/lista).' },
            { t: 'Librería / Juguetería', d: 'Estacionalidad, cotizaciones para escuelas y empresas, e-commerce.' },
          ].map(r => (
            <div key={r.t} className="bg-navy-light border border-gold/10 rounded-xl p-5 hover:border-gold/20 transition-all">
              <h3 className="text-sm font-semibold text-ivory mb-2">{r.t}</h3>
              <p className="text-xs text-ivory/40 leading-relaxed">{r.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ═══ POR QUÉ ═══ */}
      <section className="max-w-5xl mx-auto px-4 pb-20">
        <div className="text-center mb-8">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">¿Por qué Sistema Modular?</h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { i: ShieldCheck, t: 'Datos seguros', d: 'Cada comercio aislado. Backups diarios.' },
            { i: Smartphone, t: 'Offline', d: 'POS funciona sin internet.' },
            { i: Receipt, t: 'ARCA incluido', d: 'Factura electrónica sin costo extra.' },
            { i: TrendingUp, t: 'Reportes', d: 'KPIs en tiempo real.' },
          ].map(x => (
            <div key={x.t} className="text-center p-4">
              <x.i className="w-6 h-6 text-gold/60 mx-auto mb-2" />
              <p className="text-xs font-semibold text-ivory">{x.t}</p>
              <p className="text-[10px] text-ivory/40 mt-1">{x.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ═══ FAQ ═══ */}
      <section id="faq" className="max-w-2xl mx-auto px-4 pb-20">
        <div className="text-center mb-8">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory mb-2">Preguntas Frecuentes</h2>
        </div>
        <div className="space-y-2">
          {FAQS.map((faq, idx) => (
            <div key={idx} className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
              <button onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                className="w-full flex items-center justify-between px-5 py-3.5 text-left hover:bg-white/3 transition-colors">
                <span className="text-sm font-medium text-ivory pr-4">{faq.q}</span>
                {openFaq === idx ? <ChevronUp className="w-4 h-4 text-gold flex-shrink-0" /> : <ChevronDown className="w-4 h-4 text-ivory/30 flex-shrink-0" />}
              </button>
              {openFaq === idx && <div className="px-5 pb-4"><p className="text-sm text-ivory/50 leading-relaxed">{faq.a}</p></div>}
            </div>
          ))}
        </div>
      </section>

      {/* ═══ CTA ═══ */}
      <section className="max-w-3xl mx-auto px-4 pb-20">
        <div className="bg-gradient-to-r from-gold/10 via-gold/5 to-gold/10 border border-gold/20 rounded-2xl p-8 sm:p-10 text-center">
          <h2 className="text-xl sm:text-2xl font-extrabold text-ivory mb-2">¿Listo para empezar?</h2>
          <p className="text-sm text-ivory/50 mb-6">Probá gratis. Sin tarjeta. Sin compromiso.</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href="/signup" className="flex items-center justify-center gap-2 px-8 py-3 bg-gold hover:bg-gold-light text-navy font-bold rounded-xl transition-colors shadow-xl shadow-gold/20 text-sm">
              Crear cuenta gratis <ArrowRight className="w-4 h-4" />
            </Link>
            <Link href="/login" className="flex items-center justify-center gap-2 px-8 py-3 bg-white/5 hover:bg-white/10 border border-gold/15 text-ivory font-medium rounded-xl transition-colors text-sm">
              <MonitorPlay className="w-4 h-4" /> Probar demo
            </Link>
          </div>
        </div>
      </section>

      {/* ═══ FOOTER ═══ */}
      <footer className="border-t border-gold/10 bg-navy-light">
        <div className="max-w-5xl mx-auto px-4 py-10">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <div className="w-7 h-7 bg-gold/15 border border-gold/30 rounded-lg flex items-center justify-center"><Store className="w-3.5 h-3.5 text-gold" /></div>
                <span className="font-bold text-ivory text-xs">Sistema Modular</span>
              </div>
              <p className="text-[10px] text-ivory/30 leading-relaxed">Plataforma de gestión integral para comercios argentinos.</p>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-ivory/60 mb-3">Producto</h4>
              <ul className="space-y-1.5">
                <li><Link href="/pricing" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">Planes</Link></li>
                <li><Link href="#modulos" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">Módulos</Link></li>
                <li><Link href="/pos-por-rubro" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">POS por Rubro</Link></li>
                <li><Link href="/login" className="text-[11px] text-ivory/30 hover:text-ivory/60 transition-colors">Demo</Link></li>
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
                <li><a href={SALES_CTA} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[11px] text-gold hover:text-gold-light transition-colors"><MessageCircle className="w-3 h-3" /> WhatsApp</a></li>
              </ul>
            </div>
          </div>
          <div className="border-t border-gold/5 mt-8 pt-5 text-center">
            <p className="text-[10px] text-ivory/15">© {new Date().getFullYear()} Sistema Modular. Hecho en Argentina por <a href="https://helmdevs.framer.website/" target="_blank" rel="noopener noreferrer" className="text-gold hover:text-gold-light transition-colors font-medium">Helm devs</a></p>
          </div>
        </div>
      </footer>
    </div>
  );
}
