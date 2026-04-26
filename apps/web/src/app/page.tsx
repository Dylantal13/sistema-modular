import Link from 'next/link';
import {
  BarChart3, Package, Receipt, Wallet, Truck, DollarSign,
  ClipboardList, RotateCcw, Check, ArrowRight, Store,
} from 'lucide-react';

const MODULES = [
  { icon: Package,      label: 'POS & Ventas',        desc: 'Punto de venta rápido con descuentos y métodos de pago.' },
  { icon: BarChart3,    label: 'Estadísticas',         desc: 'Dashboard con KPIs, tendencias y ranking de empleados.' },
  { icon: Wallet,       label: 'Control de Caja',      desc: 'Apertura, cierre y arqueamiento con historial completo.' },
  { icon: Truck,        label: 'Proveedores & Compras',desc: 'Órdenes de compra con actualización automática de stock.' },
  { icon: Receipt,      label: 'Comprobantes',         desc: 'Remitos, facturas internas y próximamente AFIP A/B/C.' },
  { icon: DollarSign,   label: 'Gastos Operativos',    desc: 'Registrá egresos por categoría con gráficos mensuales.' },
  { icon: ClipboardList,label: 'Cotizaciones',         desc: 'Presupuestos para clientes con estados y seguimiento.' },
  { icon: RotateCcw,    label: 'Devoluciones',         desc: 'Gestión de devoluciones con reposición automática de stock.' },
];

const PLANS = [
  {
    name: 'Demo',
    price: 'Gratis',
    sub: 'Para conocer el sistema',
    features: ['1 usuario', 'Todos los módulos', 'Datos de ejemplo', 'Sin soporte'],
    cta: 'Probar demo',
    href: '/login',
    highlight: false,
  },
  {
    name: 'Básico',
    price: '$15.000',
    sub: 'por mes · 1 comercio',
    features: ['Hasta 5 usuarios', 'POS + Inventario + Caja', 'Reportes básicos', 'Soporte por WhatsApp'],
    cta: 'Registrar mi comercio',
    href: '/signup',
    highlight: false,
  },
  {
    name: 'Pro',
    price: '$28.000',
    sub: 'por mes · 1 comercio',
    features: ['Usuarios ilimitados', 'Todos los módulos', 'Estadísticas avanzadas', 'Soporte prioritario', 'AFIP (próximamente)'],
    cta: 'Comenzar ahora',
    href: '/signup',
    highlight: true,
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-navy text-ivory">

      {/* ── Navbar ── */}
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

      {/* ── Hero ── */}
      <section className="max-w-4xl mx-auto px-6 pt-20 pb-24 text-center">
        <div className="inline-flex items-center gap-2 bg-gold/10 border border-gold/20 rounded-full px-4 py-1.5 text-xs text-gold font-medium mb-6">
          ✨ Sistema de gestión para comercios argentinos
        </div>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-ivory leading-tight mb-5">
          Todo lo que tu comercio<br />
          <span className="text-gold">necesita en un solo lugar</span>
        </h1>
        <p className="text-lg text-ivory/50 max-w-2xl mx-auto mb-8">
          POS, inventario, caja, proveedores, gastos, cotizaciones, devoluciones y comprobantes.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <a
            href="https://wa.me/5492215951728?text=Hola%2C%20quiero%20m%C3%A1s%20informaci%C3%B3n%20sobre%20Sistema%20Modular"
            target="_blank" rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 px-6 py-3 bg-gold hover:bg-gold-light text-navy font-bold rounded-2xl transition-colors shadow-xl shadow-gold/20 text-sm">
            <Store className="w-4 h-4" /> Contactanos por WhatsApp
          </a>
          <Link href="/login"
            className="flex items-center justify-center gap-2 px-6 py-3 bg-white/5 hover:bg-white/10 border border-gold/15 text-ivory font-medium rounded-2xl transition-colors text-sm">
            Ver demo → <span className="text-gold font-mono text-xs">pesca-del-sur</span>
          </Link>
        </div>
      </section>

      {/* ── Modules grid ── */}
      <section className="max-w-6xl mx-auto px-6 pb-24">
        <h2 className="text-center text-2xl font-bold text-ivory mb-2">Módulos incluidos</h2>
        <p className="text-center text-sm text-ivory/40 mb-10">Activá solo lo que necesitás según tu plan</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {MODULES.map((m) => (
            <div key={m.label} className="bg-white/3 border border-gold/10 hover:border-gold/25 rounded-2xl p-5 transition-colors group">
              <div className="w-9 h-9 bg-gold/10 rounded-xl flex items-center justify-center mb-3 group-hover:bg-gold/15 transition-colors">
                <m.icon className="w-4.5 h-4.5 text-gold" />
              </div>
              <p className="font-semibold text-ivory text-sm mb-1">{m.label}</p>
              <p className="text-xs text-ivory/40 leading-relaxed">{m.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Pricing ── */}
      <section className="max-w-5xl mx-auto px-6 pb-28">
        <h2 className="text-center text-2xl font-bold text-ivory mb-2">Planes</h2>
        <p className="text-center text-sm text-ivory/40 mb-10">Precios en pesos argentinos, sin costos ocultos</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {PLANS.map((plan) => (
            <div key={plan.name}
              className={`relative rounded-3xl p-6 border flex flex-col ${
                plan.highlight
                  ? 'bg-gold/10 border-gold/40 shadow-2xl shadow-gold/10'
                  : 'bg-white/3 border-gold/10'
              }`}>
              {plan.highlight && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-gold text-navy text-[10px] font-bold px-3 py-1 rounded-full">
                  MÁS POPULAR
                </div>
              )}
              <p className="text-xs font-semibold text-ivory/40 uppercase tracking-wider mb-1">{plan.name}</p>
              <p className="text-3xl font-extrabold text-ivory mb-0.5">{plan.price}</p>
              <p className="text-xs text-ivory/30 mb-5">{plan.sub}</p>
              <ul className="space-y-2 flex-1 mb-6">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-center gap-2 text-sm text-ivory/70">
                    <Check className="w-3.5 h-3.5 text-gold flex-shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link href={plan.href}
                className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-bold transition-colors ${
                  plan.highlight
                    ? 'bg-gold hover:bg-gold-light text-navy'
                    : 'bg-white/5 hover:bg-white/10 border border-white/10 text-ivory'
                }`}>
                {plan.cta} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="border-t border-gold/10 py-8 text-center">
        <p className="text-xs text-ivory/20">
          © {new Date().getFullYear()} Sistema Modular · Hecho en Argentina 🇦🇷  | {
          }
          <a
            href="https://helmdevs.framer.website/"
            target="_blank" rel="noopener noreferrer"
            className="text-gold hover:text-gold-light transition-colors font-medium"
          >Helm devs</a>
        </p>
      </footer>
    </div>
  );
}

