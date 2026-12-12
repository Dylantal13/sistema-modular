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
}

export async function enqueueBilling(
  tenantId: string,
  data: QueueInvoiceData,
  options?: { immediate?: boolean },
): Promise<void> {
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
    try {
      await prisma.billingQueueItem.update({
        where: { id: item.id },
        data: { status: 'processing' },
      });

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
