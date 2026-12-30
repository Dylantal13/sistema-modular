import { SubscriptionPlan } from '../../../../packages/database/generated/client';

export type PlanTierKey = 'BASIC' | 'PLUS' | 'PRO';

export interface PlanTierDefinition {
  key: PlanTierKey;
  enumValue: SubscriptionPlan;
  name: string;
  description: string;
  monthlyPrice: number;
  annualPrice: number; // precio mensual equivalente pagando anual (-20%)
  maxUsers: number;
  features: {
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
    hasPaymentGateway: boolean;
    hasEcommerce: boolean;
    hasAppointments: boolean;
    hasMobileApp: boolean;
    hasLiveDashboard: boolean;
    hasWhatsapp: boolean;
    hasExpiry: boolean;
    hasMenu: boolean;
    hasTables: boolean;
    hasHR: boolean;
    hasFranchise: boolean;
    hasRoutes: boolean;
  };
}

export const PLAN_CATALOG: Record<PlanTierKey, PlanTierDefinition> = {
  BASIC: {
    key: 'BASIC',
    enumValue: SubscriptionPlan.BASIC,
    name: 'Inicial',
    description: 'Operación diaria esencial para ordenar ventas, caja y stock',
    monthlyPrice: 15000,
    annualPrice: 12000,
    maxUsers: 1,
    features: {
      hasPOS: true,
      hasCashRegister: true,
      hasReturns: true,
      hasStats: true,
      hasBarcodeScanner: true,
      hasMobileApp: true,
      hasBilling: false,
      hasMenu: true,
      hasTables: false,
      hasHR: false,
      hasFranchise: false,
      hasCRM: true,
      hasAppointments: false,
      hasSuppliers: false,
      hasExpenses: false,
      hasQuotes: false,
      hasCreditAccount: false,
      hasExpiry: false,
      hasFinancialReports: false,
      hasLiveDashboard: false,
      hasAutoPurchases: false,
      hasNotifications: false,
      hasWhatsapp: false,
      hasPaymentGateway: false,
      hasEcommerce: false,
      hasRoutes: false,
    },
  },
  PLUS: {
    key: 'PLUS',
    enumValue: SubscriptionPlan.PLUS,
    name: 'Plus',
    description: 'Gestión comercial, facturación ARCA, Carta QR, clientes y turnos',
    monthlyPrice: 40000,
    annualPrice: 32000,
    maxUsers: 6,
    features: {
      hasPOS: true,
      hasCashRegister: true,
      hasReturns: true,
      hasStats: true,
      hasBarcodeScanner: true,
      hasMobileApp: true,
      hasBilling: true,
      hasMenu: true,
      hasTables: true,
      hasHR: true,
      hasFranchise: false,
      hasCRM: true,
      hasAppointments: true,
      hasSuppliers: true,
      hasExpenses: true,
      hasQuotes: true,
      hasCreditAccount: true,
      hasExpiry: true,
      hasFinancialReports: false,
      hasLiveDashboard: false,
      hasAutoPurchases: false,
      hasNotifications: false,
      hasWhatsapp: false,
      hasPaymentGateway: false,
      hasEcommerce: false,
      hasRoutes: false,
    },
  },
  PRO: {
    key: 'PRO',
    enumValue: SubscriptionPlan.PRO,
    name: 'Pro',
    description: 'Automatización, finanzas P&L, WhatsApp, OCR e integraciones sin límites',
    monthlyPrice: 80000,
    annualPrice: 64000,
    maxUsers: 999,
    features: {
      hasPOS: true,
      hasCashRegister: true,
      hasReturns: true,
      hasStats: true,
      hasBarcodeScanner: true,
      hasMobileApp: true,
      hasBilling: true,
      hasMenu: true,
      hasTables: true,
      hasHR: true,
      hasFranchise: true,
      hasCRM: true,
      hasAppointments: true,
      hasSuppliers: true,
      hasExpenses: true,
      hasQuotes: true,
      hasCreditAccount: true,
      hasExpiry: true,
      hasFinancialReports: true,
      hasLiveDashboard: true,
      hasAutoPurchases: true,
      hasNotifications: true,
      hasWhatsapp: true,
      hasPaymentGateway: true,
      hasEcommerce: true,
      hasRoutes: true,
    },
  },
};

export function resolvePlanTier(key?: string | null): PlanTierDefinition {
  const norm = (key ?? '').toUpperCase().trim();
  if (norm === 'MENU_ONLY' || norm === 'MENÚ QR' || norm === 'MENU QR') {
    return { ...PLAN_CATALOG.BASIC, name: 'Menú QR' };
  }
  if (norm === 'CUSTOM' || norm === 'PERSONALIZADO' || norm === 'PERS.' || norm === 'PERS') {
    return { ...PLAN_CATALOG.PLUS, name: 'Pers.' };
  }
  if (norm === 'PRO' || norm === 'PREMIUM' || norm === 'ENTERPRISE') return PLAN_CATALOG.PRO;
  if (norm === 'PLUS' || norm === 'PROFESIONAL') return PLAN_CATALOG.PLUS;
  return { ...PLAN_CATALOG.BASIC, name: 'Inicial' };
}
