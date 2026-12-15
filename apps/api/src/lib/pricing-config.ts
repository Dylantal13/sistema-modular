import { prisma } from './prisma';

export type FixedPlanKey = 'MENU_ONLY' | 'BASIC' | 'PLUS' | 'PRO';
export type AnyPlanKey = FixedPlanKey | 'CUSTOM';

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

export const DEFAULT_PRICING: PlatformPricingData = {
  plans: {
    MENU_ONLY: 8000,
    BASIC: 15000,
    PLUS: 89900,
    PRO: 159900,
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

export const CUSTOM_MODULE_DEPENDENCIES: Record<string, string[]> = {
  hasCashRegister: ['hasPOS'],
  hasTables: ['hasPOS', 'hasOnlineOrders'],
  hasBilling: ['hasPOS'],
  hasCreditAccount: ['hasCRM'],
  hasAutoPurchases: ['hasSuppliers'],
  hasFranchise: ['hasPOS', 'hasFinancialReports'],
};

export function resolveCustomModulesWithDeps(selected: string[]): string[] {
  const validKeys = new Set(Object.keys(DEFAULT_PRICING.modules));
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

  return {
    plans: {
      MENU_ONLY: safeNum(plansObj.MENU_ONLY, DEFAULT_PRICING.plans.MENU_ONLY),
      BASIC: safeNum(plansObj.BASIC, DEFAULT_PRICING.plans.BASIC),
      PLUS: safeNum(plansObj.PLUS, DEFAULT_PRICING.plans.PLUS),
      PRO: safeNum(plansObj.PRO, DEFAULT_PRICING.plans.PRO),
      CUSTOM_BASE: safeNum(plansObj.CUSTOM_BASE, DEFAULT_PRICING.plans.CUSTOM_BASE),
    },
    modules,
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
      hasFinancialReports: true,
      hasLiveDashboard: true,
      hasAutoPurchases: true,
      hasNotifications: true,
      hasWhatsapp: true,
      hasPaymentGateway: true,
      hasEcommerce: true,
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
    hasStats: set.has('hasPOS'),
    hasMobileApp: set.has('hasPOS'),
    hasOnlineOrders: set.has('hasOnlineOrders'),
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
    hasNotifications: set.has('hasNotifications'),
    hasPaymentGateway: set.has('hasPaymentGateway'),
    hasEcommerce: set.has('hasEcommerce'),
    hasFranchise: set.has('hasFranchise'),
    customModules: resolved,
    maxUsers: set.has('hasFranchise') ? 999 : set.has('hasHR') ? 6 : 1,
  };
}
