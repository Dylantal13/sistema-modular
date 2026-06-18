import { prisma } from '../lib/prisma';

const EXPIRY_WINDOWS = [7, 15, 30, 60];

export async function generateExpiryAlerts(tenantId: string): Promise<{
  generated: number;
  resolved: number;
}> {
  const sub = await prisma.subscription.findUnique({ where: { tenantId } });
  if (!sub?.hasExpiry) return { generated: 0, resolved: 0 };

  const today = new Date();
  let generated = 0;

  for (const days of EXPIRY_WINDOWS) {
    const maxDate = new Date(today);
    maxDate.setDate(maxDate.getDate() + days);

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
        remainingQuantity: true,
        purchase: { select: { tenantId: true } },
      },
    });

    for (const batch of batches) {
      if (!batch.expiryDate) continue;

      const existing = await prisma.expiryAlert.findFirst({
        where: {
          tenantId,
          productId: batch.productId,
          batchId: batch.id,
          expiryDate: batch.expiryDate,
          status: 'active',
        },
      });

      if (!existing) {
        await prisma.expiryAlert.create({
          data: {
            tenantId: batch.purchase.tenantId,
            productId: batch.productId,
            batchId: batch.id,
            expiryDate: batch.expiryDate,
            status: 'active',
          },
        });
        generated++;
      }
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
      where: { isActive: true },
      select: { id: true },
    });

    let totalGenerated = 0;
    let totalResolved = 0;

    for (const tenant of tenants) {
      const result = await generateExpiryAlerts(tenant.id);
      totalGenerated += result.generated;
      totalResolved += result.resolved;
    }

    console.log(`[ExpiryCron] Chequeo completado: ${totalGenerated} alertas nuevas, ${totalResolved} resueltas`);
  } catch (err) {
    console.error('[ExpiryCron] Error:', err);
  }
}

export { EXPIRY_WINDOWS };
