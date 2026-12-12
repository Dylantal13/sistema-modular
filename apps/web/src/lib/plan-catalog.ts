export type PlanTierKey = 'BASIC' | 'PLUS' | 'PRO';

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
  alias: process.env.NEXT_PUBLIC_BANK_ALIAS || 'helmdevs',
  holder: process.env.NEXT_PUBLIC_BANK_HOLDER || 'Thiago Manuel Molina',
  bank: process.env.NEXT_PUBLIC_BANK_NAME || 'Brubank',
  cbu: process.env.NEXT_PUBLIC_BANK_CBU || '1430001713051574620015',
  instructions:
    process.env.NEXT_PUBLIC_BANK_INSTRUCTIONS ||
    'Realizá la transferencia al alias indicado y subí el comprobante (imagen o PDF) para obtener acceso inmediato.',
};

export const PLAN_TIERS: PlanTierUI[] = [
  {
    key: 'BASIC',
    name: 'Básico',
    tagline: 'Operación diaria esencial',
    description: 'Ideal para emprendedores y comercios con 1 caja que quieren ordenar ventas y stock.',
    monthlyPrice: 15000,
    annualPrice: 12000,
    maxUsersLabel: 'Hasta 2 usuarios',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    features: [
      'Hasta 2 usuarios (Titular + 1 empleado)',
      'Punto de Venta (POS) rápido para mostrador y celular',
      'Carta Digital QR, Gestión de Mesas + Monitor de Pedidos / KDS',
      'Promociones acumulables y Control de Caja (Multi-Caja)',
      'Inventario, Categorías e Insumos Internos',
      'Devoluciones con reposición automática',
      'Historial de ventas, Estadísticas básicas y PWA móvil',
    ],
  },
  {
    key: 'PLUS',
    name: 'Plus',
    tagline: 'Gestión comercial, fiscal y clientes',
    description: 'Para comercios, gimnasios y servicios que facturan en ARCA, manejan clientes, abonos y turnos.',
    monthlyPrice: 40000,
    annualPrice: 32000,
    maxUsersLabel: 'Hasta 6 usuarios',
    recommended: true,
    badgeClass: 'bg-gold/15 text-gold border-gold/35',
    features: [
      'Todo lo del Plan Básico + hasta 6 usuarios con PIN',
      'Facturación Electrónica ARCA / AFIP (CAE automático)',
      'CRM de Clientes, Abonos/Cuotas y Control de Asistencias',
      'Personal avanzado: permisos RBAC, fichajes, sueldos e impuestos',
      'Turnos y Agenda visual diaria/semanal',
      'Proveedores, Compras y Gastos Operativos',
      'Presupuestos, Cuenta Corriente y Vencimientos (FIFO)',
    ],
  },
  {
    key: 'PRO',
    name: 'Pro',
    tagline: 'Automatización, finanzas y control total',
    description: 'Para negocios de alto volumen que automatizan reposición, cobranzas y alertas en tiempo real.',
    monthlyPrice: 100000,
    annualPrice: 80000,
    maxUsersLabel: 'Usuarios ilimitados',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    features: [
      'Todo lo del Plan Plus + usuarios ilimitados',
      'Reportes Financieros P&L, márgenes y flujo de caja',
      'Panel en Vivo (Live Dashboard) en tiempo real',
      'Pedidos Automáticos de reposición + Escaneo OCR',
      'Notificaciones y envíos por WhatsApp',
      'Alertas inteligentes + Auditoría completa del sistema',
      'Integraciones: MercadoPago y E-commerce',
      'Arquitectura Multi-Sucursal y Panel Corporativo de Franquicias (HQ)',
    ],
  },
];

export const PLAN_TIER_RANK: Record<PlanTierKey, number> = {
  BASIC: 1,
  PLUS: 2,
  PRO: 3,
};

export function normalizePlanKey(plan?: string | null): PlanTierKey {
  const norm = (plan ?? '').toUpperCase().trim();
  if (norm === 'PRO' || norm === 'PREMIUM' || norm === 'ENTERPRISE') return 'PRO';
  if (norm === 'PLUS' || norm === 'PROFESIONAL') return 'PLUS';
  return 'BASIC';
}

export function getPlanTierMeta(plan?: string | null): PlanTierUI {
  const key = normalizePlanKey(plan);
  return PLAN_TIERS.find((p) => p.key === key) ?? PLAN_TIERS[0];
}

const FEATURE_MIN_TIER: Record<string, PlanTierKey> = {
  hasPOS: 'BASIC',
  hasCashRegister: 'BASIC',
  hasReturns: 'BASIC',
  hasStats: 'BASIC',
  hasBarcodeScanner: 'BASIC',
  hasMobileApp: 'BASIC',
  hasMenu: 'BASIC',
  hasTables: 'BASIC',
  hasBilling: 'PLUS',
  hasHR: 'PLUS',
  hasCRM: 'PLUS',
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
