import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { emitirComprobante, AfipInvoiceType, calculateIvaBreakdown } from '../services/afip.service';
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
  invoiceType:      z.enum(['AFIP_A', 'AFIP_B', 'AFIP_C']).default('AFIP_C'),
  recipientName:    z.string().trim().optional(),
  recipientDoc:     z.string().trim().optional(),
  recipientDocType: z.number().int().optional(),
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
    const { invoiceType, recipientName, recipientDoc, recipientDocType } = parsed.data;

    // ── 3. Obtener venta ─────────────────────────────────────────────────
    const sale = await prisma.sale.findFirst({
      where:   { id: req.params.saleId, tenantId },
      include: {
        items: { include: { product: { select: { name: true, sku: true } } } },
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
        saleId:           sale.id,
        total:            sale.total,
        invoiceType:      invoiceType as AfipInvoiceType,
        recipientCuit:    recipientDoc,
        recipientDocType,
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
      });
      res.status(202).json({
        queued: true,
        message: 'Factura encolada para reintento automático. ARCA no está disponible en este momento.',
      });
      return;
    }

    // ── Secuencia atómica de número de comprobante ──────────────
    const seq = await prisma.invoiceSequence.upsert({
      where: { tenantId_docType: { tenantId, docType: invoiceType } },
      update: { lastNumber: { increment: 1 } },
      create: { tenantId, docType: invoiceType, lastNumber: 1 },
    });
    const nextDocNum = seq.lastNumber;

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
    res.status(200).json({ ...updatedSale, newDocument: doc, simulated: !config, afipMeta });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al procesar la solicitud AFIP';
    console.error('[AFIP emit error]', err);
    res.status(502).json({ error: `Error al comunicarse con ARCA/AFIP: ${message}` });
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
