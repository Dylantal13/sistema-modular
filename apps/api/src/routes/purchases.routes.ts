import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';
import { recalculateRecipeCostsForIngredientsTx } from '../lib/recipe-stock';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasSuppliers'));

const unitEnum = z.enum(['u', 'pz', 'kg', 'g', 'lt', 'ml', 'm', 'cm']);

const newProductInlineSchema = z.object({
  name:             z.string().trim().min(1).max(160),
  sku:              z.string().trim().max(60).optional(),
  barcode:          z.string().trim().max(60).optional(),
  categoryId:       z.string().cuid().nullable().optional(),
  unit:             unitEnum.optional().default('u'),
  salePrice:        z.number().nonnegative().optional(),
  imageUrl:         z.string().max(4_000_000).nullable().optional(),
  isInternalSupply: z.boolean().optional().default(false),
});

const itemSchema = z.object({
  productId:  z.string().cuid().optional(),
  newProduct: newProductInlineSchema.optional(),
  quantity:   z.number().positive(),
  unit:       unitEnum.optional(),
  weightKg:   z.number().positive().nullable().optional(),
  unitCost:   z.number().nonnegative(),
  lineTotal:  z.number().nonnegative().nullable().optional(),
  lotNumber:  z.string().trim().max(60).optional(),
  expiryDate: z.string().optional(),
  imageUrl:   z.string().max(4_000_000).nullable().optional(),
}).refine((val) => Boolean(val.productId || val.newProduct), {
  message: 'Cada ítem debe tener un producto existente o los datos de un producto nuevo.',
});

const purchaseSchema = z.object({
  supplierId:          z.string().cuid(),
  purchaseDate:        z.string().optional(),
  notes:               z.string().optional(),
  items:               z.array(itemSchema).min(1),
  updateCostPrice:              z.boolean().default(true),
  recalculateSalePriceByMargin: z.boolean().default(false),
  extraCosts:          z.number().nonnegative().optional().default(0),
  extraCostsNotes:     z.string().trim().max(240).optional(),
  extraCostsSplitMode: z.enum(['PROPORTIONAL', 'PER_UNIT']).optional().default('PROPORTIONAL'),
  invoiceNumber:       z.string().trim().max(40).optional(),
  invoiceType:         z.enum(['FA', 'FB', 'FC', 'TICKET', 'REMITO']).optional(),
  invoiceFileUrl:      z.string().max(8_000_000).nullable().optional(),
  invoiceFileName:     z.string().trim().max(180).nullable().optional(),
  netAmount:           z.number().nonnegative().optional(),
  ivaAmount:           z.number().nonnegative().optional(),
  paymentStatus:       z.enum(['PAID', 'PARTIAL', 'UNPAID']).optional().default('PAID'),
  paidAmount:          z.number().nonnegative().optional(),
  dueDate:             z.string().optional(),
});

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

// GET /api/purchases — Lista de órdenes de compra
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const purchases = await prisma.purchase.findMany({
      where: { tenantId, deletedAt: null },
      include: {
        supplier: { select: { id: true, name: true } },
        user:     { select: { id: true, name: true } },
        items:    {
          include: {
            product: { select: { id: true, name: true, sku: true, imageUrl: true, unit: true, sellByPieceVariableWeight: true } },
          },
        },
      },
      orderBy: [{ purchaseDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    res.json(purchases);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/purchases/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const purchase = await prisma.purchase.findFirst({
      where: { id: req.params.id, tenantId },
      include: {
        supplier: true,
        user:     { select: { name: true } },
        items:    {
          include: {
            product: { select: { id: true, name: true, sku: true, imageUrl: true, unit: true, sellByPieceVariableWeight: true } },
          },
        },
      },
    });
    if (!purchase) { res.status(404).json({ error: 'Compra no encontrada' }); return; }
    res.json(purchase);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/purchases — Crear una orden de compra, alta rápida de productos y actualizar stock + costo real prorrateado
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const {
      supplierId, purchaseDate, notes, items, updateCostPrice, recalculateSalePriceByMargin,
      extraCosts, extraCostsNotes, extraCostsSplitMode,
      invoiceNumber, invoiceType, invoiceFileUrl, invoiceFileName,
      netAmount, ivaAmount,
      paymentStatus, paidAmount, dueDate,
    } = purchaseSchema.parse(req.body);

    const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, tenantId } });
    if (!supplier) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { businessProfile: true },
    });
    const isGastroTenant = tenant?.businessProfile === 'GASTRONOMY';

    // Verificar productos existentes pertenecientes al tenant
    const existingIds = Array.from(new Set(items.map((i) => i.productId).filter((id): id is string => Boolean(id))));
    const existingProducts = existingIds.length > 0
      ? await prisma.product.findMany({ where: { id: { in: existingIds }, tenantId } })
      : [];
    if (existingProducts.length !== existingIds.length) {
      res.status(400).json({ error: 'Uno o más productos no encontrados' }); return;
    }
    const existingMap = new Map(existingProducts.map((p) => [p.id, p]));

    const rawComputed = items.map((i) => {
      const prev = i.productId ? existingMap.get(i.productId) : undefined;
      const isPiece = Boolean(prev?.sellByPieceVariableWeight);
      const qty = round3(i.quantity);
      const weightKg = i.weightKg != null && i.weightKg > 0 ? round3(i.weightKg) : null;
      let baseCost = round2(i.unitCost);
      let sub = 0;

      if (isPiece) {
        if (weightKg != null && baseCost > 0) {
          sub = round2(weightKg * baseCost);
        } else if (i.lineTotal != null && i.lineTotal > 0) {
          sub = round2(i.lineTotal);
          if (weightKg != null && baseCost <= 0) {
            baseCost = round2(sub / weightKg);
          }
        } else {
          sub = round2(qty * baseCost);
        }
      } else {
        sub = i.lineTotal != null && i.lineTotal > 0 ? round2(i.lineTotal) : round2(qty * baseCost);
      }
      return { raw: i, isPiece, qty, weightKg, baseCost, sub };
    });

    const itemsSubtotal = rawComputed.reduce((sum, r) => sum + r.sub, 0);
    const totalQty = rawComputed.reduce((sum, r) => sum + r.qty, 0);
    const resolvedExtraCosts = round2(extraCosts ?? 0);
    const total = round2(itemsSubtotal + resolvedExtraCosts);

    const resolvedPaid = paymentStatus === 'PAID'
      ? total
      : paymentStatus === 'UNPAID'
        ? 0
        : Math.min(total, Math.max(0, paidAmount ?? 0));
    const resolvedStatus = resolvedPaid >= total - 0.01 ? 'PAID' : resolvedPaid > 0 ? 'PARTIAL' : 'UNPAID';

    const resolvedPurchaseDate = purchaseDate ? new Date(purchaseDate) : new Date();
    if (Number.isNaN(resolvedPurchaseDate.getTime())) {
      res.status(400).json({ error: 'Fecha de compra inválida' }); return;
    }
    const resolvedDueDate = dueDate ? new Date(dueDate) : null;
    if (resolvedDueDate && Number.isNaN(resolvedDueDate.getTime())) {
      res.status(400).json({ error: 'Fecha de vencimiento inválida' }); return;
    }
    if (resolvedDueDate && resolvedDueDate < resolvedPurchaseDate) {
      res.status(400).json({ error: 'La fecha de vencimiento no puede ser anterior a la fecha de compra' }); return;
    }
    for (const it of items) {
      if (it.expiryDate && Number.isNaN(new Date(it.expiryDate).getTime())) {
        res.status(400).json({ error: 'Fecha de vencimiento de lote inválida' }); return;
      }
    }

    // Calcular costo real unitario (landed cost) prorrateando extraCosts
    const computedItems = rawComputed.map((entry) => {
      const { raw, isPiece, qty, weightKg, baseCost, sub } = entry;
      const denom = isPiece && weightKg != null ? weightKg : qty;
      let effectiveCost = baseCost;
      if (resolvedExtraCosts > 0 && denom > 0) {
        if (extraCostsSplitMode === 'PROPORTIONAL' && itemsSubtotal > 0) {
          const extraForLine = resolvedExtraCosts * (sub / itemsSubtotal);
          effectiveCost = round2(baseCost + extraForLine / denom);
        } else if (totalQty > 0) {
          const extraForLine = resolvedExtraCosts * (qty / totalQty);
          effectiveCost = round2(baseCost + extraForLine / denom);
        }
      }
      return { raw, isPiece, qty, weightKg, baseCost, sub, effectiveCost };
    });

    const purchase = await prisma.$transaction(async (tx) => {
      const resolvedRows: Array<{
        productId: string;
        qty: number;
        unit: string;
        weightKg: number | null;
        baseCost: number;
        effectiveCost: number;
        sub: number;
        lotNumber: string | null;
        expiryDate: Date | null;
      }> = [];

      const updatedProductIds: string[] = [];

      for (const entry of computedItems) {
        const { raw, isPiece, qty, weightKg, baseCost, sub, effectiveCost } = entry;
        let productId = raw.productId;
        let unit: string = raw.unit ?? 'u';

        if (!productId && raw.newProduct) {
          const np = raw.newProduct;
          unit = np.unit || raw.unit || 'u';
          const isFractional = unit !== 'u' && unit !== 'pz';
          const createdProd = await tx.product.create({
            data: {
              tenantId,
              scope: 'INVENTORY',
              name: np.name,
              sku: np.sku || null,
              barcode: np.barcode || null,
              categoryId: np.categoryId || null,
              unit,
              sellByWeight: isFractional,
              price: np.salePrice !== undefined ? round2(np.salePrice) : effectiveCost,
              costPrice: effectiveCost,
              stock: qty,
              minStock: 0,
              defaultSupplierId: supplierId,
              imageUrl: np.imageUrl ?? raw.imageUrl ?? null,
              isInternalSupply: isGastroTenant ? true : Boolean(np.isInternalSupply),
            },
          });
          productId = createdProd.id;
          updatedProductIds.push(productId);
        } else if (productId) {
          const prev = existingMap.get(productId);
          unit = raw.unit || prev?.unit || 'u';
          const isFractional = unit !== 'u' && unit !== 'pz';
          let nextPrice: number | undefined = undefined;
          if (!isPiece && recalculateSalePriceByMargin && prev && prev.costPrice && Number(prev.costPrice) > 0 && Number(prev.price) > 0) {
            const ratio = Number(prev.price) / Number(prev.costPrice);
            nextPrice = round2(effectiveCost * ratio);
          }
          const shouldUpdateCost = updateCostPrice && effectiveCost > 0;
          const nextAvgPieceWeight = isPiece && weightKg != null && qty > 0 ? round3(weightKg / qty) : undefined;
          const nextStockWeightUpdate =
            isPiece && weightKg != null
              ? prev?.stockWeightKg != null
                ? { increment: weightKg }
                : weightKg
              : undefined;

          await tx.product.update({
            where: { id: productId },
            data: {
              stock: { increment: qty },
              ...(shouldUpdateCost ? { costPrice: effectiveCost } : {}),
              ...(nextPrice !== undefined ? { price: nextPrice } : {}),
              ...(nextAvgPieceWeight !== undefined ? { estimatedPieceWeight: nextAvgPieceWeight } : {}),
              ...(nextStockWeightUpdate !== undefined ? { stockWeightKg: nextStockWeightUpdate } : {}),
              ...(!isPiece && raw.unit && raw.unit !== prev?.unit ? { unit, sellByWeight: isFractional } : {}),
              ...(raw.imageUrl !== undefined && raw.imageUrl ? { imageUrl: raw.imageUrl } : {}),
              ...(!prev?.defaultSupplierId ? { defaultSupplierId: supplierId } : {}),
            },
          });
          updatedProductIds.push(productId);
        }

        resolvedRows.push({
          productId: productId!,
          qty,
          unit: isPiece ? 'pz' : unit,
          weightKg,
          baseCost,
          effectiveCost,
          sub,
          lotNumber: raw.lotNumber?.trim() || null,
          expiryDate: raw.expiryDate ? new Date(raw.expiryDate) : null,
        });
      }

      const p = await tx.purchase.create({
        data: {
          tenantId,
          supplierId,
          userId,
          total,
          purchaseDate: resolvedPurchaseDate,
          extraCosts: resolvedExtraCosts,
          extraCostsNotes: extraCostsNotes?.trim() || null,
          extraCostsSplitMode,
          invoiceNumber:   invoiceNumber || null,
          invoiceType:     invoiceType || null,
          invoiceFileUrl:  invoiceFileUrl || null,
          invoiceFileName: invoiceFileName || null,
          netAmount:     netAmount ?? null,
          ivaAmount:     ivaAmount ?? null,
          paymentStatus: resolvedStatus,
          paidAmount:    resolvedPaid,
          dueDate:       resolvedDueDate,
          notes,
          items: {
            create: resolvedRows.map((r) => ({
              productId:         r.productId,
              quantity:          r.qty,
              unit:              r.unit,
              weightKg:          r.weightKg,
              unitCost:          r.baseCost,
              effectiveUnitCost: r.effectiveCost,
              subtotal:          r.sub,
              lotNumber:         r.lotNumber,
              expiryDate:        r.expiryDate,
              remainingQuantity: r.qty,
            })),
          },
        },
        include: {
          supplier: { select: { name: true } },
          user:     { select: { name: true } },
          items:    {
            include: {
              product: { select: { id: true, name: true, sku: true, imageUrl: true, unit: true, sellByPieceVariableWeight: true } },
            },
          },
        },
      });

      if (updateCostPrice && updatedProductIds.length > 0) {
        await recalculateRecipeCostsForIngredientsTx(tx, tenantId, updatedProductIds);
      }

      return p;
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action:   'CREATE',
        entity:   'Purchase',
        entityId: purchase.id,
        newValues: {
          supplierId,
          total,
          extraCosts: resolvedExtraCosts,
          extraCostsSplitMode,
          itemsCount: items.length,
        },
      },
    });

    res.status(201).json(purchase);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// PATCH /api/purchases/:id — Editar una compra existente revirtiendo stock anterior y aplicando el nuevo de forma atómica
router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.purchase.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { items: true },
    });
    if (!existing) {
      res.status(404).json({ error: 'Compra no encontrada' });
      return;
    }

    const {
      supplierId, purchaseDate, notes, items, updateCostPrice, recalculateSalePriceByMargin,
      extraCosts, extraCostsNotes, extraCostsSplitMode,
      invoiceNumber, invoiceType, invoiceFileUrl, invoiceFileName,
      netAmount, ivaAmount,
      paymentStatus, paidAmount, dueDate,
    } = purchaseSchema.parse(req.body);

    const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, tenantId } });
    if (!supplier) { res.status(404).json({ error: 'Proveedor no encontrado' }); return; }

    if (items.some((i) => !i.productId)) {
      res.status(400).json({ error: 'Todos los ítems al editar una compra deben estar asociados a un producto existente' });
      return;
    }

    const existingIds = Array.from(new Set(items.map((i) => i.productId).filter((id): id is string => Boolean(id))));
    const existingProducts = existingIds.length > 0
      ? await prisma.product.findMany({ where: { id: { in: existingIds }, tenantId } })
      : [];
    if (existingProducts.length !== existingIds.length) {
      res.status(400).json({ error: 'Uno o más productos no encontrados' }); return;
    }
    const existingMap = new Map(existingProducts.map((p) => [p.id, p]));

    const rawComputed = items.map((i) => {
      const prev = i.productId ? existingMap.get(i.productId) : undefined;
      const isPiece = Boolean(prev?.sellByPieceVariableWeight);
      const qty = round3(i.quantity);
      const weightKg = i.weightKg != null && i.weightKg > 0 ? round3(i.weightKg) : null;
      let baseCost = round2(i.unitCost);
      let sub = 0;

      if (isPiece) {
        if (weightKg != null && baseCost > 0) {
          sub = round2(weightKg * baseCost);
        } else if (i.lineTotal != null && i.lineTotal > 0) {
          sub = round2(i.lineTotal);
          if (weightKg != null && baseCost <= 0) {
            baseCost = round2(sub / weightKg);
          }
        } else {
          sub = round2(qty * baseCost);
        }
      } else {
        sub = i.lineTotal != null && i.lineTotal > 0 ? round2(i.lineTotal) : round2(qty * baseCost);
      }
      return { raw: i, isPiece, qty, weightKg, baseCost, sub };
    });

    const itemsSubtotal = rawComputed.reduce((sum, r) => sum + r.sub, 0);
    const totalQty = rawComputed.reduce((sum, r) => sum + r.qty, 0);
    const resolvedExtraCosts = round2(extraCosts ?? 0);
    const total = round2(itemsSubtotal + resolvedExtraCosts);

    const resolvedPaid = paymentStatus === 'PAID'
      ? total
      : paymentStatus === 'UNPAID'
        ? 0
        : Math.min(total, Math.max(0, paidAmount ?? 0));
    const resolvedStatus = resolvedPaid >= total - 0.01 ? 'PAID' : resolvedPaid > 0 ? 'PARTIAL' : 'UNPAID';

    const resolvedPurchaseDate = purchaseDate ? new Date(purchaseDate) : existing.purchaseDate;
    if (Number.isNaN(resolvedPurchaseDate.getTime())) {
      res.status(400).json({ error: 'Fecha de compra inválida' }); return;
    }
    const resolvedDueDate = dueDate ? new Date(dueDate) : null;
    if (resolvedDueDate && Number.isNaN(resolvedDueDate.getTime())) {
      res.status(400).json({ error: 'Fecha de vencimiento inválida' }); return;
    }
    if (resolvedDueDate && resolvedDueDate < resolvedPurchaseDate) {
      res.status(400).json({ error: 'La fecha de vencimiento no puede ser anterior a la fecha de compra' }); return;
    }
    for (const it of items) {
      if (it.expiryDate && Number.isNaN(new Date(it.expiryDate).getTime())) {
        res.status(400).json({ error: 'Fecha de vencimiento de lote inválida' }); return;
      }
    }

    const computedItems = rawComputed.map((entry) => {
      const { raw, isPiece, qty, weightKg, baseCost, sub } = entry;
      const denom = isPiece && weightKg != null ? weightKg : qty;
      let effectiveCost = baseCost;
      if (resolvedExtraCosts > 0 && denom > 0) {
        if (extraCostsSplitMode === 'PROPORTIONAL' && itemsSubtotal > 0) {
          const extraForLine = resolvedExtraCosts * (sub / itemsSubtotal);
          effectiveCost = round2(baseCost + extraForLine / denom);
        } else if (totalQty > 0) {
          const extraForLine = resolvedExtraCosts * (qty / totalQty);
          effectiveCost = round2(baseCost + extraForLine / denom);
        }
      }
      return { raw, isPiece, qty, weightKg, baseCost, sub, effectiveCost };
    });

    const updated = await prisma.$transaction(async (tx) => {
      const currentPurchase = await tx.purchase.findFirst({
        where: { id: existing.id, tenantId, deletedAt: null },
        include: { items: true },
      });
      if (!currentPurchase) return null;

      // 1. Revertir stock y peso (stockWeightKg) de los ítems anteriores
      for (const oldIt of currentPurchase.items) {
        const prod = await tx.product.findFirst({
          where: { id: oldIt.productId, tenantId },
          select: { id: true, stock: true, stockWeightKg: true },
        });
        if (prod) {
          const decQty = Math.min(Math.max(0, Number(prod.stock)), Number(oldIt.quantity));
          const decWeight = oldIt.weightKg != null && prod.stockWeightKg != null
            ? Math.min(Math.max(0, Number(prod.stockWeightKg)), Number(oldIt.weightKg))
            : 0;
          await tx.product.update({
            where: { id: prod.id },
            data: {
              ...(decQty > 0 ? { stock: { decrement: round3(decQty) } } : {}),
              ...(decWeight > 0 ? { stockWeightKg: { decrement: round3(decWeight) } } : {}),
            },
          });
        }
      }

      // 2. Eliminar líneas viejas
      await tx.purchaseItem.deleteMany({ where: { purchaseId: existing.id } });

      // 3. Aplicar nuevas líneas + stock + peso + costo
      const resolvedRows: Array<{
        productId: string;
        qty: number;
        unit: string;
        weightKg: number | null;
        baseCost: number;
        effectiveCost: number;
        sub: number;
        lotNumber: string | null;
        expiryDate: Date | null;
      }> = [];
      const updatedProductIds: string[] = [];

      for (const entry of computedItems) {
        const { raw, isPiece, qty, weightKg, baseCost, sub, effectiveCost } = entry;
        const productId = raw.productId!;
        const prev = existingMap.get(productId);
        const unit = raw.unit || prev?.unit || 'u';
        const isFractional = unit !== 'u' && unit !== 'pz';
        let nextPrice: number | undefined = undefined;
        if (!isPiece && recalculateSalePriceByMargin && prev && prev.costPrice && Number(prev.costPrice) > 0 && Number(prev.price) > 0) {
          const ratio = Number(prev.price) / Number(prev.costPrice);
          nextPrice = round2(effectiveCost * ratio);
        }
        const shouldUpdateCost = updateCostPrice && effectiveCost > 0;
        const nextAvgPieceWeight = isPiece && weightKg != null && qty > 0 ? round3(weightKg / qty) : undefined;
        const nextStockWeightUpdate =
          isPiece && weightKg != null
            ? prev?.stockWeightKg != null
              ? { increment: weightKg }
              : weightKg
            : undefined;

        await tx.product.update({
          where: { id: productId },
          data: {
            stock: { increment: qty },
            ...(shouldUpdateCost ? { costPrice: effectiveCost } : {}),
            ...(nextPrice !== undefined ? { price: nextPrice } : {}),
            ...(nextAvgPieceWeight !== undefined ? { estimatedPieceWeight: nextAvgPieceWeight } : {}),
            ...(nextStockWeightUpdate !== undefined ? { stockWeightKg: nextStockWeightUpdate } : {}),
            ...(!isPiece && raw.unit && raw.unit !== prev?.unit ? { unit, sellByWeight: isFractional } : {}),
            ...(raw.imageUrl !== undefined && raw.imageUrl ? { imageUrl: raw.imageUrl } : {}),
          },
        });
        updatedProductIds.push(productId);

        resolvedRows.push({
          productId,
          qty,
          unit: isPiece ? 'pz' : unit,
          weightKg,
          baseCost,
          effectiveCost,
          sub,
          lotNumber: raw.lotNumber?.trim() || null,
          expiryDate: raw.expiryDate ? new Date(raw.expiryDate) : null,
        });
      }

      // 4. Actualizar cabecera y crear nuevas líneas
      const p = await tx.purchase.update({
        where: { id: existing.id },
        data: {
          supplierId,
          total,
          purchaseDate: resolvedPurchaseDate,
          extraCosts: resolvedExtraCosts,
          extraCostsNotes: extraCostsNotes?.trim() || null,
          extraCostsSplitMode,
          invoiceNumber: invoiceNumber || null,
          invoiceType: invoiceType || null,
          invoiceFileUrl: invoiceFileUrl ?? null,
          invoiceFileName: invoiceFileName ?? null,
          netAmount: netAmount ?? null,
          ivaAmount: ivaAmount ?? null,
          paymentStatus: resolvedStatus,
          paidAmount: resolvedPaid,
          dueDate: resolvedDueDate,
          notes: notes ?? null,
          items: {
            create: resolvedRows.map((r) => ({
              productId: r.productId,
              quantity: r.qty,
              unit: r.unit,
              weightKg: r.weightKg,
              unitCost: r.baseCost,
              effectiveUnitCost: r.effectiveCost,
              subtotal: r.sub,
              lotNumber: r.lotNumber,
              expiryDate: r.expiryDate,
              remainingQuantity: r.qty,
            })),
          },
        },
        include: {
          supplier: { select: { id: true, name: true } },
          user: { select: { id: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true, imageUrl: true, unit: true, sellByPieceVariableWeight: true } },
            },
          },
        },
      });

      if (updateCostPrice && updatedProductIds.length > 0) {
        await recalculateRecipeCostsForIngredientsTx(tx, tenantId, updatedProductIds);
      }

      return p;
    });

    if (!updated) {
      res.status(404).json({ error: 'Compra no encontrada o ya eliminada' });
      return;
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPDATE',
        entity: 'Purchase',
        entityId: updated.id,
        newValues: { supplierId, total, itemsCount: items.length },
      },
    });

    res.json(updated);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// DELETE /api/purchases/:id — Eliminar una compra y revertir el stock sumado en Inventario (atómico)
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    // Bloquear si la compra tiene pagos registrados en cuenta corriente de proveedor
    const linkedPayment = await prisma.supplierPayment.findFirst({
      where: { tenantId, purchaseId: req.params.id },
      select: { id: true },
    });
    if (linkedPayment) {
      res.status(409).json({
        error: 'No se puede eliminar una compra que ya tiene pagos registrados en Cuenta Corriente del proveedor.',
      });
      return;
    }

    const deletedMeta = await prisma.$transaction(async (tx) => {
      // Reclamo atómico para evitar doble reversión de stock ante requests concurrentes
      const claimed = await tx.purchase.updateMany({
        where: { id: req.params.id, tenantId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (claimed.count === 0) return null;

      const existing = await tx.purchase.findFirst({
        where: { id: req.params.id, tenantId },
        include: { items: true },
      });
      if (!existing) return null;

      for (const it of existing.items) {
        const prod = await tx.product.findFirst({
          where: { id: it.productId, tenantId },
          select: { id: true, stock: true, stockWeightKg: true },
        });
        if (prod) {
          const decQty = Math.min(Math.max(0, Number(prod.stock)), Number(it.quantity));
          const decWeight = it.weightKg != null && prod.stockWeightKg != null
            ? Math.min(Math.max(0, Number(prod.stockWeightKg)), Number(it.weightKg))
            : 0;
          await tx.product.update({
            where: { id: prod.id },
            data: {
              ...(decQty > 0 ? { stock: { decrement: round3(decQty) } } : {}),
              ...(decWeight > 0 ? { stockWeightKg: { decrement: round3(decWeight) } } : {}),
            },
          });
        }
      }
      return {
        id: existing.id,
        supplierId: existing.supplierId,
        total: Number(existing.total),
        itemsCount: existing.items.length,
      };
    });

    if (!deletedMeta) {
      res.status(404).json({ error: 'Compra no encontrada' });
      return;
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'DELETE',
        entity: 'Purchase',
        entityId: deletedMeta.id,
        oldValues: { supplierId: deletedMeta.supplierId, total: deletedMeta.total, itemsCount: deletedMeta.itemsCount },
      },
    });

    res.json({ ok: true, id: deletedMeta.id });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
