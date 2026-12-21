'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check, ArrowRight, ChevronDown, MessageCircle,
  ShieldCheck, Receipt, TrendingUp, ShoppingCart,
  Package, Wallet, Users, Truck, FileText, Calendar,
  Radio, CreditCard, ClipboardList, RotateCcw,
  Menu, X, Printer, QrCode, UtensilsCrossed,
  Percent, Bell, Building2, Globe, UserCheck, BookOpen,
  ScanLine, FileSpreadsheet,
} from 'lucide-react';
import BrandLogo from '@/components/ui/BrandLogo';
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

const SALES_WA = 'https://wa.me/5491178149813?text=Hola%2C%20quiero%20conocer%20los%20planes%20de%20Prisma%20POS';

const MODULE_SECTIONS = [
  {
    area: 'Ventas, POS y Gastronomía',
    items: [
      {
        icon: ShoppingCart,
        title: 'Punto de Venta (POS) y Turnos',
        desc: 'Cobrá con efectivo, tarjeta o transferencia en pantalla completa, calculá el vuelto al instante, generá turnos diarios y adaptá la pantalla a tu rubro.',
      },
      {
        icon: Printer,
        title: 'Tickets PDF e Impresión Térmica',
        desc: 'Imprimí en 58mm, 80mm o A4 y guardá los tickets automáticamente en carpetas por fecha (DD-MM-YYYY), con control de cancelaciones y reimpresiones.',
      },
      {
        icon: Wallet,
        title: 'Control de Caja y Horarios Automáticos',
        desc: 'Apertura y cierre de turno con arqueo automático, registro de ingresos/retiros, soporte multi-caja y apertura/cierre automático según tus horarios.',
      },
      {
        icon: QrCode,
        title: 'Carta Digital QR y Pedidos Online',
        desc: 'Publicá tu menú con fotos recortables, switch de "Agotado" en vivo, horarios visibles y recepción de pedidos online con corte automático antes del cierre.',
      },
      {
        icon: Receipt,
        title: 'Pedidos en Vivo (Monitor / KDS)',
        desc: 'Tablero de cocina y despacho en tiempo real (Nuevos, En preparación y Listos), con cambio instantáneo desde el POS sin recargar ni salir de pantalla completa.',
      },
      {
        icon: UtensilsCrossed,
        title: 'Gestión de Mesas, Comandas y Modificadores',
        desc: 'Mapa visual de mesas, adicionales con precio (guarniciones, tamaños, extras), sectores de cocina/barra y división de cuentas.',
      },
      {
        icon: Printer,
        title: 'Hardware de Mostrador y Visor Cliente',
        desc: 'Impresoras térmicas ESC/POS, apertura automática de cajón de dinero, balanzas electrónicas (kg/g/lt/m y etiquetas EAN-13), segunda pantalla cliente y cobro QR dinámico.',
      },
    ],
  },
  {
    area: 'Stock, Compras y Promos',
    items: [
      {
        icon: Package,
        title: 'Inventario, Insumos y Recetas / Escandallos',
        desc: 'Controlá stock por SKU o por peso (kg/g/lt/m), vinculá platos con insumos para calcular costo/margen real y descontar stock de cocina automáticamente al vender.',
      },
      {
        icon: Percent,
        title: 'Promociones y Combos',
        desc: 'Creá 2x1, descuentos por porcentaje o monto fijo y acumulá varias promociones automáticamente en un mismo ticket del POS.',
      },
      {
        icon: RotateCcw,
        title: 'Devoluciones y Presupuestos',
        desc: 'Registrá devoluciones reponiendo el stock al instante y armá cotizaciones formales imprimibles listas para convertir en venta.',
      },
      {
        icon: Truck,
        title: 'Proveedores y Órdenes de Compra',
        desc: 'Administrá tu cartera de proveedores, historial de costos, órdenes de compra y recepción de mercadería con actualización automática de stock.',
      },
      {
        icon: ScanLine,
        title: 'Reposición Automática + Escáner OCR',
        desc: 'Generá pedidos sugeridos cuando un producto llega al stock mínimo y escaneá facturas de proveedores con OCR para cargar compras en segundos.',
      },
      {
        icon: Calendar,
        title: 'Control de Vencimientos y Lotes (FIFO)',
        desc: 'Seguimiento de lotes por fecha de vencimiento con alertas anticipadas para vender primero lo próximo a vencer y evitar pérdidas de mercadería.',
      },
    ],
  },
  {
    area: 'Clientes, Agenda y Abonos',
    items: [
      {
        icon: Users,
        title: 'Clientes (CRM)',
        desc: 'Guardá ficha de contacto, historial completo de compras, preferencias y seguimiento comercial de cada cliente.',
      },
      {
        icon: BookOpen,
        title: 'Cuenta Corriente (Fiado)',
        desc: 'Definí límites de crédito, controlá saldos pendientes, registrá pagos parciales y llevá el estado de cuenta ordenado por cliente.',
      },
      {
        icon: ClipboardList,
        title: 'Abonos, Planes y Asistencias',
        desc: 'Creá planes reutilizables (mensuales, trimestrales o pase libre) para gimnasios y clubes, controlá vencimientos y registrá check-ins diarios.',
      },
      {
        icon: Calendar,
        title: 'Turnos y Agenda de Servicios',
        desc: 'Calendario visual diario y semanal con franjas libres y ocupadas para agendar cliente, servicio, duración y profesional.',
      },
    ],
  },
  {
    area: 'Fiscal, Equipo y Finanzas',
    items: [
      {
        icon: FileText,
        title: 'Facturación Electrónica ARCA / AFIP',
        desc: 'Emití Facturas A, B, C y Notas de Crédito con CAE oficial y QR directamente desde el POS, con guardado automático en la carpeta de facturas y reintento ante demoras.',
      },
      {
        icon: UserCheck,
        title: 'Administración de Vendedores y Personal',
        desc: 'Cuentas individuales con PIN de 4 dígitos, permisos configurables por módulo, fichajes, nómina y trazabilidad completa de quién realizó cada venta.',
      },
      {
        icon: FileSpreadsheet,
        title: 'Gastos Operativos',
        desc: 'Registrá egresos fijos y variables del local categorizados (alquiler, servicios, sueldos, insumos) para conocer tus costos reales.',
      },
      {
        icon: TrendingUp,
        title: 'Estadísticas y Reportes Financieros (P&L)',
        desc: 'Consultá rentabilidad neta, márgenes reales, flujo de caja, productos más vendidos y exportá reportes completos a Excel.',
      },
      {
        icon: ShieldCheck,
        title: 'Auditoría Completa',
        desc: 'Historial detallado de cada acción, venta, anulación, cambio de precio o ajuste de stock realizado por cualquier usuario del equipo.',
      },
    ],
  },
  {
    area: 'Automatización y Expansión',
    items: [
      {
        icon: Radio,
        title: 'Panel en Vivo (Dueños)',
        desc: 'Monitoreá en tiempo real las ventas del día, estado de cajas y movimiento del comercio desde tu celular o computadora.',
      },
      {
        icon: MessageCircle,
        title: 'Notificaciones por WhatsApp',
        desc: 'Enviá avisos automáticos cuando un pedido está listo, recordatorios de abonos por vencer y comprobantes por WhatsApp.',
      },
      {
        icon: Bell,
        title: 'Alertas Inteligentes',
        desc: 'Recibí notificaciones automáticas ante stock crítico, productos próximos a vencer y eventos relevantes de tu operación.',
      },
      {
        icon: CreditCard,
        title: 'Cobranzas / MercadoPago y E-commerce',
        desc: 'Integrá cobros digitales con links de pago de MercadoPago y sincronizá tu catálogo de productos con tu tienda online.',
      },
      {
        icon: Building2,
        title: 'Multi-Sucursal y Franquicias (HQ)',
        desc: 'Panel corporativo para administrar varias sucursales, catálogo centralizado, comparativas de ventas y control de royalties.',
      },
      {
        icon: Globe,
        title: 'Personalización, Puestos y Modo Simplificado',
        desc: 'Adaptá la paleta de colores de todo el sistema, configurá impresoras por puesto de trabajo y alterná entre vista completa y modo simplificado.',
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
    <div className="min-h-screen bg-[#080c14] text-ivory overflow-x-hidden">
      {/* ═══ NAVBAR ═══ */}
      <header className="sticky top-0 z-50 bg-[#080c14]/85 backdrop-blur-md border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link href="/" className="hover:opacity-90 transition-opacity">
            <BrandLogo size="sm" showText />
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-xs font-medium text-ivory/60">
            <a href="#modulos" className="hover:text-ivory transition-colors">Módulos</a>
            <a href="#planes" className="hover:text-ivory transition-colors">Planes</a>
            <a href="#faq" className="hover:text-ivory transition-colors">Preguntas</a>
          </nav>

          <div className="hidden md:flex items-center gap-3">
            <a
              href="#planes"
              className="text-xs font-medium text-ivory/65 hover:text-ivory transition-colors px-2 py-1.5"
            >
              Precios
            </a>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-gold hover:bg-gold-light text-navy px-4 py-2 rounded-lg transition-colors"
            >
              Ingresar
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="md:hidden flex items-center gap-1">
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
                  <a href="#planes" onClick={() => setMobileMenu(false)} className="text-center py-2.5 rounded-xl bg-ivory/5 text-ivory font-medium">Ver planes</a>
                  <Link href="/login" className="text-center py-2.5 rounded-xl bg-gold text-navy font-semibold">Probar demo</Link>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* ═══ HERO ═══ */}
      <section
        className="relative pt-16 pb-20 sm:pt-24 sm:pb-28 border-b border-white/10"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
          backgroundSize: '56px 56px',
        }}
      >
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-3xl mx-auto text-center">
            <motion.h1
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-[-0.03em] text-ivory leading-[1.06]"
            >
              El sistema modular que se adapta a{' '}
              <span className="text-gold">tu negocio</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.08 }}
              className="mt-5 text-base sm:text-lg text-ivory/55 max-w-2xl mx-auto leading-relaxed"
            >
              Vendé, facturá en ARCA, controlá stock, caja y clientes desde cualquier dispositivo.
              Activá solo los módulos que usás y escalá sin cambiar de software.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.14 }}
              className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3"
            >
              <Link
                href="/login"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-sm transition-colors"
              >
                Probar demo
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#planes"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 text-ivory font-medium text-sm transition-colors"
              >
                Ver planes
              </a>
            </motion.div>
          </div>

          {/* ── CAPTURAS REALES DEL SOFTWARE CON LIGHTBOX Y ZOOM ── */}
          <ScreenshotsShowcase />
        </div>
      </section>

      {/* ═══ MÓDULOS Y VENTAJAS (GRILLA ARQUITECTÓNICA SIN CAJAS DORADAS) ═══ */}
      <section id="modulos" className="py-20 bg-[#0b101b] border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory tracking-[-0.02em]">
              Módulos integrados
            </h2>
            <p className="mt-2 text-sm text-ivory/50">
              Cada herramienta comparte el mismo inventario, caja y clientes. Activá solo lo que tu comercio necesita.
            </p>
          </div>

          {/* Barra de pestañas minimalista con línea inferior */}
          <div className="flex items-center gap-6 overflow-x-auto border-b border-white/10">
            {MODULE_SECTIONS.map((sec, idx) => {
              const active = activeModuleTab === idx;
              return (
                <button
                  key={sec.area}
                  type="button"
                  onClick={() => setActiveModuleTab(idx)}
                  className={`pb-3 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 -mb-px transition-colors ${
                    active
                      ? 'border-gold text-ivory'
                      : 'border-transparent text-ivory/45 hover:text-ivory/80'
                  }`}
                >
                  {sec.area}
                </button>
              );
            })}
          </div>

          {/* Grilla 1px hairline del grupo activo */}
          {(() => {
            const currentGroup = MODULE_SECTIONS[activeModuleTab] ?? MODULE_SECTIONS[0];
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-white/10 border border-white/10 rounded-2xl overflow-hidden">
                {currentGroup.items.map((m) => (
                  <div
                    key={m.title}
                    className="bg-[#0e1422] hover:bg-[#11192b] p-6 flex items-start gap-4 transition-colors"
                  >
                    <m.icon className="w-4 h-4 text-gold mt-1 flex-shrink-0" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-ivory mb-1 tracking-tight">{m.title}</h3>
                      <p className="text-xs text-ivory/55 leading-relaxed">{m.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      </section>

      {/* ═══ PLANES DINÁMICOS ═══ */}
      <section id="planes" className="py-20 scroll-mt-20">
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
                  className={`relative rounded-xl p-5 flex flex-col justify-between transition-colors ${
                    featured
                      ? 'bg-[#101829] border border-gold/70'
                      : 'bg-[#0e1422] border border-white/10 hover:border-white/20'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <h3 className="text-sm font-bold text-ivory">Plan {plan.name}</h3>
                      {featured && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gold">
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
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-bold transition-colors ${
                      featured
                        ? 'bg-gold hover:bg-gold-light text-navy'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-ivory'
                    }`}
                  >
                    Contratar {plan.name}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              );
            })}
          </div>

          {/* 5to Plan: Personalizado sobrio sin degradado amarillo */}
          <div className="mt-5 rounded-xl bg-[#0e1422] border border-white/10 p-6 flex flex-col md:flex-row items-center justify-between gap-5">
            <div className="text-center md:text-left max-w-2xl">
              <div className="inline-flex items-center gap-2.5 mb-1">
                <h3 className="text-base font-bold text-ivory">Plan Personalizado</h3>
                <span className="text-xs font-semibold text-gold tabular-nums">
                  Desde {fmtARS(customBasePrice)}/mes
                </span>
              </div>
              <p className="text-xs text-ivory/55">
                Elegí módulo por módulo (POS, Pedidos Online, Facturación ARCA, Vendedores, Mesas, WhatsApp y más) y pagá solo por lo que usás.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCustomBuilder((v) => !v)}
              className="px-4 py-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-ivory font-semibold text-xs inline-flex items-center gap-2 shrink-0 transition-colors"
            >
              {showCustomBuilder ? 'Ocultar configurador' : 'Armar plan a medida'}
              <ArrowRight className="w-3.5 h-3.5 text-gold" />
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

      {/* ═══ FAQ (LISTA EDITORIAL CON LÍNEAS FINAS) ═══ */}
      <section id="faq" className="py-20 border-t border-white/10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="mb-8">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory tracking-[-0.02em]">Preguntas frecuentes</h2>
          </div>

          <div className="divide-y divide-white/10 border-y border-white/10">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full py-4 flex items-center justify-between text-left gap-4 group"
                  >
                    <span className="text-sm font-semibold text-ivory group-hover:text-gold transition-colors">{item.q}</span>
                    <ChevronDown className={`w-4 h-4 text-ivory/45 flex-shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180 text-gold' : ''}`} />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <p className="pb-4 text-xs sm:text-sm text-ivory/55 leading-relaxed">{item.a}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══ CTA FINAL (SOBRIO, SIN GLOWS DIFUSOS) ═══ */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
        <div className="rounded-2xl bg-[#0e1422] border border-white/10 px-6 py-10 sm:px-10 sm:py-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-xl">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory tracking-[-0.02em]">
              Ordená tu negocio hoy mismo
            </h2>
            <p className="mt-2 text-sm text-ivory/55">
              Probá una cuenta de ejemplo desde tu celular o computadora, o escribinos por WhatsApp si tenés dudas.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 flex-shrink-0">
            <Link
              href="/login"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-xs sm:text-sm transition-colors"
            >
              Probar demo <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href={SALES_WA}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-ivory font-semibold text-xs sm:text-sm transition-colors"
            >
              <MessageCircle className="w-4 h-4 text-emerald-400" /> WhatsApp
            </a>
          </div>
        </div>
      </section>

      {/* ═══ FOOTER ═══ */}
      <footer className="border-t border-white/10 bg-[#080c14]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <Link href="/" className="text-base font-bold tracking-tight text-ivory hover:opacity-90 transition-opacity">
              Prisma POS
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
