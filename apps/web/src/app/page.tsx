'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check, ArrowRight, ChevronDown, MessageCircle,
  ShieldCheck, Receipt, TrendingUp, ShoppingCart,
  Package, Wallet, Users, Truck, FileText, Calendar,
  Radio, CreditCard, ClipboardList, RotateCcw,
  Menu, X, Printer, QrCode, UtensilsCrossed, Store,
  Percent, Bell, Building2, Globe, UserCheck, BookOpen,
  ScanLine, FileSpreadsheet, Search, Route, Layers, Sun, Moon,
} from 'lucide-react';
import BrandLogo from '@/components/ui/BrandLogo';
import FullscreenToggleButton from '@/components/ui/FullscreenToggleButton';
import { useTheme } from '@/context/ThemeContext';

const BankTransferModal = dynamic(() => import('@/components/billing/BankTransferModal'), { ssr: false });
const CustomPlanBuilder = dynamic(() => import('@/components/billing/CustomPlanBuilder'), { ssr: false });
const ScreenshotsShowcase = dynamic(() => import('@/components/landing/ScreenshotsShowcase'), {
  ssr: true,
  loading: () => <div className="h-[360px] rounded-2xl bg-navy-light/60 border border-ivory/10 animate-pulse" />,
});
import {
  DEFAULT_PRICING,
  buildPlanTiers,
  fetchLivePricing,
  PlanTierUI,
  PlatformPricingData,
} from '@/lib/plan-catalog';
import {
  normalizeSearchText,
  runSmartFeatureSearch,
} from '@/lib/landing-feature-search';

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
        title: 'Punto de Venta (POS), Pagos Mixtos y Modo Offline',
        desc: 'Cobrá combinando efectivo, débito, crédito, transferencia, QR, vales o cuenta corriente. Lector global de códigos de barras sin foco, envío a Pedidos/Despacho y operación offline con cola de sincronización automática.',
      },
      {
        icon: Printer,
        title: 'Tickets PDF e Impresión Térmica',
        desc: 'Imprimí en 58mm, 80mm o A4 y guardá los tickets automáticamente por fecha, con soporte de comprobantes provisorios offline, control de cancelaciones y reimpresiones.',
      },
      {
        icon: Wallet,
        title: 'Control de Caja y Horarios Automáticos',
        desc: 'Apertura y cierre de turno con arqueo automático, registro de ingresos/retiros con auditoría, soporte multi-caja y apertura/cierre automático según tus horarios.',
      },
      {
        icon: QrCode,
        title: 'Carta Digital QR y Tienda Online Propia',
        desc: 'Publicá tu menú o tienda online sin comisiones con lista de precios propia, fotos recortables, switch de "Agotado" en vivo, horarios visibles e inventario compartido entre sucursales.',
      },
      {
        icon: Receipt,
        title: 'Pedidos en Vivo (Monitor / KDS) y Despacho',
        desc: 'Tablero de cocina y despacho en tiempo real (Nuevos, En preparación y Listos), alertas de inventario compartido entre tiendas y cobro contra entrega desde el POS.',
      },
      {
        icon: UtensilsCrossed,
        title: 'Gestión de Mesas, Comandas y Modificadores',
        desc: 'Mapa visual de mesas, adicionales con precio (guarniciones, tamaños, extras), sectores de cocina/barra y división de cuentas.',
      },
      {
        icon: Printer,
        title: 'Hardware de Mostrador, Visor Cliente y PWA',
        desc: 'Impresoras térmicas ESC/POS WebUSB, cajón de dinero automático, balanzas (kg/g/lt/m y etiquetas EAN-13), segunda pantalla cliente, cobro QR dinámico y WebApp instalable en Android, iOS y PC.',
      },
    ],
  },
  {
    area: 'Stock, Compras y Precios',
    items: [
      {
        icon: Package,
        title: 'Inventario, Insumos y Recetas / Escandallos',
        desc: 'Controlá stock por SKU, código de barras o peso (kg/g/lt/m), orden Costo → Margen → Precio, vinculá platos con insumos para calcular costo real y descontar stock automáticamente al vender.',
      },
      {
        icon: Layers,
        title: 'Listas de Precios Dinámicas (s/ Precio o s/ Costo)',
        desc: 'Creá listas mayoristas, minoristas o por medio de pago sobre Precio o sobre Costo, asigná una lista a tu Tienda Online o Rutas y exportá varias listas lado a lado en Excel y PDF.',
      },
      {
        icon: Percent,
        title: 'Promociones y Combos',
        desc: 'Creá 2x1, descuentos por porcentaje o monto fijo y acumulá varias promociones automáticamente en un mismo ticket del POS.',
      },
      {
        icon: RotateCcw,
        title: 'Devoluciones y Presupuestos Proforma',
        desc: 'Registrá devoluciones reponiendo el stock y egresando caja al instante, y armá Presupuestos en PDF con flete/envío listos para enviar por WhatsApp o pasar al POS en 1 clic.',
      },
      {
        icon: Truck,
        title: 'Proveedores, Órdenes de Compra y Escáner OCR',
        desc: 'Cargá compras escaneando códigos de barras o facturas con OCR, prorrateá fletes, recalculá precios de venta manteniendo tu margen y generá reposición automática por stock mínimo.',
      },
      {
        icon: Calendar,
        title: 'Trazabilidad de Lotes y Vencimientos (FEFO / FIFO)',
        desc: 'Descuento automático de lotes al vender en el POS priorizando el vencimiento más próximo (FEFO), con desglose de lotes activos, costos reales y alertas anticipadas.',
      },
    ],
  },
  {
    area: 'Clientes, Rutas y Agenda',
    items: [
      {
        icon: Route,
        title: 'Rutas de Reparto y Preventa (con Google Maps)',
        desc: 'Armá hojas de ruta diarias o plantillas reutilizables, optimizá el recorrido más corto gratis, tomá pedidos de preventa con lista de precios, mandá remito/factura por WhatsApp y recibí alertas en la barra del celular.',
      },
      {
        icon: Users,
        title: 'Clientes (CRM) y Fidelización por Puntos',
        desc: 'Ficha completa con historial de compras, direcciones sincronizadas con Rutas, programa de acumulación y canje de puntos, vales y gift cards.',
      },
      {
        icon: BookOpen,
        title: 'Cuenta Corriente (Fiado)',
        desc: 'Definí límites de crédito, cobrá directo a cuenta corriente desde el POS (incluso en pagos mixtos), registrá pagos parciales y llevá el estado de cuenta ordenado por cliente.',
      },
      {
        icon: ClipboardList,
        title: 'Abonos, Planes y Asistencias',
        desc: 'Creá planes reutilizables (mensuales, trimestrales o pase libre) para gimnasios y clubes, controlá vencimientos y registrá check-ins diarios.',
      },
      {
        icon: Calendar,
        title: 'Turnos y Agenda de Servicios',
        desc: 'Calendario visual diario y semanal con reservas públicas online, recordatorios automáticos 24h antes por WhatsApp y cobro integrado en POS.',
      },
    ],
  },
  {
    area: 'Fiscal, Equipo y Finanzas',
    items: [
      {
        icon: FileText,
        title: 'Facturación Electrónica ARCA / AFIP + Libro IVA',
        desc: 'Emití Facturas A, B, C y Notas de Crédito con CAE oficial y QR (incluso provisorias offline con cola automática al volver internet), exportá Libro IVA Digital (.txt / Excel), enviá por WhatsApp y seguí la guía paso a paso integrada.',
      },
      {
        icon: UserCheck,
        title: 'Administración de Vendedores y Personal',
        desc: 'Cuentas individuales con PIN de 4 dígitos, permisos granulares antifraude, fichajes, liquidación de nómina y trazabilidad completa de quién realizó cada venta.',
      },
      {
        icon: FileSpreadsheet,
        title: 'Gastos Operativos y Planilla de Costos',
        desc: 'Registrá egresos fijos y variables categorizados (alquiler, servicios, sueldos, insumos) y exportá planillas de costos y valorización total del stock en Excel o PDF.',
      },
      {
        icon: TrendingUp,
        title: 'Estadísticas y Reportes Financieros (P&L)',
        desc: 'Consultá rentabilidad neta, márgenes reales, flujo de caja, productos más vendidos y descargá respaldos completos de tu negocio en Excel o JSON.',
      },
      {
        icon: ShieldCheck,
        title: 'Auditoría Completa y Seguridad Multi-Tenant',
        desc: 'Historial detallado de cada acción, venta, anulación, cambio de precio, apertura de cajón o ajuste de stock realizado por cualquier usuario del equipo.',
      },
    ],
  },
  {
    area: 'Automatización y Expansión',
    items: [
      {
        icon: Building2,
        title: 'Multi-Sucursal y Franquicias (Red en Vivo)',
        desc: 'Inventario compartido 100% dinámico en tiempo real entre tiendas, 5 políticas configurables, transferencias con confirmación en tránsito, ventas cruzadas, vinculación segura con código de 2 min + aprobación y liquidación de regalías.',
      },
      {
        icon: Radio,
        title: 'Panel en Vivo (Dueños)',
        desc: 'Monitoreá en tiempo real las ventas del día, estado de cajas y movimiento del comercio desde tu celular o computadora sin recargar la pantalla.',
      },
      {
        icon: MessageCircle,
        title: 'Notificaciones por WhatsApp',
        desc: 'Enviá avisos automáticos cuando un pedido está listo, recordatorios de turnos/abonos por vencer y facturas o remitos en 1 clic por WhatsApp.',
      },
      {
        icon: Bell,
        title: 'Alertas Inteligentes',
        desc: 'Recibí notificaciones automáticas ante stock crítico, vencimiento de certificados ARCA, productos próximos a vencer y eventos relevantes de tu operación.',
      },
      {
        icon: CreditCard,
        title: 'Cobranzas Mercado Pago y Canales Online',
        desc: 'Integrá Mercado Pago Point y QR dinámico en mostrador y Tienda Online, más conexión con canales externos y cotizadores de envío.',
      },
      {
        icon: Globe,
        title: 'Personalización, Tema Claro/Oscuro y Modo Simplificado',
        desc: 'Adaptá la paleta de colores de tu panel, elegí Tema Claro u Oscuro por comercio, configurá impresoras por puesto y alterná entre vista completa y modo simplificado.',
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

interface FaqCategory {
  label: string;
  items: { q: string; a: string }[];
}

function buildFaqCategories(arcaModulePrice: number): FaqCategory[] {
  return [
    {
      label: 'Contratación',
      items: [
        {
          q: '¿La demo es gratis? ¿Hay prueba con datos propios?',
          a: 'La demo pública es gratuita y te permite recorrer el sistema sin registrarte en sesiones de hasta 10 minutos, con datos de ejemplo (sin carga de datos propios).',
        },
        {
          q: '¿Hay costo de instalación, permanencia mínima o cargo por baja?',
          a: 'No. No cobramos costo de instalación ni exigimos permanencia mínima. Pagás el mes, lo usás completo y podés darte de baja cuando quieras sin cargos extra.',
        },
        {
          q: '¿Puedo cambiar de plan o sumar módulos después? ¿Qué pasa si me atraso?',
          a: 'Podés cambiar de plan o sumar módulos cuando lo necesites pagando solo la diferencia proporcional, sin perder tus datos. Ante un atraso en el pago tenés 3 días de gracia antes de pausar el acceso, y tus datos se conservan resguardados por 90 días corridos.',
        },
      ],
    },
    {
      label: 'Facturación ARCA',
      items: [
        {
          q: '¿Qué necesito para facturar con ARCA / AFIP? ¿Ayudan a configurarlo?',
          a: 'Necesitás tu CUIT, un Punto de Venta habilitado para Web Services en ARCA y tu certificado digital (.crt y .key). Si lo necesitás, te guiamos y ayudamos nosotros a dejarlo funcionando.',
        },
        {
          q: '¿Emite Facturas A, B y C, y Notas de Crédito?',
          a: 'Sí. Emite Facturas A, B y C con CAE real y código QR oficial, además de Notas de Crédito. Sirve tanto para Monotributistas como para Responsables Inscriptos.',
        },
        {
          q: '¿Puedo sumar Facturación ARCA al Plan Inicial?',
          a: `Sí. Podés armar un Plan Personalizado combinando la base + POS + el módulo de Facturación ARCA (${fmtARS(arcaModulePrice)}/mes), o elegir directamente el Plan Plus que ya lo incluye.`,
        },
      ],
    },
    {
      label: 'Equipos y Offline',
      items: [
        {
          q: '¿Funciona sin internet? Si se corta, ¿qué puedo seguir haciendo?',
          a: 'Sí, de forma parcial. Como es una PWA con base local, si se corta internet podés seguir cobrando en el POS con tu catálogo ya cargado y las ventas se sincronizan solas al volver la conexión (recomendado desde un solo equipo). Emitir CAE en ARCA, cobrar con Mercado Pago, enviar avisos por WhatsApp y sincronizar cocina o varias cajas en vivo sí requieren conexión.',
        },
        {
          q: '¿Qué impresoras, lectores, cajones y balanzas son compatibles?',
          a: 'Funciona con impresoras térmicas (58mm/80mm) y A4 desde el navegador o directo por USB (WebUSB ESC/POS), cajones de dinero conectados a la impresora, lectores de código de barras USB/Bluetooth y balanzas (etiquetas EAN-13 de peso o conexión Web Serial en Chrome/Edge), sin instalar programas extra.',
        },
        {
          q: '¿Funciona en celular, tablet y PC? ¿Puedo tener varios empleados?',
          a: 'Sí. Se usa desde el navegador o instalada como app (PWA) en Android, iPhone, tablet o computadora. Además, cada empleado puede ingresar con su usuario o PIN de 4 dígitos, con permisos por módulo y auditoría de movimientos.',
        },
      ],
    },
    {
      label: 'Soporte y Datos',
      items: [
        {
          q: '¿Puedo importar mis productos desde Excel o desde otro sistema?',
          a: 'Sí. Podés importar y actualizar tu catálogo e inventario masivamente desde planillas Excel (.xlsx o .csv), y también exportar ventas, stock y Libros IVA cuando quieras.',
        },
        {
          q: '¿Incluyen capacitación y soporte? ¿Por qué canal atienden?',
          a: 'Sí. Coordinamos la puesta en marcha y el soporte por WhatsApp, videollamada o el canal que te resulte más cómodo, con amplia disponibilidad todos los días.',
        },
        {
          q: '¿Mis datos están respaldados? ¿Puedo exportarlos si me voy?',
          a: 'Sí. Tu información se guarda en servidores con respaldos periódicos y siempre te pertenece: podés exportar tu catálogo, historial de ventas y reportes a Excel en cualquier momento.',
        },
      ],
    },
  ];
}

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
  const [pricingAudience, setPricingAudience] = useState<'GASTRONOMY' | 'RETAIL'>('GASTRONOMY');
  const [featureQuery, setFeatureQuery] = useState('');
  const [selectedPlanForPay, setSelectedPlanForPay] = useState<PlanTierUI | null>(null);
  const [selectedCustomModules, setSelectedCustomModules] = useState<string[] | undefined>(undefined);
  const [showCustomBuilder, setShowCustomBuilder] = useState(false);
  const [activeFaqTab, setActiveFaqTab] = useState<number>(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [navVisible, setNavVisible] = useState(true);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const curr = window.scrollY || 0;
      const prev = lastScrollYRef.current;
      if (curr <= 64) {
        setNavVisible(true);
      } else if (curr > prev + 8) {
        setNavVisible(false);
      } else if (curr < prev - 8) {
        setNavVisible(true);
      }
      lastScrollYRef.current = curr;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    fetchLivePricing().then(setLivePricing);
    const apiBase = typeof window !== 'undefined' ? '/backend-api' : (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
    fetch(`${apiBase}/plans/public`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setPlans(data);
      })
      .catch(() => { /* fallback handled gracefully */ });
  }, []);

  const fixedTiers = buildPlanTiers(livePricing, pricingAudience).filter((t) => t.key !== 'CUSTOM');
  const customBasePrice =
    billing === 'monthly'
      ? livePricing.plans.CUSTOM_BASE
      : Math.round(livePricing.plans.CUSTOM_BASE * 0.8);

  // Motor inteligente de búsqueda con stop-words, sinónimos argentinos y tolerancia a errores de tipeo
  const smartSearch = runSmartFeatureSearch(featureQuery, pricingAudience);
  const hasFeatureSearch = smartSearch.hasQuery;
  const queryTokens = smartSearch.meaningfulTokens;
  const tierMatchesQuery = (plan: PlanTierUI): boolean =>
    hasFeatureSearch && smartSearch.matchingPlanKeys.has(plan.key);
  const matchingFixedTiers = hasFeatureSearch ? fixedTiers.filter(tierMatchesQuery) : [];
  const cheapestMatchingTier = matchingFixedTiers[0] ?? null;
  const quickSearchChips =
    pricingAudience === 'GASTRONOMY'
      ? ['Facturación ARCA', 'Mesas y Cocina', 'Carta QR', 'WhatsApp', 'Recetas', 'Balanza / kg', 'Multi-sucursal']
      : ['Facturación ARCA', 'Balanza / kg', 'Listas Excel / PDF', 'Compras y flete', 'Tienda Online', 'Cuenta corriente', 'Turnos'];

  return (
    <div className="min-h-screen bg-navy text-ivory overflow-x-clip">
      {/* ═══ NAVBAR ═══ */}
      <header
        className={`sticky top-0 z-50 bg-navy-light/90 backdrop-blur-md border-b border-ivory/15 transition-transform duration-300 ease-out ${
          navVisible || mobileMenu ? 'translate-y-0' : '-translate-y-full'
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link href="/" className="hover:opacity-90 transition-opacity">
            <BrandLogo size="sm" showText />
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-xs font-medium text-ivory/65">
            <a href="#modulos" className="hover:text-ivory transition-colors">Módulos</a>
            <a href="#planes" className="hover:text-ivory transition-colors">Planes</a>
            <a href="#faq" className="hover:text-ivory transition-colors">Preguntas</a>
          </nav>

          <div className="hidden md:flex items-center gap-2">
            <FullscreenToggleButton />
            <button
              type="button"
              onClick={(e) => toggleTheme(e)}
              title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="p-2 text-ivory/60 hover:text-gold hover:bg-white/5 rounded-xl transition-all active:scale-90"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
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
              type="button"
              onClick={(e) => toggleTheme(e)}
              title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="p-2 rounded-xl text-ivory/70 hover:text-gold hover:bg-ivory/5"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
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
              className="md:hidden border-t border-ivory/15 bg-navy-light overflow-hidden"
            >
              <div className="px-4 py-4 flex flex-col gap-2 text-sm">
                <a href="#modulos" onClick={() => setMobileMenu(false)} className="px-3 py-2 rounded-lg text-ivory/80 hover:bg-ivory/5">Módulos</a>
                <a href="#planes" onClick={() => setMobileMenu(false)} className="px-3 py-2 rounded-lg text-ivory/80 hover:bg-ivory/5">Planes</a>
                <a href="#faq" onClick={() => setMobileMenu(false)} className="px-3 py-2 rounded-lg text-ivory/80 hover:bg-ivory/5">Preguntas</a>
                <div className="grid grid-cols-2 gap-2 pt-3 mt-1 border-t border-ivory/15">
                  <a href="#planes" onClick={() => setMobileMenu(false)} className="text-center py-2.5 rounded-lg bg-white/5 border border-ivory/15 text-ivory font-medium text-xs">Ver planes</a>
                  <Link href="/login" className="text-center py-2.5 rounded-lg bg-gold text-navy font-bold text-xs">Ingresar</Link>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* ═══ HERO ═══ */}
      <section className="relative pt-10 pb-14 sm:pt-20 sm:pb-24 border-b border-ivory/15">
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-3xl mx-auto text-center">
            <motion.h1
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-[-0.03em] text-ivory leading-[1.08]"
            >
              El sistema modular que se adapta a{' '}
              <span className="text-gold">tu negocio</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.08 }}
              className="mt-3.5 sm:mt-5 text-sm sm:text-lg text-ivory/55 max-w-2xl mx-auto leading-relaxed"
            >
              Vendé, facturá en ARCA, controlá stock, caja y clientes desde cualquier dispositivo.
              Activá solo los módulos que usás y escalá sin cambiar de software.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.14 }}
              className="mt-6 sm:mt-8 grid grid-cols-2 sm:flex sm:flex-row items-center justify-center gap-2.5 sm:gap-3 max-w-sm sm:max-w-none mx-auto"
            >
              <Link
                href="/login"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 sm:gap-2 px-4 sm:px-6 py-2.5 sm:py-3 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-xs sm:text-sm transition-colors"
              >
                Probar demo
                <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </Link>
              <a
                href="#planes"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 sm:gap-2 px-4 sm:px-6 py-2.5 sm:py-3 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 text-ivory font-medium text-xs sm:text-sm transition-colors"
              >
                Ver planes
              </a>
            </motion.div>
          </div>

          {/* ── CAPTURAS REALES DEL SOFTWARE CON LIGHTBOX Y ZOOM ── */}
          <ScreenshotsShowcase />
        </div>
      </section>

      {/* ═══ PLANES DINÁMICOS (JUSTO DEBAJO DE LA PRESENTACIÓN — COMPETIMOS POR PRECIO) ═══ */}
      <section id="planes" className="py-14 scroll-mt-14 bg-navy border-y border-ivory/15">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-5">
            <div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory tracking-[-0.02em]">
                Elegí tu plan y escalá cuando quieras
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-ivory/55">
                Precios en pesos argentinos, sin comisiones por venta. Podés sumar módulos a medida.
              </p>
            </div>

            {/* Billing toggle */}
            <div className="inline-flex items-center p-1 rounded-lg bg-navy-light border border-ivory/15 self-start md:self-auto shrink-0">
              {(['monthly', 'annual'] as const).map((period) => (
                <button
                  key={period}
                  type="button"
                  onClick={() => setBilling(period)}
                  className={`relative px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    billing === period ? 'text-navy' : 'text-ivory/60 hover:text-ivory'
                  }`}
                >
                  {billing === period && (
                    <motion.span
                      layoutId="billingPill"
                      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                      className="absolute inset-0 bg-gold rounded-md"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    {period === 'monthly' ? 'Mensual' : 'Anual'}
                    {period === 'annual' && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${billing === 'annual' ? 'bg-navy/15 text-navy' : 'bg-emerald-500/15 text-emerald-400'}`}>
                        -20%
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Pestañas de rubro + Buscador inteligente de funcionalidades */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3">
            <div className="inline-flex rounded-xl bg-navy-light border border-ivory/15 p-1 self-start">
              <button
                type="button"
                onClick={() => setPricingAudience('GASTRONOMY')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                  pricingAudience === 'GASTRONOMY'
                    ? 'bg-gold text-navy shadow-sm'
                    : 'text-ivory/60 hover:text-ivory'
                }`}
              >
                <UtensilsCrossed className="w-3.5 h-3.5" />
                Restaurantes y Bares
              </button>
              <button
                type="button"
                onClick={() => setPricingAudience('RETAIL')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                  pricingAudience === 'RETAIL'
                    ? 'bg-gold text-navy shadow-sm'
                    : 'text-ivory/60 hover:text-ivory'
                }`}
              >
                <Store className="w-3.5 h-3.5" />
                Comercio y Servicios
              </button>
            </div>

            {/* Buscador inteligente de features */}
            <div className="relative flex-1 lg:max-w-md">
              <Search className="w-4 h-4 text-gold/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={featureQuery}
                onChange={(e) => setFeatureQuery(e.target.value)}
                placeholder="¿Qué necesitás? Ej: ARCA, balanza, WhatsApp, fiado, Excel..."
                className="w-full bg-navy-light border border-ivory/15 focus:border-gold rounded-xl pl-10 pr-8 py-2 text-xs text-ivory placeholder-ivory/40 outline-none transition-colors"
              />
              {featureQuery && (
                <button
                  type="button"
                  onClick={() => setFeatureQuery('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ivory/40 hover:text-ivory"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Sugerencias rápidas clickeables */}
          <div className="flex flex-wrap items-center gap-1.5 mb-4">
            <span className="text-[11px] text-ivory/40 mr-1">Buscar rápido:</span>
            {quickSearchChips.map((chip) => {
              const active = normalizeSearchText(featureQuery) === normalizeSearchText(chip);
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setFeatureQuery(active ? '' : chip)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                    active
                      ? 'bg-gold text-navy border-gold font-bold'
                      : 'bg-white/[0.03] border-white/10 text-ivory/60 hover:text-ivory hover:border-gold/35'
                  }`}
                >
                  {chip}
                </button>
              );
            })}
          </div>

          {/* Resultado inteligente del buscador */}
          {hasFeatureSearch && (
            <div className={`mb-4 rounded-xl px-4 py-2.5 border text-xs flex flex-wrap items-center justify-between gap-2 ${
              cheapestMatchingTier
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
            }`}>
              {cheapestMatchingTier ? (
                <span>
                  <strong className="text-emerald-300">
                    ✓ Sí — {smartSearch.matchedEntries.slice(0, 2).map((e) => e.label).join(' · ')}:
                  </strong>{' '}
                  disponible desde <strong className="text-ivory">Plan {cheapestMatchingTier.name}</strong>{' '}
                  ({fmtARS(billing === 'monthly' ? cheapestMatchingTier.monthlyPrice : cheapestMatchingTier.annualPrice)}/mes)
                  {matchingFixedTiers.length > 1 ? ' y planes superiores' : ''}, o armándolo en el Plan Personalizado.
                </span>
              ) : smartSearch.suggestedOtherAudience ? (
                <>
                  <span>
                    Esa función pertenece a la pestaña de{' '}
                    <strong className="text-gold">
                      {smartSearch.suggestedOtherAudience === 'GASTRONOMY' ? 'Restaurantes y Bares' : 'Comercio y Servicios'}
                    </strong>
                    .
                  </span>
                  <button
                    type="button"
                    onClick={() => setPricingAudience(smartSearch.suggestedOtherAudience!)}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-gold text-navy font-bold text-[11px] shrink-0"
                  >
                    Ver en {smartSearch.suggestedOtherAudience === 'GASTRONOMY' ? 'Restaurantes y Bares' : 'Comercio y Servicios'} →
                  </button>
                </>
              ) : (
                <>
                  <span>
                    No encontramos &ldquo;{featureQuery.trim()}&rdquo; en los planes estándar, pero{' '}
                    <strong className="text-gold">Helm Devs</strong> puede desarrollarlo a medida para tu negocio.
                  </span>
                  <a
                    href={SALES_WA}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-gold text-navy font-bold text-[11px] shrink-0"
                  >
                    <MessageCircle className="w-3 h-3" /> Consultar a Helm Devs
                  </a>
                </>
              )}
            </div>
          )}

          {/* Planes fijos perfectamente balanceados según tipo de negocio */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${fixedTiers.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'} gap-3.5 items-stretch`}>
            {fixedTiers.map((plan, idx) => {
              const featured = Boolean(plan.recommended);
              const matched = tierMatchesQuery(plan);
              const dimmed = hasFeatureSearch && !matched;
              const price = billing === 'monthly' ? plan.monthlyPrice : plan.annualPrice;
              return (
                <motion.div
                  key={`${pricingAudience}-${plan.key}`}
                  variants={fadeUp}
                  initial="hidden"
                  whileInView="visible"
                  viewport={{ once: true }}
                  transition={{ duration: 0.3, delay: idx * 0.04 }}
                  className={`relative rounded-xl p-4 flex flex-col justify-between transition-all ${
                    matched
                      ? 'bg-emerald-500/10 border-2 border-emerald-500/60 shadow-sm'
                      : featured
                        ? 'bg-navy-light border-2 border-gold shadow-sm'
                        : 'bg-navy-light border border-ivory/15 hover:border-ivory/30 shadow-sm'
                  } ${dimmed ? 'opacity-45' : ''}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <h3 className="text-sm font-bold text-ivory">Plan {plan.name}</h3>
                      {matched ? (
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                          ✓ Incluido
                        </span>
                      ) : featured ? (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gold">
                          Recomendado
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[11px] leading-snug text-ivory/50 min-h-[30px]">{plan.description}</p>

                    <div className="my-3 pb-3 border-b border-ivory/15">
                      <span className="text-2xl font-extrabold text-ivory tabular-nums">{fmtARS(price)}</span>
                      <span className="text-[11px] text-ivory/45"> / mes</span>
                      {billing === 'annual' && (
                        <p className="text-[10px] text-emerald-400 mt-0.5">
                          Facturado anual ({fmtARS(price * 12)}/año)
                        </p>
                      )}
                    </div>

                    <ul className="space-y-1.5 mb-4">
                      {plan.features.map((f) => {
                        const normF = normalizeSearchText(f);
                        const lineHits = hasFeatureSearch && queryTokens.some((tok) => normF.includes(tok));
                        return (
                          <li
                            key={f}
                            className={`flex items-start gap-1.5 text-[11px] leading-snug ${
                              lineHits ? 'text-emerald-300 font-semibold' : 'text-ivory/75'
                            }`}
                          >
                            <Check className={`w-3 h-3 flex-shrink-0 mt-0.5 ${lineHits ? 'text-emerald-400' : 'text-gold'}`} />
                            <span>{f}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomModules(undefined);
                      setSelectedPlanForPay(plan);
                    }}
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                      featured || matched
                        ? 'bg-gold hover:bg-gold-light text-navy'
                        : 'bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory'
                    }`}
                  >
                    Contratar {plan.name}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              );
            })}
          </div>

          {/* 5to Plan: Personalizado compacto en una franja */}
          <div className="mt-3.5 rounded-xl bg-navy-light border border-ivory/15 px-4 py-3 flex flex-col md:flex-row items-center justify-between gap-3 shadow-sm">
            <div className="flex flex-col md:flex-row md:items-center gap-1 md:gap-3 text-center md:text-left">
              <div className="inline-flex items-center justify-center md:justify-start gap-2 shrink-0">
                <h3 className="text-sm font-bold text-ivory">Plan Personalizado</h3>
                <span className="text-xs font-semibold text-gold tabular-nums">
                  Desde {fmtARS(customBasePrice)}/mes
                </span>
              </div>
              <span className="hidden md:inline text-ivory/25">·</span>
              <p className="text-xs text-ivory/55">
                Elegí módulo por módulo (POS, Pedidos, ARCA, Mesas, WhatsApp y más) y pagá solo lo que usás.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCustomBuilder((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory font-semibold text-xs inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              {showCustomBuilder ? 'Ocultar configurador' : 'Armar plan a medida'}
              <ArrowRight className="w-3.5 h-3.5 text-gold" />
            </button>
          </div>

          {showCustomBuilder && (
            <div className="mt-4">
              <CustomPlanBuilder
                pricing={livePricing}
                billingCycle={billing === 'annual' ? 'ANNUAL' : 'MONTHLY'}
                audience={pricingAudience}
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

          <p className="text-center text-[11px] text-ivory/40 mt-3">
            Pagás por transferencia bancaria, subís el comprobante y tu cuenta queda creada y activa al instante.
          </p>

          {/* Aviso de desarrollo a medida con Helm Devs */}
          <div className="mt-4 rounded-xl bg-gold/[0.06] border border-gold/25 px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
            <p className="text-xs text-ivory/80 text-center sm:text-left">
              <strong className="text-gold">¿Necesitás una función específica o adaptación para tu negocio?</strong>{' '}
              El equipo de <strong>Helm Devs</strong> siempre está disponible para desarrollar cambios a medida sobre tu sistema.
            </p>
            <a
              href={SALES_WA}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/40 text-xs font-bold text-gold shrink-0 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" /> Consultar a Helm Devs
            </a>
          </div>
        </div>
      </section>

      {/* ═══ MÓDULOS Y VENTAJAS (GRILLA ARQUITECTÓNICA SIN CAJAS DORADAS) ═══ */}
      <section id="modulos" className="py-20 border-b border-white/10">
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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-ivory/15 border border-ivory/15 rounded-2xl overflow-hidden shadow-sm">
                {currentGroup.items.map((m, idx) => {
                  const isLastOdd = currentGroup.items.length % 2 === 1 && idx === currentGroup.items.length - 1;
                  return (
                    <div
                      key={m.title}
                      className={`bg-navy-light hover:bg-white/5 p-6 flex items-start gap-4 transition-colors ${isLastOdd ? 'md:col-span-2' : ''}`}
                    >
                      <m.icon className="w-4 h-4 text-gold mt-1 flex-shrink-0" />
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-ivory mb-1 tracking-tight">{m.title}</h3>
                        <p className="text-xs text-ivory/55 leading-relaxed">{m.desc}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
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

      {/* ═══ FAQ POR CATEGORÍAS (COMPACTO EN 1 VIEWPORT) ═══ */}
      <section id="faq" className="py-14 scroll-mt-14 border-t border-white/10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="mb-6">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory tracking-[-0.02em]">
              Preguntas frecuentes
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-ivory/55">
              Respuestas directas sobre contratación, facturación ARCA, equipos y soporte.
            </p>
          </div>

          {(() => {
            const faqCategories = buildFaqCategories(livePricing.modules.hasBilling ?? 8000);
            const activeCategory = faqCategories[activeFaqTab] ?? faqCategories[0];
            return (
              <>
                <div className="flex items-center gap-6 overflow-x-auto border-b border-white/10 mb-2">
                  {faqCategories.map((cat, i) => {
                    const active = activeFaqTab === i;
                    return (
                      <button
                        key={cat.label}
                        type="button"
                        onClick={() => {
                          setActiveFaqTab(i);
                          setOpenFaq(0);
                        }}
                        className={`relative pb-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                          active ? 'text-ivory' : 'text-ivory/45 hover:text-ivory/80'
                        }`}
                      >
                        {cat.label}
                        {active && (
                          <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-gold" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="divide-y divide-white/10 border-b border-white/10">
                  {activeCategory.items.map((item, idx) => {
                    const isOpen = openFaq === idx;
                    return (
                      <div key={item.q}>
                        <button
                          type="button"
                          onClick={() => setOpenFaq(isOpen ? null : idx)}
                          className="w-full py-4 flex items-center justify-between text-left gap-4 group"
                        >
                          <span className="text-sm font-semibold text-ivory group-hover:text-gold transition-colors">
                            {item.q}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-ivory/45 flex-shrink-0 transition-transform duration-200 ${
                              isOpen ? 'rotate-180 text-gold' : ''
                            }`}
                          />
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
                              <p className="pb-4 text-xs sm:text-sm text-ivory/60 leading-relaxed">
                                {item.a}
                              </p>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>
      </section>

      {/* ═══ CTA FINAL (SOBRIO, SIN GLOWS DIFUSOS) ═══ */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
        <div className="rounded-2xl bg-navy-light border border-ivory/15 shadow-sm px-6 py-10 sm:px-10 sm:py-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-xl">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory tracking-[-0.02em]">
              Ordená tu negocio hoy mismo
            </h2>
            <p className="mt-2 text-sm text-ivory/55">
              Probá una cuenta de ejemplo desde tu celular o computadora, o escribinos por WhatsApp si tenés dudas. Además, <strong className="text-ivory/85">Helm Devs</strong> siempre está disponible para sumar cambios o funciones específicas para tu operación.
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
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory font-semibold text-xs sm:text-sm transition-colors"
            >
              <MessageCircle className="w-4 h-4 text-emerald-500" /> WhatsApp
            </a>
          </div>
        </div>
      </section>

      {/* ═══ FOOTER ═══ */}
      <footer className="border-t border-ivory/15 bg-navy-light">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <Link href="/" className="text-base font-bold tracking-tight text-ivory hover:opacity-90 transition-opacity">
              Prisma POS
            </Link>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ivory/65">
              <a href="#modulos" className="hover:text-ivory transition-colors">Módulos</a>
              <a href="#planes" className="hover:text-ivory transition-colors">Planes</a>
              <a href="#faq" className="hover:text-ivory transition-colors">FAQ</a>
              <Link href="/privacidad" className="hover:text-ivory transition-colors">Privacidad</Link>
              <Link href="/terminos" className="hover:text-ivory transition-colors">Términos</Link>
              <Link href="/terminos#arrepentimiento" className="hover:text-gold transition-colors">Botón de Arrepentimiento</Link>
              <a
                href="mailto:consultas@helmdevs.com.ar?subject=Solicitud%20de%20Baja%20-%20Prisma%20POS"
                className="hover:text-ivory transition-colors"
              >
                Botón de Baja
              </a>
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
        title="Contactanos por WhatsApp"
        aria-label="Contactanos por WhatsApp"
        className="fixed bottom-5 right-5 z-40 w-12 h-12 rounded-full bg-[#25D366] hover:bg-[#20bd5a] text-white flex items-center justify-center shadow-lg shadow-black/40 transition-transform hover:scale-105 active:scale-95"
      >
        <MessageCircle className="w-6 h-6" strokeWidth={2.2} />
      </a>
    </div>
  );
}
