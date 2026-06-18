import { prisma } from '../lib/prisma';

const FEATURE_FLAGS = [
  'hasPOS','hasBilling','hasStats','hasCashRegister','hasSuppliers',
  'hasExpenses','hasQuotes','hasReturns','hasCRM','hasCreditAccount',
  'hasFinancialReports','hasAutoPurchases','hasNotifications',
  'hasBarcodeScanner','hasPaymentGateway','hasEcommerce',
  'hasAppointments','hasMobileApp','hasLiveDashboard',
  'hasWhatsapp','hasExpiry',
] as const;

type FeatureFlag = typeof FEATURE_FLAGS[number];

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

  const updateData: Record<string, any> = { planId };
  for (const flag of FEATURE_FLAGS) {
    updateData[flag] = (plan as any)[flag] === true;
  }

  await prisma.$transaction([
    prisma.tenant.update({ where: { id: tenantId }, data: { planId } }),
    prisma.subscription.update({
      where: { tenantId },
      data: updateData,
    }),
  ]);
}

export async function syncAllTenantFeatures(planId: string): Promise<number> {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan) throw new Error('Plan no encontrado');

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
    await prisma.subscription.update({
      where: { tenantId: tenant.id },
      data: updateData,
    });
    count++;
  }

  return count;
}

export async function validateFeatureAccess(tenantId: string, feature: string): Promise<boolean> {
  const sub = await prisma.subscription.findUnique({
    where: { tenantId },
    select: { [feature]: true } as any,
  });

  return (sub as any)?.[feature] === true;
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
