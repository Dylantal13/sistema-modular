import { prisma } from './prisma';

export type FixedPlanKey = 'MENU_ONLY' | 'BASIC' | 'PLUS' | 'PRO';
export type AnyPlanKey = FixedPlanKey | 'CUSTOM';

export interface ModuleCatalogItem {
  key: string;
  label: string;
  desc: string;
  group: string;
  defaultPrice: number;
  requires?: string[];
  audience?: 'BOTH' | 'GASTRONOMY' | 'RETAIL';
}

export interface PlatformPricingData {
  plans: {
    MENU_ONLY: number;
    BASIC: number;
    PLUS: number;
    PRO: number;
    CUSTOM_BASE: number;
  };
  modules: Record<string, number>;
  moduleCatalog?: ModuleCatalogItem[];
  planModules?: Record<FixedPlanKey, string[]>;
}

export const DEFAULT_PLAN_MODULES: Record<FixedPlanKey, string[]> = {
  MENU_ONLY: ['hasMenu'],
  BASIC: ['hasMenu', 'hasPOS', 'hasCashRegister', 'hasReturns', 'hasStats', 'hasMobileApp', 'hasOnlineOrders', 'hasCRM'],
  PLUS: [
    'hasMenu', 'hasPOS', 'hasCashRegister', 'hasReturns', 'hasStats', 'hasFinancialReports', 'hasMobileApp',
    'hasOnlineOrders', 'hasTables', 'hasHR', 'hasBilling', 'hasCRM', 'hasAppointments',
    'hasSuppliers', 'hasExpenses', 'hasQuotes', 'hasCreditAccount', 'hasExpiry',
  ],
  PRO: [
    'hasMenu', 'hasPOS', 'hasCashRegister', 'hasReturns', 'hasStats', 'hasFinancialReports', 'hasMobileApp',
    'hasOnlineOrders', 'hasTables', 'hasHR', 'hasBilling', 'hasCRM', 'hasAppointments',
    'hasSuppliers', 'hasExpenses', 'hasQuotes', 'hasCreditAccount', 'hasExpiry',
    'hasLiveDashboard', 'hasAutoPurchases', 'hasNotifications', 'hasWhatsapp',
    'hasPaymentGateway', 'hasEcommerce', 'hasRoutes', 'hasFranchise',
  ],
};

/**
 * Fuente única de verdad de todos los módulos contratables en Plan Personalizado.
 * Al agregar un nuevo módulo acá (o en PlatformSettings.pricingJson.modules), aparece
 * automáticamente en el Landing, /precios y el panel de plataforma sin tocar otros archivos.
 */
export const DEFAULT_MODULE_CATALOG: ModuleCatalogItem[] = [
  { key: 'hasPOS', label: 'Punto de Venta (POS) + Inventario', desc: 'Ventas rápidas, stock, códigos de barras, balanzas, devoluciones, estadísticas y tickets PDF.', group: 'Operación y Ventas', defaultPrice: 4500 },
  { key: 'hasCashRegister', label: 'Control de Caja', desc: 'Apertura, cierre, arqueo y caja automática por horarios.', group: 'Operación y Ventas', defaultPrice: 2500, requires: ['hasPOS'] },
  { key: 'hasOnlineOrders', label: 'Pedidos Online + Monitor (KDS)', desc: 'Recibí pedidos online con retiro/delivery y pantalla de cocina.', group: 'Operación y Ventas', defaultPrice: 3500, audience: 'GASTRONOMY' },
  { key: 'hasTables', label: 'Gestión de Mesas y Salón', desc: 'Mapa visual de salón, comandas, pre-cuenta y dividir cuenta.', group: 'Operación y Ventas', defaultPrice: 4000, requires: ['hasPOS', 'hasOnlineOrders'], audience: 'GASTRONOMY' },

  { key: 'hasHR', label: 'Vendedores, Personal y Nómina', desc: 'Hasta 6 cuentas con PIN, permisos por módulo, fichajes y nómina.', group: 'Personal y Fiscal', defaultPrice: 5000 },
  { key: 'hasBilling', label: 'Facturación Electrónica ARCA / AFIP', desc: 'Facturas A/B/C, Notas de Crédito, CAE, QR oficial y envío por WhatsApp.', group: 'Personal y Fiscal', defaultPrice: 6000, requires: ['hasPOS'] },

  { key: 'hasCRM', label: 'Clientes (CRM), Puntos y Abonos', desc: 'Ficha de clientes, historial, puntos y abonos recurrentes.', group: 'Clientes y Compras', defaultPrice: 3000 },
  { key: 'hasCreditAccount', label: 'Cuenta Corriente (Fiado)', desc: 'Fiados, saldos y pagos parciales por cliente.', group: 'Clientes y Compras', defaultPrice: 2500, requires: ['hasCRM'] },
  { key: 'hasAppointments', label: 'Turnos y Agenda de Servicios', desc: 'Reservas diarias y semanales por profesional o servicio.', group: 'Clientes y Compras', defaultPrice: 3000, audience: 'RETAIL' },
  { key: 'hasSuppliers', label: 'Proveedores y Compras', desc: 'Órdenes de compra con factura adjunta, flete prorrateado y costos reales.', group: 'Clientes y Compras', defaultPrice: 3500 },
  { key: 'hasExpenses', label: 'Gastos Operativos', desc: 'Registro de egresos fijos y variables del local.', group: 'Clientes y Compras', defaultPrice: 2000 },
  { key: 'hasQuotes', label: 'Presupuestos', desc: 'Cotizaciones imprimibles convertibles en venta.', group: 'Clientes y Compras', defaultPrice: 2000, audience: 'RETAIL' },
  { key: 'hasExpiry', label: 'Vencimientos y Lotes (FIFO)', desc: 'Alertas por fecha de vencimiento y control de lotes.', group: 'Clientes y Compras', defaultPrice: 2000 },

  { key: 'hasFinancialReports', label: 'Reportes Financieros (P&L)', desc: 'Rentabilidad neta, márgenes y flujo de caja consolidado.', group: 'Analítica y Expansión', defaultPrice: 4000 },
  { key: 'hasLiveDashboard', label: 'Panel en Vivo', desc: 'Monitoreo en tiempo real de ventas, caja y actividad.', group: 'Analítica y Expansión', defaultPrice: 3000 },
  { key: 'hasWhatsapp', label: 'WhatsApp Automático', desc: 'Envío de facturas PDF y avisos automáticos desde el WhatsApp del local.', group: 'Analítica y Expansión', defaultPrice: 4500 },
  { key: 'hasAutoPurchases', label: 'Reposición Automática + OCR', desc: 'Pedidos sugeridos por stock bajo y lectura de facturas.', group: 'Analítica y Expansión', defaultPrice: 3000, requires: ['hasSuppliers'] },
  { key: 'hasPaymentGateway', label: 'Cobranzas / Mercado Pago QR y Point', desc: 'Integración de cobros digitales, QR dinámico y Point.', group: 'Analítica y Expansión', defaultPrice: 3000 },
  { key: 'hasEcommerce', label: 'Tienda Online (E-commerce)', desc: 'Tienda pública con carrito, pedidos de tienda, stock sincronizado y envíos.', group: 'Analítica y Expansión', defaultPrice: 3500, audience: 'RETAIL' },
  { key: 'hasRoutes', label: 'Rutas de Reparto y Preventa', desc: 'Zonas fijas con clientes y pedidos agrupados, Hojas de Depósito (Pesables, No Pesables y Hoja de Ruta) y cobro directo.', group: 'Analítica y Expansión', defaultPrice: 3000, audience: 'RETAIL' },
  { key: 'hasFranchise', label: 'Multi-Sucursal y Franquicias (HQ)', desc: 'Panel corporativo, catálogo central y royalties.', group: 'Analítica y Expansión', defaultPrice: 4500, requires: ['hasPOS', 'hasFinancialReports'] },
];

export const DEFAULT_PRICING: PlatformPricingData = {
  plans: {
    MENU_ONLY: 8000,
    BASIC: 15000,
    PLUS: 40000,
    PRO: 80000,
    CUSTOM_BASE: 8000,
  },
  modules: Object.fromEntries(DEFAULT_MODULE_CATALOG.map((m) => [m.key, m.defaultPrice])),
  moduleCatalog: DEFAULT_MODULE_CATALOG,
  planModules: DEFAULT_PLAN_MODULES,
};

export const CUSTOM_MODULE_DEPENDENCIES: Record<string, string[]> = Object.fromEntries(
  DEFAULT_MODULE_CATALOG.filter((m) => m.requires && m.requires.length > 0).map((m) => [m.key, m.requires!]),
);

export function resolveCustomModulesWithDeps(selected: string[], validModuleKeys?: Iterable<string>): string[] {
  const validKeys = new Set(validModuleKeys ?? Object.keys(DEFAULT_PRICING.modules));
  const out = new Set<string>();
  const addWithDeps = (key: string) => {
    if (!validKeys.has(key) || out.has(key)) return;
    out.add(key);
    for (const dep of CUSTOM_MODULE_DEPENDENCIES[key] ?? []) {
      addWithDeps(dep);
    }
  };
  for (const k of selected) addWithDeps(k);
  return Array.from(out);
}

function humanizeModuleKey(key: string): string {
  const clean = key.replace(/^has/, '').replace(/([A-Z])/g, ' $1').trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : key;
}

export function mergePlatformPricing(raw: unknown): PlatformPricingData {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const plansObj = obj.plans && typeof obj.plans === 'object' ? obj.plans : {};
  const modsObj = obj.modules && typeof obj.modules === 'object' ? obj.modules : {};

  const safeNum = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
  };

  const modules: Record<string, number> = {};
  for (const [k, defVal] of Object.entries(DEFAULT_PRICING.modules)) {
    modules[k] = safeNum(modsObj[k], defVal);
  }
  // Preservar automáticamente cualquier módulo nuevo agregado dinámicamente en DB
  const extraCatalog: ModuleCatalogItem[] = [];
  for (const [k, rawVal] of Object.entries(modsObj)) {
    if (k in modules) continue;
    const price = safeNum(rawVal, -1);
    if (price >= 0) {
      modules[k] = price;
      extraCatalog.push({
        key: k,
        label: humanizeModuleKey(k),
        desc: 'Módulo adicional habilitable en tu plan a medida.',
        group: 'Otros Módulos',
        defaultPrice: price,
      });
    }
  }

  const rawPlanMods = obj.planModules && typeof obj.planModules === 'object' ? obj.planModules : {};
  const normalizeModList = (val: unknown, fallback: string[]): string[] =>
    Array.isArray(val) ? Array.from(new Set(val.filter((x): x is string => typeof x === 'string' && x.startsWith('has')))) : fallback;

  const planModules: Record<FixedPlanKey, string[]> = {
    MENU_ONLY: normalizeModList(rawPlanMods.MENU_ONLY, DEFAULT_PLAN_MODULES.MENU_ONLY),
    BASIC: normalizeModList(rawPlanMods.BASIC, DEFAULT_PLAN_MODULES.BASIC),
    PLUS: normalizeModList(rawPlanMods.PLUS, DEFAULT_PLAN_MODULES.PLUS),
    PRO: normalizeModList(rawPlanMods.PRO, DEFAULT_PLAN_MODULES.PRO),
  };

  return {
    plans: {
      MENU_ONLY: safeNum(plansObj.MENU_ONLY, DEFAULT_PRICING.plans.MENU_ONLY),
      BASIC: safeNum(plansObj.BASIC, DEFAULT_PRICING.plans.BASIC),
      PLUS: safeNum(plansObj.PLUS, DEFAULT_PRICING.plans.PLUS),
      PRO: safeNum(plansObj.PRO, DEFAULT_PRICING.plans.PRO),
      CUSTOM_BASE: safeNum(plansObj.CUSTOM_BASE, DEFAULT_PRICING.plans.CUSTOM_BASE),
    },
    modules,
    moduleCatalog: [
      ...DEFAULT_MODULE_CATALOG.map((m) => ({ ...m, defaultPrice: modules[m.key] ?? m.defaultPrice })),
      ...extraCatalog,
    ],
    planModules,
  };
}

export async function getPlatformPricing(): Promise<PlatformPricingData> {
  try {
    const cfg = await prisma.platformBillingConfig.findUnique({
      where: { id: 'default' },
      select: { pricingJson: true },
    });
    return mergePlatformPricing(cfg?.pricingJson);
  } catch {
    return DEFAULT_PRICING;
  }
}

export function calculatePlanPrice(
  pricing: PlatformPricingData,
  targetPlan: AnyPlanKey,
  billingCycle: 'MONTHLY' | 'ANNUAL',
  customModules: string[] = [],
): number {
  let monthly = pricing.plans.BASIC;
  if (targetPlan === 'MENU_ONLY') monthly = pricing.plans.MENU_ONLY;
  else if (targetPlan === 'BASIC') monthly = pricing.plans.BASIC;
  else if (targetPlan === 'PLUS') monthly = pricing.plans.PLUS;
  else if (targetPlan === 'PRO') monthly = pricing.plans.PRO;
  else if (targetPlan === 'CUSTOM') {
    const resolved = resolveCustomModulesWithDeps(customModules);
    monthly =
      pricing.plans.CUSTOM_BASE +
      resolved.reduce((acc, k) => acc + (pricing.modules[k] ?? 0), 0);
  }

  if (billingCycle === 'ANNUAL') {
    return Math.round(monthly * 0.8 * 12);
  }
  return monthly;
}

export function buildSubscriptionFlagsForPlan(
  targetPlan: AnyPlanKey,
  customModules: string[] = [],
  planModulesOverride?: Partial<Record<FixedPlanKey, string[]>>,
) {
  const baseFalse = {
    hasPOS: false,
    hasBilling: false,
    hasStats: false,
    hasCashRegister: false,
    hasSuppliers: false,
    hasExpenses: false,
    hasQuotes: false,
    hasReturns: false,
    hasCRM: false,
    hasCreditAccount: false,
    hasFinancialReports: false,
    hasAutoPurchases: false,
    hasNotifications: false,
    hasBarcodeScanner: false,
    hasPaymentGateway: false,
    hasEcommerce: false,
    hasRoutes: false,
    hasAppointments: false,
    hasMobileApp: false,
    hasLiveDashboard: false,
    hasWhatsapp: false,
    hasExpiry: false,
    hasMenu: true,
    hasOnlineOrders: false,
    hasTables: false,
    hasHR: false,
    hasFranchise: false,
    customModules: [] as string[],
    maxUsers: 1,
  };

  if (targetPlan !== 'CUSTOM' && planModulesOverride && Array.isArray(planModulesOverride[targetPlan])) {
    const set = new Set(planModulesOverride[targetPlan]);
    const maxUsers =
      targetPlan === 'PRO' || set.has('hasFranchise')
        ? 999
        : targetPlan === 'PLUS' || set.has('hasHR')
          ? 6
          : 1;
    return {
      plan: targetPlan,
      ...baseFalse,
      hasMenu: set.has('hasMenu') || targetPlan === 'MENU_ONLY',
      hasPOS: set.has('hasPOS'),
      hasCashRegister: set.has('hasCashRegister'),
      hasReturns: set.has('hasReturns') || set.has('hasPOS'),
      hasStats: set.has('hasStats') || set.has('hasPOS') || set.has('hasFinancialReports'),
      hasBarcodeScanner: set.has('hasBarcodeScanner') || set.has('hasPOS'),
      hasMobileApp: set.has('hasMobileApp') || targetPlan !== 'MENU_ONLY',
      hasOnlineOrders: set.has('hasOnlineOrders') || set.has('hasEcommerce'),
      hasTables: set.has('hasTables'),
      hasHR: set.has('hasHR'),
      hasBilling: set.has('hasBilling'),
      hasCRM: set.has('hasCRM'),
      hasCreditAccount: set.has('hasCreditAccount'),
      hasAppointments: set.has('hasAppointments'),
      hasSuppliers: set.has('hasSuppliers'),
      hasExpenses: set.has('hasExpenses'),
      hasQuotes: set.has('hasQuotes'),
      hasExpiry: set.has('hasExpiry'),
      hasFinancialReports: set.has('hasFinancialReports'),
      hasLiveDashboard: set.has('hasLiveDashboard'),
      hasWhatsapp: set.has('hasWhatsapp'),
      hasAutoPurchases: set.has('hasAutoPurchases'),
      hasNotifications: set.has('hasNotifications') || set.has('hasPOS'),
      hasPaymentGateway: set.has('hasPaymentGateway'),
      hasEcommerce: set.has('hasEcommerce'),
      hasRoutes: set.has('hasRoutes'),
      hasFranchise: set.has('hasFranchise'),
      maxUsers,
    };
  }

  if (targetPlan === 'MENU_ONLY') {
    return { plan: 'MENU_ONLY' as const, ...baseFalse, hasMenu: true, maxUsers: 1 };
  }

  if (targetPlan === 'BASIC') {
    return {
      plan: 'BASIC' as const,
      ...baseFalse,
      hasPOS: true,
      hasCashRegister: true,
      hasReturns: true,
      hasStats: true,
      hasMobileApp: true,
      hasMenu: true,
      hasOnlineOrders: true,
      hasCRM: true,
      hasTables: false,
      hasHR: false,
      maxUsers: 1,
    };
  }

  if (targetPlan === 'PLUS') {
    return {
      plan: 'PLUS' as const,
      ...baseFalse,
      hasPOS: true,
      hasCashRegister: true,
      hasReturns: true,
      hasStats: true,
      hasFinancialReports: true,
      hasMobileApp: true,
      hasMenu: true,
      hasOnlineOrders: true,
      hasTables: true,
      hasHR: true,
      hasBilling: true,
      hasCRM: true,
      hasAppointments: true,
      hasSuppliers: true,
      hasExpenses: true,
      hasQuotes: true,
      hasCreditAccount: true,
      hasExpiry: true,
      maxUsers: 6,
    };
  }

  if (targetPlan === 'PRO') {
    return {
      plan: 'PRO' as const,
      ...baseFalse,
      hasPOS: true,
      hasCashRegister: true,
      hasReturns: true,
      hasStats: true,
      hasFinancialReports: true,
      hasMobileApp: true,
      hasMenu: true,
      hasOnlineOrders: true,
      hasTables: true,
      hasHR: true,
      hasBilling: true,
      hasCRM: true,
      hasAppointments: true,
      hasSuppliers: true,
      hasExpenses: true,
      hasQuotes: true,
      hasCreditAccount: true,
      hasExpiry: true,
      hasLiveDashboard: true,
      hasAutoPurchases: true,
      hasNotifications: true,
      hasWhatsapp: true,
      hasPaymentGateway: true,
      hasEcommerce: true,
      hasRoutes: true,
      hasFranchise: true,
      maxUsers: 999,
    };
  }

  // CUSTOM: base Menú QR + módulos seleccionados (con dependencias resueltas)
  const resolved = resolveCustomModulesWithDeps(customModules);
  const set = new Set(resolved);
  return {
    plan: 'CUSTOM' as const,
    ...baseFalse,
    hasMenu: true,
    hasPOS: set.has('hasPOS'),
    hasCashRegister: set.has('hasCashRegister'),
    hasReturns: set.has('hasPOS'),
    hasStats: set.has('hasPOS') || set.has('hasFinancialReports'),
    hasBarcodeScanner: set.has('hasPOS'),
    hasMobileApp: true,
    hasOnlineOrders: set.has('hasOnlineOrders') || set.has('hasEcommerce'),
    hasTables: set.has('hasTables'),
    hasHR: set.has('hasHR'),
    hasBilling: set.has('hasBilling'),
    hasCRM: set.has('hasCRM'),
    hasCreditAccount: set.has('hasCreditAccount'),
    hasAppointments: set.has('hasAppointments'),
    hasSuppliers: set.has('hasSuppliers'),
    hasExpenses: set.has('hasExpenses'),
    hasQuotes: set.has('hasQuotes'),
    hasExpiry: set.has('hasExpiry'),
    hasFinancialReports: set.has('hasFinancialReports'),
    hasLiveDashboard: set.has('hasLiveDashboard'),
    hasWhatsapp: set.has('hasWhatsapp'),
    hasAutoPurchases: set.has('hasAutoPurchases'),
    hasNotifications: set.has('hasPOS'),
    hasPaymentGateway: set.has('hasPaymentGateway'),
    hasEcommerce: set.has('hasEcommerce'),
    hasRoutes: set.has('hasRoutes'),
    hasFranchise: set.has('hasFranchise'),
    customModules: resolved,
    maxUsers: set.has('hasFranchise') ? 999 : set.has('hasHR') ? 6 : 1,
  };
}
