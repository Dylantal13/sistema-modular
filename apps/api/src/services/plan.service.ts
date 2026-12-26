import { prisma } from '../lib/prisma';

const FEATURE_FLAGS = [
  'hasPOS','hasBilling','hasStats','hasCashRegister','hasSuppliers',
  'hasExpenses','hasQuotes','hasReturns','hasCRM','hasCreditAccount',
  'hasFinancialReports','hasAutoPurchases','hasNotifications',
  'hasBarcodeScanner','hasPaymentGateway','hasEcommerce','hasRoutes',
  'hasAppointments','hasMobileApp','hasLiveDashboard',
  'hasWhatsapp','hasExpiry','hasMenu','hasTables','hasHR','hasFranchise',
] as const;

type FeatureFlag = typeof FEATURE_FLAGS[number];

const FEATURE_CACHE_TTL_MS = 20_000;
const tenantFeaturesCache = new Map<string, { features: Record<string, boolean>; expiresAt: number }>();

export function invalidateFeatureAccessCache(tenantId?: string): void {
  if (tenantId) {
    tenantFeaturesCache.delete(tenantId);
  } else {
    tenantFeaturesCache.clear();
  }
}

function inferPlanEnum(planName: string): 'BASIC' | 'PLUS' | 'PRO' | undefined {
  const upper = planName.toUpperCase();
  if (upper.includes('PRO') || upper.includes('PREMIUM') || upper.includes('ENTERPRISE') || upper.includes('EMPRESA')) return 'PRO';
  if (upper.includes('PLUS') || upper.includes('PROFESIONAL')) return 'PLUS';
  if (upper.includes('BASIC') || upper.includes('BÁSICO') || upper.includes('BASICO') || upper.includes('CARTA') || upper.includes('INICIAL') || upper.includes('FREE')) return 'BASIC';
  return undefined;
}

export async function getPlanFeatures(planId: string): Promise<Record<FeatureFlag, boolean> | null> {
  const plan = await prisma.plan.findUnique({
    where: { id: planId, isActive: true },
  });
  if (!plan) return null;

  const features: Record<string, boolean> = {};
  for (const flag of FEATURE_FLAGS) {
    features[flag] = (plan as any)[flag] === true;
  }
  return features as Record<FeatureFlag, boolean>;
}

export async function applyPlanToTenant(tenantId: string, planId: string): Promise<void> {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan) throw new Error('Plan no encontrado');

  const inferredEnum = inferPlanEnum(plan.name);
  const updateData: Record<string, any> = {
    planId,
    price: plan.monthlyPrice,
    ...(inferredEnum ? { plan: inferredEnum } : {}),
  };
  for (const flag of FEATURE_FLAGS) {
    updateData[flag] = (plan as any)[flag] === true;
  }

  await prisma.$transaction([
    prisma.tenant.update({ where: { id: tenantId }, data: { planId } }),
    prisma.subscription.upsert({
      where: { tenantId },
      update: updateData,
      create: {
        tenantId,
        plan: inferredEnum ?? 'BASIC',
        isActive: true,
        ...updateData,
      },
    }),
  ]);
  invalidateFeatureAccessCache(tenantId);
}

export async function syncAllTenantFeatures(planId: string): Promise<number> {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan) throw new Error('Plan no encontrado');

  const inferredEnum = inferPlanEnum(plan.name);
  const updateData: Record<string, any> = {};
  for (const flag of FEATURE_FLAGS) {
    updateData[flag] = (plan as any)[flag] === true;
  }

  const tenants = await prisma.tenant.findMany({
    where: { planId, isActive: true },
    select: { id: true },
  });

  let count = 0;
  for (const tenant of tenants) {
    await prisma.subscription.upsert({
      where: { tenantId: tenant.id },
      update: updateData,
      create: {
        tenantId: tenant.id,
        planId,
        plan: inferredEnum ?? 'BASIC',
        price: plan.monthlyPrice,
        isActive: true,
        ...updateData,
      },
    });
    count++;
  }

  invalidateFeatureAccessCache();
  return count;
}

export async function validateFeatureAccess(tenantId: string, feature: string): Promise<boolean> {
  const now = Date.now();
  if (process.env.NODE_ENV !== 'test') {
    const cached = tenantFeaturesCache.get(tenantId);
    if (cached && cached.expiresAt > now) {
      return cached.features[feature] === true;
    }
  }

  const sub = await prisma.subscription.findUnique({
    where: { tenantId },
  });

  if (!sub) return false;

  const features: Record<string, boolean> = {};
  for (const flag of FEATURE_FLAGS) {
    features[flag] = (sub as any)[flag] === true;
  }
  if (typeof (sub as any)[feature] === 'boolean') {
    features[feature] = (sub as any)[feature] === true;
  }

  if (process.env.NODE_ENV !== 'test') {
    tenantFeaturesCache.set(tenantId, { features, expiresAt: now + FEATURE_CACHE_TTL_MS });
  }

  return features[feature] === true;
}

export async function getPlanNameForFeature(feature: string): Promise<string | null> {
  const plan = await prisma.plan.findFirst({
    where: { isActive: true, [feature]: true },
    orderBy: { sortOrder: 'asc' },
    select: { name: true },
  });
  return plan?.name || null;
}

export { FEATURE_FLAGS };
export type { FeatureFlag };
