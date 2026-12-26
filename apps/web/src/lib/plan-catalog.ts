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
  moduleCatalog?: CustomModuleOption[];
}

export interface CustomModuleOption {
  key: string;
  label: string;
  desc: string;
  group: string;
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
    hasPOS: 6000,
    hasCashRegister: 3000,
    hasMenu: 2500,
    hasOnlineOrders: 4000,
    hasTables: 4000,
    hasBarcodeScanner: 2000,
    hasReturns: 1500,
    hasHR: 7000,
    hasBilling: 8000,
    hasCRM: 4000,
    hasCreditAccount: 3000,
    hasAppointments: 4000,
    hasSuppliers: 4000,
    hasExpenses: 2500,
    hasQuotes: 2500,
    hasExpiry: 2500,
    hasStats: 2500,
    hasFinancialReports: 6000,
    hasLiveDashboard: 4000,
    hasMobileApp: 2000,
    hasWhatsapp: 6000,
    hasAutoPurchases: 4000,
    hasNotifications: 2500,
    hasPaymentGateway: 4000,
    hasEcommerce: 4000,
    hasFranchise: 7000,
  },
};

export const CUSTOM_MODULE_OPTIONS: CustomModuleOption[] = [
  { key: 'hasPOS', label: 'Punto de Venta (POS) + Inventario', desc: 'Ventas rápidas, pantalla completa, stock, pagos mixtos y tickets PDF.', group: 'Operación y Ventas', defaultPrice: 6000 },
  { key: 'hasCashRegister', label: 'Control de Caja', desc: 'Apertura, cierre, arqueo y caja automática por horarios.', group: 'Operación y Ventas', defaultPrice: 3000, requires: ['hasPOS'] },
  { key: 'hasMenu', label: 'Carta Digital QR', desc: 'Menú público con QR, fotos, categorías, agotados y horarios.', group: 'Operación y Ventas', defaultPrice: 2500 },
  { key: 'hasOnlineOrders', label: 'Pedidos Online + Monitor (KDS)', desc: 'Recibí pedidos online con retiro/delivery y pantalla de cocina.', group: 'Operación y Ventas', defaultPrice: 4000 },
  { key: 'hasTables', label: 'Gestión de Mesas y Salón', desc: 'Mapa visual de salón, comandas, pre-cuenta y dividir cuenta.', group: 'Operación y Ventas', defaultPrice: 4000, requires: ['hasPOS', 'hasOnlineOrders'] },
  { key: 'hasBarcodeScanner', label: 'Códigos de Barras, Balanzas y Etiquetas', desc: 'Lector USB/cámara, balanzas de peso (kg/lt/m) e impresión de etiquetas.', group: 'Operación y Ventas', defaultPrice: 2000, requires: ['hasPOS'] },
  { key: 'hasReturns', label: 'Devoluciones y Cambios', desc: 'Anulaciones, cambios y reposición automática de stock.', group: 'Operación y Ventas', defaultPrice: 1500, requires: ['hasPOS'] },

  { key: 'hasHR', label: 'Vendedores, Personal y Nómina', desc: 'Hasta 6 cuentas con PIN, permisos por módulo, fichajes y nómina.', group: 'Personal y Fiscal', defaultPrice: 7000 },
  { key: 'hasBilling', label: 'Facturación Electrónica ARCA / AFIP', desc: 'Facturas A/B/C, Notas de Crédito, CAE, QR oficial y envío por WhatsApp.', group: 'Personal y Fiscal', defaultPrice: 8000, requires: ['hasPOS'] },

  { key: 'hasCRM', label: 'Clientes (CRM), Puntos y Abonos', desc: 'Ficha de clientes, historial, puntos y abonos recurrentes.', group: 'Clientes y Compras', defaultPrice: 4000 },
  { key: 'hasCreditAccount', label: 'Cuenta Corriente (Fiado)', desc: 'Fiados, saldos y pagos parciales por cliente.', group: 'Clientes y Compras', defaultPrice: 3000, requires: ['hasCRM'] },
  { key: 'hasAppointments', label: 'Turnos y Agenda de Servicios', desc: 'Reservas diarias y semanales por profesional o servicio.', group: 'Clientes y Compras', defaultPrice: 4000 },
  { key: 'hasSuppliers', label: 'Proveedores y Compras', desc: 'Órdenes de compra con factura adjunta, flete prorrateado y costos reales.', group: 'Clientes y Compras', defaultPrice: 4000 },
  { key: 'hasExpenses', label: 'Gastos Operativos', desc: 'Registro de egresos fijos y variables del local.', group: 'Clientes y Compras', defaultPrice: 2500 },
  { key: 'hasQuotes', label: 'Presupuestos', desc: 'Cotizaciones imprimibles convertibles en venta.', group: 'Clientes y Compras', defaultPrice: 2500 },
  { key: 'hasExpiry', label: 'Vencimientos y Lotes (FIFO)', desc: 'Alertas por fecha de vencimiento y control de lotes.', group: 'Clientes y Compras', defaultPrice: 2500 },

  { key: 'hasStats', label: 'Estadísticas y Reportes de Ventas', desc: 'Ranking de productos, horas pico, medios de pago y planillas Excel.', group: 'Analítica y Expansión', defaultPrice: 2500 },
  { key: 'hasFinancialReports', label: 'Reportes Financieros (P&L)', desc: 'Rentabilidad neta, márgenes y flujo de caja consolidado.', group: 'Analítica y Expansión', defaultPrice: 6000 },
  { key: 'hasLiveDashboard', label: 'Panel en Vivo', desc: 'Monitoreo en tiempo real de ventas, caja y actividad.', group: 'Analítica y Expansión', defaultPrice: 4000 },
  { key: 'hasMobileApp', label: 'WebApp Móvil (PWA) y Modo Offline', desc: 'Instalable en celular/tablet con operación ante cortes de internet.', group: 'Analítica y Expansión', defaultPrice: 2000 },
  { key: 'hasWhatsapp', label: 'WhatsApp Automático', desc: 'Envío de facturas PDF y avisos automáticos desde el WhatsApp del local.', group: 'Analítica y Expansión', defaultPrice: 6000 },
  { key: 'hasAutoPurchases', label: 'Reposición Automática + OCR', desc: 'Pedidos sugeridos por stock bajo y lectura de facturas.', group: 'Analítica y Expansión', defaultPrice: 4000, requires: ['hasSuppliers'] },
  { key: 'hasNotifications', label: 'Alertas Inteligentes', desc: 'Avisos automáticos de stock crítico y anomalías.', group: 'Analítica y Expansión', defaultPrice: 2500 },
  { key: 'hasPaymentGateway', label: 'Cobranzas / Mercado Pago QR y Point', desc: 'Integración de cobros digitales, QR dinámico y Point.', group: 'Analítica y Expansión', defaultPrice: 4000 },
  { key: 'hasEcommerce', label: 'Tienda Online (E-commerce)', desc: 'Tienda pública con carrito, stock sincronizado y envíos.', group: 'Analítica y Expansión', defaultPrice: 4000 },
  { key: 'hasFranchise', label: 'Multi-Sucursal y Franquicias (HQ)', desc: 'Panel corporativo, catálogo central y royalties.', group: 'Analítica y Expansión', defaultPrice: 7000, requires: ['hasPOS', 'hasFinancialReports'] },
];

function humanizeKey(key: string): string {
  const clean = key.replace(/^has/, '').replace(/([A-Z])/g, ' $1').trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : key;
}

/**
 * Construye dinámicamente la lista de módulos del Plan Personalizado a partir del backend
 * (`pricing.moduleCatalog` + cualquier clave nueva en `pricing.modules`), con fallback local.
 */
export function getDynamicCustomModules(pricing?: PlatformPricingData): CustomModuleOption[] {
  const baseList =
    Array.isArray(pricing?.moduleCatalog) && pricing.moduleCatalog.length > 0
      ? pricing.moduleCatalog
      : CUSTOM_MODULE_OPTIONS;

  const seen = new Set(baseList.map((m) => m.key));
  const result: CustomModuleOption[] = baseList.map((m) => ({
    ...m,
    defaultPrice: pricing?.modules?.[m.key] ?? m.defaultPrice,
  }));

  if (pricing?.modules) {
    for (const [key, price] of Object.entries(pricing.modules)) {
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        key,
        label: humanizeKey(key),
        desc: 'Módulo adicional habilitable en tu plan a medida.',
        group: 'Otros Módulos',
        defaultPrice: Number(price) || 0,
      });
    }
  }
  return result;
}

export function resolveCustomDependencies(
  selected: string[],
  catalog: CustomModuleOption[] = CUSTOM_MODULE_OPTIONS,
): { resolved: string[]; autoAdded: string[] } {
  const map = new Map(catalog.map((m) => [m.key, m]));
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

export function getDependentsOf(
  key: string,
  selected: string[],
  catalog: CustomModuleOption[] = CUSTOM_MODULE_OPTIONS,
): string[] {
  const selectedSet = new Set(selected);
  return catalog
    .filter((m) => selectedSet.has(m.key) && (m.requires ?? []).includes(key))
    .map((m) => m.key);
}

export function computeCustomMonthlyPrice(selected: string[], pricing: PlatformPricingData = DEFAULT_PRICING): number {
  const catalog = getDynamicCustomModules(pricing);
  const { resolved } = resolveCustomDependencies(selected, catalog);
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

export type PricingAudience = 'GASTRONOMY' | 'RETAIL';

export function buildPlanTiers(
  pricing: PlatformPricingData = DEFAULT_PRICING,
  audience?: PricingAudience,
): PlanTierUI[] {
  const p = pricing.plans;

  if (audience === 'RETAIL') {
    return [
      {
        key: 'BASIC',
        name: 'Inicial',
        tagline: 'POS e inventario para operar solo',
        description: 'Pensado para comercios, showrooms y prestadores de servicios atendidos por el dueño que quieren cobrar rápido y ordenar stock y caja.',
        monthlyPrice: p.BASIC,
        annualPrice: Math.round(p.BASIC * 0.8),
        maxUsersLabel: '1 único usuario (Titular)',
        badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
        features: [
          'Punto de Venta (POS) con pagos mixtos, cuotas y descuentos por medio de pago',
          'Inventario con códigos de barras, balanzas/unidades de medida y devoluciones',
          'Planilla de costos y exportación de Listas de Precios en Excel y PDF',
          'Control de Caja diaria y tickets térmicos o A4 con respaldo PDF',
          'Clientes (CRM) con historial y programa de puntos',
        ],
      },
      {
        key: 'PLUS',
        name: 'Plus',
        tagline: 'Equipo, ARCA, compras y turnos',
        description: 'Para comercios y servicios con vendedores que necesitan facturar con ARCA, cargar compras con costos reales y llevar cuentas corrientes.',
        monthlyPrice: p.PLUS,
        annualPrice: Math.round(p.PLUS * 0.8),
        maxUsersLabel: 'Hasta 6 vendedores con PIN',
        recommended: true,
        badgeClass: 'bg-gold/15 text-gold border-gold/35',
        features: [
          'Todo lo del Plan Inicial + hasta 6 vendedores con PIN, fichajes y nómina',
          'Facturación Electrónica ARCA / AFIP directa (Facturas A, B, C, NC y envío por WhatsApp)',
          'Proveedores y Compras con factura adjunta, lotes y prorrateo de envío/gastos',
          'Cuenta Corriente (fiado), Presupuestos imprimibles y Multi-Caja',
          'Agenda de Turnos, Abonos recurrentes y Segunda Pantalla para el cliente',
        ],
      },
      {
        key: 'PRO',
        name: 'Pro',
        tagline: 'Tienda online, WhatsApp y sucursales',
        description: 'Para negocios en expansión que venden por internet, automatizan avisos por WhatsApp y controlan rentabilidad o varias sucursales.',
        monthlyPrice: p.PRO,
        annualPrice: Math.round(p.PRO * 0.8),
        maxUsersLabel: 'Usuarios ilimitados',
        badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
        features: [
          'Todo lo del Plan Plus + usuarios y puestos ilimitados',
          'Tienda Online propia con stock sincronizado, retiro en local y envíos',
          'Cobros digitales integrados (QR dinámico y Mercado Pago Point)',
          'Reportes Financieros (P&L, márgenes y flujo de caja) + Panel en Vivo',
          'WhatsApp automático, Reposición inteligente y Multi-Sucursal / Franquicias',
        ],
      },
      {
        key: 'CUSTOM',
        name: 'Personalizado',
        tagline: 'Elegí módulo por módulo',
        description: 'Armá tu plan a medida sumando solo los módulos que tu comercio o servicio usa, con dependencias automáticas.',
        monthlyPrice: p.CUSTOM_BASE,
        annualPrice: Math.round(p.CUSTOM_BASE * 0.8),
        maxUsersLabel: '1 a ilimitados según módulos',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
        features: [
          'Base de plataforma + elegís exactamente qué módulos activar',
          'Dependencias calculadas automáticamente sin sorpresas',
          'Contratación automática por transferencia con activación inmediata',
          'Desarrollo de adaptaciones a medida con Helm Devs si lo necesitás',
        ],
      },
    ];
  }

  return [
    {
      key: 'MENU_ONLY',
      name: 'Menú QR',
      tagline: 'Solo carta digital para gastronomía',
      description: 'Ideal para restaurantes, bares y cafés que quieren mostrar su carta digital con QR, sin POS ni pedidos online.',
      monthlyPrice: p.MENU_ONLY,
      annualPrice: Math.round(p.MENU_ONLY * 0.8),
      maxUsersLabel: '1 cuenta (Titular)',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      features: [
        'Carta Digital QR pública con fotos, precios, categorías y modo Claro/Oscuro',
        'Marcá platos como "Agotado" en vivo y ordená tu carta al instante',
        'Portada personalizada con tu marca, colores y horarios de atención',
        'Código QR en alta resolución listo para imprimir en mesas o mostrador',
        'Actualización ilimitada de precios y productos desde el celular o la PC',
      ],
    },
    {
      key: 'BASIC',
      name: 'Inicial',
      tagline: 'POS esencial para operar solo',
      description: 'Pensado para locales gastronómicos atendidos por el dueño que necesitan cobrar rápido, ordenar caja y recibir pedidos online.',
      monthlyPrice: p.BASIC,
      annualPrice: Math.round(p.BASIC * 0.8),
      maxUsersLabel: '1 único usuario (Titular)',
      badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      features: [
        'Punto de Venta (POS) con pagos mixtos, cuotas y descuentos por medio de pago',
        'Carta Digital QR + recepción de Pedidos Online (retiro y delivery)',
        'Control de Insumos, mermas, devoluciones y Caja diaria',
        'Tickets y comandas térmicas o A4 con respaldo automático en PDF',
        'Venta por peso, balanzas, lectores y cajón de dinero',
      ],
    },
    {
      key: 'PLUS',
      name: 'Plus',
      tagline: 'Mesas, cocina, ARCA y equipo',
      description: 'Para restaurantes, bares y rotiserías con equipo que necesitan mesas, comandas de cocina, recetas y facturación ARCA.',
      monthlyPrice: p.PLUS,
      annualPrice: Math.round(p.PLUS * 0.8),
      maxUsersLabel: 'Hasta 6 usuarios con PIN',
      recommended: true,
      badgeClass: 'bg-gold/15 text-gold border-gold/35',
      features: [
        'Todo lo del Plan Inicial + hasta 6 mozos/cajeros con PIN, fichajes y nómina',
        'Facturación Electrónica ARCA / AFIP directa (Facturas A, B, C, NC y envío por WhatsApp)',
        'Mesas con pre-cuenta y dividir cuenta, Monitor de Cocina (KDS), recetas y modificadores',
        'Multi-Caja, Cuenta Corriente, Proveedores y Compras con costos reales',
        'Clientes (CRM) con puntos y Segunda Pantalla para mostrador',
      ],
    },
    {
      key: 'PRO',
      name: 'Pro',
      tagline: 'WhatsApp, finanzas y sucursales',
      description: 'Para locales gastronómicos en expansión que automatizan avisos por WhatsApp y controlan finanzas o varias sucursales.',
      monthlyPrice: p.PRO,
      annualPrice: Math.round(p.PRO * 0.8),
      maxUsersLabel: 'Usuarios ilimitados',
      badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
      features: [
        'Todo lo del Plan Plus + usuarios y puestos ilimitados',
        'Cobros digitales integrados (QR dinámico y Mercado Pago Point)',
        'Reportes Financieros (P&L, márgenes por plato y flujo de caja) + Panel en Vivo',
        'Avisos automáticos de pedidos listos por WhatsApp desde el número de tu local',
        'Reposición inteligente de insumos y Multi-Sucursal / Franquicias (HQ)',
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
        'Desarrollo de adaptaciones a medida con Helm Devs si lo necesitás',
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
