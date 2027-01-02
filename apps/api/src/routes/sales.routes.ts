import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { sanitizeTextOrNull } from '../lib/sanitize';
import { validateIdempotencyKey } from '../lib/idempotency';
import { realtimeBus } from '../lib/realtime';
import { getApprovedNetworkTenantIds, publishNetworkRealtime, detectSharedInventoryNeeds } from '../lib/franchise-network';
import { deductProductStockTx, deductPurchaseLotsFefoTx, restoreProductStockTx, StockValidationError } from '../lib/menu-stock';
import { deductRecipeIngredientsTx, restoreRecipeIngredientsTx, RecipeStockError } from '../lib/recipe-stock';
import { applyLoyaltyForSaleTx, reverseLoyaltyForSaleTx } from '../services/loyalty.service';
import { requirePermission } from '../lib/permissions';

function resolvePosModifierDelta(
  modifierGroups: unknown,
  selectedModifiers?: Array<{ groupName?: string; optionName?: string; priceDelta?: number }>
): number {
  if (!selectedModifiers || selectedModifiers.length === 0) return 0;
  const groups = Array.isArray(modifierGroups) ? modifierGroups : [];
  let delta = 0;
  for (const sel of selectedModifiers) {
    const optName = String(sel.optionName || '').trim().toLowerCase();
    if (!optName) continue;
    let matchedPrice = 0;
    for (const g of groups as Array<{ name?: string; options?: Array<{ name?: string; priceDelta?: number; price?: number }> }>) {
      if (sel.groupName && g.name && g.name.trim().toLowerCase() !== sel.groupName.trim().toLowerCase()) continue;
      const opt = Array.isArray(g.options)
        ? g.options.find((o) => String(o.name || '').trim().toLowerCase() === optName)
        : undefined;
      if (opt) {
        const raw = Number(opt.priceDelta ?? opt.price ?? 0);
        matchedPrice = Number.isFinite(raw) ? Math.max(0, raw) : 0;
        break;
      }
    }
    delta += matchedPrice;
  }
  return delta;
}

const router = Router();

router.use(authenticate, tenantGuard);

const saleItemSchema = z.object({
  productId: z.string().cuid(),
  variantId: z.string().cuid().optional().nullable(),
  quantity: z.number().int().positive(),
  weightQuantity: z.number().positive().optional(),
  selectedModifiers: z.array(z.object({
    groupName: z.string().max(60),
    optionName: z.string().max(60),
    priceDelta: z.number(),
  })).max(20).optional(),
  customPrice: z.number().nonnegative().optional(),
});

const salePaymentInputSchema = z.object({
  method: z.enum(['CASH', 'DEBIT', 'CREDIT', 'TRANSFER', 'QR', 'CREDIT_ACCOUNT', 'VOUCHER']),
  amount: z.number().positive(),
  installments: z.number().int().min(1).max(36).optional().default(1),
  surchargePct: z.number().min(-99).max(300).optional().default(0),
  surchargeAmount: z.number().min(-1000000).max(10000000).optional().default(0),
  walletProvider: z.string().trim().max(40).optional().nullable(),
  reference: z.string().trim().max(120).optional().nullable(),
});

const createSaleSchema = z.object({
  paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']).default('CASH'),
  payments: z.array(salePaymentInputSchema).min(1).max(8).optional(),
  tipAmount: z.number().min(0).max(1000000).optional().default(0),
  tipEmployeeId: z.string().cuid().optional().nullable(),
  discount: z.number().min(0).default(0),
  notes: z.string().max(500).optional(),
  items: z.array(saleItemSchema).min(1),
  idempotencyKey: z.string().min(10).max(100).optional(),
  cashRegisterId: z.string().optional().nullable(),
  tableSessionId: z.string().optional().nullable(),
  assignTurn: z.boolean().optional(),
  sendToOrders: z.boolean().optional(),
  orderType: z.enum(['TAKEAWAY', 'DELIVERY']).optional(),
  deliveryAddress: z.string().trim().max(240).optional().nullable(),
  deliveryFee: z.number().min(0).max(1000000).optional(),
  deliveryNotes: z.string().trim().max(240).optional().nullable(),
  clientId: z.string().optional().nullable(),
  redeemRewardId: z.string().optional().nullable(),
  priceListId: z.string().cuid().optional().nullable(),
  voucherCode: z.string().trim().max(40).optional().nullable(),
});

function mapToLegacyPaymentMethod(method: string): 'CASH' | 'CARD' | 'TRANSFER' {
  if (method === 'CASH') return 'CASH';
  if (method === 'DEBIT' || method === 'CREDIT' || method === 'CARD') return 'CARD';
  return 'TRANSFER';
}

const saleWhereClause = (tenantId: string) => ({
  tenantId,
  deletedAt: null,
});

// GET /api/sales — Listado paginado de ventas del tenant
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page  = Math.max(1, Number(req.query.page  ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
    const skip  = (page - 1) * limit;

    const where = saleWhereClause(tenantId);

    const [total, sales] = await prisma.$transaction([
      prisma.sale.count({ where }),
      prisma.sale.findMany({
        where,
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true, unit: true, ivaRate: true } },
            },
          },
          payments: {
            orderBy: { createdAt: 'asc' },
            select: { id: true, method: true, amount: true, installments: true, surchargePct: true, surchargeAmount: true, walletProvider: true },
          },
          user: { select: { name: true, email: true } },
          billingQueueItems: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { id: true, status: true, docType: true, retryCount: true, lastError: true, nextRetryAt: true, completedAt: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    res.json({ data: sales, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/sales/pending-order — Enviar carrito del POS a Pedidos SIN cobrar todavía (pago contra entrega)
const pendingOrderSchema = z.object({
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.number().positive(),
    unitPrice: z.number().nonnegative(),
    name: z.string().optional(),
  })).min(1),
  orderType: z.enum(['TAKEAWAY', 'DELIVERY']).default('DELIVERY'),
  deliveryAddress: z.string().trim().max(240).optional().nullable(),
  deliveryFee: z.number().min(0).max(1000000).optional().default(0),
  discount: z.number().min(0).optional().default(0),
  clientId: z.string().optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
});

router.post('/pending-order', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const subscription = await prisma.subscription.findUnique({ where: { tenantId }, select: { hasPOS: true } });
    if (!subscription?.hasPOS) {
      res.status(403).json({ error: 'El módulo POS no está habilitado en su plan' });
      return;
    }
    const body = pendingOrderSchema.parse(req.body);

    const { tenantIds: networkTenantIds } = await getApprovedNetworkTenantIds(tenantId);
    const productIds = Array.from(new Set(body.items.map((i) => i.productId)));
    const dbProducts = await prisma.product.findMany({
      where: { id: { in: productIds }, tenantId: { in: networkTenantIds }, isActive: true, deletedAt: null },
      select: { id: true, name: true, price: true },
    });
    if (dbProducts.length !== productIds.length) {
      res.status(400).json({ error: 'Uno o más productos no existen o están inactivos' });
      return;
    }
    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

    let canOverridePrice = req.user?.role !== 'EMPLOYEE';
    if (!canOverridePrice) {
      const dbUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { permissions: true, isActive: true },
      });
      canOverridePrice = Boolean(dbUser?.isActive && dbUser.permissions.includes('apply_discount'));
    }
    if (!canOverridePrice && (body.discount || 0) > 0) {
      res.status(403).json({ error: 'No tenés permiso para aplicar descuentos.' });
      return;
    }

    const orderItemsJson = body.items.map((it) => {
      const dbProd = prodMap.get(it.productId)!;
      const unitPrice = canOverridePrice ? it.unitPrice : Number(dbProd.price);
      const subtotal = Math.round(it.quantity * unitPrice * 100) / 100;
      return {
        productId: it.productId,
        name: dbProd.name,
        quantity: it.quantity,
        unitPrice,
        subtotal,
      };
    });

    const itemsSum = orderItemsJson.reduce((acc, i) => acc + i.subtotal, 0);
    const deliveryFee = body.orderType === 'DELIVERY' ? (body.deliveryFee || 0) : 0;
    const total = Math.max(0, Math.round((itemsSum + deliveryFee - (body.discount || 0)) * 100) / 100);

    const linkedClient = body.clientId
      ? await prisma.client.findFirst({
          where: { id: body.clientId, tenantId },
          select: { name: true, phone: true, address: true },
        })
      : null;

    const sharedCheck = await detectSharedInventoryNeeds(
      tenantId,
      body.items.map((it) => ({ productId: it.productId, quantity: it.quantity, name: it.name })),
    );

    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order_num:${tenantId}`}))`;
      const lastOrder = await tx.menuOrder.findFirst({
        where: { tenantId },
        orderBy: { orderNumber: 'desc' },
        select: { orderNumber: true },
      });
      const nextNum = (lastOrder?.orderNumber ?? 0) + 1;

      return tx.menuOrder.create({
        data: {
          tenantId,
          orderNumber: nextNum,
          orderType: body.orderType,
          customerName: linkedClient?.name || 'Cliente (POS)',
          customerPhone: linkedClient?.phone || null,
          deliveryAddress:
            body.orderType === 'DELIVERY'
              ? (body.deliveryAddress?.trim() || linkedClient?.address || null)
              : null,
          deliveryFee: deliveryFee > 0 ? deliveryFee : 0,
          clientId: linkedClient ? body.clientId! : null,
          status: 'PENDING',
          items: orderItemsJson,
          total,
          requiresSharedInventory: sharedCheck.requiresSharedInventory,
          sharedInventoryDetails: sharedCheck.requiresSharedInventory ? (sharedCheck.sharedInventoryDetails as any) : undefined,
          notes: body.notes?.trim()
            ? `Cobrar al entregar · ${body.notes.trim()}`
            : 'Cobrar al entregar (pendiente de pago)',
          saleId: null,
        },
        select: { id: true, orderNumber: true, total: true, requiresSharedInventory: true },
      });
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: created.id, actorId: userId });
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos de pedido inválidos' });
      return;
    }
    console.error('[POST /api/sales/pending-order]', err);
    res.status(500).json({ error: 'No se pudo enviar el pedido sin cobrar' });
  }
});

// GET /api/sales/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      include: { items: { include: { product: true } }, user: { select: { name: true, email: true } } },
    });
    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }
    res.json(sale);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/sales — Crear nueva venta (POS)
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;

    const subscription = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!subscription?.hasPOS) {
      res.status(403).json({ error: 'El módulo POS no está habilitado en su plan' });
      return;
    }

    const body = createSaleSchema.parse(req.body);

    // Control anti-robo hormiga: exigir permiso 'apply_discount' si un EMPLOYEE aplica descuento, precio manual o recargo negativo
    const hasCustomPrice = body.items.some((i) => i.customPrice !== undefined);
    const hasNegativeSurcharge = Boolean(body.payments?.some((p) => Number(p.surchargeAmount ?? 0) < 0 || Number(p.surchargePct ?? 0) < 0));
    if ((body.discount > 0 || hasCustomPrice || hasNegativeSurcharge) && req.user?.role === 'EMPLOYEE') {
      const dbUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { permissions: true, isActive: true },
      });
      if (!dbUser?.isActive || !dbUser.permissions.includes('apply_discount')) {
        res.status(403).json({ error: 'No tenés permiso para aplicar descuentos o modificar precios manualmente.' });
        return;
      }
    }

    if (body.idempotencyKey && validateIdempotencyKey(body.idempotencyKey)) {
      const existingSale = await prisma.sale.findFirst({
        where: { tenantId, idempotencyKey: body.idempotencyKey },
      });

      if (existingSale) {
        res.status(200).json(existingSale);
        return;
      }
    }

    const networkCtx = await getApprovedNetworkTenantIds(tenantId);
    const networkTenantIds = networkCtx.tenantIds;
    const productIds = Array.from(new Set(body.items.map((i) => i.productId)));
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, tenantId: { in: networkTenantIds }, isActive: true, deletedAt: null },
      include: {
        variants: { where: { isActive: true } },
        priceEntries: body.priceListId ? { where: { priceListId: body.priceListId } } : false,
      },
    });

    if (products.length !== productIds.length) {
      res.status(400).json({ error: 'Uno o más productos no existen o no están activos' });
      return;
    }

    const externalItemsInSale = products.filter((p) => p.tenantId !== tenantId);
    if (externalItemsInSale.length > 0 && !networkCtx.policies.allowCrossBranchPosSales) {
      res.status(403).json({
        error: 'La central deshabilitó la venta directa de stock de otras tiendas en el POS. Enviá el pedido a Pedidos o solicitá una transferencia de stock.',
      });
      return;
    }

    const sharedCheckForSaleOrder = body.sendToOrders
      ? await detectSharedInventoryNeeds(
          tenantId,
          body.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        )
      : { requiresSharedInventory: false, sharedInventoryDetails: [] };

    const activePriceList = body.priceListId
      ? await prisma.priceList.findFirst({ where: { id: body.priceListId, tenantId, isActive: true } })
      : null;

    let subtotalSum = 0;
    const itemsData = body.items.map((item) => {
      const product = products.find((p) => p.id === item.productId)!;
      const variant = item.variantId
        ? product.variants.find((v) => v.id === item.variantId)
        : undefined;
      if (item.variantId && !variant) {
        throw new StockValidationError(`Variante no encontrada para "${product.name}"`);
      }
      const modDelta = resolvePosModifierDelta((product as any).modifierGroups, item.selectedModifiers);
      let resolvedBasePrice = variant?.price !== null && variant?.price !== undefined
        ? Number(variant.price)
        : Number(product.price);
      if (activePriceList) {
        const override = Array.isArray((product as any).priceEntries)
          ? (product as any).priceEntries.find((pe: any) => pe.priceListId === activePriceList.id)
          : null;
        const useCost = !(product as any).sellByPieceVariableWeight && activePriceList.baseSource === 'COST' && !variant?.price && product.costPrice != null && Number(product.costPrice) > 0;
        const pctBase = useCost ? Number(product.costPrice) : resolvedBasePrice;
        if (override && !variant?.price && override.marginPct !== null && override.marginPct !== undefined) {
          resolvedBasePrice = Math.max(0, Math.round(pctBase * (1 + Number(override.marginPct) / 100) * 100) / 100);
        } else if (override && !variant?.price && Number(override.price) > 0) {
          resolvedBasePrice = Number(override.price);
        } else if (activePriceList.type === 'PERCENTAGE') {
          resolvedBasePrice = Math.max(0, Math.round(pctBase * (1 + Number(activePriceList.adjustmentPct) / 100) * 100) / 100);
        }
      }
      const effectiveQty = item.weightQuantity !== undefined ? item.weightQuantity : item.quantity;
      const wPrice = (product as any).wholesalePrice !== null && (product as any).wholesalePrice !== undefined
        ? Number((product as any).wholesalePrice)
        : null;
      const wMin = (product as any).wholesaleMinQty !== null && (product as any).wholesaleMinQty !== undefined
        ? Number((product as any).wholesaleMinQty)
        : null;
      if (
        wPrice !== null &&
        wMin !== null &&
        wMin > 0 &&
        effectiveQty >= wMin &&
        !variant?.price &&
        item.customPrice === undefined
      ) {
        resolvedBasePrice = wPrice;
      }
      const baseUnit = item.customPrice !== undefined
        ? Math.max(0, item.customPrice)
        : Math.max(0, resolvedBasePrice + modDelta);
      const subtotal = Math.round(baseUnit * effectiveQty * 100) / 100;
      subtotalSum += subtotal;
      return {
        productId: item.productId,
        ...(variant ? { variantId: variant.id, variantName: variant.name } : {}),
        quantity: item.quantity,
        ...(item.weightQuantity !== undefined ? { weightQuantity: item.weightQuantity } : {}),
        ...(item.selectedModifiers && item.selectedModifiers.length > 0
          ? { selectedModifiers: item.selectedModifiers as any }
          : {}),
        unitPrice: baseUnit,
        subtotal,
      };
    });

    if (body.discount > subtotalSum + 0.01) {
      res.status(400).json({ error: 'El descuento no puede superar el subtotal de la venta' });
      return;
    }
    const deliveryFeeApplied =
      body.sendToOrders && body.orderType === 'DELIVERY' && body.deliveryFee && body.deliveryFee > 0
        ? Math.round(body.deliveryFee * 100) / 100
        : 0;
    const total = Math.max(0, Math.round((subtotalSum + deliveryFeeApplied - body.discount) * 100) / 100);
    const sanitizedNotes = sanitizeTextOrNull(body.notes ?? null);

    // Resolver caja activa para atribución Multi-Caja
    let resolvedCashRegisterId: string | null = null;
    if (body.cashRegisterId) {
      const reg = await prisma.cashRegister.findFirst({
        where: { id: body.cashRegisterId, tenantId, status: 'OPEN' },
        select: { id: true },
      });
      if (reg) resolvedCashRegisterId = reg.id;
    } else {
      const openRegs = await prisma.cashRegister.findMany({
        where: { tenantId, status: 'OPEN' },
        select: { id: true },
        take: 2,
      });
      if (openRegs.length === 1) resolvedCashRegisterId = openRegs[0].id;
    }

    const { sale, createdOrderId, createdOrderNumber, loyalty } = await prisma.$transaction(async (tx) => {
      // Descuento atómico de stock por variante (si corresponde) y producto
      const variantItems = body.items.filter((i) => i.variantId);
      for (const vi of variantItems) {
        const resVar = await tx.productVariant.updateMany({
          where: { id: vi.variantId!, tenantId: { in: networkTenantIds }, productId: vi.productId, isActive: true, stock: { gte: vi.quantity } },
          data: { stock: { decrement: vi.quantity } },
        });
        if (resVar.count === 0) {
          const vObj = await tx.productVariant.findFirst({ where: { id: vi.variantId!, tenantId: { in: networkTenantIds } }, select: { name: true, stock: true } });
          throw new StockValidationError(`Stock insuficiente en variante "${vObj?.name ?? ''}" (disponible: ${vObj?.stock ?? 0})`);
        }
      }
      await deductProductStockTx(
        tx,
        tenantId,
        body.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        { allowedTenantIds: networkTenantIds },
      );

      // Descuento automático de lotes de compra por FEFO/FIFO (queserías, alimentos, farmacias, etc.)
      await deductPurchaseLotsFefoTx(
        tx,
        body.items.map((i) => ({
          productId: i.productId,
          quantity: i.weightQuantity !== undefined ? i.weightQuantity : i.quantity,
        })),
      );

      // Si el comercio tiene Recetas/Escandallos activos, descontar insumos automáticamente
      const recipeCfg = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { recipesEnabled: true },
      });
      if (recipeCfg?.recipesEnabled) {
        await deductRecipeIngredientsTx(
          tx,
          tenantId,
          body.items.map((i) => ({
            productId: i.productId,
            unitsSold: i.weightQuantity !== undefined ? i.weightQuantity : i.quantity,
          })),
        );
      }

      // Si se envía a Pedidos o se asigna turno, unificamos el número diario (#orderNumber === #turnNumber)
      let turnNumber: number | null = null;
      let turnStatus: string | null = null;
      const shouldSendToOrders = Boolean(body.sendToOrders && !body.tableSessionId);

      if (shouldSendToOrders) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order_num:${tenantId}`}))`;
        const [lastOrder, lastTurn] = await Promise.all([
          tx.menuOrder.findFirst({
            where: { tenantId },
            orderBy: { orderNumber: 'desc' },
            select: { orderNumber: true },
          }),
          tx.sale.findFirst({
            where: { tenantId, turnNumber: { not: null } },
            orderBy: { turnNumber: 'desc' },
            select: { turnNumber: true },
          }),
        ]);
        const nextNum = Math.max(lastOrder?.orderNumber ?? 0, lastTurn?.turnNumber ?? 0) + 1;
        turnNumber = nextNum;
        turnStatus = 'WAITING';
      } else if (body.assignTurn !== false) {
        const tenantCfg = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: { posTurnEnabled: true },
        });
        if (body.assignTurn === true || tenantCfg?.posTurnEnabled) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pos_turn:${tenantId}`}))`;
          // Inicio del día en hora argentina (-03:00) para evitar reseteo a las 21:00 ART
          const arDateStr = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Argentina/Buenos_Aires',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date());
          const todayArt = new Date(`${arDateStr}T00:00:00.000-03:00`);
          const lastTurn = await tx.sale.findFirst({
            where: { tenantId, createdAt: { gte: todayArt }, turnNumber: { not: null } },
            orderBy: { turnNumber: 'desc' },
            select: { turnNumber: true },
          });
          turnNumber = (lastTurn?.turnNumber ?? 0) + 1;
          turnStatus = 'WAITING';
        }
      }

      const primaryMethod = body.payments && body.payments.length > 0
        ? mapToLegacyPaymentMethod(
            body.payments.reduce((best, cur) => (cur.amount > best.amount ? cur : best), body.payments[0]).method,
          )
        : body.paymentMethod;

      const createdSale = await tx.sale.create({
        data: {
          tenantId,
          userId,
          clientId: body.clientId || null,
          paymentMethod: primaryMethod,
          isMixedPayment: Boolean(body.payments && body.payments.length > 1),
          tipAmount: body.tipAmount ?? 0,
          tipEmployeeId: body.tipEmployeeId || null,
          discount: body.discount,
          priceListId: activePriceList?.id ?? null,
          priceListName: activePriceList?.name ?? null,
          notes: sanitizedNotes,
          total,
          idempotencyKey: body.idempotencyKey || null,
          cashRegisterId: resolvedCashRegisterId,
          tableSessionId: body.tableSessionId || null,
          turnNumber,
          turnStatus,
          items: { create: itemsData },
        },
        include: { items: true },
      });

      let loyaltyResult: {
        pointsEarned: number;
        pointsRedeemed: number;
        rewardDiscount: number;
        rewardAppliedName: string | null;
        newBalance: number;
      } | null = null;

      let finalSale = createdSale;
      let finalTotal = total;

      if (body.clientId) {
        const orderRef = turnNumber ? `Ticket #${String(turnNumber).padStart(3, '0')}` : `Venta #${createdSale.id.slice(-6).toUpperCase()}`;
        const loyaltyItems = itemsData.map((it) => {
          const prod = products.find((p) => p.id === it.productId);
          return {
            productId: it.productId,
            categoryId: prod?.categoryId ?? null,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
          };
        });
        const saleSubtotal = itemsData.reduce((acc, it) => acc + it.subtotal, 0);
        loyaltyResult = await applyLoyaltyForSaleTx(tx, {
          tenantId,
          clientId: body.clientId,
          saleId: createdSale.id,
          orderRef,
          items: loyaltyItems,
          subtotal: saleSubtotal,
          manualDiscount: body.discount,
          redeemRewardId: body.redeemRewardId || null,
          createdById: userId,
        });

        const totalDiscount = body.discount + loyaltyResult.rewardDiscount;
        finalTotal = Math.max(0, Math.round((saleSubtotal + deliveryFeeApplied - totalDiscount) * 100) / 100);

        finalSale = await tx.sale.update({
          where: { id: createdSale.id },
          data: {
            discount: totalDiscount,
            total: finalTotal,
            pointsEarned: loyaltyResult.pointsEarned,
            pointsRedeemed: loyaltyResult.pointsRedeemed,
            rewardAppliedName: loyaltyResult.rewardAppliedName,
            rewardDiscount: loyaltyResult.rewardDiscount,
          },
          include: { items: true },
        });
      }

      // Redención atómica de Vale / Gift Card (si se envió voucherCode)
      if (body.voucherCode && finalTotal > 0) {
        const cleanCode = body.voucherCode.trim().toUpperCase();
        const voucher = await tx.storeVoucher.findFirst({
          where: { tenantId, code: cleanCode, status: 'ACTIVE' },
        });
        if (!voucher) {
          throw new StockValidationError(`Vale o Gift Card "${cleanCode}" no válido o ya utilizado`);
        }
        if (voucher.expiresAt && voucher.expiresAt < new Date()) {
          await tx.storeVoucher.update({ where: { id: voucher.id }, data: { status: 'EXPIRED' } });
          throw new StockValidationError(`El vale "${cleanCode}" se encuentra vencido`);
        }
        const availBalance = Number(voucher.balance);
        if (availBalance <= 0) {
          throw new StockValidationError(`El vale "${cleanCode}" no tiene saldo disponible`);
        }
        const appliedVoucher = Math.min(availBalance, finalTotal);
        const nextBalance = Math.max(0, Math.round((availBalance - appliedVoucher) * 100) / 100);
        // Optimistic concurrency + decrement atómico: impide doble gasto/lost-update en canjes concurrentes
        const updatedVoucher = await tx.storeVoucher.updateMany({
          where: { id: voucher.id, tenantId, status: 'ACTIVE', balance: voucher.balance },
          data: {
            balance: { decrement: appliedVoucher },
            ...(nextBalance <= 0.005 ? { status: 'USED' } : {}),
          },
        });
        if (updatedVoucher.count === 0) {
          throw new StockValidationError(`No se pudo aplicar el vale "${cleanCode}" (saldo modificado concurrentemente, reintentá)`);
        }
        await tx.voucherRedemption.create({
          data: { tenantId, voucherId: voucher.id, saleId: createdSale.id, amount: appliedVoucher },
        });
        finalTotal = Math.max(0, Math.round((finalTotal - appliedVoucher) * 100) / 100);
        finalSale = await tx.sale.update({
          where: { id: createdSale.id },
          data: {
            voucherCode: cleanCode,
            voucherDiscount: appliedVoucher,
            total: finalTotal,
          },
          include: { items: true },
        });
      }

      // Registro de pagos mixtos / cuotas / cuenta corriente (SalePayment)
      if (body.payments && body.payments.length > 0) {
        const surchargeTotal = body.payments.reduce((acc, p) => acc + Number(p.surchargeAmount ?? 0), 0);
        const expectedWithSurcharge = Math.max(0, Math.round((finalTotal + surchargeTotal) * 100) / 100);
        const paidSum = Math.round(body.payments.reduce((acc, p) => acc + Number(p.amount), 0) * 100) / 100;

        if (Math.abs(paidSum - expectedWithSurcharge) > 0.05) {
          throw new StockValidationError(
            `La suma de los pagos ($${paidSum.toFixed(2)}) no coincide con el total a cobrar ($${expectedWithSurcharge.toFixed(2)})`,
          );
        }

        if (Math.abs(surchargeTotal) > 0.005) {
          finalTotal = expectedWithSurcharge;
          finalSale = await tx.sale.update({
            where: { id: createdSale.id },
            data: { total: finalTotal },
            include: { items: true },
          });
        }

        for (const pay of body.payments) {
          if (pay.method === 'CREDIT_ACCOUNT') {
            if (!body.clientId) {
              throw new StockValidationError('Seleccioná un cliente para cobrar con Cuenta Corriente');
            }
            const creditAcc = await tx.creditAccount.findFirst({
              where: { tenantId, clientId: body.clientId },
            });
            if (!creditAcc) {
              throw new StockValidationError('El cliente seleccionado no tiene Cuenta Corriente habilitada');
            }
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`credit_acc:${creditAcc.id}`}))`;
            const freshAcc = await tx.creditAccount.findUnique({ where: { id: creditAcc.id } });
            if (!freshAcc) {
              throw new StockValidationError('El cliente seleccionado no tiene Cuenta Corriente habilitada');
            }
            const nextBal = Math.round((Number(freshAcc.balance) + Number(pay.amount)) * 100) / 100;
            if (Number(freshAcc.limit) > 0 && nextBal > Number(freshAcc.limit)) {
              throw new StockValidationError(
                `El saldo ($${nextBal.toFixed(2)}) supera el límite de Cuenta Corriente ($${Number(freshAcc.limit).toFixed(2)})`,
              );
            }
            await tx.creditAccount.update({
              where: { id: creditAcc.id },
              data: { balance: { increment: pay.amount } },
            });
            await tx.creditMovement.create({
              data: {
                creditAccountId: creditAcc.id,
                type: 'CHARGE',
                amount: pay.amount,
                saleId: createdSale.id,
                description: `Venta POS #${createdSale.id.slice(-6).toUpperCase()}`,
              } as any,
            });
          }

          await tx.salePayment.create({
            data: {
              tenantId,
              saleId: createdSale.id,
              method: pay.method,
              amount: pay.amount,
              installments: pay.installments ?? 1,
              surchargePct: pay.surchargePct ?? 0,
              surchargeAmount: pay.surchargeAmount ?? 0,
              walletProvider: pay.walletProvider || null,
              reference: pay.reference || null,
            },
          });
        }
      }

      let orderId: string | null = null;
      let orderNum: number | null = null;
      if (shouldSendToOrders && turnNumber !== null) {
        const orderItemsJson = itemsData.map((it) => {
          const prod = products.find((p) => p.id === it.productId);
          return {
            productId: it.productId,
            name: prod?.name ?? 'Producto',
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            subtotal: it.subtotal,
          };
        });
        const linkedClient = body.clientId
          ? await tx.client.findFirst({ where: { id: body.clientId, tenantId }, select: { name: true, phone: true, address: true } })
          : null;
        const resolvedOrderType = body.orderType === 'DELIVERY' ? 'DELIVERY' : 'TAKEAWAY';
        const resolvedAddress =
          resolvedOrderType === 'DELIVERY'
            ? (body.deliveryAddress?.trim() || linkedClient?.address || null)
            : null;
        const createdOrder = await tx.menuOrder.create({
          data: {
            tenantId,
            orderNumber: turnNumber,
            orderType: resolvedOrderType,
            customerName: linkedClient?.name || 'Mostrador (POS)',
            customerPhone: linkedClient?.phone || null,
            deliveryAddress: resolvedAddress,
            deliveryFee: resolvedOrderType === 'DELIVERY' && body.deliveryFee && body.deliveryFee > 0 ? body.deliveryFee : 0,
            deliveryNotes: resolvedOrderType === 'DELIVERY' ? (body.deliveryNotes?.trim() || null) : null,
            clientId: body.clientId || null,
            pointsEarned: loyaltyResult?.pointsEarned ?? 0,
            pointsAwarded: Boolean(body.clientId),
            status: 'PENDING',
            items: orderItemsJson,
            total: finalTotal,
            requiresSharedInventory: sharedCheckForSaleOrder.requiresSharedInventory,
            sharedInventoryDetails: sharedCheckForSaleOrder.requiresSharedInventory
              ? (sharedCheckForSaleOrder.sharedInventoryDetails as any)
              : undefined,
            notes: sanitizedNotes,
            saleId: finalSale.id,
          },
          select: { id: true, orderNumber: true },
        });
        orderId = createdOrder.id;
        orderNum = createdOrder.orderNumber;
      }

      // Registrar automáticamente movimientos de Venta Cruzada si se vendió stock de otra tienda de la red
      if (networkCtx.franchiseId && externalItemsInSale.length > 0) {
        const actorUser = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
        for (const it of itemsData) {
          const prod = products.find((p) => p.id === it.productId);
          if (!prod || prod.tenantId === tenantId) continue;
          await tx.stockTransfer.create({
            data: {
              franchiseId: networkCtx.franchiseId,
              fromTenantId: prod.tenantId,
              toTenantId: tenantId,
              type: 'CROSS_SALE',
              status: 'COMPLETED',
              productName: prod.name,
              sourceProductId: prod.id,
              sku: prod.sku,
              quantity: Math.max(1, Math.round(it.quantity)),
              amount: it.subtotal,
              saleId: finalSale.id,
              notes: 'Venta cruzada automática desde POS',
              createdByName: actorUser?.name ?? 'Cajero POS',
              confirmedByName: actorUser?.name ?? 'Cajero POS',
              confirmedAt: new Date(),
            },
          });
        }
      }

      return { sale: finalSale, createdOrderId: orderId, createdOrderNumber: orderNum, loyalty: loyaltyResult };
    });

    realtimeBus.publish(tenantId, 'sale:created', { entityId: sale.id, actorId: userId });
    void publishNetworkRealtime(tenantId, 'menu:updated', sale.id);
    if (createdOrderId) {
      realtimeBus.publish(tenantId, 'kds:updated', { entityId: createdOrderId, actorId: userId });
    }
    if (resolvedCashRegisterId) {
      realtimeBus.publish(tenantId, 'cash:updated', { entityId: resolvedCashRegisterId, actorId: userId });
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'Sale',
        entityId: sale.id,
        newValues: { total, itemCount: body.items.length },
        ipAddress: req.ip,
      },
    });

    res.status(201).json({ ...sale, orderNumber: createdOrderNumber, menuOrderId: createdOrderId, loyalty });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    if (
      err instanceof StockValidationError ||
      err instanceof RecipeStockError ||
      (err instanceof Error && (
        err.message.startsWith('Stock insuficiente') ||
        err.message.startsWith('Saldo insuficiente') ||
        err.message.startsWith('La recompensa')
      ))
    ) {
      res.status(422).json({ error: err.message });
      return;
    }
    if ((err as any)?.code === 'P2002' && req.body?.idempotencyKey) {
      const existingSale = await prisma.sale.findFirst({
        where: { tenantId: req.user!.tenantId, idempotencyKey: String(req.body.idempotencyKey) },
      });
      if (existingSale) {
        res.status(200).json(existingSale);
        return;
      }
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// DELETE /api/sales/:id — Soft delete (anular venta, requiere permiso void_item)
router.delete('/:id', requirePermission('void_item'), async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      select: { id: true, cae: true, invoiceStatus: true, cashRegisterId: true },
    });

    if (!sale) { res.status(404).json({ error: 'Venta no encontrada' }); return; }

    // Bloquear anulación directa si ya tiene comprobante fiscal ARCA emitido
    if (sale.cae || sale.invoiceStatus === 'ISSUED') {
      res.status(409).json({
        error: 'No se puede anular directamente una venta con factura ARCA emitida. Emití una Nota de Crédito desde Facturación.',
      });
      return;
    }

    // Bloquear anulación si pertenece a una caja ya cerrada (protege arqueos históricos)
    if (sale.cashRegisterId) {
      const reg = await prisma.cashRegister.findFirst({
        where: { id: sale.cashRegisterId, tenantId },
        select: { status: true },
      });
      if (reg?.status === 'CLOSED') {
        res.status(409).json({
          error: 'No se puede anular una venta perteneciente a una caja ya cerrada. Registrá una devolución.',
        });
        return;
      }
    }

    // Bloquear anulación si ya tiene devoluciones registradas o está emitiéndose en ARCA
    const [existingReturn, activeBillingJob] = await Promise.all([
      prisma.return.findFirst({ where: { tenantId, saleId: sale.id, deletedAt: null }, select: { id: true } }),
      prisma.billingQueueItem.findFirst({ where: { tenantId, saleId: sale.id, status: 'processing' }, select: { id: true } }),
    ]);
    if (existingReturn) {
      res.status(409).json({
        error: 'No se puede anular una venta que ya tiene devoluciones registradas.',
      });
      return;
    }
    if (activeBillingJob || sale.invoiceStatus === 'EMITTING') {
      res.status(409).json({
        error: 'Esta venta está siendo facturada en ARCA en este instante. Esperá unos segundos y reintentá.',
      });
      return;
    }

    const voided = await prisma.$transaction(async (tx) => {
      // Soft-delete atómico condicional para evitar TOCTOU y reposición doble de stock
      const updated = await tx.sale.updateMany({
        where: { id: req.params.id, tenantId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (updated.count === 0) return false;

      // Cancelar ítems pendientes en cola ARCA para esta venta
      await tx.billingQueueItem.updateMany({
        where: { tenantId, saleId: req.params.id, status: 'pending' },
        data: { status: 'failed', lastError: 'Venta anulada antes de emitir comprobante' },
      });

      await tx.saleItem.updateMany({
        where: { saleId: req.params.id },
        data: { deletedAt: new Date() },
      });

      const saleItemsToRestore = await tx.saleItem.findMany({
        where: { saleId: req.params.id },
        select: { productId: true, variantId: true, quantity: true, weightQuantity: true },
      });
      for (const si of saleItemsToRestore) {
        if (si.variantId) {
          await tx.productVariant.updateMany({
            where: { id: si.variantId, tenantId },
            data: { stock: { increment: si.quantity } },
          });
        }
      }
      await restoreProductStockTx(tx, tenantId, saleItemsToRestore);

      // Si el comercio usa Recetas/Escandallos, reponer también insumos descontados
      const recipeCfg = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { recipesEnabled: true },
      });
      if (recipeCfg?.recipesEnabled) {
        await restoreRecipeIngredientsTx(
          tx,
          tenantId,
          saleItemsToRestore.map((si) => ({
            productId: si.productId,
            unitsSold: si.weightQuantity != null ? Number(si.weightQuantity) : si.quantity,
          })),
        );
      }

      // Revertir cargos en Cuenta Corriente asociados a esta venta
      const creditCharges = await tx.creditMovement.findMany({
        where: { saleId: req.params.id, type: 'CHARGE' },
        select: { creditAccountId: true, amount: true },
      });
      for (const ch of creditCharges) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`credit_acc:${ch.creditAccountId}`}))`;
        await tx.creditAccount.update({
          where: { id: ch.creditAccountId },
          data: { balance: { decrement: ch.amount } },
        });
        await tx.creditMovement.create({
          data: {
            creditAccountId: ch.creditAccountId,
            type: 'PAYMENT',
            amount: ch.amount,
            saleId: req.params.id,
            description: `Reversión por anulación de Venta #${req.params.id.slice(-6).toUpperCase()}`,
          } as any,
        });
      }

      // Reintegrar saldo de vales redimidos en esta venta
      const redemptions = await tx.voucherRedemption.findMany({
        where: { tenantId, saleId: req.params.id },
      });
      for (const red of redemptions) {
        await tx.storeVoucher.updateMany({
          where: { id: red.voucherId, tenantId },
          data: { balance: { increment: red.amount }, status: 'ACTIVE' },
        });
      }
      await reverseLoyaltyForSaleTx(tx, { tenantId, saleId: req.params.id, createdById: userId });
      return true;
    });

    if (!voided) {
      res.status(409).json({ error: 'La venta ya fue anulada previamente' });
      return;
    }
    realtimeBus.publish(tenantId, 'menu:updated', { entityId: req.params.id, actorId: userId });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'DELETE',
        entity: 'Sale',
        entityId: req.params.id,
        newValues: { deletedAt: new Date().toISOString() },
        ipAddress: req.ip,
      },
    });

    res.json({ message: 'Venta anulada exitosamente. Stock repuesto.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
