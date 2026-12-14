'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check, ArrowRight, ChevronDown, MessageCircle,
  Smartphone, Tablet, Laptop, ShieldCheck, Receipt,
  TrendingUp, ShoppingCart, Package, Wallet, Users,
  Truck, FileText, Calendar, Radio, WifiOff,
  CreditCard, ClipboardList, RotateCcw, Sparkles,
  CheckCircle2, Phone, Mail, MapPin, Menu, X, Sun, Moon,
} from 'lucide-react';
import BrandLogo from '@/components/ui/BrandLogo';
import { useTheme } from '@/context/ThemeContext';
import BankTransferModal from '@/components/billing/BankTransferModal';
import CustomPlanBuilder from '@/components/billing/CustomPlanBuilder';
import ScreenshotsShowcase from '@/components/landing/ScreenshotsShowcase';
import {
  DEFAULT_PRICING,
  buildPlanTiers,
  fetchLivePricing,
  PlanTierUI,
  PlatformPricingData,
} from '@/lib/plan-catalog';

interface PublicPlan {
  id: string;
  name: string;
  description: string | null;
  monthlyPrice: number;
  annualPrice: number;
  maxUsers: number;
  isDefault: boolean;
  hasPOS: boolean;
  hasBilling: boolean;
  hasStats: boolean;
  hasCashRegister: boolean;
  hasSuppliers: boolean;
  hasExpenses: boolean;
  hasQuotes: boolean;
  hasReturns: boolean;
  hasCRM: boolean;
  hasCreditAccount: boolean;
  hasFinancialReports: boolean;
  hasAutoPurchases: boolean;
  hasNotifications: boolean;
  hasBarcodeScanner: boolean;
  hasAppointments: boolean;
  hasLiveDashboard: boolean;
  hasExpiry: boolean;
}

const SALES_WA = 'https://wa.me/5491178149813?text=Hola%2C%20quiero%20conocer%20los%20planes%20de%20Sistema%20Modular';

const MODULE_SECTIONS = [
  {
    area: 'Ventas, Caja y Pedidos',
    items: [
      {
        icon: ShoppingCart,
        title: 'Punto de Venta (POS) y Promociones',
        desc: 'Cobrá con efectivo, tarjeta o transferencia, calculá el vuelto en segundos y acumulá varias promociones en un mismo ticket.',
      },
      {
        icon: Wallet,
        title: 'Control de Caja',
        desc: 'Apertura y cierre de turno con arqueo automático, registro de ingresos/retiros y alerta preventiva si intentás cobrar con la caja cerrada.',
      },
      {
        icon: Receipt,
        title: 'Carta Digital QR y Monitor de Pedidos',
        desc: 'Publicá tu menú con fotos y precios por QR. Configurá si trabajás con mesas, retiro o delivery, y gestioná los pedidos en un tablero de cocina independiente.',
      },
      {
        icon: RotateCcw,
        title: 'Devoluciones y Presupuestos',
        desc: 'Registrá devoluciones reponiendo el stock al instante y armá cotizaciones formales listas para convertir en venta.',
      },
    ],
  },
  {
    area: 'Inventario, Compras y Vencimientos',
    items: [
      {
        icon: Package,
        title: 'Inventario, Categorías e Insumos Internos',
        desc: 'Controlá stock por SKU, separá productos de venta de insumos de uso interno, actualizá precios masivamente por porcentaje e importá desde Excel.',
      },
      {
        icon: Truck,
        title: 'Proveedores, Compras y Reposición',
        desc: 'Cargá órdenes de compra con historial anual por proveedor, escaneá facturas con OCR y generá pedidos automáticos cuando un producto llega al stock mínimo.',
      },
      {
        icon: Calendar,
        title: 'Control de Vencimientos y Lotes',
        desc: 'Seguimiento FIFO de lotes con alertas anticipadas para vender primero lo próximo a vencer y evitar pérdidas de mercadería.',
      },
    ],
  },
  {
    area: 'Clientes, Abonos y Agenda',
    items: [
      {
        icon: Users,
        title: 'CRM de Clientes y Cuenta Corriente',
        desc: 'Guardá datos, historial completo de compras, límites de crédito, saldos pendientes y cobros parciales sin perder el seguimiento.',
      },
      {
        icon: ClipboardList,
        title: 'Abonos, Planes y Control de Asistencias',
        desc: 'Creá planes reutilizables (mensuales, trimestrales o pase libre), controlá vencimientos, enviá recordatorios por WhatsApp y registrá check-ins diarios.',
      },
      {
        icon: Calendar,
        title: 'Turnos y Agenda Visual',
        desc: 'Calendario diario y semanal con franjas libres y ocupadas: hacé clic en un horario para agendar cliente, servicio, duración y profesional.',
      },
    ],
  },
  {
    area: 'Facturación, Finanzas y Control',
    items: [
      {
        icon: FileText,
        title: 'Facturación Electrónica ARCA / AFIP',
        desc: 'Emití Facturas B y C con CAE oficial desde tu propio CUIT y punto de venta, con cola de reintentos automática si ARCA tiene demoras.',
      },
      {
        icon: TrendingUp,
        title: 'Gastos, Estadísticas y Reportes Financieros',
        desc: 'Registrá egresos operativos y consultá rentabilidad real, márgenes, flujo de caja y evolución de ventas desde cualquier dispositivo.',
      },
      {
        icon: ShieldCheck,
        title: 'Empleados, PIN, WhatsApp y Auditoría',
        desc: 'Definí roles y acceso rápido por PIN de 4 dígitos, enviá comprobantes por WhatsApp y revisá el historial de cada acción del equipo.',
      },
    ],
  },
];

const RUBROS = [
  { name: 'Kioscos y Almacenes', desc: 'Caja rápida, stock y vencimientos', href: '/pos/kiosco' },
  { name: 'Ferreterías y Bazares', desc: 'Miles de SKU, presupuestos y cta. cte.', href: '/pos/ferreteria' },
  { name: 'Tiendas y Showrooms', desc: 'POS desde tablet/celular y cambios', href: '/pos/indumentaria' },
  { name: 'Peluquerías y Estética', desc: 'Agenda de turnos + venta de productos', href: '/pos/peluqueria' },
  { name: 'Librerías y Regalerías', desc: 'Importación Excel y facturación ARCA', href: '/pos/libreria' },
  { name: 'Pet Shops y Dietéticas', desc: 'Control de lotes, clientes y reposición', href: '/pos/petshop' },
];

const FAQS = [
  {
    q: '¿Funciona en celular, tablet y computadora?',
    a: 'Sí. Es una aplicación web progresiva (PWA) pensada para todos los dispositivos. Podés usarla en el navegador o instalarla en la pantalla de inicio de tu Android, iPhone, tablet o PC sin pasar por tiendas.',
  },
  {
    q: '¿Cómo funciona la facturación electrónica ARCA / AFIP?',
    a: 'Cargás tu CUIT, Punto de Venta y certificado desde Configuración. Emitís Facturas A, B y C con CAE real y Notas de Crédito. Si ARCA se cae momentáneamente, el sistema reintenta solo.',
  },
  {
    q: '¿Puedo empezar con pocos módulos y sumar después?',
    a: 'Exactamente esa es la idea. Pagás solo por el plan o los módulos que tu comercio necesita hoy, y podés activar o desactivar herramientas en cualquier momento sin perder tus datos.',
  },
  {
    q: '¿Puedo tener varios empleados usando el sistema a la vez?',
    a: 'Sí. Cada empleado tiene su propio usuario o PIN de 4 dígitos para mostrador, con permisos controlados y registro de auditoría de cada venta o movimiento.',
  },
];

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

function planFeatures(p: PublicPlan): string[] {
  const list: string[] = [
    p.maxUsers >= 999 ? 'Usuarios ilimitados' : `Hasta ${p.maxUsers} usuarios`,
    'Celular, Tablet y PC (PWA instalable)',
  ];
  if (p.hasPOS) list.push('Punto de Venta + Modo Offline');
  if (p.hasCashRegister) list.push('Control de Caja por turno');
  if (p.hasBilling) list.push('Facturación ARCA / AFIP (A, B, C y NC)');
  if (p.hasStats) list.push('Estadísticas y exportación Excel');
  if (p.hasSuppliers) list.push('Proveedores y Compras');
  if (p.hasCRM) list.push('Clientes (CRM)');
  if (p.hasCreditAccount) list.push('Cuenta Corriente (Fiado)');
  if (p.hasExpenses) list.push('Control de Gastos');
  if (p.hasQuotes) list.push('Presupuestos y Cotizaciones');
  if (p.hasReturns) list.push('Devoluciones');
  if (p.hasAppointments) list.push('Turnos y Agenda');
  if (p.hasExpiry) list.push('Alertas de Vencimientos');
  if (p.hasLiveDashboard) list.push('Panel en Vivo para dueños');
  return list;
}

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [livePricing, setLivePricing] = useState<PlatformPricingData>(DEFAULT_PRICING);
  const [activeModuleTab, setActiveModuleTab] = useState<number>(0);
  const [billing, setBilling] = useState<'monthly' | 'annual'>('monthly');
  const [selectedPlanForPay, setSelectedPlanForPay] = useState<PlanTierUI | null>(null);
  const [selectedCustomModules, setSelectedCustomModules] = useState<string[] | undefined>(undefined);
  const [showCustomBuilder, setShowCustomBuilder] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenu, setMobileMenu] = useState(false);

  useEffect(() => {
    fetchLivePricing().then(setLivePricing);
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
    fetch(`${apiBase}/plans/public`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setPlans(data);
      })
      .catch(() => { /* fallback handled gracefully */ });
  }, []);

  const fixedTiers = buildPlanTiers(livePricing).filter((t) => t.key !== 'CUSTOM');
  const customBasePrice =
    billing === 'monthly'
      ? livePricing.plans.CUSTOM_BASE
      : Math.round(livePricing.plans.CUSTOM_BASE * 0.8);

  return (
    <div className="min-h-screen bg-navy text-ivory overflow-x-hidden">
      {/* ═══ NAVBAR ═══ */}
      <header className="sticky top-0 z-50 bg-navy/80 backdrop-blur-xl border-b border-ivory/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="hover:opacity-95 transition-opacity">
            <BrandLogo size="sm" showText />
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm text-ivory/65">
            <a href="#modulos" className="hover:text-ivory transition-colors">Módulos</a>
            <a href="#planes" className="hover:text-ivory transition-colors">Planes</a>
            <a href="#faq" className="hover:text-ivory transition-colors">FAQ</a>
          </nav>

          <div className="hidden md:flex items-center gap-2.5">
            <button
              onClick={(e) => toggleTheme(e)}
              title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="p-2 rounded-xl text-ivory/60 hover:text-gold hover:bg-ivory/5 transition-all active:scale-90"
              aria-label="Cambiar tema"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Link
              href="/login"
              className="text-sm font-medium text-ivory/75 hover:text-ivory px-3.5 py-2 rounded-xl hover:bg-ivory/5 transition-colors"
            >
              Ingresar
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center gap-1.5 text-sm font-semibold bg-gold hover:bg-gold-light text-navy px-4 py-2 rounded-xl transition-all shadow-lg shadow-gold/20 active:scale-95"
            >
              Empezar gratis
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="md:hidden flex items-center gap-1">
            <button
              onClick={(e) => toggleTheme(e)}
              className="p-2 rounded-xl text-ivory/70 hover:text-gold hover:bg-ivory/5 active:scale-90 transition-all"
              aria-label="Cambiar tema"
            >
              {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button
              onClick={() => setMobileMenu((v) => !v)}
              className="p-2 rounded-xl text-ivory/70 hover:text-ivory hover:bg-ivory/5"
              aria-label="Menú"
            >
              {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {mobileMenu && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="md:hidden border-t border-ivory/10 bg-navy-light overflow-hidden"
            >
              <div className="px-4 py-4 flex flex-col gap-2 text-sm">
                <a href="#dispositivos" onClick={() => setMobileMenu(false)} className="px-3 py-2 rounded-lg text-ivory/80 hover:bg-ivory/5">Dispositivos</a>
                <a href="#modulos" onClick={() => setMobileMenu(false)} className="px-3 py-2 rounded-lg text-ivory/80 hover:bg-ivory/5">Módulos</a>
                <a href="#planes" onClick={() => setMobileMenu(false)} className="px-3 py-2 rounded-lg text-ivory/80 hover:bg-ivory/5">Planes</a>
                <Link href="/pos-por-rubro" onClick={() => setMobileMenu(false)} className="px-3 py-2 rounded-lg text-ivory/80 hover:bg-ivory/5">Rubros</Link>
                <a href="#faq" onClick={() => setMobileMenu(false)} className="px-3 py-2 rounded-lg text-ivory/80 hover:bg-ivory/5">FAQ</a>
                <div className="grid grid-cols-2 gap-2 pt-3 mt-1 border-t border-ivory/10">
                  <Link href="/login" className="text-center py-2.5 rounded-xl bg-ivory/5 text-ivory font-medium">Ingresar</Link>
                  <Link href="/signup" className="text-center py-2.5 rounded-xl bg-gold text-navy font-semibold">Empezar gratis</Link>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* ═══ HERO ═══ */}
      <section className="relative pt-16 pb-20 sm:pt-24 sm:pb-28 bg-grid-subtle">
        {/* Ambient glow */}
        <div
          aria-hidden
          className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[720px] h-[420px] rounded-full bg-gold/10 blur-[120px]"
        />

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-3xl mx-auto text-center">
            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.06 }}
              className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-ivory leading-[1.08]"
            >
              El sistema modular que se adapta a{' '}
              <span className="text-gradient">tu negocio</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.12 }}
              className="mt-5 text-base sm:text-lg text-ivory/60 max-w-2xl mx-auto leading-relaxed"
            >
              Vendé, facturá en ARCA, controlá stock, caja y clientes desde cualquier dispositivo.
              Activá solo los módulos que tu comercio necesita y crecé sin cambiar de sistema.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.18 }}
              className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3"
            >
              <Link
                href="/signup"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm shadow-xl shadow-gold/20 transition-all hover:-translate-y-0.5"
              >
                Crear mi comercio gratis
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/login"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-navy-light hover:bg-navy-muted border border-ivory/15 text-ivory font-semibold text-sm transition-all"
              >
                Ingresar al sistema
              </Link>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: 0.25 }}
              className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-ivory/45"
            >
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Sin tarjeta de crédito</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Instalable en el celular (PWA)</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Soporte en Argentina</span>
            </motion.div>
          </div>

          {/* ── CAPTURAS REALES DEL SOFTWARE CON LIGHTBOX Y ZOOM ── */}
          <ScreenshotsShowcase />
        </div>
      </section>

      {/* ═══ MÓDULOS Y VENTAJAS (ORGANIZADOS POR PESTAÑAS DE GRUPO) ═══ */}
      <section id="modulos" className="py-20 bg-navy-light/40 border-y border-ivory/5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-ivory tracking-tight">
              Qué módulos incluye el sistema
            </h2>
            <p className="mt-3 text-sm sm:text-base text-ivory/55">
              Elegí un área para explorar sus herramientas. Cada módulo trabaja integrado y podés activar solo los que tu negocio necesita.
            </p>
          </div>

          {/* Selector de grupo */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {MODULE_SECTIONS.map((sec, idx) => {
              const active = activeModuleTab === idx;
              return (
                <button
                  key={sec.area}
                  type="button"
                  onClick={() => setActiveModuleTab(idx)}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all ${
                    active
                      ? 'bg-gold text-navy border-gold shadow-lg shadow-gold/20'
                      : 'bg-navy border-ivory/15 text-ivory/65 hover:text-ivory hover:border-gold/35'
                  }`}
                >
                  {sec.area}
                </button>
              );
            })}
          </div>

          {/* Tarjetas del grupo activo */}
          {(() => {
            const currentGroup = MODULE_SECTIONS[activeModuleTab] ?? MODULE_SECTIONS[0];
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {currentGroup.items.map((m) => (
                  <div
                    key={m.title}
                    className="rounded-2xl bg-navy border border-ivory/10 hover:border-gold/30 p-5 flex items-start gap-4 transition-colors"
                  >
                    <div className="w-11 h-11 rounded-xl bg-gold/10 border border-gold/25 flex items-center justify-center flex-shrink-0">
                      <m.icon className="w-5 h-5 text-gold" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-ivory mb-1">{m.title}</h3>
                      <p className="text-xs sm:text-sm text-ivory/60 leading-relaxed">{m.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      </section>

      {/* ═══ PLANES DINÁMICOS ═══ */}
      <section id="planes" className="py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-ivory tracking-tight">
              Elegí tu plan y escalá cuando quieras
            </h2>
            <p className="mt-3 text-sm sm:text-base text-ivory/55">
              Precios en pesos argentinos, sin comisiones por venta. Podés sumar módulos individuales a medida.
            </p>

            {/* Billing toggle */}
            <div className="mt-6 inline-flex items-center p-1 rounded-full bg-navy-light border border-ivory/10">
              {(['monthly', 'annual'] as const).map((period) => (
                <button
                  key={period}
                  onClick={() => setBilling(period)}
                  className={`relative px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    billing === period ? 'text-navy' : 'text-ivory/60 hover:text-ivory'
                  }`}
                >
                  {billing === period && (
                    <motion.span
                      layoutId="billingPill"
                      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                      className="absolute inset-0 bg-gold rounded-full"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    {period === 'monthly' ? 'Mensual' : 'Anual'}
                    {period === 'annual' && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${billing === 'annual' ? 'bg-navy/20 text-navy' : 'bg-emerald-500/15 text-emerald-400'}`}>
                        -20%
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 4 Planes fijos perfectamente balanceados */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            {fixedTiers.map((plan, idx) => {
              const featured = Boolean(plan.recommended);
              const price = billing === 'monthly' ? plan.monthlyPrice : plan.annualPrice;
              return (
                <motion.div
                  key={plan.key}
                  variants={fadeUp}
                  initial="hidden"
                  whileInView="visible"
                  viewport={{ once: true }}
                  transition={{ duration: 0.4, delay: idx * 0.06 }}
                  className={`relative rounded-2xl p-5 flex flex-col justify-between transition-all ${
                    featured
                      ? 'bg-navy-light border-2 border-gold/55 shadow-2xl shadow-gold/10 lg:-translate-y-1.5'
                      : 'bg-navy-light/70 border border-ivory/10 hover:border-ivory/25'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <h3 className="text-base font-extrabold text-ivory">Plan {plan.name}</h3>
                      {featured && (
                        <span className="text-[10px] font-extrabold uppercase tracking-wider bg-gold text-navy px-2.5 py-0.5 rounded-full">
                          Recomendado
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ivory/50 min-h-[36px]">{plan.description}</p>

                    <div className="my-4 pb-4 border-b border-ivory/10">
                      <span className="text-2xl sm:text-3xl font-extrabold text-ivory tabular-nums">{fmtARS(price)}</span>
                      <span className="text-xs text-ivory/45"> / mes</span>
                      {billing === 'annual' && (
                        <p className="text-[11px] text-emerald-400 mt-1">
                          Facturado anual ({fmtARS(price * 12)}/año)
                        </p>
                      )}
                    </div>

                    <ul className="space-y-2 mb-6">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-2 text-xs text-ivory/75">
                          <Check className="w-3.5 h-3.5 text-gold flex-shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomModules(undefined);
                      setSelectedPlanForPay(plan);
                    }}
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-extrabold transition-all ${
                      featured
                        ? 'bg-gold hover:bg-gold-light text-navy shadow-lg shadow-gold/20'
                        : 'bg-ivory/5 hover:bg-ivory/10 border border-ivory/10 text-ivory'
                    }`}
                  >
                    Contratar {plan.name}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              );
            })}
          </div>

          {/* 5to Plan: Personalizado centrado en ancho completo */}
          <div className="mt-6 rounded-2xl bg-gradient-to-r from-navy-light via-navy-light to-gold/10 border border-gold/30 p-6 flex flex-col md:flex-row items-center justify-between gap-5">
            <div className="text-center md:text-left max-w-2xl">
              <div className="inline-flex items-center gap-2 mb-1">
                <h3 className="text-lg font-extrabold text-ivory">Plan Personalizado</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-gold/15 border border-gold/30 text-gold text-[10px] font-bold uppercase">
                  Desde {fmtARS(customBasePrice)}/mes
                </span>
              </div>
              <p className="text-xs sm:text-sm text-ivory/60">
                ¿Necesitás una combinación puntual? Elegí módulo por módulo (POS, Pedidos Online, Facturación ARCA, Vendedores, Mesas, WhatsApp y más) y pagá solo por lo que usás.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCustomBuilder((v) => !v)}
              className="px-5 py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm inline-flex items-center gap-2 shrink-0 shadow-lg shadow-gold/20 transition-colors"
            >
              {showCustomBuilder ? 'Ocultar configurador' : 'Armar mi plan a medida'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {showCustomBuilder && (
            <div className="mt-5">
              <CustomPlanBuilder
                pricing={livePricing}
                billingCycle={billing === 'annual' ? 'ANNUAL' : 'MONTHLY'}
                ctaLabel="Contratar Plan Personalizado"
                onSelectCustomPlan={(modules, monthlyPrice) => {
                  setSelectedCustomModules(modules);
                  setSelectedPlanForPay({
                    key: 'CUSTOM',
                    name: 'Personalizado',
                    tagline: `${modules.length} módulo(s) elegidos`,
                    description: 'Plan armado a medida',
                    monthlyPrice,
                    annualPrice: Math.round(monthlyPrice * 0.8),
                    maxUsersLabel: modules.includes('hasHR') ? 'Hasta 6 vendedores' : '1 usuario',
                    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
                    features: [],
                  });
                }}
              />
            </div>
          )}

          <p className="text-center text-xs text-ivory/45 mt-6">
            Pagás por transferencia bancaria, subís el comprobante y tu cuenta queda creada y activa al instante.
          </p>
        </div>
      </section>

      {selectedPlanForPay && (
        <BankTransferModal
          mode="signup"
          plan={selectedPlanForPay}
          customModules={selectedCustomModules}
          billingCycle={billing === 'annual' ? 'ANNUAL' : 'MONTHLY'}
          onClose={() => setSelectedPlanForPay(null)}
        />
      )}

      {/* ═══ FAQ ═══ */}
      <section id="faq" className="py-20 border-t border-ivory/5">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory">Preguntas frecuentes</h2>
          </div>

          <div className="space-y-3">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="rounded-2xl bg-navy-light border border-ivory/10 overflow-hidden">
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between text-left gap-4"
                  >
                    <span className="text-sm font-semibold text-ivory">{item.q}</span>
                    <ChevronDown className={`w-4 h-4 text-gold flex-shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.22 }}
                        className="overflow-hidden"
                      >
                        <p className="px-5 pb-4 text-xs sm:text-sm text-ivory/60 leading-relaxed">{item.a}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══ CTA FINAL ═══ */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 pb-20">
        <div className="relative rounded-3xl bg-gradient-to-br from-navy-light via-navy-muted/60 to-navy-light border border-gold/25 p-8 sm:p-12 text-center overflow-hidden">
          <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-96 h-48 bg-gold/15 blur-3xl rounded-full" />
          <h2 className="relative text-2xl sm:text-3xl font-extrabold text-ivory">
            Ordená tu negocio hoy mismo
          </h2>
          <p className="relative mt-2 text-sm text-ivory/60 max-w-lg mx-auto">
            Creá tu comercio en 2 minutos, probalo desde tu celular o PC y hablá con nosotros por WhatsApp para armar tu plan a medida.
          </p>
          <div className="relative mt-7 flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href="/signup"
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm shadow-xl shadow-gold/20 transition-all"
            >
              Crear cuenta gratis <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href={SALES_WA}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 font-semibold text-sm transition-all"
            >
              <MessageCircle className="w-4 h-4" /> Hablar por WhatsApp
            </a>
          </div>
        </div>
      </section>

      {/* ═══ FOOTER ═══ */}
      <footer className="border-t border-ivory/10 bg-navy">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <Link href="/" className="text-lg font-extrabold tracking-tight text-ivory hover:opacity-90 transition-opacity">
              Sistema Modular
            </Link>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ivory/55">
              <a href="#modulos" className="hover:text-ivory transition-colors">Módulos</a>
              <a href="#planes" className="hover:text-ivory transition-colors">Planes</a>
              <a href="#faq" className="hover:text-ivory transition-colors">FAQ</a>
              <a
                href={SALES_WA}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-ivory transition-colors"
              >
                WhatsApp
              </a>
              <a
                href="mailto:consultas@helmdevs.com.ar"
                className="hover:text-ivory transition-colors"
              >
                consultas@helmdevs.com.ar
              </a>
              <a
                href="https://helmdevs.com.ar"
                target="_blank"
                rel="noopener noreferrer"
                className="text-ivory font-semibold hover:text-gold transition-colors"
              >
                helmdevs.com.ar
              </a>
            </div>
          </div>

          <div className="border-t border-ivory/10 my-7" />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-mono text-[11px] text-ivory/40">
            <span>© Helm Devs {new Date().getFullYear()}. Todos los derechos reservados.</span>
            <a
              href="https://helmdevs.com.ar"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-ivory/75 transition-colors"
            >
              https://helmdevs.com.ar
            </a>
          </div>
        </div>
      </footer>

      {/* Botón flotante de WhatsApp */}
      <a
        href={SALES_WA}
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-navy-light/95 hover:bg-navy-light border border-ivory/15 text-xs font-semibold text-ivory shadow-xl shadow-black/40 backdrop-blur-md transition-all hover:border-emerald-500/40"
      >
        <MessageCircle className="w-4 h-4 text-emerald-400" />
        <span>Contactanos por WhatsApp</span>
      </a>
    </div>
  );
}
