import { Router, Request, Response } from 'express';
import { z } from 'zod';
import forge from 'node-forge';
import { buildIvaDigitalExport } from '../services/iva-digital.service';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import {
  emitirComprobante,
  AfipInvoiceType,
  AfipTributo,
  calculateIvaBreakdown,
  buildAfipQrUrl,
  cbteTypeForInvoice,
  creditNoteTypeFor,
} from '../services/afip.service';
import { decryptSecret } from '../lib/crypto';
import { enqueueBilling, processBillingQueue } from '../services/billing-queue.service';
import { getWhatsAppStatus, hasSavedWhatsAppCredentials, sendWhatsAppPdf, sendWhatsAppDocument, sendWhatsAppMessage } from '../services/whatsapp.service';

const router = Router();
router.use(authenticate, tenantGuard);

/** Determina si un error de ARCA/AFIP es transitorio (red/timeout/servicio caído) y conviene encolarlo, o si es un rechazo de validación fiscal. */
function isTransientAfipError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err ?? '').toLowerCase();
  const code = String((err as { code?: string })?.code ?? '').toLowerCase();
  if (['etimedout', 'econnreset', 'econnrefused', 'enotfound', 'eai_again', 'econnaborted', 'esockettimedout'].includes(code)) {
    return true;
  }
  return (
    msg.includes('timeout') ||
    msg.includes('econn') ||
    msg.includes('network') ||
    msg.includes('fetch failed') ||
    msg.includes('socket') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('no disponible') ||
    msg.includes('service unavailable') ||
    msg.includes('temporarily')
  );
}

/**
 * Calcula IVA + Tributos (Percepción IIBB / IVA) para WSFEv1 en forma 100% consistente con IVA Digital RG 4597.
 * Solo aplica cuando el comercio es Responsable Inscripto + Agente de Percepción y el receptor tiene CUIT (11 dígitos).
 */
function buildIvaAndPerceptionsForEmission(params: {
  saleItems: Array<{ subtotal: number; ivaRate?: string | null }>;
  total: number;
  invoiceType: AfipInvoiceType;
  recipientDoc?: string | null;
  taxCondition?: string | null;
  deliveryConfig?: Record<string, any> | null;
}): {
  ivaBreakdown: Array<{ rate: number; baseAmount: number; taxAmount: number }>;
  tributos: AfipTributo[];
} {
  const { saleItems, total, invoiceType, recipientDoc, taxCondition, deliveryConfig } = params;
  const isTypeC = invoiceType === 'AFIP_C' || invoiceType === 'NC_C';
  const isTypeA = invoiceType === 'AFIP_A' || invoiceType === 'NC_A';
  const rawCuit = (recipientDoc ?? '').replace(/\D/g, '');
  const isPerceptionAgent = taxCondition === 'RESPONSABLE_INSCRIPTO' && Boolean(deliveryConfig?.isPerceptionAgent);

  let percIibbRate = 0;
  let percIvaRate = 0;
  if (!isTypeC && isPerceptionAgent && rawCuit.length === 11) {
    percIibbRate = Number(deliveryConfig?.perceptionIibbRate ?? 3.31);
    if (deliveryConfig?.useCuitPerceptionRates && Array.isArray(deliveryConfig.cuitPerceptionRates)) {
      const match = deliveryConfig.cuitPerceptionRates.find(
        (e: any) => String(e?.cuit ?? '').replace(/\D/g, '') === rawCuit,
      );
      if (match && Number.isFinite(Number(match.rate))) {
        percIibbRate = Math.max(0, Math.min(25, Number(match.rate)));
      }
    }
    if (isTypeA) {
      percIvaRate = Math.max(0, Math.min(25, Number(deliveryConfig?.perceptionIvaRate ?? 0)));
    }
  }

  if (percIibbRate <= 0 && percIvaRate <= 0) {
    return { ivaBreakdown: calculateIvaBreakdown(saleItems), tributos: [] };
  }

  const rateToPct = (r?: string | null) =>
    r === 'IVA_105' ? 10.5 : r === 'IVA_27' ? 27 : r === 'IVA_0' ? 0 : 21;
  const itemsSum = saleItems.reduce((a, b) => a + b.subtotal, 0);
  const scale = itemsSum > 0 ? total / itemsSum : 1;
  const groups = new Map<number, { rate: number; baseAmount: number; taxAmount: number }>();

  for (const it of saleItems.length > 0 ? saleItems : [{ subtotal: total, ivaRate: 'IVA_21' }]) {
    const pct = rateToPct(it.ivaRate);
    const lineGross = it.subtotal * scale;
    const denom = 1 + pct / 100 + percIibbRate / 100 + percIvaRate / 100;
    const net = denom > 0 ? lineGross / denom : lineGross;
    const iva = net * (pct / 100);
    const prev = groups.get(pct) ?? { rate: pct, baseAmount: 0, taxAmount: 0 };
    prev.baseAmount += net;
    prev.taxAmount += iva;
    groups.set(pct, prev);
  }

  const ivaBreakdown = Array.from(groups.values()).map((g) => ({
    rate: g.rate,
    baseAmount: Math.round(g.baseAmount * 100) / 100,
    taxAmount: Math.round(g.taxAmount * 100) / 100,
  }));
  const totalNet = Math.round(ivaBreakdown.reduce((a, g) => a + g.baseAmount, 0) * 100) / 100;
  const tributos: AfipTributo[] = [];
  if (percIibbRate > 0 && totalNet > 0) {
    const provinceTag = typeof deliveryConfig?.province === 'string' ? deliveryConfig.province : 'IIBB';
    tributos.push({
      id: 2,
      desc: `Percepción IIBB ${provinceTag}`,
      baseImp: totalNet,
      alic: percIibbRate,
      importe: Math.round(totalNet * (percIibbRate / 100) * 100) / 100,
    });
  }
  if (percIvaRate > 0 && totalNet > 0) {
    tributos.push({
      id: 1,
      desc: 'Percepción IVA',
      baseImp: totalNet,
      alic: percIvaRate,
      importe: Math.round(totalNet * (percIvaRate / 100) * 100) / 100,
    });
  }

  return { ivaBreakdown, tributos };
}

// ── GET /api/billing/sales — Historial de ventas con estado de facturación ──

router.get('/sales', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page  = Math.max(1, Number(req.query.page  ?? 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20)));

    const [total, sales, afipCfg, tenantFiscal] = await prisma.$transaction([
      prisma.sale.count({ where: { tenantId, deletedAt: null } }),
      prisma.sale.findMany({
        where: { tenantId, deletedAt: null },
        include: {
          items:     { include: { product: { select: { name: true, sku: true, unit: true, ivaRate: true, sellByPieceVariableWeight: true } } } },
          user:      { select: { name: true, email: true } },
          client:    { select: { name: true, phone: true } },
          documents: { orderBy: { createdAt: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
        skip:    (page - 1) * limit,
        take:    limit,
      }),
      prisma.afipConfig.findUnique({
        where:  { tenantId },
        select: { cuit: true, puntoVenta: true, isActive: true, verifiedAt: true, production: true },
      }),
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { taxCondition: true },
      }),
    ]);

    const saleIds = sales.map((s) => s.id);
    const linkedOrders = saleIds.length > 0
      ? await prisma.menuOrder.findMany({
          where: { tenantId, saleId: { in: saleIds } },
          select: { id: true, orderNumber: true, status: true, saleId: true },
        })
      : [];
    const orderBySaleId = new Map(
      linkedOrders
        .filter((o): o is typeof o & { saleId: string } => Boolean(o.saleId))
        .map((o) => [o.saleId, { id: o.id, orderNumber: o.orderNumber, status: o.status }]),
    );

    const enrichedSales = sales.map((s) => ({
      ...s,
      linkedOrder: orderBySaleId.get(s.id) ?? null,
    }));

    const afipMeta = afipCfg?.isActive
      ? {
          cuit:         afipCfg.cuit,
          puntoVenta:   afipCfg.puntoVenta,
          configured:   true,
          verified:     Boolean(afipCfg.verifiedAt),
          production:   Boolean(afipCfg.production),
          taxCondition: tenantFiscal?.taxCondition ?? null,
        }
      : {
          cuit:         null,
          puntoVenta:   null,
          configured:   false,
          verified:     false,
          production:   false,
          taxCondition: tenantFiscal?.taxCondition ?? null,
        };

    res.json({
      data: enrichedSales,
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

router.post('/emit/:saleId', requireAdmin, async (req: Request, res: Response) => {
  let lockedSaleId: string | null = null;
  let lockedTenantId: string | null = null;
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
      where:   { id: req.params.saleId, tenantId, deletedAt: null },
      include: {
        items: { include: { product: { select: { name: true, sku: true, ivaRate: true } } } },
        user:  { select: { name: true } },
      },
    });
    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }
    if (!(Number(sale.total) > 0)) {
      res.status(400).json({ error: 'No se puede emitir una factura ARCA con importe $0.' });
      return;
    }

    // Idempotencia fiscal: impedir doble emisión ARCA sobre una misma venta
    const existingArcaDoc = await prisma.saleDocument.findFirst({
      where: { tenantId, saleId: sale.id, docType: { in: ['AFIP_A', 'AFIP_B', 'AFIP_C'] } },
      select: { id: true, cae: true, invoiceNumber: true },
    });
    if (sale.cae || sale.invoiceStatus === 'ISSUED' || existingArcaDoc) {
      res.status(409).json({
        error: 'Esta venta ya posee un comprobante ARCA/AFIP emitido. No se permite duplicar el CAE.',
      });
      return;
    }
    const pendingQueue = await prisma.billingQueueItem.findFirst({
      where: { tenantId, saleId: sale.id, status: { in: ['pending', 'processing'] } },
      select: { id: true },
    });
    if (pendingQueue) {
      res.status(409).json({
        error: 'Esta venta ya está en cola de facturación ARCA pendiente de procesamiento.',
      });
      return;
    }

    // ── 4. Cargar config AFIP del tenant — exigir conexión confirmada (salvo simulación en NODE_ENV=test) ────
    const afipCfg = await prisma.afipConfig.findUnique({ where: { tenantId } });
    const allowTestSimulation = process.env.NODE_ENV === 'test';
    if ((!afipCfg || !afipCfg.isActive || !afipCfg.verifiedAt) && !allowTestSimulation) {
      res.status(400).json({
        error: 'ARCA no está configurado ni confirmado. Andá a Configuración → Integraciones, cargá tus certificados y probá la conexión antes de emitir facturas fiscales.',
        code: 'ARCA_NOT_VERIFIED',
      });
      return;
    }
    const config =
      afipCfg && afipCfg.isActive && afipCfg.verifiedAt
        ? {
            cuit:        afipCfg.cuit,
            puntoVenta:  afipCfg.puntoVenta,
            certContent: decryptSecret(afipCfg.certContent),
            keyContent:  decryptSecret(afipCfg.keyContent),
            production:  afipCfg.production,
          }
        : null;

    const tenantFiscal = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { taxCondition: true, deliveryConfig: true },
    });

    // Validar compatibilidad fiscal entre condición IVA del emisor y tipo de factura
    if (tenantFiscal?.taxCondition === 'RESPONSABLE_INSCRIPTO' && invoiceType === 'AFIP_C') {
      res.status(400).json({ error: 'Un Responsable Inscripto solo puede emitir Factura A o Factura B (no Factura C).' });
      return;
    }
    if (
      (tenantFiscal?.taxCondition === 'MONOTRIBUTO' || tenantFiscal?.taxCondition === 'EXENTO') &&
      (invoiceType === 'AFIP_A' || invoiceType === 'AFIP_B')
    ) {
      res.status(400).json({ error: 'Un Monotributista o Exento solo puede emitir Factura C.' });
      return;
    }
    const saleItems = sale.items.map((item: any) => ({
      subtotal: Number(item.subtotal),
      ivaRate: item.product?.ivaRate || null,
    }));
    const { ivaBreakdown, tributos } = buildIvaAndPerceptionsForEmission({
      saleItems,
      total: Number(sale.total),
      invoiceType: invoiceType as AfipInvoiceType,
      recipientDoc,
      taxCondition: tenantFiscal?.taxCondition,
      deliveryConfig: (tenantFiscal?.deliveryConfig ?? null) as Record<string, any> | null,
    });

    // Factura A requiere CUIT receptor válido (11 dígitos + dígito verificador Módulo 11)
    if (invoiceType === 'AFIP_A') {
      if (!recipientDoc) {
        res.status(400).json({ error: 'La Factura A requiere CUIT del receptor' });
        return;
      }
      const { isValidArgentineCuit } = await import('../services/afip.service');
      if (!isValidArgentineCuit(recipientDoc)) {
        res.status(400).json({ error: 'El CUIT ingresado no es válido (verificá los 11 dígitos)' });
        return;
      }
    }

    // ── Lock atómico anti doble-emisión concurrente ──────────────
    const lockRes = await prisma.sale.updateMany({
      where: {
        id: sale.id,
        tenantId,
        deletedAt: null,
        cae: null,
        OR: [
          { invoiceStatus: null },
          { invoiceStatus: { notIn: ['ISSUED', 'EMITTING'] } },
        ],
      },
      data: { invoiceStatus: 'EMITTING' },
    });
    if (lockRes.count === 0) {
      res.status(409).json({
        error: 'Esta venta ya está siendo facturada o ya posee un comprobante ARCA emitido.',
      });
      return;
    }
    lockedSaleId = sale.id;
    lockedTenantId = tenantId;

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
        tributos,
      });
    } catch (afipError: any) {
      if (isTransientAfipError(afipError)) {
        // Error transitorio de red/ARCA: encolar para reintento automático
        await prisma.sale.updateMany({
          where: { id: sale.id, tenantId, invoiceStatus: 'EMITTING' },
          data: { invoiceStatus: 'PENDING' },
        });
        lockedSaleId = null;
        await enqueueBilling(tenantId, {
          saleId: sale.id,
          total: Number(sale.total),
          invoiceType: invoiceType as AfipInvoiceType,
          recipientCuit: recipientDoc,
          recipientDocType,
          recipientName,
          condicionIvaReceptor,
          ivaBreakdown,
          tributos,
        });
        res.status(202).json({
          queued: true,
          message: 'Factura encolada para reintento automático. ARCA no está disponible en este momento.',
        });
        return;
      }
      // Error permanente de validación fiscal: liberar lock y devolver 400 sin encolar
      await prisma.sale.updateMany({
        where: { id: sale.id, tenantId, invoiceStatus: 'EMITTING' },
        data: { invoiceStatus: null },
      });
      lockedSaleId = null;
      const errMsg = afipError instanceof Error ? afipError.message : 'ARCA rechazó el comprobante por datos fiscales inválidos';
      res.status(400).json({ error: errMsg });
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
    lockedSaleId = null;
    res.status(200).json({ ...updatedSale, newDocument: { ...doc, qrUrl }, simulated: !config, afipMeta });
  } catch (err: unknown) {
    if (lockedSaleId && lockedTenantId) {
      await prisma.sale.updateMany({
        where: { id: lockedSaleId, tenantId: lockedTenantId, invoiceStatus: 'EMITTING' },
        data: { invoiceStatus: null },
      }).catch(() => {});
    }
    const message = err instanceof Error ? err.message : 'Error al procesar la solicitud AFIP';
    console.error('[AFIP emit error]', err);
    res.status(502).json({ error: `Error al comunicarse con ARCA/AFIP: ${message}` });
  }
});

// ── POST /api/billing/credit-note/:documentId — Emitir Nota de Crédito A/B/C ─

router.post('/credit-note/:documentId', requireAdmin, async (req: Request, res: Response) => {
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
    if (!origDoc || origDoc.sale.deletedAt) { res.status(404).json({ error: 'Comprobante original no encontrado' }); return; }

    const ncType = creditNoteTypeFor(origDoc.docType);
    if (!ncType) {
      res.status(400).json({ error: 'Solo se puede emitir Nota de Crédito sobre Facturas AFIP A, B o C' });
      return;
    }

    // Impedir duplicar Nota de Crédito sobre una misma venta
    const existingNc = await prisma.saleDocument.findFirst({
      where: { tenantId, saleId: origDoc.saleId, docType: { in: ['NC_A', 'NC_B', 'NC_C'] } },
      select: { id: true, invoiceNumber: true },
    });
    if (existingNc) {
      res.status(409).json({
        error: `Esta venta ya posee una Nota de Crédito emitida (#${String(existingNc.invoiceNumber ?? 0).padStart(6, '0')}). No se puede anular dos veces.`,
      });
      return;
    }

    const afipCfg = await prisma.afipConfig.findUnique({ where: { tenantId } });
    const allowTestSimulation = process.env.NODE_ENV === 'test';
    if ((!afipCfg || !afipCfg.isActive || !afipCfg.verifiedAt) && !allowTestSimulation) {
      res.status(400).json({
        error: 'ARCA no está configurado ni confirmado. Confirmá tu conexión en Configuración → Integraciones antes de emitir Notas de Crédito.',
        code: 'ARCA_NOT_VERIFIED',
      });
      return;
    }
    const config =
      afipCfg && afipCfg.isActive && afipCfg.verifiedAt
        ? {
            cuit:        afipCfg.cuit,
            puntoVenta:  afipCfg.puntoVenta,
            certContent: decryptSecret(afipCfg.certContent),
            keyContent:  decryptSecret(afipCfg.keyContent),
            production:  afipCfg.production,
          }
        : null;

    const tenantFiscalNc = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { taxCondition: true, deliveryConfig: true },
    });
    const saleItems = origDoc.sale.items.map((item: any) => ({
      subtotal: Number(item.subtotal),
      ivaRate:  item.product?.ivaRate || null,
    }));
    const { ivaBreakdown, tributos } = buildIvaAndPerceptionsForEmission({
      saleItems,
      total: Number(origDoc.sale.total),
      invoiceType: ncType,
      recipientDoc: origDoc.recipientDoc,
      taxCondition: tenantFiscalNc?.taxCondition,
      deliveryConfig: (tenantFiscalNc?.deliveryConfig ?? null) as Record<string, any> | null,
    });

    const result = await emitirComprobante({
      saleId:        origDoc.saleId,
      total:         origDoc.sale.total,
      invoiceType:   ncType,
      recipientCuit: origDoc.recipientDoc ?? undefined,
      associatedVoucher: {
        tipo:   cbteTypeForInvoice(origDoc.docType as AfipInvoiceType),
        ptoVta: config?.puntoVenta ?? 1,
        nro:    origDoc.invoiceNumber ?? 0,
      },
      config,
      ivaBreakdown,
      tributos,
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

router.post('/remito/:saleId', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasBilling) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const sale = await prisma.sale.findFirst({
      where:   { id: req.params.saleId, tenantId, deletedAt: null },
      include: { items: { include: { product: { select: { name: true, sku: true } } } }, user: { select: { name: true } } },
    });
    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }
    if (!(Number(sale.total) > 0)) {
      res.status(400).json({ error: 'No se puede emitir una factura interna con importe $0.' });
      return;
    }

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

router.post('/manual/:saleId', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasBilling) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const sale = await prisma.sale.findFirst({
      where:   { id: req.params.saleId, tenantId, deletedAt: null },
      include: { items: { include: { product: { select: { name: true, sku: true } } } }, user: { select: { name: true } } },
    });
    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }
    if (!(Number(sale.total) > 0)) {
      res.status(400).json({ error: 'No se puede emitir una factura interna con importe $0.' });
      return;
    }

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

// ── CONFIGURACIÓN Y POSICIÓN FISCAL (IVA, IIBB, MONOTRIBUTO, TASAS) ─────────

const IVA_RATE_PERCENT: Record<string, number> = {
  IVA_21: 21,
  IVA_105: 10.5,
  IVA_27: 27,
  IVA_0: 0,
};

const IVA_RATE_LABEL: Record<string, string> = {
  IVA_21: 'IVA 21%',
  IVA_105: 'IVA 10,5%',
  IVA_27: 'IVA 27%',
  IVA_0: 'Exento / 0%',
};

router.get('/fiscal-config', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        taxCondition: true,
        defaultIvaRate: true,
        iibbRate: true,
        monotributoCategory: true,
        monotributoAnnualCap: true,
        monotributoMonthlyFee: true,
        customBusinessTaxes: true,
        deliveryConfig: true,
      },
    });
    const dCfg = (tenant?.deliveryConfig ?? null) as Record<string, any> | null;
    res.json({
      taxCondition: tenant?.taxCondition ?? 'MONOTRIBUTO',
      defaultIvaRate: tenant?.defaultIvaRate ?? 'IVA_21',
      iibbRate: Number(tenant?.iibbRate ?? 3),
      monotributoCategory: tenant?.monotributoCategory ?? 'A',
      monotributoAnnualCap: tenant?.monotributoAnnualCap ? Number(tenant.monotributoAnnualCap) : null,
      monotributoMonthlyFee: tenant?.monotributoMonthlyFee ? Number(tenant.monotributoMonthlyFee) : null,
      customBusinessTaxes: Array.isArray(tenant?.customBusinessTaxes) ? tenant.customBusinessTaxes : [],
      province: typeof dCfg?.province === 'string' ? dCfg.province : null,
      isPerceptionAgent: Boolean(dCfg?.isPerceptionAgent),
      perceptionIibbRate: typeof dCfg?.perceptionIibbRate === 'number' ? dCfg.perceptionIibbRate : 3.31,
      perceptionIvaRate: typeof dCfg?.perceptionIvaRate === 'number' ? dCfg.perceptionIvaRate : 0,
      useCuitPerceptionRates: Boolean(dCfg?.useCuitPerceptionRates),
      cuitPerceptionRates: Array.isArray(dCfg?.cuitPerceptionRates) ? dCfg.cuitPerceptionRates : [],
    });
  } catch (err) {
    console.error('[FiscalConfig GET]', err);
    res.status(500).json({ error: 'Error al cargar configuración fiscal' });
  }
});

router.put('/fiscal-config', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = z.object({
      taxCondition: z.enum(['RESPONSABLE_INSCRIPTO', 'MONOTRIBUTO', 'EXENTO']),
      defaultIvaRate: z.enum(['IVA_21', 'IVA_105', 'IVA_27', 'IVA_0']).default('IVA_21'),
      iibbRate: z.number().min(0).max(25).default(3),
      monotributoCategory: z.string().trim().max(10).nullable().optional(),
      monotributoAnnualCap: z.number().min(0).max(999_999_999_999).nullable().optional(),
      monotributoMonthlyFee: z.number().min(0).max(99_999_999).nullable().optional(),
      customBusinessTaxes: z.array(z.object({
        name: z.string().trim().min(1).max(60),
        ratePercent: z.number().min(0).max(50),
        base: z.enum(['GROSS', 'NET']).default('GROSS'),
      })).max(15).default([]),
      province: z.string().trim().max(40).nullable().optional(),
      isPerceptionAgent: z.boolean().optional(),
      perceptionIibbRate: z.number().min(0).max(25).optional(),
      perceptionIvaRate: z.number().min(0).max(25).optional(),
      useCuitPerceptionRates: z.boolean().optional(),
      cuitPerceptionRates: z.array(z.object({
        cuit: z.string().trim().min(11).max(16),
        rate: z.number().min(0).max(25),
        label: z.string().trim().max(60).optional(),
      })).max(500).optional(),
    }).parse(req.body);

    const existingTenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { deliveryConfig: true },
    });
    const prevDeliveryCfg = (existingTenant?.deliveryConfig ?? {}) as Record<string, any>;
    const nextDeliveryCfg = {
      ...prevDeliveryCfg,
      ...(data.province !== undefined ? { province: data.province || null } : {}),
      ...(data.isPerceptionAgent !== undefined ? { isPerceptionAgent: data.isPerceptionAgent } : {}),
      ...(data.perceptionIibbRate !== undefined ? { perceptionIibbRate: data.perceptionIibbRate } : {}),
      ...(data.perceptionIvaRate !== undefined ? { perceptionIvaRate: data.perceptionIvaRate } : {}),
      ...(data.useCuitPerceptionRates !== undefined ? { useCuitPerceptionRates: data.useCuitPerceptionRates } : {}),
      ...(data.cuitPerceptionRates !== undefined
        ? {
            cuitPerceptionRates: data.cuitPerceptionRates
              .map((r) => ({
                cuit: r.cuit.replace(/\D/g, '').slice(0, 11),
                rate: Math.max(0, Math.min(25, Number(r.rate) || 0)),
                ...(r.label?.trim() ? { label: r.label.trim() } : {}),
              }))
              .filter((r) => r.cuit.length === 11),
          }
        : {}),
    };

    const updated = await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        taxCondition: data.taxCondition,
        defaultIvaRate: data.defaultIvaRate,
        iibbRate: data.iibbRate,
        monotributoCategory: data.monotributoCategory || null,
        monotributoAnnualCap: data.monotributoAnnualCap ?? null,
        monotributoMonthlyFee: data.monotributoMonthlyFee ?? null,
        customBusinessTaxes: data.customBusinessTaxes as any,
        deliveryConfig: nextDeliveryCfg as any,
      },
      select: {
        taxCondition: true,
        defaultIvaRate: true,
        iibbRate: true,
        monotributoCategory: true,
        monotributoAnnualCap: true,
        monotributoMonthlyFee: true,
        customBusinessTaxes: true,
        deliveryConfig: true,
      },
    });
    const updatedCfg = (updated.deliveryConfig ?? {}) as Record<string, any>;
    res.json({
      taxCondition: updated.taxCondition,
      defaultIvaRate: updated.defaultIvaRate,
      iibbRate: Number(updated.iibbRate),
      monotributoCategory: updated.monotributoCategory,
      monotributoAnnualCap: updated.monotributoAnnualCap ? Number(updated.monotributoAnnualCap) : null,
      monotributoMonthlyFee: updated.monotributoMonthlyFee ? Number(updated.monotributoMonthlyFee) : null,
      customBusinessTaxes: updated.customBusinessTaxes,
      province: typeof updatedCfg.province === 'string' ? updatedCfg.province : null,
      isPerceptionAgent: Boolean(updatedCfg.isPerceptionAgent),
      perceptionIibbRate: typeof updatedCfg.perceptionIibbRate === 'number' ? updatedCfg.perceptionIibbRate : 3.31,
      perceptionIvaRate: typeof updatedCfg.perceptionIvaRate === 'number' ? updatedCfg.perceptionIvaRate : 0,
      useCuitPerceptionRates: Boolean(updatedCfg.useCuitPerceptionRates),
      cuitPerceptionRates: Array.isArray(updatedCfg.cuitPerceptionRates) ? updatedCfg.cuitPerceptionRates : [],
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos fiscales inválidos' });
      return;
    }
    console.error('[FiscalConfig PUT]', err);
    res.status(500).json({ error: 'Error al guardar configuración fiscal' });
  }
});

router.get('/fiscal-summary', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const now = new Date();
    const defaultFrom = new Date(now.getFullYear(), now.getMonth(), 1);
    const defaultTo = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    const fromDate = req.query.from ? new Date(`${String(req.query.from)}T00:00:00.000-03:00`) : defaultFrom;
    const toDate = req.query.to ? new Date(`${String(req.query.to)}T23:59:59.999-03:00`) : defaultTo;
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      res.status(400).json({ error: 'Rango de fechas inválido' });
      return;
    }
    if (fromDate > toDate) {
      res.status(400).json({ error: 'La fecha "desde" no puede ser posterior a la fecha "hasta"' });
      return;
    }
    const twelveMonthsAgo = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());

    const FISCAL_SALE_DOC_TYPES = ['AFIP_A', 'AFIP_B', 'AFIP_C', 'MANUAL', 'NC_A', 'NC_B', 'NC_C'];
    const CREDIT_NOTE_DOC_TYPES = new Set(['NC_A', 'NC_B', 'NC_C']);
    const FISCAL_PURCHASE_TYPES = ['FA', 'FB', 'FC'];

    // Fuente de verdad contable: SaleDocument (cada factura suma y cada Nota de Crédito resta en su fecha de emisión)
    const [tenant, saleDocs, purchases, rolling12mDocs] = await Promise.all([
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          taxCondition: true,
          defaultIvaRate: true,
          iibbRate: true,
          monotributoCategory: true,
          monotributoAnnualCap: true,
          monotributoMonthlyFee: true,
          customBusinessTaxes: true,
        },
      }),
      prisma.saleDocument.findMany({
        where: {
          tenantId,
          docType: { in: FISCAL_SALE_DOC_TYPES },
          createdAt: { gte: fromDate, lte: toDate },
          sale: { deletedAt: null },
        },
        include: {
          sale: {
            include: {
              items: {
                include: { product: { select: { name: true, ivaRate: true } } },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.purchase.findMany({
        where: {
          tenantId,
          deletedAt: null,
          invoiceType: { in: FISCAL_PURCHASE_TYPES },
          createdAt: { gte: fromDate, lte: toDate },
        },
        include: {
          supplier: { select: { name: true, contact: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.saleDocument.findMany({
        where: {
          tenantId,
          docType: { in: FISCAL_SALE_DOC_TYPES },
          createdAt: { gte: twelveMonthsAgo, lte: now },
          sale: { deletedAt: null },
        },
        select: { docType: true, sale: { select: { total: true } } },
      }),
    ]);

    const taxCondition = tenant?.taxCondition ?? 'MONOTRIBUTO';
    const defaultRateKey = tenant?.defaultIvaRate ?? 'IVA_21';
    const defaultRatePct = IVA_RATE_PERCENT[defaultRateKey] ?? 21;
    const iibbRate = Number(tenant?.iibbRate ?? 3);
    const customTaxes = Array.isArray(tenant?.customBusinessTaxes)
      ? (tenant!.customBusinessTaxes as Array<{ name: string; ratePercent: number; base: 'GROSS' | 'NET' }>)
      : [];

    const byRate: Record<string, { rateKey: string; label: string; ratePercent: number; gross: number; net: number; iva: number }> = {
      IVA_21:  { rateKey: 'IVA_21',  label: IVA_RATE_LABEL.IVA_21,  ratePercent: 21,   gross: 0, net: 0, iva: 0 },
      IVA_105: { rateKey: 'IVA_105', label: IVA_RATE_LABEL.IVA_105, ratePercent: 10.5, gross: 0, net: 0, iva: 0 },
      IVA_27:  { rateKey: 'IVA_27',  label: IVA_RATE_LABEL.IVA_27,  ratePercent: 27,   gross: 0, net: 0, iva: 0 },
      IVA_0:   { rateKey: 'IVA_0',   label: IVA_RATE_LABEL.IVA_0,   ratePercent: 0,    gross: 0, net: 0, iva: 0 },
    };

    let totalSalesGross = 0;
    let totalSalesNet = 0;
    let totalIvaDebito = 0;

    const ivaSalesBook = saleDocs.map((doc) => {
      const isCreditNote = CREDIT_NOTE_DOC_TYPES.has(doc.docType);
      const sign = isCreditNote ? -1 : 1;
      const rawTotal = Number(doc.sale?.total) || 0;
      const saleTotal = rawTotal * sign;
      const saleItems = doc.sale?.items ?? [];
      const itemsSum = saleItems.reduce((acc, it) => acc + (Number(it.subtotal) || 0), 0);
      const scaleFactor = itemsSum > 0 ? rawTotal / itemsSum : 1;
      const isTypeC = doc.docType === 'AFIP_C' || doc.docType === 'NC_C';

      let saleNet = 0;
      let saleIva = 0;

      if (taxCondition === 'RESPONSABLE_INSCRIPTO' && !isTypeC) {
        if (saleItems.length === 0) {
          const net = saleTotal / (1 + defaultRatePct / 100);
          const iva = saleTotal - net;
          saleNet = net;
          saleIva = iva;
          byRate[defaultRateKey].gross += saleTotal;
          byRate[defaultRateKey].net += net;
          byRate[defaultRateKey].iva += iva;
        } else {
          for (const it of saleItems) {
            const lineGross = (Number(it.subtotal) || 0) * scaleFactor * sign;
            const rk = it.product?.ivaRate && IVA_RATE_PERCENT[it.product.ivaRate] !== undefined
              ? it.product.ivaRate
              : defaultRateKey;
            const pct = IVA_RATE_PERCENT[rk] ?? defaultRatePct;
            const net = pct > 0 ? lineGross / (1 + pct / 100) : lineGross;
            const iva = lineGross - net;
            saleNet += net;
            saleIva += iva;
            byRate[rk].gross += lineGross;
            byRate[rk].net += net;
            byRate[rk].iva += iva;
          }
        }
      } else {
        saleNet = saleTotal;
        saleIva = 0;
        byRate.IVA_0.gross += saleTotal;
        byRate.IVA_0.net += saleTotal;
      }

      totalSalesGross += saleTotal;
      totalSalesNet += saleNet;
      totalIvaDebito += saleIva;

      return {
        id: doc.id,
        date: doc.createdAt,
        docType: doc.docType,
        invoiceNumber: doc.invoiceNumber,
        cae: doc.cae,
        recipientName: doc.recipientName ?? 'Consumidor Final',
        recipientDoc: doc.recipientDoc ?? '',
        net: Math.round(saleNet * 100) / 100,
        iva: Math.round(saleIva * 100) / 100,
        total: Math.round(saleTotal * 100) / 100,
      };
    });

    let totalPurchasesGross = 0;
    let totalPurchasesNet = 0;
    let totalIvaCredito = 0;

    const ivaPurchasesBook = purchases.map((p) => {
      const pTotal = Number(p.total) || 0;
      const generatesIvaCredit =
        taxCondition === 'RESPONSABLE_INSCRIPTO' &&
        (p.invoiceType === 'FA' || (p.ivaAmount != null && Number(p.ivaAmount) > 0));
      let pNet = pTotal;
      let pIva = 0;
      if (generatesIvaCredit) {
        if (p.ivaAmount != null && Number(p.ivaAmount) > 0) {
          pIva = Number(p.ivaAmount);
          pNet = p.netAmount != null && Number(p.netAmount) > 0 ? Number(p.netAmount) : pTotal - pIva;
        } else {
          pNet = pTotal / (1 + defaultRatePct / 100);
          pIva = pTotal - pNet;
        }
      }
      totalPurchasesGross += pTotal;
      totalPurchasesNet += pNet;
      totalIvaCredito += pIva;
      return {
        id: p.id,
        date: p.createdAt,
        invoiceType: p.invoiceType ?? 'FA',
        invoiceNumber: p.invoiceNumber ?? null,
        supplierName: p.supplier?.name ?? 'Proveedor',
        supplierTaxId: p.supplier?.contact ?? '',
        notes: p.notes ?? '',
        net: Math.round(pNet * 100) / 100,
        iva: Math.round(pIva * 100) / 100,
        total: Math.round(pTotal * 100) / 100,
      };
    });

    const ivaBalance = Math.round((totalIvaDebito - totalIvaCredito) * 100) / 100;
    const iibbBase = Math.max(0, taxCondition === 'RESPONSABLE_INSCRIPTO' ? totalSalesNet : totalSalesGross);
    const iibbEstimated = Math.round((iibbBase * iibbRate) / 100);

    const customTaxBreakdown = customTaxes.map((t) => {
      const baseAmt = Math.max(0, t.base === 'NET' ? totalSalesNet : totalSalesGross);
      return {
        name: t.name,
        ratePercent: Number(t.ratePercent),
        base: t.base,
        amount: Math.round((baseAmt * Number(t.ratePercent)) / 100),
      };
    });

    const customTaxesTotal = customTaxBreakdown.reduce((acc, t) => acc + t.amount, 0);
    const monotributoMonthlyFee =
      taxCondition === 'MONOTRIBUTO' && tenant?.monotributoMonthlyFee
        ? Number(tenant.monotributoMonthlyFee)
        : 0;
    const totalEstimatedTaxes =
      (taxCondition === 'RESPONSABLE_INSCRIPTO' ? Math.max(0, ivaBalance) : 0) +
      iibbEstimated +
      customTaxesTotal +
      monotributoMonthlyFee;

    const rolling12mSales = Math.max(
      0,
      rolling12mDocs.reduce((acc, d) => {
        const sign = CREDIT_NOTE_DOC_TYPES.has(d.docType) ? -1 : 1;
        return acc + (Number(d.sale?.total) || 0) * sign;
      }, 0),
    );
    const monotributoAnnualCap = tenant?.monotributoAnnualCap ? Number(tenant.monotributoAnnualCap) : null;

    res.json({
      period: { from: fromDate.toISOString(), to: toDate.toISOString() },
      config: {
        taxCondition,
        defaultIvaRate: defaultRateKey,
        iibbRate,
        monotributoCategory: tenant?.monotributoCategory ?? 'A',
        monotributoAnnualCap,
        monotributoMonthlyFee,
      },
      sales: {
        count: saleDocs.length,
        gross: Math.round(totalSalesGross * 100) / 100,
        net: Math.round(totalSalesNet * 100) / 100,
        ivaDebito: Math.round(totalIvaDebito * 100) / 100,
        byRate: Object.values(byRate)
          .filter((r) => r.gross > 0)
          .map((r) => ({
            ...r,
            gross: Math.round(r.gross * 100) / 100,
            net: Math.round(r.net * 100) / 100,
            iva: Math.round(r.iva * 100) / 100,
          })),
      },
      purchases: {
        count: purchases.length,
        gross: Math.round(totalPurchasesGross * 100) / 100,
        net: Math.round(totalPurchasesNet * 100) / 100,
        ivaCredito: Math.round(totalIvaCredito * 100) / 100,
      },
      iva: {
        debito: Math.round(totalIvaDebito * 100) / 100,
        credito: Math.round(totalIvaCredito * 100) / 100,
        balance: ivaBalance,
        status: ivaBalance > 0 ? 'A_PAGAR' : ivaBalance < 0 ? 'SALDO_A_FAVOR' : 'NEUTRO',
      },
      otherTaxes: {
        iibbRate,
        iibbAmount: iibbEstimated,
        monotributoMonthlyFee,
        custom: customTaxBreakdown,
        totalOther: iibbEstimated + customTaxesTotal + monotributoMonthlyFee,
      },
      totals: {
        totalEstimatedTaxes: Math.round(totalEstimatedTaxes * 100) / 100,
        netAfterTaxes: Math.round((totalSalesGross - totalEstimatedTaxes) * 100) / 100,
      },
      monotributo: {
        category: tenant?.monotributoCategory ?? 'A',
        rolling12mSales: Math.round(rolling12mSales * 100) / 100,
        annualCap: monotributoAnnualCap,
        usagePct:
          monotributoAnnualCap && monotributoAnnualCap > 0
            ? Math.round((rolling12mSales / monotributoAnnualCap) * 1000) / 10
            : null,
      },
      books: {
        sales: ivaSalesBook,
        purchases: ivaPurchasesBook,
      },
    });
  } catch (err) {
    console.error('[FiscalSummary GET]', err);
    res.status(500).json({ error: 'Error al calcular posición fiscal' });
  }
});

// GET /api/billing/iva-digital?from=YYYY-MM-DD&to=YYYY-MM-DD&month=YYYY-MM&type=ventas|compras
router.get('/iva-digital', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)
      ? req.query.from
      : undefined;
    const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)
      ? req.query.to
      : undefined;
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : undefined;
    const type = String(req.query.type ?? 'ventas').toLowerCase() === 'compras' ? 'compras' : 'ventas';
    const result = await buildIvaDigitalExport(tenantId, { from, to, month }, type);
    res.json(result);
  } catch (err) {
    console.error('[IvaDigital GET]', err);
    res.status(500).json({ error: 'Error al generar el Libro IVA Digital' });
  }
});

// POST /api/billing/iva-digital/send-whatsapp — Enviar archivos .txt/.xlsx de IVA Digital a uno o más contactos vía WhatsApp vinculado
router.post('/iva-digital/send-whatsapp', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = z.object({
      phones: z.array(z.string().trim().min(6).max(32)).min(1, 'Ingresá al menos un contacto de WhatsApp').max(10),
      caption: z.string().trim().max(1200).optional(),
      files: z.array(z.object({
        filename: z.string().trim().min(1).max(160),
        contentBase64: z.string().min(1).max(6_000_000),
        mimetype: z.string().trim().min(1).max(120),
      })).min(1, 'No hay archivos para enviar').max(6),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const { phones, caption, files } = parsed.data;
    let sent = 0;
    const errors: string[] = [];

    for (const rawPhone of phones) {
      const digits = rawPhone.replace(/\D/g, '');
      if (digits.length < 8) {
        errors.push(`Número inválido: ${rawPhone}`);
        continue;
      }
      let contactOk = true;
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const buf = Buffer.from(f.contentBase64, 'base64');
        const r = await sendWhatsAppDocument(
          tenantId,
          digits,
          buf,
          f.filename,
          i === 0 ? (caption || `Libro IVA Digital (${f.filename})`) : f.filename,
          f.mimetype,
        );
        if (!r.success) {
          contactOk = false;
          errors.push(`${rawPhone} (${f.filename}): ${r.error ?? 'Error al enviar'}`);
          break;
        }
      }
      if (contactOk) sent += 1;
    }

    if (sent === 0) {
      res.status(503).json({ error: errors[0] || 'No se pudo enviar por WhatsApp. Verificá que tu WhatsApp esté vinculado en Configuración → Integraciones.' });
      return;
    }
    res.json({ ok: true, sent, total: phones.length, errors });
  } catch (err) {
    console.error('[IvaDigital WA]', err);
    res.status(500).json({ error: 'Error al enviar archivos por WhatsApp' });
  }
});

// POST /api/billing/send-whatsapp/:docId — Enviar factura/remito PDF desde el WhatsApp propio del comercio
const sendWaSchema = z.object({
  phone:     z.string().trim().min(6, 'Ingresá un número de teléfono válido').max(32),
  pdfBase64: z.string().max(6_000_000).optional(),
  fileName:  z.string().trim().max(160).optional(),
  caption:   z.string().trim().max(1200).optional(),
});

router.post('/send-whatsapp/:docId', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = sendWaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    const { phone, pdfBase64, fileName, caption } = parsed.data;

    const doc = await prisma.saleDocument.findFirst({
      where: { id: req.params.docId, tenantId },
      include: {
        sale: { select: { id: true, total: true, createdAt: true } },
      },
    });
    if (!doc) {
      res.status(404).json({ error: 'Comprobante no encontrado' });
      return;
    }

    const digits = phone.replace(/\D/g, '');
    const waDigits = digits.startsWith('54') ? digits : `549${digits.replace(/^0+/, '')}`;
    const defaultText = caption || `Comprobante #${String(doc.invoiceNumber ?? 0).padStart(6, '0')} · Total $${Number(doc.sale.total).toLocaleString('es-AR')}`;

    const waStatus = getWhatsAppStatus(tenantId);
    if (waStatus.status !== 'connected' && !hasSavedWhatsAppCredentials(tenantId)) {
      res.json({
        sent: false,
        whatsappConnected: false,
        fallbackUrl: `https://wa.me/${waDigits}?text=${encodeURIComponent(defaultText)}`,
      });
      return;
    }

    if (pdfBase64) {
      const cleanB64 = pdfBase64.includes(',') ? pdfBase64.split(',').pop()! : pdfBase64;
      const pdfBuffer = Buffer.from(cleanB64, 'base64');
      const result = await sendWhatsAppPdf(
        tenantId,
        phone,
        pdfBuffer,
        fileName || `comprobante-${String(doc.invoiceNumber ?? 0).padStart(6, '0')}.pdf`,
        defaultText,
      );
      if (!result.success) {
        res.status(400).json({
          error: result.error || 'No se pudo enviar el PDF por WhatsApp',
          fallbackUrl: `https://wa.me/${waDigits}?text=${encodeURIComponent(defaultText)}`,
        });
        return;
      }
      res.json({ sent: true, whatsappConnected: true, mode: 'pdf' });
      return;
    }

    const msgRes = await sendWhatsAppMessage(tenantId, phone, defaultText);
    if (!msgRes.success) {
      res.status(400).json({
        error: msgRes.error || 'No se pudo enviar el mensaje por WhatsApp',
        fallbackUrl: `https://wa.me/${waDigits}?text=${encodeURIComponent(defaultText)}`,
      });
      return;
    }
    res.json({ sent: true, whatsappConnected: true, mode: 'text' });
  } catch (err) {
    console.error('[Billing WhatsApp POST]', err);
    res.status(500).json({ error: 'Error al enviar el comprobante por WhatsApp' });
  }
});

// POST /api/billing/afip-config/generate-csr — Generar Clave Privada RSA 2048 (.key) y Pedido de Certificado (.csr) en 1 clic sin OpenSSL
router.post('/afip-config/generate-csr', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const body = z.object({
      cuit: z.string().trim().min(11).max(20),
      orgName: z.string().trim().max(60).optional(),
    }).parse(req.body);

    const cleanCuit = body.cuit.replace(/\D/g, '');
    const { isValidArgentineCuit } = await import('../services/afip.service');
    if (cleanCuit.length !== 11 || !isValidArgentineCuit(cleanCuit)) {
      res.status(400).json({ error: 'Ingresá un CUIT argentino válido de 11 dígitos (sin guiones)' });
      return;
    }

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
    const rawOrg = body.orgName || tenant?.name || 'PrismaPOS';
    const cleanOrg = rawOrg
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9 ]/g, '')
      .trim()
      .slice(0, 32) || 'PrismaPOS';

    const keys = forge.pki.rsa.generateKeyPair(2048);
    const privateKeyPem = forge.pki.privateKeyToPem(keys.privateKey);
    const csr = forge.pki.createCertificationRequest();
    csr.publicKey = keys.publicKey;
    csr.setSubject([
      { name: 'countryName', value: 'AR' },
      { name: 'organizationName', value: cleanOrg },
      { name: 'commonName', value: 'PrismaPOS' },
      { name: 'serialNumber', value: `CUIT ${cleanCuit}` },
    ]);
    csr.sign(keys.privateKey, forge.md.sha256.create());
    const csrPem = forge.pki.certificationRequestToPem(csr);

    res.json({ cuit: cleanCuit, privateKeyPem, csrPem });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'CUIT inválido' }); return; }
    console.error('[POST /api/billing/afip-config/generate-csr]', err);
    res.status(500).json({ error: 'No se pudo generar el par de claves ARCA' });
  }
});

// POST /api/billing/manual-invoice — Emitir factura / comprobante manual independiente (vinculado 100% con ARCA WSAA/WSFEv1 real)
router.post('/manual-invoice', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasBilling) {
      res.status(403).json({ error: 'El módulo de facturación no está habilitado en su plan' });
      return;
    }
    const manualItemSchema = z.object({
      description: z.string().trim().min(1).max(200),
      quantity: z.number().positive(),
      unitPrice: z.number().nonnegative(),
      ivaRate: z.enum(['IVA_21', 'IVA_105', 'IVA_27', 'IVA_0']).optional().default('IVA_21'),
    });
    const body = z.object({
      docType: z.enum(['AFIP_A', 'AFIP_B', 'AFIP_C', 'REMITO', 'INTERNAL']).default('AFIP_C'),
      recipientName: z.string().trim().min(1).max(160),
      recipientDocType: z.number().int().optional(), // 80=CUIT, 96=DNI, 99=CF
      recipientDoc: z.string().trim().max(30).optional().nullable(),
      condicionIvaReceptor: z.number().int().optional(), // 1=RI, 4=Exento, 5=CF, 6=Monotributo
      recipientAddress: z.string().trim().max(200).optional().nullable(),
      paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']).optional().default('TRANSFER'),
      conceptType: z.enum(['PRODUCTS', 'SERVICES', 'BOTH']).optional().default('PRODUCTS'),
      serviceFrom: z.string().optional().nullable(),
      serviceTo: z.string().optional().nullable(),
      paymentDueDate: z.string().optional().nullable(),
      // Soporta múltiples renglones O concepto+monto simple (retrocompatible)
      items: z.array(manualItemSchema).min(1).max(50).optional(),
      concept: z.string().trim().max(240).optional(),
      amount: z.number().positive().optional(),
      ivaRate: z.enum(['IVA_21', 'IVA_105', 'IVA_27', 'IVA_0']).optional().default('IVA_21'),
      notes: z.string().trim().max(400).optional().nullable(),
    }).parse(req.body);

    const normalizedItems = body.items && body.items.length > 0
      ? body.items
      : body.concept && body.amount
        ? [{ description: body.concept, quantity: 1, unitPrice: body.amount, ivaRate: body.ivaRate }]
        : null;

    if (!normalizedItems) {
      res.status(400).json({ error: 'Debés cargar al menos un ítem o un concepto con monto mayor a 0' });
      return;
    }

    const total = Math.round(
      normalizedItems.reduce((acc, it) => acc + it.quantity * it.unitPrice, 0) * 100,
    ) / 100;
    if (total <= 0) {
      res.status(400).json({ error: 'El total del comprobante debe ser mayor a 0' });
      return;
    }

    const cleanDocDigits = (body.recipientDoc || '').replace(/\D/g, '');
    const isAfipDoc = body.docType === 'AFIP_A' || body.docType === 'AFIP_B' || body.docType === 'AFIP_C';

    if (body.docType === 'AFIP_A' || body.recipientDocType === 80) {
      const { isValidArgentineCuit } = await import('../services/afip.service');
      if (cleanDocDigits.length !== 11 || !isValidArgentineCuit(cleanDocDigits)) {
        res.status(400).json({ error: 'Para Factura A o receptor con CUIT debés ingresar un CUIT argentino válido de 11 dígitos' });
        return;
      }
    }

    const resolvedDocType = body.recipientDocType ?? (
      cleanDocDigits.length === 11 ? 80 : cleanDocDigits.length >= 7 ? 96 : 99
    );
    const resolvedCondIva = body.condicionIvaReceptor ?? (
      body.docType === 'AFIP_A' ? 1 : 5
    );

    const [afipCfg, tenantFiscalManual] = await Promise.all([
      prisma.afipConfig.findUnique({ where: { tenantId } }),
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { taxCondition: true } }),
    ]);
    const allowTestSimulation = process.env.NODE_ENV === 'test';
    if (isAfipDoc) {
      if ((!afipCfg || !afipCfg.isActive || !afipCfg.verifiedAt) && !allowTestSimulation) {
        res.status(400).json({
          error: 'ARCA no está configurado ni confirmado. Andá a Configuración → Integraciones y probá la conexión antes de emitir facturas fiscales.',
          code: 'ARCA_NOT_VERIFIED',
        });
        return;
      }
      if (tenantFiscalManual?.taxCondition === 'RESPONSABLE_INSCRIPTO' && body.docType === 'AFIP_C') {
        res.status(400).json({ error: 'Un Responsable Inscripto solo puede emitir Factura A o Factura B (no Factura C).' });
        return;
      }
      if (
        (tenantFiscalManual?.taxCondition === 'MONOTRIBUTO' || tenantFiscalManual?.taxCondition === 'EXENTO') &&
        (body.docType === 'AFIP_A' || body.docType === 'AFIP_B')
      ) {
        res.status(400).json({ error: 'Un Monotributista o Exento solo puede emitir Factura C.' });
        return;
      }
    }
    const puntoVenta = afipCfg?.puntoVenta ?? 1;

    const conceptSummary = normalizedItems
      .map((i) => `${i.quantity}x ${i.description}`)
      .join(' · ')
      .slice(0, 320);

    const sale = await prisma.sale.create({
      data: {
        tenantId,
        userId,
        recipientName: body.recipientName,
        recipientDoc: cleanDocDigits || null,
        paymentMethod: body.paymentMethod,
        total,
        notes: `Factura manual · ${conceptSummary}${body.recipientAddress ? ` · Dom: ${body.recipientAddress}` : ''}${body.notes ? ` · ${body.notes}` : ''}`.slice(0, 480),
      },
    });

    if (isAfipDoc) {
      const config = afipCfg
        ? {
            cuit: afipCfg.cuit,
            puntoVenta: afipCfg.puntoVenta,
            certContent: decryptSecret(afipCfg.certContent),
            keyContent: decryptSecret(afipCfg.keyContent),
            production: afipCfg.production,
          }
        : null;

      const ivaBreakdown = body.docType === 'AFIP_C'
        ? undefined
        : calculateIvaBreakdown(
            normalizedItems.map((it) => ({
              subtotal: Math.round(it.quantity * it.unitPrice * 100) / 100,
              ivaRate: it.ivaRate,
            })),
          );

      try {
        const afipRes = await emitirComprobante({
          saleId: sale.id,
          total,
          invoiceType: body.docType as AfipInvoiceType,
          recipientCuit: cleanDocDigits || undefined,
          recipientDocType: resolvedDocType,
          condicionIvaReceptor: resolvedCondIva,
          config,
          ivaBreakdown,
        });

        const [doc] = await prisma.$transaction([
          prisma.saleDocument.create({
            data: {
              tenantId,
              saleId: sale.id,
              docType: body.docType,
              invoiceNumber: afipRes.invoiceNumber,
              cae: afipRes.cae,
              caeExpiry: afipRes.caeExpiry,
              recipientName: body.recipientName,
              recipientDoc: cleanDocDigits || null,
            },
          }),
          prisma.sale.update({
            where: { id: sale.id },
            data: {
              cae: afipRes.cae,
              caeExpiry: afipRes.caeExpiry,
              invoiceNumber: afipRes.invoiceNumber,
              invoiceStatus: 'ISSUED',
            },
          }),
        ]);

        const qrUrl = afipCfg
          ? buildAfipQrUrl({
              cuit: afipCfg.cuit,
              puntoVenta: afipCfg.puntoVenta,
              cbteType: cbteTypeForInvoice(body.docType as AfipInvoiceType),
              invoiceNumber: afipRes.invoiceNumber,
              total,
              date: new Date(),
              cae: afipRes.cae,
              recipientDocType: resolvedDocType,
              recipientDoc: cleanDocDigits || null,
            })
          : null;

        res.status(201).json({
          ok: true,
          isSimulated: !config,
          production: Boolean(config?.production),
          qrUrl,
          document: { ...doc, puntoVenta, total },
          saleId: sale.id,
        });
        return;
      } catch (afipError: any) {
        if (isTransientAfipError(afipError)) {
          await prisma.sale.update({
            where: { id: sale.id },
            data: { invoiceStatus: 'PENDING' },
          }).catch(() => {});
          await enqueueBilling(tenantId, {
            saleId: sale.id,
            total,
            invoiceType: body.docType as AfipInvoiceType,
            recipientCuit: cleanDocDigits || undefined,
            recipientDocType: resolvedDocType,
            recipientName: body.recipientName,
            condicionIvaReceptor: resolvedCondIva,
            ivaBreakdown,
          });
          res.status(202).json({
            ok: true,
            queued: true,
            saleId: sale.id,
            message: `ARCA no respondió en este instante (${afipError?.message || 'error temporal'}). El comprobante quedó encolado para reintento automático.`,
          });
          return;
        }
        // Error permanente de validación fiscal: limpiar la venta sintética para no dejar ventas huérfanas sin CAE
        await prisma.sale.delete({ where: { id: sale.id } }).catch(() => {});
        res.status(400).json({ error: afipError?.message || 'ARCA rechazó el comprobante por datos fiscales inválidos' });
        return;
      }
    }

    // REMITO o INTERNAL (numeración correlativa local)
    const doc = await prisma.$transaction(async (tx) => {
      const seq = await tx.invoiceSequence.upsert({
        where: { tenantId_docType: { tenantId, docType: body.docType } },
        update: { lastNumber: { increment: 1 } },
        create: { tenantId, docType: body.docType, lastNumber: 1 },
      });
      return tx.saleDocument.create({
        data: {
          tenantId,
          saleId: sale.id,
          docType: body.docType,
          invoiceNumber: seq.lastNumber,
          recipientName: body.recipientName,
          recipientDoc: cleanDocDigits || null,
        },
      });
    });

    res.status(201).json({
      ok: true,
      isSimulated: false,
      document: { ...doc, puntoVenta, total },
      saleId: sale.id,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' }); return; }
    console.error('[POST /api/billing/manual-invoice]', err);
    res.status(500).json({ error: 'No se pudo emitir el comprobante manual' });
  }
});

// GET /api/billing/accountant-pack — Paquete contable completo: Libro IVA Ventas/Compras, IIBB, Medios de Pago, Resultados y TXT Libro IVA Digital
router.get('/accountant-pack', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const now = new Date();
    const fromRaw = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
    const toRaw = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;
    const fromDate = fromRaw
      ? new Date(fromRaw.length === 10 ? `${fromRaw}T00:00:00.000-03:00` : fromRaw)
      : new Date(now.getFullYear(), now.getMonth(), 1);
    const toDate = toRaw
      ? new Date(toRaw.length === 10 ? `${toRaw}T23:59:59.999-03:00` : toRaw)
      : now;
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      res.status(400).json({ error: 'Rango de fechas inválido' });
      return;
    }
    if (fromDate > toDate) {
      res.status(400).json({ error: 'La fecha "desde" no puede ser posterior a la fecha "hasta"' });
      return;
    }

    const FISCAL_SALE_DOC_TYPES = ['AFIP_A', 'AFIP_B', 'AFIP_C', 'MANUAL', 'NC_A', 'NC_B', 'NC_C'];
    const CREDIT_NOTE_DOC_TYPES = new Set(['NC_A', 'NC_B', 'NC_C']);
    const FISCAL_PURCHASE_TYPES = ['FA', 'FB', 'FC'];

    const [tenant, afipCfg, sales, documents, purchases, expenses] = await Promise.all([
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, taxCondition: true, defaultIvaRate: true, iibbRate: true },
      }),
      prisma.afipConfig.findUnique({ where: { tenantId }, select: { puntoVenta: true, cuit: true } }),
      prisma.sale.findMany({
        where: {
          tenantId,
          deletedAt: null,
          createdAt: { gte: fromDate, lte: toDate },
          OR: [
            { cae: { not: null } },
            { docType: { in: FISCAL_SALE_DOC_TYPES } },
            { documents: { some: { docType: { in: FISCAL_SALE_DOC_TYPES } } } },
          ],
        },
        select: { id: true, total: true, docType: true, paymentMethod: true, createdAt: true, recipientName: true, recipientDoc: true },
      }),
      prisma.saleDocument.findMany({
        where: { tenantId, docType: { in: FISCAL_SALE_DOC_TYPES }, createdAt: { gte: fromDate, lte: toDate }, sale: { deletedAt: null } },
        include: { sale: { select: { total: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.purchase.findMany({
        where: { tenantId, deletedAt: null, invoiceType: { in: FISCAL_PURCHASE_TYPES }, createdAt: { gte: fromDate, lte: toDate } },
        include: { supplier: { select: { name: true, cuit: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.expense.findMany({
        where: { tenantId, deletedAt: null, date: { gte: fromDate, lte: toDate } },
        select: { id: true, category: true, amount: true, description: true, date: true },
      }),
    ]);

    const isRI = (tenant?.taxCondition ?? 'MONOTRIBUTO') === 'RESPONSABLE_INSCRIPTO';
    const ivaPct = tenant?.defaultIvaRate === 'IVA_105' ? 10.5 : tenant?.defaultIvaRate === 'IVA_27' ? 27 : tenant?.defaultIvaRate === 'IVA_0' ? 0 : 21;
    const iibbPct = Number(tenant?.iibbRate ?? 3);

    const totalSalesGross = documents.reduce((s, d) => {
      const sign = CREDIT_NOTE_DOC_TYPES.has(d.docType) ? -1 : 1;
      return s + Number(d.sale?.total ?? 0) * sign;
    }, 0);
    const totalSalesNet = isRI && ivaPct > 0 ? totalSalesGross / (1 + ivaPct / 100) : totalSalesGross;
    const ivaDebito = isRI ? totalSalesGross - totalSalesNet : 0;

    let totalPurchasesGross = 0;
    let totalPurchasesNet = 0;
    let ivaCredito = 0;
    for (const p of purchases) {
      const pTotal = Number(p.total) || 0;
      totalPurchasesGross += pTotal;
      if (isRI && (p.invoiceType === 'FA' || (p.ivaAmount != null && Number(p.ivaAmount) > 0))) {
        const pIva = p.ivaAmount != null && Number(p.ivaAmount) > 0
          ? Number(p.ivaAmount)
          : (ivaPct > 0 ? pTotal - pTotal / (1 + ivaPct / 100) : 0);
        const pNet = p.netAmount != null && Number(p.netAmount) > 0 ? Number(p.netAmount) : pTotal - pIva;
        totalPurchasesNet += pNet;
        ivaCredito += pIva;
      } else {
        totalPurchasesNet += pTotal;
      }
    }

    const totalExpenses = expenses.reduce((s, x) => s + Number(x.amount), 0);
    const iibbEstimated = Math.round(Math.max(0, totalSalesNet) * (iibbPct / 100) * 100) / 100;

    const paymentMap = new Map<string, { method: string; count: number; total: number }>();
    for (const s of sales) {
      const m = s.paymentMethod || 'CASH';
      const prev = paymentMap.get(m) ?? { method: m, count: 0, total: 0 };
      prev.count += 1;
      prev.total += Number(s.total);
      paymentMap.set(m, prev);
    }

    // Líneas compatibles con importación Libro IVA Digital Ventas (RG 4597)
    const defaultPv = afipCfg?.puntoVenta ?? 1;
    const padNum = (v: number | string, len: number) => String(v).replace(/\D/g, '').padStart(len, '0').slice(-len);
    const padStr = (v: string, len: number) => v.slice(0, len).padEnd(len, ' ');
    const ivaDigitalLines = documents.map((d) => {
      const dt = new Date(d.createdAt);
      const ymd = `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}`;
      const cbteTipo =
        d.docType === 'AFIP_A' ? '001'
          : d.docType === 'AFIP_B' ? '006'
          : d.docType === 'AFIP_C' ? '011'
          : d.docType === 'NC_A' ? '003'
          : d.docType === 'NC_B' ? '008'
          : d.docType === 'NC_C' ? '013'
          : '099';
      const pv = padNum(defaultPv, 5);
      const nro = padNum(d.invoiceNumber ?? 0, 20);
      const rawDocDigits = String(d.recipientDoc ?? '').replace(/\D/g, '');
      const tipoDocRec = rawDocDigits.length === 11 ? '80' : rawDocDigits.length >= 7 ? '96' : '99';
      const docNum = padNum(rawDocDigits || '0', 20);
      const nombre = padStr((d.recipientName || 'CONSUMIDOR FINAL').toUpperCase(), 30);
      const impTotal = padNum(Math.round(Number(d.sale?.total ?? 0) * 100), 15);
      return `${ymd}${cbteTipo}${pv}${nro}${nro}${tipoDocRec}${docNum}${nombre}${impTotal}PES000100000010`;
    });

    res.json({
      period: { from: fromDate.toISOString(), to: toDate.toISOString() },
      tenant: {
        name: tenant?.name ?? '',
        taxCondition: tenant?.taxCondition ?? 'MONOTRIBUTO',
        ivaPct,
        iibbPct,
      },
      ivaSummary: {
        salesCount: sales.length,
        salesGross: Math.round(totalSalesGross * 100) / 100,
        salesNet: Math.round(totalSalesNet * 100) / 100,
        ivaDebito: Math.round(ivaDebito * 100) / 100,
        purchasesCount: purchases.length,
        purchasesGross: Math.round(totalPurchasesGross * 100) / 100,
        purchasesNet: Math.round(totalPurchasesNet * 100) / 100,
        ivaCredito: Math.round(ivaCredito * 100) / 100,
        ivaBalance: Math.round((ivaDebito - ivaCredito) * 100) / 100,
      },
      iibbSummary: {
        taxableBase: Math.round(totalSalesNet * 100) / 100,
        ratePct: iibbPct,
        estimatedTax: iibbEstimated,
      },
      paymentMethods: Array.from(paymentMap.values()).map((p) => ({
        ...p,
        total: Math.round(p.total * 100) / 100,
      })),
      incomeStatement: {
        netRevenue: Math.round(totalSalesNet * 100) / 100,
        purchasesCost: Math.round(totalPurchasesNet * 100) / 100,
        operatingExpenses: Math.round(totalExpenses * 100) / 100,
        netResult: Math.round((totalSalesNet - totalPurchasesNet - totalExpenses) * 100) / 100,
      },
      documents: documents.map((d) => ({
        id: d.id,
        date: d.createdAt,
        docType: d.docType,
        puntoVenta: defaultPv,
        invoiceNumber: d.invoiceNumber,
        recipientName: d.recipientName,
        recipientDoc: d.recipientDoc,
        total: Number(d.sale?.total ?? 0),
        cae: d.cae,
      })),
      purchasesBook: purchases.map((p) => ({
        id: p.id,
        date: p.createdAt,
        supplierName: p.supplier?.name ?? 'Proveedor',
        supplierCuit: p.supplier?.cuit ?? null,
        total: Number(p.total),
        paymentStatus: p.paymentStatus,
      })),
      ivaDigitalTxt: ivaDigitalLines.join('\r\n'),
    });
  } catch (err) {
    console.error('[GET /api/billing/accountant-pack]', err);
    res.status(500).json({ error: 'Error al generar el paquete contable' });
  }
});

export default router;
