import { prisma } from '../lib/prisma';
import { emitirComprobante, AfipInvoiceType } from './afip.service';
import { decryptSecret } from '../lib/crypto';

interface QueueInvoiceData {
  saleId: string;
  total: number;
  invoiceType: AfipInvoiceType;
  recipientCuit?: string;
  recipientDocType?: number;
  recipientName?: string;
  condicionIvaReceptor?: number;
  ivaBreakdown?: Array<{ rate: number; baseAmount: number; taxAmount: number }>;
  tributos?: Array<{ id: number; desc: string; baseImp: number; alic: number; importe: number }>;
}

export async function enqueueBilling(
  tenantId: string,
  data: QueueInvoiceData,
  options?: { immediate?: boolean },
): Promise<void> {
  // Evitar duplicar ítems pendientes para la misma venta
  const existing = await prisma.billingQueueItem.findFirst({
    where: { tenantId, saleId: data.saleId, status: { in: ['pending', 'processing'] } },
    select: { id: true },
  });
  if (existing) return;

  await prisma.billingQueueItem.create({
    data: {
      tenantId,
      saleId: data.saleId,
      docType: data.invoiceType,
      invoiceData: data as any,
      status: 'pending',
      retryCount: 0,
      nextRetryAt: options?.immediate ? new Date() : new Date(Date.now() + 5 * 60 * 1000),
    },
  });
}

export async function processBillingQueue(tenantId?: string): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
}> {
  // Recuperar ítems colgados en 'processing' tras reinicios/caídas (> 10 min)
  const staleCutoff = new Date(Date.now() - 10 * 60 * 1000);
  await prisma.billingQueueItem.updateMany({
    where: {
      status: 'processing',
      updatedAt: { lt: staleCutoff },
      ...(tenantId ? { tenantId } : {}),
    },
    data: { status: 'pending', nextRetryAt: new Date() },
  });

  const where: any = {
    status: 'pending',
    nextRetryAt: { lte: new Date() },
  };
  if (tenantId) where.tenantId = tenantId;

  const items = await prisma.billingQueueItem.findMany({
    where,
    orderBy: { createdAt: 'asc' },
    take: 20,
  });

  let succeeded = 0;
  let failed = 0;

  for (const item of items) {
    // Claim atómico para evitar que dos corridas concurrentes emitan doble CAE
    const claimed = await prisma.billingQueueItem.updateMany({
      where: { id: item.id, status: 'pending' },
      data: { status: 'processing', updatedAt: new Date() },
    });
    if (claimed.count === 0) continue;

    try {
      // Verificar idempotencia y vigencia: si la venta fue anulada o ya tiene CAE emitido, no re-emitir
      const existingSale = await prisma.sale.findFirst({
        where: { id: item.saleId, tenantId: item.tenantId },
        select: { cae: true, invoiceStatus: true, deletedAt: true },
      });
      if (!existingSale || existingSale.deletedAt) {
        await prisma.billingQueueItem.update({
          where: { id: item.id },
          data: { status: 'failed', lastError: 'La venta asociada fue anulada o eliminada' },
        });
        failed++;
        continue;
      }
      if (existingSale.cae || existingSale.invoiceStatus === 'ISSUED') {
        await prisma.billingQueueItem.update({
          where: { id: item.id },
          data: { status: 'completed', lastError: null },
        });
        succeeded++;
        continue;
      }

      const afipCfg = await prisma.afipConfig.findUnique({
        where: { tenantId: item.tenantId },
      });

      const config = afipCfg?.isActive
        ? {
            cuit: afipCfg.cuit,
            puntoVenta: afipCfg.puntoVenta,
            certContent: decryptSecret(afipCfg.certContent),
            keyContent: decryptSecret(afipCfg.keyContent),
            production: afipCfg.production,
          }
        : null;

      const invData = item.invoiceData as any;

      const result = await emitirComprobante({
        saleId: item.saleId,
        total: invData.total,
        invoiceType: invData.invoiceType as AfipInvoiceType,
        recipientCuit: invData.recipientCuit,
        recipientDocType: invData.recipientDocType,
        condicionIvaReceptor: invData.condicionIvaReceptor,
        ivaBreakdown: invData.ivaBreakdown,
        tributos: invData.tributos,
        config,
      });

      let nextDocNum: number;
      if (config) {
        // Usar el número real autorizado por ARCA/AFIP
        nextDocNum = result.invoiceNumber;
      } else {
        const seq = await prisma.invoiceSequence.upsert({
          where: { tenantId_docType: { tenantId: item.tenantId, docType: item.docType } },
          update: { lastNumber: { increment: 1 } },
          create: { tenantId: item.tenantId, docType: item.docType, lastNumber: 1 },
        });
        nextDocNum = seq.lastNumber;
      }

      await prisma.$transaction([
        prisma.saleDocument.create({
          data: {
            tenantId: item.tenantId,
            saleId: item.saleId,
            docType: item.docType,
            invoiceNumber: nextDocNum,
            recipientName: invData.recipientName || null,
            recipientDoc: invData.recipientCuit || null,
            cae: result.cae,
            caeExpiry: result.caeExpiry,
          },
        }),
        prisma.sale.update({
          where: { id: item.saleId },
          data: {
            cae: result.cae,
            caeExpiry: result.caeExpiry,
            invoiceNumber: nextDocNum,
            invoiceStatus: 'ISSUED',
          },
        }),
        prisma.billingQueueItem.update({
          where: { id: item.id },
          data: { status: 'completed', completedAt: new Date() },
        }),
      ]);

      succeeded++;
    } catch (err: any) {
      const newRetryCount = item.retryCount + 1;
      const maxRetries = 10;
      const nextRetry = newRetryCount <= maxRetries
        ? new Date(Date.now() + Math.min(5 * 60 * 1000 * Math.pow(2, newRetryCount), 3600 * 1000))
        : null;

      await prisma.billingQueueItem.update({
        where: { id: item.id },
        data: {
          status: nextRetry ? 'pending' : 'failed',
          retryCount: newRetryCount,
          lastError: err.message || 'Error desconocido',
          nextRetryAt: nextRetry,
        },
      });
      failed++;
    }
  }

  return { processed: items.length, succeeded, failed };
}
