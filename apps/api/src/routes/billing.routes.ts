import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import {
  emitirComprobante,
  AfipInvoiceType,
  calculateIvaBreakdown,
  buildAfipQrUrl,
  cbteTypeForInvoice,
  creditNoteTypeFor,
} from '../services/afip.service';
import { decryptSecret } from '../lib/crypto';
import { enqueueBilling, processBillingQueue } from '../services/billing-queue.service';

const router = Router();
router.use(authenticate, tenantGuard);

// ── GET /api/billing/sales — Historial de ventas con estado de facturación ──

router.get('/sales', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page  = Math.max(1, Number(req.query.page  ?? 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20)));

    const [total, sales, afipCfg] = await prisma.$transaction([
      prisma.sale.count({ where: { tenantId } }),
      prisma.sale.findMany({
        where: { tenantId },
        include: {
          items:     { include: { product: { select: { name: true, sku: true } } } },
          user:      { select: { name: true, email: true } },
          documents: { orderBy: { createdAt: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
        skip:    (page - 1) * limit,
        take:    limit,
      }),
      prisma.afipConfig.findUnique({
        where:  { tenantId },
        select: { cuit: true, puntoVenta: true, isActive: true },
      }),
    ]);

    const afipMeta = afipCfg?.isActive
      ? { cuit: afipCfg.cuit, puntoVenta: afipCfg.puntoVenta }
      : { cuit: null, puntoVenta: null };

    res.json({
      data: sales,
      meta:     { total, page, limit, pages: Math.ceil(total / limit) },
      afipMeta,
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ── POST /api/billing/emit/:saleId — Emitir Factura AFIP (B o C) ──────────

const emitSchema = z.object({
  invoiceType:          z.enum(['AFIP_A', 'AFIP_B', 'AFIP_C']).default('AFIP_C'),
  recipientName:        z.string().trim().optional(),
  recipientDoc:         z.string().trim().optional(),
  recipientDocType:     z.number().int().optional(),
  condicionIvaReceptor: z.number().int().optional(),
});

router.post('/emit/:saleId', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;

    // ── 1. Feature flag ──────────────────────────────────────────────────
    const subscription = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!subscription?.hasBilling) {
      res.status(403).json({ error: 'El módulo de facturación no está habilitado en su plan' });
      return;
    }

    // ── 2. Validar input ─────────────────────────────────────────────────
    const parsed = emitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    const { invoiceType, recipientName, recipientDoc, recipientDocType, condicionIvaReceptor } = parsed.data;

    // ── 3. Obtener venta ─────────────────────────────────────────────────
    const sale = await prisma.sale.findFirst({
      where:   { id: req.params.saleId, tenantId },
      include: {
        items: { include: { product: { select: { name: true, sku: true, ivaRate: true } } } },
        user:  { select: { name: true } },
      },
    });
    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }

    // ── 4. Cargar config AFIP del tenant (si existe) ─────────────────────
    const afipCfg = await prisma.afipConfig.findUnique({ where: { tenantId } });
    const config = afipCfg?.isActive
      ? {
          cuit:        afipCfg.cuit,
          puntoVenta:  afipCfg.puntoVenta,
          certContent: decryptSecret(afipCfg.certContent),
          keyContent:  decryptSecret(afipCfg.keyContent),
          production:  afipCfg.production,
        }
      : null;

    const saleItems = sale.items.map((item: any) => ({
      subtotal: Number(item.subtotal),
      ivaRate: item.product?.ivaRate || null,
    }));
    const ivaBreakdown = calculateIvaBreakdown(saleItems);

    // Factura A requiere CUIT receptor
    if (invoiceType === 'AFIP_A' && !recipientDoc) {
      res.status(400).json({ error: 'La Factura A requiere CUIT del receptor' });
      return;
    }

    // ── Emitir comprobante ───────────────────────────────────────
    let result;
    try {
      result = await emitirComprobante({
        saleId:               sale.id,
        total:                sale.total,
        invoiceType:          invoiceType as AfipInvoiceType,
        recipientCuit:        recipientDoc,
        recipientDocType,
        condicionIvaReceptor,
        config,
        ivaBreakdown,
      });
    } catch (afipError: any) {
      // Si ARCA falla, encolar para reintento
      await enqueueBilling(tenantId, {
        saleId: sale.id,
        total: Number(sale.total),
        invoiceType: invoiceType as AfipInvoiceType,
        recipientCuit: recipientDoc,
        recipientDocType,
        recipientName,
        condicionIvaReceptor,
        ivaBreakdown,
      } as any);
      res.status(202).json({
        queued: true,
        message: 'Factura encolada para reintento automático. ARCA no está disponible en este momento.',
      });
      return;
    }

    // ── Número de comprobante: real de ARCA si hay config, secuencia local si es simulación ──
    let nextDocNum: number;
    if (config) {
      nextDocNum = result.invoiceNumber;
    } else {
      const seq = await prisma.invoiceSequence.upsert({
        where: { tenantId_docType: { tenantId, docType: invoiceType } },
        update: { lastNumber: { increment: 1 } },
        create: { tenantId, docType: invoiceType, lastNumber: 1 },
      });
      nextDocNum = seq.lastNumber;
    }

    // ── Crear SaleDocument + actualizar Sale en transacción ─────
    const [doc, updatedSale] = await prisma.$transaction([
      prisma.saleDocument.create({
        data: {
          tenantId,
          saleId:        sale.id,
          docType:       invoiceType,
          invoiceNumber: nextDocNum,
          recipientName: recipientName ?? null,
          recipientDoc:  recipientDoc  ?? null,
          cae:           result.cae,
          caeExpiry:     result.caeExpiry,
        },
      }),
      prisma.sale.update({
        where: { id: sale.id },
        data: {
          cae:           result.cae,
          caeExpiry:     result.caeExpiry,
          invoiceNumber: nextDocNum,
          invoiceStatus: 'ISSUED',
        },
        include: {
          items:     { include: { product: { select: { name: true } } } },
          user:      { select: { name: true, email: true } },
          documents: { orderBy: { createdAt: 'asc' } },
        },
      }),
    ]);

    // ── 8. Audit log ─────────────────────────────────────────────────────
    await prisma.auditLog.create({
      data: {
        tenantId, userId,
        action:   'CREATE',
        entity:   'SaleDocument',
        entityId: doc.id,
        newValues: {
          invoiceType,
          cae:        result.cae,
          caeExpiry:  result.caeExpiry.toISOString(),
          simulated:  !config,
        },
        ipAddress: req.ip,
      },
    });

    const afipMeta = config
      ? { cuit: config.cuit, puntoVenta: config.puntoVenta }
      : { cuit: null, puntoVenta: null };
    const qrUrl = buildAfipQrUrl({
      cuit:             config?.cuit ?? '20000000001',
      puntoVenta:       config?.puntoVenta ?? 1,
      cbteType:         result.cbteType,
      invoiceNumber:    nextDocNum,
      total:            Number(sale.total),
      date:             new Date(),
      cae:              result.cae,
      recipientDocType,
      recipientDoc,
    });
    res.status(200).json({ ...updatedSale, newDocument: { ...doc, qrUrl }, simulated: !config, afipMeta });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al procesar la solicitud AFIP';
    console.error('[AFIP emit error]', err);
    res.status(502).json({ error: `Error al comunicarse con ARCA/AFIP: ${message}` });
  }
});

// ── POST /api/billing/credit-note/:documentId — Emitir Nota de Crédito A/B/C ─

router.post('/credit-note/:documentId', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;

    const subscription = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!subscription?.hasBilling) {
      res.status(403).json({ error: 'El módulo de facturación no está habilitado en su plan' });
      return;
    }

    const origDoc = await prisma.saleDocument.findFirst({
      where: { id: req.params.documentId, tenantId },
      include: {
        sale: {
          include: {
            items: { include: { product: { select: { name: true, sku: true, ivaRate: true } } } },
          },
        },
      },
    });
    if (!origDoc) { res.status(404).json({ error: 'Comprobante original no encontrado' }); return; }

    const ncType = creditNoteTypeFor(origDoc.docType);
    if (!ncType) {
      res.status(400).json({ error: 'Solo se puede emitir Nota de Crédito sobre Facturas AFIP A, B o C' });
      return;
    }

    const afipCfg = await prisma.afipConfig.findUnique({ where: { tenantId } });
    const config = afipCfg?.isActive
      ? {
          cuit:        afipCfg.cuit,
          puntoVenta:  afipCfg.puntoVenta,
          certContent: decryptSecret(afipCfg.certContent),
          keyContent:  decryptSecret(afipCfg.keyContent),
          production:  afipCfg.production,
        }
      : null;

    const saleItems = origDoc.sale.items.map((item: any) => ({
      subtotal: Number(item.subtotal),
      ivaRate:  item.product?.ivaRate || null,
    }));
    const ivaBreakdown = calculateIvaBreakdown(saleItems);

    const result = await emitirComprobante({
      saleId:        origDoc.saleId,
      total:         origDoc.sale.total,
      invoiceType:   ncType,
      recipientCuit: origDoc.recipientDoc ?? undefined,
      associatedVoucher: {
        tipo:   cbteTypeForInvoice(origDoc.docType as AfipInvoiceType),
        ptoVta: config?.puntoVenta ?? 1,
        nro:    origDoc.invoiceNumber,
      },
      config,
      ivaBreakdown,
    });

    const nextDocNum = config ? result.invoiceNumber : await nextDocNumber(tenantId, ncType);

    const ncDoc = await prisma.saleDocument.create({
      data: {
        tenantId,
        saleId:        origDoc.saleId,
        docType:       ncType,
        invoiceNumber: nextDocNum,
        recipientName: origDoc.recipientName,
        recipientDoc:  origDoc.recipientDoc,
        cae:           result.cae,
        caeExpiry:     result.caeExpiry,
      },
    });

    await prisma.auditLog.create({
      data: {
        tenantId, userId,
        action:   'CREATE',
        entity:   'SaleDocument',
        entityId: ncDoc.id,
        newValues: {
          docType:         ncType,
          invoiceNumber:   nextDocNum,
          associatedDocId: origDoc.id,
          cae:             result.cae,
          simulated:       !config,
        },
        ipAddress: req.ip,
      },
    });

    const updated = await prisma.sale.findFirst({
      where: { id: origDoc.saleId },
      include: {
        items:     { include: { product: { select: { name: true, sku: true } } } },
        user:      { select: { name: true, email: true } },
        documents: { orderBy: { createdAt: 'asc' } },
      },
    });

    const qrUrl = buildAfipQrUrl({
      cuit:          config?.cuit ?? '20000000001',
      puntoVenta:    config?.puntoVenta ?? 1,
      cbteType:      result.cbteType,
      invoiceNumber: nextDocNum,
      total:         Number(origDoc.sale.total),
      date:          new Date(),
      cae:           result.cae,
      recipientDoc:  origDoc.recipientDoc,
    });

    res.status(200).json({ ...updated, newDocument: { ...ncDoc, qrUrl }, simulated: !config });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al emitir Nota de Crédito';
    console.error('[AFIP credit-note error]', err);
    res.status(502).json({ error: `Error al emitir Nota de Crédito: ${message}` });
  }
});

// ── Helper: next document number for a docType (from SaleDocument table) ─
async function nextDocNumber(tenantId: string, docType: string): Promise<number> {
  const seq = await prisma.invoiceSequence.upsert({
    where: { tenantId_docType: { tenantId, docType } },
    update: { lastNumber: { increment: 1 } },
    create: { tenantId, docType, lastNumber: 1 },
  });
  return seq.lastNumber;
}

const recipientSchema = z.object({
  recipientName: z.string().min(1).trim().optional(),
  recipientDoc:  z.string().trim().optional(),
});

// ── POST /api/billing/remito/:saleId — Emitir Remito (múltiples permitidos) ─

router.post('/remito/:saleId', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasBilling) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const sale = await prisma.sale.findFirst({
      where:   { id: req.params.saleId, tenantId },
      include: { items: { include: { product: { select: { name: true, sku: true } } } }, user: { select: { name: true } } },
    });
    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }

    const { recipientName, recipientDoc } = recipientSchema.parse(req.body);
    const docNumber = await nextDocNumber(tenantId, 'REMITO');

    const doc = await prisma.saleDocument.create({
      data: { tenantId, saleId: sale.id, docType: 'REMITO', invoiceNumber: docNumber, recipientName, recipientDoc },
    });

    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'SaleDocument', entityId: doc.id,
        newValues: { docType: 'REMITO', invoiceNumber: docNumber, saleId: sale.id }, ipAddress: req.ip },
    });

    const updated = await prisma.sale.findFirst({
      where: { id: sale.id },
      include: { items: { include: { product: { select: { name: true, sku: true } } } }, user: { select: { name: true, email: true } }, documents: { orderBy: { createdAt: 'asc' } } },
    });
    res.json({ ...updated, newDocument: doc });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// ── POST /api/billing/manual/:saleId — Factura interna (múltiples permitidas) ─

router.post('/manual/:saleId', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasBilling) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const sale = await prisma.sale.findFirst({
      where:   { id: req.params.saleId, tenantId },
      include: { items: { include: { product: { select: { name: true, sku: true } } } }, user: { select: { name: true } } },
    });
    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }

    const { recipientName, recipientDoc } = recipientSchema.parse(req.body);
    const docNumber = await nextDocNumber(tenantId, 'MANUAL');

    const doc = await prisma.saleDocument.create({
      data: { tenantId, saleId: sale.id, docType: 'MANUAL', invoiceNumber: docNumber, recipientName, recipientDoc },
    });

    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'SaleDocument', entityId: doc.id,
        newValues: { docType: 'MANUAL', invoiceNumber: docNumber, saleId: sale.id }, ipAddress: req.ip },
    });

    const updated = await prisma.sale.findFirst({
      where: { id: sale.id },
      include: { items: { include: { product: { select: { name: true, sku: true } } } }, user: { select: { name: true, email: true } }, documents: { orderBy: { createdAt: 'asc' } } },
    });
    res.json({ ...updated, newDocument: doc });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

router.post('/retry-queue', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const result = await processBillingQueue(tenantId);
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.get('/queue-status', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const [pending, failed, completed] = await Promise.all([
      prisma.billingQueueItem.count({ where: { tenantId, status: 'pending' } }),
      prisma.billingQueueItem.count({ where: { tenantId, status: 'failed' } }),
      prisma.billingQueueItem.count({ where: { tenantId, status: 'completed' } }),
    ]);
    res.json({ pending, failed, completed });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
