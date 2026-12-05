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

const SALES_WA = 'https://wa.me/5492215951728?text=Hola%2C%20quiero%20conocer%20los%20planes%20de%20Sistema%20Modular';

const MODULES = [
  { icon: ShoppingCart, title: 'Punto de Venta Táctil', desc: 'Cobrá en segundos con efectivo, tarjeta o transferencia, vuelto rápido y ticket por WhatsApp.', tag: 'Core' },
  { icon: FileText,     title: 'Facturación ARCA / AFIP', desc: 'Facturas A, B y C con CAE oficial, Notas de Crédito, QR ARCA y reintento automático.', tag: 'Argentina' },
  { icon: WifiOff,      title: 'Modo Offline Real', desc: 'Si se corta internet en el local, seguís vendiendo igual y se sincroniza al volver.', tag: 'Resiliencia' },
  { icon: Package,      title: 'Inventario & Stock', desc: 'Control por SKU, alertas de stock mínimo, importación masiva desde Excel y categorías.', tag: 'Core' },
  { icon: Wallet,       title: 'Control de Caja', desc: 'Apertura, cierre, retiros, ingresos y arqueo por turno sin planillas sueltas.', tag: 'Control' },
  { icon: Users,        title: 'Clientes & Cta. Corriente', desc: 'Base CRM, historial de compras, fiado y pagos parciales ordenados por cliente.', tag: 'Fidelización' },
  { icon: Truck,        title: 'Proveedores & Compras', desc: 'Órdenes de compra, reposición sugerida e ingreso directo de mercadería al stock.', tag: 'Gestión' },
  { icon: TrendingUp,   title: 'Estadísticas & Finanzas', desc: 'Rentabilidad real descontando gastos, gráficos interactivos y exportación a Excel.', tag: 'Decisión' },
  { icon: ClipboardList,title: 'Presupuestos & Devoluciones', desc: 'Armá cotizaciones en segundos, convertilas en venta y gestioná cambios o devoluciones.', tag: 'Ventas' },
  { icon: Calendar,     title: 'Turnos & Vencimientos', desc: 'Agenda de servicios con duración y alertas automáticas de lotes próximos a vencer.', tag: 'Rubros' },
  { icon: Radio,        title: 'Panel en Vivo', desc: 'Mirá las ventas del día, caja abierta y alertas desde tu teléfono estés donde estés.', tag: 'Dueños' },
  { icon: ShieldCheck,  title: 'Roles, PIN & Auditoría', desc: 'Acceso rápido con PIN de 4 dígitos para empleados y registro completo de cada acción.', tag: 'Seguridad' },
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
    q: '¿Qué pasa si se corta internet en el local?',
    a: 'El Punto de Venta sigue funcionando sin conexión. Guarda las ventas de forma segura en el dispositivo y las sincroniza automáticamente con la nube apenas vuelve internet.',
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
  const [billing, setBilling] = useState<'monthly' | 'annual'>('monthly');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenu, setMobileMenu] = useState(false);

  useEffect(() => {
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
    fetch(`${apiBase}/plans/public`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setPlans(data);
      })
      .catch(() => { /* fallback handled gracefully */ });
  }, []);

  return (
    <div className="min-h-screen bg-navy text-ivory overflow-x-hidden">
      {/* ═══ NAVBAR ═══ */}
      <header className="sticky top-0 z-50 bg-navy/80 backdrop-blur-xl border-b border-ivory/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="hover:opacity-95 transition-opacity">
            <BrandLogo size="sm" showText />
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm text-ivory/65">
            <a href="#dispositivos" className="hover:text-ivory transition-colors">Dispositivos</a>
            <a href="#modulos" className="hover:text-ivory transition-colors">Módulos</a>
            <a href="#planes" className="hover:text-ivory transition-colors">Planes</a>
            <Link href="/pos-por-rubro" className="hover:text-ivory transition-colors">Rubros</Link>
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
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-navy-light/90 border border-gold/25 text-xs font-medium text-ivory/80 mb-6 shadow-sm"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Facturación ARCA / AFIP · Modo Offline · Celular, Tablet y PC
            </motion.div>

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

          {/* ── LIVE MULTI-DEVICE PREVIEW MOCKUP ── */}
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="mt-14 relative max-w-5xl mx-auto"
          >
            <div className="rounded-2xl border border-ivory/10 bg-navy-light/90 backdrop-blur-xl shadow-2xl shadow-black/50 overflow-hidden">
              {/* Browser topbar */}
              <div className="h-10 px-4 border-b border-ivory/10 flex items-center justify-between bg-navy/70">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500/70" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400/70" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/70" />
                </div>
                <div className="text-[11px] text-ivory/40 font-mono bg-navy px-3 py-0.5 rounded-md border border-ivory/5">
                  pos.sistemamodular · Punto de Venta & Gestión
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-emerald-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> En línea
                </div>
              </div>

              {/* Simulated Dashboard + POS Grid */}
              <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left KPIs + Chart */}
                <div className="lg:col-span-8 space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: 'Ventas hoy', value: '$482.500', badge: '+18%' },
                      { label: 'Tickets', value: '64', badge: 'Caja abierta' },
                      { label: 'Facturas ARCA', value: '58 CAE', badge: '100% OK' },
                    ].map((kpi) => (
                      <div key={kpi.label} className="rounded-xl bg-navy/80 border border-ivory/10 p-3.5">
                        <p className="text-[11px] text-ivory/45">{kpi.label}</p>
                        <p className="text-lg sm:text-xl font-bold text-ivory mt-1 tabular-nums">{kpi.value}</p>
                        <span className="inline-block mt-1.5 text-[10px] font-semibold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                          {kpi.badge}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Animated bars */}
                  <div className="rounded-xl bg-navy/80 border border-ivory/10 p-4">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-semibold text-ivory/80">Rendimiento semanal</span>
                      <span className="text-[11px] text-gold font-medium">Tiempo real</span>
                    </div>
                    <div className="h-28 flex items-end gap-2 sm:gap-3">
                      {[42, 65, 54, 82, 74, 96, 88].map((h, i) => (
                        <div key={i} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                          <motion.div
                            initial={{ height: 0 }}
                            animate={{ height: `${h}%` }}
                            transition={{ duration: 0.7, delay: 0.35 + i * 0.06, ease: 'easeOut' }}
                            className={`w-full rounded-t-lg ${i === 5 ? 'bg-gradient-to-t from-gold/80 to-gold-light' : 'bg-ivory/10 hover:bg-gold/40 transition-colors'}`}
                          />
                          <span className="text-[10px] text-ivory/35">{['L', 'M', 'X', 'J', 'V', 'S', 'D'][i]}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right Mini POS Ticket */}
                <div className="lg:col-span-4 rounded-xl bg-navy/90 border border-gold/20 p-4 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between pb-3 border-b border-ivory/10">
                      <span className="text-xs font-semibold text-ivory flex items-center gap-1.5">
                        <Receipt className="w-3.5 h-3.5 text-gold" /> Ticket POS #00412
                      </span>
                      <span className="text-[10px] text-gold bg-gold/10 px-2 py-0.5 rounded-full font-semibold">CAE OK</span>
                    </div>
                    <div className="py-3 space-y-2 text-xs">
                      <div className="flex justify-between text-ivory/75">
                        <span>2× Auricular Pro BT</span>
                        <span className="tabular-nums font-medium">$44.000</span>
                      </div>
                      <div className="flex justify-between text-ivory/75">
                        <span>1× Cargador USB-C 30W</span>
                        <span className="tabular-nums font-medium">$18.500</span>
                      </div>
                    </div>
                  </div>
                  <div className="pt-3 border-t border-ivory/10 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-ivory/50">Total cobrado</span>
                      <span className="text-lg font-bold text-gold tabular-nums">$62.500</span>
                    </div>
                    <div className="w-full py-2 rounded-lg bg-gold text-navy text-center text-xs font-bold">
                      Cobrado · WhatsApp enviado ✓
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ═══ MULTI-DISPOSITIVO ═══ */}
      <section id="dispositivos" className="py-20 border-t border-ivory/5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <span className="text-xs font-semibold uppercase tracking-widest text-gold">En todos lados</span>
            <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold text-ivory tracking-tight">
              Usalo en celular, tablet o PC
            </h2>
            <p className="mt-3 text-sm sm:text-base text-ivory/55">
              Un solo sistema sincronizado en tiempo real. Atendé en el mostrador, controlá stock desde el depósito o revisá tus ventas desde casa.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                icon: Smartphone,
                title: 'Teléfono (Android / iPhone)',
                desc: 'Instalable como app nativa (PWA). Vendé en ferias, showrooms o pasillos, enviá tickets por WhatsApp y mirá tu Panel en Vivo.',
                badge: 'App instalable',
              },
              {
                icon: Tablet,
                title: 'Tablet en Mostrador',
                desc: 'Interfaz táctil rápida con acceso por PIN de 4 dígitos para empleados, billetes rápidos y control de caja por turno.',
                badge: 'Táctil & PIN',
              },
              {
                icon: Laptop,
                title: 'PC & Notebook',
                desc: 'Carga masiva de productos por Excel, lector de códigos de barras USB, facturación ARCA masiva y reportes financieros completos.',
                badge: 'Gestión total',
              },
            ].map((d, i) => (
              <motion.div
                key={d.title}
                variants={fadeUp}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.4, delay: i * 0.08 }}
                className="rounded-2xl bg-navy-light border border-ivory/10 hover:border-gold/30 p-6 glow-hover"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="w-11 h-11 rounded-xl bg-gold/10 border border-gold/20 flex items-center justify-center">
                    <d.icon className="w-5 h-5 text-gold" />
                  </div>
                  <span className="text-[11px] font-semibold text-gold/90 bg-gold/10 px-2.5 py-1 rounded-full">
                    {d.badge}
                  </span>
                </div>
                <h3 className="text-base font-bold text-ivory mb-2">{d.title}</h3>
                <p className="text-sm text-ivory/55 leading-relaxed">{d.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ MÓDULOS ═══ */}
      <section id="modulos" className="py-20 bg-navy-light/40 border-y border-ivory/5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <span className="text-xs font-semibold uppercase tracking-widest text-gold">Arquitectura Modular</span>
            <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold text-ivory tracking-tight">
              Activá exactamente lo que tu comercio usa
            </h2>
            <p className="mt-3 text-sm sm:text-base text-ivory/55">
              Sin pantallas innecesarias ni costos ocultos. Cada módulo funciona integrado con el resto del sistema.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {MODULES.map((m, i) => (
              <motion.div
                key={m.title}
                variants={fadeUp}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, margin: '-30px' }}
                transition={{ duration: 0.35, delay: (i % 6) * 0.04 }}
                className="group rounded-2xl bg-navy border border-ivory/10 hover:border-gold/30 p-5 transition-all hover:-translate-y-0.5"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="w-10 h-10 rounded-xl bg-ivory/5 group-hover:bg-gold/15 border border-ivory/10 group-hover:border-gold/30 flex items-center justify-center transition-colors">
                    <m.icon className="w-5 h-5 text-gold" />
                  </div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-ivory/40 bg-ivory/5 px-2 py-0.5 rounded-md">
                    {m.tag}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-ivory mb-1.5">{m.title}</h3>
                <p className="text-xs text-ivory/55 leading-relaxed">{m.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ PLANES DINÁMICOS ═══ */}
      <section id="planes" className="py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-gold">Planes transparentes</span>
            <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold text-ivory tracking-tight">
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

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {(plans.length > 0 ? plans : [
              { id: '1', name: 'Inicial', description: 'Lo esencial para arrancar tu comercio', monthlyPrice: 18000, annualPrice: 14400, maxUsers: 3, isDefault: true, hasPOS: true, hasBilling: false, hasStats: true, hasCashRegister: true, hasSuppliers: false, hasExpenses: false, hasQuotes: false, hasReturns: false, hasCRM: false, hasCreditAccount: false, hasFinancialReports: false, hasAutoPurchases: false, hasNotifications: false, hasBarcodeScanner: false, hasAppointments: false, hasLiveDashboard: false, hasExpiry: false },
              { id: '2', name: 'Profesional', description: 'Gestión completa con ARCA y control total', monthlyPrice: 32000, annualPrice: 25600, maxUsers: 10, isDefault: false, hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true, hasSuppliers: true, hasExpenses: true, hasQuotes: false, hasReturns: true, hasCRM: true, hasCreditAccount: true, hasFinancialReports: false, hasAutoPurchases: false, hasNotifications: true, hasBarcodeScanner: true, hasAppointments: false, hasLiveDashboard: false, hasExpiry: true },
              { id: '3', name: 'Premium', description: 'Todas las herramientas sin límites', monthlyPrice: 45000, annualPrice: 36000, maxUsers: 999, isDefault: false, hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true, hasSuppliers: true, hasExpenses: true, hasQuotes: true, hasReturns: true, hasCRM: true, hasCreditAccount: true, hasFinancialReports: true, hasAutoPurchases: true, hasNotifications: true, hasBarcodeScanner: true, hasAppointments: true, hasLiveDashboard: true, hasExpiry: true },
            ]).map((plan, idx) => {
              const featured = idx === 1;
              const price = billing === 'monthly' ? plan.monthlyPrice : plan.annualPrice;
              const features = planFeatures(plan);
              return (
                <motion.div
                  key={plan.id}
                  variants={fadeUp}
                  initial="hidden"
                  whileInView="visible"
                  viewport={{ once: true }}
                  transition={{ duration: 0.4, delay: idx * 0.08 }}
                  className={`relative rounded-2xl p-6 flex flex-col justify-between transition-all ${
                    featured
                      ? 'bg-navy-light border-2 border-gold/50 shadow-2xl shadow-gold/10 md:-translate-y-2'
                      : 'bg-navy-light/70 border border-ivory/10 hover:border-ivory/20'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-lg font-bold text-ivory">{plan.name}</h3>
                      {featured && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider bg-gold text-navy px-2.5 py-1 rounded-full">
                          <Sparkles className="w-3 h-3" /> Recomendado
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ivory/50 min-h-[32px]">{plan.description}</p>

                    <div className="my-5 pb-5 border-b border-ivory/10">
                      <span className="text-3xl font-extrabold text-ivory tabular-nums">{fmtARS(price)}</span>
                      <span className="text-xs text-ivory/45"> / mes</span>
                    </div>

                    <ul className="space-y-2.5 mb-6">
                      {features.map((f) => (
                        <li key={f} className="flex items-start gap-2 text-xs text-ivory/75">
                          <Check className="w-4 h-4 text-gold flex-shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    href="/signup"
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-3 rounded-xl text-sm font-bold transition-all ${
                      featured
                        ? 'bg-gold hover:bg-gold-light text-navy shadow-lg shadow-gold/20'
                        : 'bg-ivory/5 hover:bg-ivory/10 border border-ivory/10 text-ivory'
                    }`}
                  >
                    Empezar con {plan.name}
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══ RUBROS ═══ */}
      <section className="py-16 border-t border-ivory/5 bg-navy-light/30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <span className="text-xs font-semibold uppercase tracking-widest text-gold">Para tu rubro</span>
              <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold text-ivory">Diseñado para comercios reales</h2>
            </div>
            <Link href="/pos-por-rubro" className="text-sm font-semibold text-gold hover:text-gold-light inline-flex items-center gap-1">
              Ver todos los rubros <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {RUBROS.map((r) => (
              <Link
                key={r.name}
                href={r.href}
                className="group rounded-2xl bg-navy border border-ivory/10 hover:border-gold/30 p-5 flex items-center justify-between transition-all hover:-translate-y-0.5"
              >
                <div>
                  <h3 className="text-sm font-bold text-ivory group-hover:text-gold transition-colors">{r.name}</h3>
                  <p className="text-xs text-ivory/50 mt-1">{r.desc}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-ivory/30 group-hover:text-gold group-hover:translate-x-1 transition-all flex-shrink-0" />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ FAQ ═══ */}
      <section id="faq" className="py-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="text-center mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-gold">Preguntas frecuentes</span>
            <h2 className="mt-2 text-2xl sm:text-3xl font-extrabold text-ivory">Todo claro desde el primer día</h2>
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
      <footer className="border-t border-ivory/10 bg-navy-light/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
            <div className="col-span-2 md:col-span-1">
              <BrandLogo size="sm" showText />
              <p className="mt-3 text-xs text-ivory/45 leading-relaxed">
                Plataforma modular multitenant de gestión, punto de venta y facturación ARCA para comercios argentinos.
              </p>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-ivory/80 mb-3">Producto</h4>
              <ul className="space-y-2 text-xs text-ivory/45">
                <li><a href="#planes" className="hover:text-ivory transition-colors">Planes</a></li>
                <li><a href="#modulos" className="hover:text-ivory transition-colors">Módulos</a></li>
                <li><Link href="/pos-por-rubro" className="hover:text-ivory transition-colors">POS por Rubro</Link></li>
                <li><Link href="/login" className="hover:text-ivory transition-colors">Ingresar</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-ivory/80 mb-3">Empresa</h4>
              <ul className="space-y-2 text-xs text-ivory/45">
                <li><Link href="/sobre-nosotros" className="hover:text-ivory transition-colors">Sobre Nosotros</Link></li>
                <li><Link href="/contacto" className="hover:text-ivory transition-colors">Contacto</Link></li>
                <li><Link href="/terminos" className="hover:text-ivory transition-colors">Términos</Link></li>
                <li><Link href="/privacidad" className="hover:text-ivory transition-colors">Privacidad</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-ivory/80 mb-3">Contacto</h4>
              <ul className="space-y-2 text-xs text-ivory/45">
                <li className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-ivory/30" /> +54 9 221 595-1728</li>
                <li className="flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-ivory/30" /> hola@sistema-modular.com</li>
                <li className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-ivory/30" /> Buenos Aires, Argentina</li>
                <li>
                  <a href={SALES_WA} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-gold hover:text-gold-light font-medium">
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Ventas
                  </a>
                </li>
              </ul>
            </div>
          </div>
          <div className="border-t border-ivory/10 mt-10 pt-6 text-center text-xs text-ivory/30">
            © {new Date().getFullYear()} Sistema Modular · Todos los derechos reservados.
          </div>
        </div>
      </footer>
    </div>
  );
}
