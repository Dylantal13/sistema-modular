import { prisma } from '../lib/prisma';

export const EXPIRY_WINDOWS = [7, 15, 30, 60];
const MAX_EXPIRY_WINDOW_DAYS = 60;

export async function generateExpiryAlerts(tenantId: string): Promise<{
  generated: number;
  resolved: number;
}> {
  const sub = await prisma.subscription.findUnique({ where: { tenantId }, select: { hasExpiry: true } });
  if (!sub?.hasExpiry) return { generated: 0, resolved: 0 };

  const today = new Date();
  const maxDate = new Date(today);
  maxDate.setDate(maxDate.getDate() + MAX_EXPIRY_WINDOW_DAYS);

  // 1 sola query para la ventana completa de 60 días (en vez de 4 ventanas solapadas + N+1)
  const batches = await prisma.purchaseItem.findMany({
    where: {
      purchase: { tenantId, deletedAt: null },
      expiryDate: { not: null, lte: maxDate, gte: today },
      remainingQuantity: { gt: 0 },
      isDepleted: false,
    },
    select: {
      id: true,
      productId: true,
      expiryDate: true,
    },
  });

  let generated = 0;
  if (batches.length > 0) {
    const batchIds = batches.map((b) => b.id);
    const existingAlerts = await prisma.expiryAlert.findMany({
      where: {
        tenantId,
        status: 'active',
        batchId: { in: batchIds },
      },
      select: { batchId: true },
    });
    const existingBatchSet = new Set(existingAlerts.map((a) => a.batchId));

    const toCreate = batches
      .filter((b) => b.expiryDate && !existingBatchSet.has(b.id))
      .map((b) => ({
        tenantId,
        productId: b.productId,
        batchId: b.id,
        expiryDate: b.expiryDate!,
        status: 'active' as const,
      }));

    if (toCreate.length > 0) {
      const created = await prisma.expiryAlert.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
      generated = created.count;
    }
  }

  const resolvedExpired = await prisma.expiryAlert.updateMany({
    where: {
      tenantId,
      status: 'active',
      expiryDate: { lt: today },
    },
    data: { status: 'resolved', resolvedAt: new Date() },
  });

  return { generated, resolved: resolvedExpired.count };
}

export async function runExpiryCheck(): Promise<void> {
  console.log('[ExpiryCron] Iniciando chequeo de vencimientos...');
  try {
    const tenants = await prisma.tenant.findMany({
      where: { isActive: true, subscription: { hasExpiry: true } },
      select: { id: true },
    });

    let totalGenerated = 0;
    let totalResolved = 0;

    for (const tenant of tenants) {
      const result = await generateExpiryAlerts(tenant.id);
      totalGenerated += result.generated;
      totalResolved += result.resolved;
    }

    if (totalGenerated > 0 || totalResolved > 0) {
      console.log(`[ExpiryCron] ${totalGenerated} alertas generadas, ${totalResolved} resueltas (${tenants.length} tenants).`);
    }
  } catch (err) {
    console.error('[ExpiryCron] Error:', err);
  }
}
