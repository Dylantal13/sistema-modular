import { Router, Request, Response } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { prisma } from '../lib/prisma';
import { recognizeText, parseInvoiceOcr } from '../services/ocr.service';
import { validateRawBase64Upload } from '../lib/upload-validation';

const router = Router();
router.use(authenticate, tenantGuard, requireAdmin);

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;

router.post('/scan', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasSuppliers) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const schema = z.object({
      imageBase64: z.string().min(1),
    });
    const { imageBase64 } = schema.parse(req.body);

    if (imageBase64.length > MAX_IMAGE_SIZE) {
      res.status(400).json({ error: 'Imagen demasiado grande. Máximo 10 MB.' });
      return;
    }
    const imgCheck = validateRawBase64Upload(imageBase64, 'image', 8 * 1024 * 1024);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }

    const { text, confidence } = await recognizeText(imageBase64);
    const parsed = parseInvoiceOcr(text);

    const scannedInvoice = await prisma.scannedInvoice.create({
      data: {
        tenantId,
        rawOcrText: text,
        parsedData: parsed as any,
        imageBase64,
        status: 'pending_review',
      },
    });

    res.json({
      id: scannedInvoice.id,
      confidence,
      rawText: text.slice(0, 3000),
      parsed,
      status: 'pending_review',
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno al procesar la imagen' });
  }
});

const confirmSchema = z.object({
  id: z.string().min(1),
  supplierId: z.string().cuid(),
  items: z.array(z.object({
    productId: z.string().cuid(),
    description: z.string().optional(),
    quantity: z.number().int().positive(),
    unitCost: z.number().nonnegative(),
    expiryDate: z.string().optional(),
  })).min(1),
  notes: z.string().max(500).optional(),
  updateCostPrice: z.boolean().default(true),
});

router.post('/confirm', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;

    const data = confirmSchema.parse(req.body);

    const scannedInvoice = await prisma.scannedInvoice.findFirst({
      where: { id: data.id, tenantId, status: 'pending_review' },
    });
    if (!scannedInvoice) {
      res.status(404).json({ error: 'Factura escaneada no encontrada o ya procesada' });
      return;
    }

    const supplier = await prisma.supplier.findFirst({
      where: { id: data.supplierId, tenantId },
    });
    if (!supplier) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }

    const productIds = data.items.map((i) => i.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, tenantId, deletedAt: null },
    });
    if (products.length !== new Set(productIds).size) {
      res.status(400).json({ error: 'Uno o más productos no pertenecen a este comercio' });
      return;
    }

    const total = data.items.reduce((sum, i) => sum + i.quantity * i.unitCost, 0);

    const purchase = await prisma.$transaction(async (tx) => {
      const p = await tx.purchase.create({
        data: {
          tenantId,
          supplierId: data.supplierId,
          userId,
          total,
          notes: data.notes || null,
          items: {
            create: data.items.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              unitCost: i.unitCost,
              subtotal: i.quantity * i.unitCost,
              expiryDate: i.expiryDate ? new Date(i.expiryDate) : null,
              remainingQuantity: i.quantity,
            })),
          },
        },
        include: {
          supplier: { select: { name: true } },
          items: { include: { product: { select: { name: true } } } },
        },
      });

      await Promise.all(
        data.items.map((i) =>
          tx.product.update({
            where: { id: i.productId },
            data: {
              stock: { increment: i.quantity },
              ...(data.updateCostPrice ? { costPrice: i.unitCost } : {}),
            },
          }),
        ),
      );

      return p;
    });

    await prisma.scannedInvoice.update({
      where: { id: data.id },
      data: {
        status: 'confirmed',
        purchaseId: purchase.id,
        supplierId: data.supplierId,
      },
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'Purchase',
        entityId: purchase.id,
        newValues: { supplierId: data.supplierId, total, itemCount: data.items.length, ocrGenerated: true } as object,
      },
    });

    res.status(201).json({ purchase, scannedInvoiceId: data.id });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.get('/history', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const invoices = await prisma.scannedInvoice.findMany({
      where: { tenantId },
      select: {
        id: true,
        tenantId: true,
        supplierId: true,
        purchaseId: true,
        status: true,
        parsedData: true,
        errorMessage: true,
        createdAt: true,
        updatedAt: true,
        supplier: { select: { name: true } },
        purchase: { select: { id: true, total: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    res.json(invoices);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const invoice = await prisma.scannedInvoice.findFirst({
      where: { id: req.params.id, tenantId },
      include: {
        supplier: { select: { name: true } },
        purchase: { select: { id: true, total: true, items: true } },
      },
    });

    if (!invoice) { res.status(404).json({ error: 'Factura escaneada no encontrada' }); return; }
    res.json(invoice);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const invoice = await prisma.scannedInvoice.findFirst({
      where: { id: req.params.id, tenantId, status: 'pending_review' },
    });
    if (!invoice) { res.status(404).json({ error: 'Factura escaneada no encontrada' }); return; }

    await prisma.scannedInvoice.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
