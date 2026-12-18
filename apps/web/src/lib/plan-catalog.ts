export type PlanTierKey = 'MENU_ONLY' | 'BASIC' | 'PLUS' | 'PRO' | 'CUSTOM';

export interface PlatformPricingData {
  plans: {
    MENU_ONLY: number;
    BASIC: number;
    PLUS: number;
    PRO: number;
    CUSTOM_BASE: number;
  };
  modules: Record<string, number>;
}

export interface CustomModuleOption {
  key: string;
  label: string;
  desc: string;
  group: 'Operación y Ventas' | 'Personal y Fiscal' | 'Clientes y Compras' | 'Analítica y Expansión';
  defaultPrice: number;
  requires?: string[];
}

export const SUPPORT_WHATSAPP_NUMBER = '5491178149813';
export const SUPPORT_WHATSAPP_URL = `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}`;

export const DEFAULT_PRICING: PlatformPricingData = {
  plans: {
    MENU_ONLY: 8000,
    BASIC: 15000,
    PLUS: 40000,
    PRO: 80000,
    CUSTOM_BASE: 8000,
  },
  modules: {
    hasPOS: 12000,
    hasCashRegister: 6000,
    hasOnlineOrders: 10000,
    hasTables: 10000,
    hasHR: 18000,
    hasBilling: 20000,
    hasCRM: 9000,
    hasCreditAccount: 7000,
    hasAppointments: 10000,
    hasSuppliers: 9000,
    hasExpenses: 6000,
    hasQuotes: 6000,
    hasExpiry: 6000,
    hasFinancialReports: 15000,
    hasLiveDashboard: 10000,
    hasWhatsapp: 15000,
    hasAutoPurchases: 10000,
    hasNotifications: 6000,
    hasPaymentGateway: 8000,
    hasEcommerce: 10000,
    hasFranchise: 35000,
  },
};

export const CUSTOM_MODULE_OPTIONS: CustomModuleOption[] = [
  { key: 'hasPOS', label: 'Punto de Venta (POS) + Inventario', desc: 'Ventas rápidas, pantalla completa, stock, turnos, tickets PDF y devoluciones.', group: 'Operación y Ventas', defaultPrice: 12000 },
  { key: 'hasCashRegister', label: 'Control de Caja', desc: 'Apertura, cierre, arqueo y caja automática por horarios.', group: 'Operación y Ventas', defaultPrice: 6000, requires: ['hasPOS'] },
  { key: 'hasOnlineOrders', label: 'Pedidos Online + Monitor (KDS)', desc: 'Recibí pedidos desde la Carta Pública con corte antes del cierre.', group: 'Operación y Ventas', defaultPrice: 10000 },
  { key: 'hasTables', label: 'Gestión de Mesas', desc: 'Mapa visual de salón, comandas, división de cuentas y mozos.', group: 'Operación y Ventas', defaultPrice: 10000, requires: ['hasPOS', 'hasOnlineOrders'] },

  { key: 'hasHR', label: 'Administración de Vendedores y Personal', desc: 'Hasta 6 cuentas con PIN, permisos por módulo, trazabilidad de movimientos y nómina.', group: 'Personal y Fiscal', defaultPrice: 18000 },
  { key: 'hasBilling', label: 'Facturación Electrónica ARCA / AFIP', desc: 'Facturas A/B/C, Notas de Crédito, CAE, QR oficial y subcarpeta facturas.', group: 'Personal y Fiscal', defaultPrice: 20000, requires: ['hasPOS'] },

  { key: 'hasCRM', label: 'Clientes (CRM) y Abonos', desc: 'Ficha de clientes, historial, abonos recurrentes y cuotas.', group: 'Clientes y Compras', defaultPrice: 9000 },
  { key: 'hasCreditAccount', label: 'Cuenta Corriente', desc: 'Fiados, saldos y pagos parciales por cliente.', group: 'Clientes y Compras', defaultPrice: 7000, requires: ['hasCRM'] },
  { key: 'hasAppointments', label: 'Turnos y Agenda de Servicios', desc: 'Reservas diarias y semanales por profesional o servicio.', group: 'Clientes y Compras', defaultPrice: 10000 },
  { key: 'hasSuppliers', label: 'Proveedores y Compras', desc: 'Órdenes de compra, historial de costos y recepción.', group: 'Clientes y Compras', defaultPrice: 9000 },
  { key: 'hasExpenses', label: 'Gastos Operativos', desc: 'Registro de egresos fijos y variables del local.', group: 'Clientes y Compras', defaultPrice: 6000 },
  { key: 'hasQuotes', label: 'Presupuestos', desc: 'Cotizaciones imprimibles convertibles en venta.', group: 'Clientes y Compras', defaultPrice: 6000 },
  { key: 'hasExpiry', label: 'Vencimientos y Lotes (FIFO)', desc: 'Alertas por fecha de vencimiento de mercadería.', group: 'Clientes y Compras', defaultPrice: 6000 },

  { key: 'hasFinancialReports', label: 'Reportes Financieros (P&L)', desc: 'Rentabilidad neta, márgenes y flujo de caja consolidado.', group: 'Analítica y Expansión', defaultPrice: 15000 },
  { key: 'hasLiveDashboard', label: 'Panel en Vivo', desc: 'Monitoreo en tiempo real de ventas, caja y actividad.', group: 'Analítica y Expansión', defaultPrice: 10000 },
  { key: 'hasWhatsapp', label: 'Notificaciones por WhatsApp', desc: 'Avisos automáticos de pedidos listos al cliente y equipo.', group: 'Analítica y Expansión', defaultPrice: 15000 },
  { key: 'hasAutoPurchases', label: 'Reposición Automática + OCR', desc: 'Pedidos sugeridos por stock bajo y lectura de facturas.', group: 'Analítica y Expansión', defaultPrice: 10000, requires: ['hasSuppliers'] },
  { key: 'hasNotifications', label: 'Alertas Inteligentes', desc: 'Avisos automáticos de stock crítico y anomalías.', group: 'Analítica y Expansión', defaultPrice: 6000 },
  { key: 'hasPaymentGateway', label: 'Cobranzas / MercadoPago', desc: 'Integración de cobros digitales y links de pago.', group: 'Analítica y Expansión', defaultPrice: 8000 },
  { key: 'hasEcommerce', label: 'E-commerce', desc: 'Sincronización con tienda online.', group: 'Analítica y Expansión', defaultPrice: 10000 },
  { key: 'hasFranchise', label: 'Multi-Sucursal y Franquicias (HQ)', desc: 'Panel corporativo, catálogo central y royalties.', group: 'Analítica y Expansión', defaultPrice: 35000, requires: ['hasPOS', 'hasFinancialReports'] },
];

export function resolveCustomDependencies(selected: string[]): { resolved: string[]; autoAdded: string[] } {
  const map = new Map(CUSTOM_MODULE_OPTIONS.map((m) => [m.key, m]));
  const out = new Set<string>();
  const autoAdded: string[] = [];

  const add = (key: string, isAuto: boolean) => {
    if (!map.has(key) || out.has(key)) return;
    out.add(key);
    if (isAuto) autoAdded.push(key);
    for (const dep of map.get(key)?.requires ?? []) {
      add(dep, true);
    }
  };

  for (const k of selected) add(k, false);
  return { resolved: Array.from(out), autoAdded };
}

export function getDependentsOf(key: string, selected: string[]): string[] {
  const selectedSet = new Set(selected);
  return CUSTOM_MODULE_OPTIONS
    .filter((m) => selectedSet.has(m.key) && (m.requires ?? []).includes(key))
    .map((m) => m.key);
}

export function computeCustomMonthlyPrice(selected: string[], pricing: PlatformPricingData = DEFAULT_PRICING): number {
  const { resolved } = resolveCustomDependencies(selected);
  return (
    pricing.plans.CUSTOM_BASE +
    resolved.reduce((acc, k) => acc + (pricing.modules[k] ?? 0), 0)
  );
}

export interface PlanTierUI {
  key: PlanTierKey;
  name: string;
  tagline: string;
  description: string;
  monthlyPrice: number;
  annualPrice: number; // precio mensual equivalente (-20%)
  maxUsersLabel: string;
  recommended?: boolean;
  badgeClass: string;
  features: string[];
}

export const BANK_TRANSFER_CONFIG = {
  alias: process.env.NEXT_PUBLIC_BANK_ALIAS || 'tmolina.bru.6682',
  holder: process.env.NEXT_PUBLIC_BANK_HOLDER || 'Thiago Manuel Molina',
  bank: process.env.NEXT_PUBLIC_BANK_NAME || 'Brubank',
  cbu: process.env.NEXT_PUBLIC_BANK_CBU || '1430001713051574620015',
  instructions:
    process.env.NEXT_PUBLIC_BANK_INSTRUCTIONS ||
    'Realizá la transferencia al alias indicado y subí el comprobante (imagen o PDF) para obtener acceso inmediato.',
};

export function buildPlanTiers(pricing: PlatformPricingData = DEFAULT_PRICING): PlanTierUI[] {
  const p = pricing.plans;
  return [
    {
      key: 'MENU_ONLY',
      name: 'Menú QR',
      tagline: 'Solo carta digital para restaurantes',
      description: 'Ideal para restaurantes, bares y cafés que solo necesitan mostrar su menú con QR sin pedidos ni POS.',
      monthlyPrice: p.MENU_ONLY,
      annualPrice: Math.round(p.MENU_ONLY * 0.8),
      maxUsersLabel: '1 cuenta (Titular)',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      features: [
        'Carta Digital QR pública con selector Claro/Oscuro para el cliente',
        'Platos con fotos recortables (4:3), precios por unidad o por peso (kg/g/lt) y etiquetas',
        'Switch de "Agotado" en vivo y orden manual o por precio',
        'Personalización de portada (3:1), subtítulo y color de acento',
        'Horarios de atención visibles y descarga de QR en alta resolución',
      ],
    },
    {
      key: 'BASIC',
      name: 'Inicial',
      tagline: 'POS esencial para cuenta única',
      description: 'Para emprendedores y comercios operados por el dueño que necesitan cobrar rápido y controlar stock.',
      monthlyPrice: p.BASIC,
      annualPrice: Math.round(p.BASIC * 0.8),
      maxUsersLabel: '1 único usuario (sin vendedores)',
      badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      features: [
        'Punto de Venta (POS) completo + Cajón de dinero físico (ESC/POS)',
        'Venta por peso fraccionado (kg/g/lt/m) y lectura de balanzas EAN-13 / USB',
        'Tickets térmicos/A4 + guardado automático PDF en carpetas DD-MM-YYYY',
        'Inventario, Categorías, Promociones, Devoluciones y Control de Caja',
        'Clientes (CRM) con Programa de Puntos + Carta Digital QR y Pedidos',
      ],
    },
    {
      key: 'PLUS',
      name: 'Plus',
      tagline: 'Vendedores, pedidos online y facturación ARCA',
      description: 'El plan más completo para gastronomía y comercios con equipo, pedidos online y facturación fiscal.',
      monthlyPrice: p.PLUS,
      annualPrice: Math.round(p.PLUS * 0.8),
      maxUsersLabel: 'Hasta 6 vendedores con PIN',
      recommended: true,
      badgeClass: 'bg-gold/15 text-gold border-gold/35',
      features: [
        'Todo lo del Plan Inicial + hasta 6 vendedores con PIN, fichajes y nómina',
        'Recetas / Escandallos (costo real, margen y descuento automático de insumos)',
        'Modificadores/adicionales con precio + Pantalla Cliente (/visor-cliente) + Comandas por sector',
        'Facturación Electrónica ARCA / AFIP integrada en el POS (CAE + QR)',
        'Gestión de Mesas, Multi-Caja, Pedidos Online (KDS), Abonos, Turnos y Proveedores',
      ],
    },
    {
      key: 'PRO',
      name: 'Pro',
      tagline: 'Automatización, finanzas y franquicias',
      description: 'Para negocios de alto volumen que automatizan reposición, WhatsApp, finanzas P&L y sucursales.',
      monthlyPrice: p.PRO,
      annualPrice: Math.round(p.PRO * 0.8),
      maxUsersLabel: 'Usuarios ilimitados',
      badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
      features: [
        'Todo lo del Plan Plus + usuarios ilimitados',
        'Cobro con QR dinámico / Mercado Pago Point en mostrador + Visor Cliente',
        'Reportes Financieros (P&L, márgenes y flujo de caja) + Panel en Vivo',
        'Notificaciones por WhatsApp, Auditoría completa y Reposición con OCR',
        'E-commerce y Multi-Sucursal / Franquicias (HQ)',
      ],
    },
    {
      key: 'CUSTOM',
      name: 'Personalizado',
      tagline: 'Elegí módulo por módulo',
      description: 'Armá tu plan a medida sumando solo los módulos que tu negocio usa, con dependencias automáticas.',
      monthlyPrice: p.CUSTOM_BASE,
      annualPrice: Math.round(p.CUSTOM_BASE * 0.8),
      maxUsersLabel: '1 a ilimitados según módulos',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
      features: [
        'Base de plataforma + elegís exactamente qué módulos activar',
        'Dependencias calculadas automáticamente sin sorpresas',
        'Contratación automática por transferencia con activación inmediata',
        'Asesoramiento directo por WhatsApp si tenés dudas',
      ],
    },
  ];
}

export const PLAN_TIERS: PlanTierUI[] = buildPlanTiers(DEFAULT_PRICING);

export const PLAN_TIER_RANK: Record<PlanTierKey, number> = {
  MENU_ONLY: 0,
  BASIC: 1,
  PLUS: 2,
  PRO: 3,
  CUSTOM: 2,
};

export function normalizePlanKey(plan?: string | null): PlanTierKey {
  const norm = (plan ?? '').toUpperCase().trim();
  if (norm === 'MENU_ONLY' || norm === 'MENÚ QR' || norm === 'MENU QR') return 'MENU_ONLY';
  if (norm === 'CUSTOM' || norm === 'PERSONALIZADO') return 'CUSTOM';
  if (norm === 'PRO' || norm === 'PREMIUM' || norm === 'ENTERPRISE') return 'PRO';
  if (norm === 'PLUS' || norm === 'PROFESIONAL') return 'PLUS';
  return 'BASIC';
}

export function getPlanTierMeta(plan?: string | null, pricing: PlatformPricingData = DEFAULT_PRICING): PlanTierUI {
  const key = normalizePlanKey(plan);
  const tiers = buildPlanTiers(pricing);
  return tiers.find((p) => p.key === key) ?? tiers[1];
}

const FEATURE_MIN_TIER: Record<string, PlanTierKey> = {
  hasMenu: 'MENU_ONLY',
  hasPOS: 'BASIC',
  hasCashRegister: 'BASIC',
  hasReturns: 'BASIC',
  hasStats: 'BASIC',
  hasMobileApp: 'BASIC',
  hasOnlineOrders: 'BASIC',
  hasCRM: 'BASIC',
  hasTables: 'PLUS',
  hasBilling: 'PLUS',
  hasHR: 'PLUS',
  hasAppointments: 'PLUS',
  hasSuppliers: 'PLUS',
  hasExpenses: 'PLUS',
  hasQuotes: 'PLUS',
  hasCreditAccount: 'PLUS',
  hasExpiry: 'PLUS',
  hasFranchise: 'PRO',
  hasFinancialReports: 'PRO',
  hasLiveDashboard: 'PRO',
  hasAutoPurchases: 'PRO',
  hasNotifications: 'PRO',
  hasWhatsapp: 'PRO',
  hasPaymentGateway: 'PRO',
  hasEcommerce: 'PRO',
};

export function getRequiredPlanNameForFeature(flag?: string | null): string {
  const tier = (flag && FEATURE_MIN_TIER[flag]) || 'PRO';
  return getPlanTierMeta(tier).name;
}

export function fmtARS(n: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(n);
}

/** Obtiene los precios editables desde la API pública (con fallback seguro a DEFAULT_PRICING) */
export async function fetchLivePricing(): Promise<PlatformPricingData> {
  try {
    const base = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
    const res = await fetch(`${base}/plans/pricing`, { cache: 'no-store' });
    if (!res.ok) return DEFAULT_PRICING;
    const json = await res.json();
    if (json?.plans && json?.modules) return json as PlatformPricingData;
    return DEFAULT_PRICING;
  } catch {
    return DEFAULT_PRICING;
  }
}
