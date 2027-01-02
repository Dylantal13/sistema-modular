import { Prisma } from '../../../../packages/database/generated/client';

export interface StockDeductItem {
  productId: string;
  quantity: number;
}

export interface StockDeductResult {
  discrepancies: string[];
}

export class StockValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StockValidationError';
  }
}

/**
 * Descuenta atómicamente stock de Inventario (scope='INVENTORY' y !isService)
 * o stock numérico de Carta (scope='MENU' y trackMenuStock=true) dentro de una transacción Prisma.
 * Si un ítem de Carta llega a 0 y !allowNegativeMenuStock, lo pausa automáticamente (isAvailable=false).
 */
export async function deductProductStockTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  items: StockDeductItem[],
  options?: { allowNegativeForOffline?: boolean; allowedTenantIds?: string[] },
): Promise<StockDeductResult> {
  const discrepancies: string[] = [];
  if (items.length === 0) return { discrepancies };
  const tenantScope = options?.allowedTenantIds && options.allowedTenantIds.length > 0
    ? { in: options.allowedTenantIds }
    : tenantId;

  // Agrupar cantidades por productId para evitar chequeos parciales si un producto se repite en el carrito
  const qtyById = new Map<string, number>();
  for (const it of items) {
    if (!it.productId || it.quantity <= 0) continue;
    qtyById.set(it.productId, (qtyById.get(it.productId) ?? 0) + it.quantity);
  }

  for (const [productId, quantity] of qtyById.entries()) {
    const product = await tx.product.findFirst({
      where: { id: productId, tenantId: tenantScope, deletedAt: null },
      select: {
        id: true,
        tenantId: true,
        name: true,
        scope: true,
        isActive: true,
        isService: true,
        isAvailable: true,
        stock: true,
        trackMenuStock: true,
        menuStock: true,
        allowNegativeMenuStock: true,
        defaultSupplier: {
          select: { id: true, name: true, allowNegativeStock: true },
        },
      },
    });

    if (!product) {
      if (options?.allowNegativeForOffline) {
        discrepancies.push(`Producto ${productId} no encontrado al sincronizar`);
        continue;
      }
      throw new StockValidationError(`Producto no encontrado o eliminado`);
    }

    if (product.scope === 'MENU') {
      if (!options?.allowNegativeForOffline && !product.isAvailable) {
        throw new StockValidationError(`"${product.name}" figura agotado hoy`);
      }

      if (product.trackMenuStock) {
        if (!options?.allowNegativeForOffline && !product.allowNegativeMenuStock) {
          // Descuento atómico condicional para evitar TOCTOU / sobreventa
          const res = await tx.product.updateMany({
            where: { id: product.id, tenantId: product.tenantId, menuStock: { gte: quantity } },
            data: { menuStock: { decrement: quantity } },
          });
          if (res.count === 0) {
            throw new StockValidationError(
              `Stock insuficiente de "${product.name}". Disponible: ${product.menuStock ?? 0}`,
            );
          }
          await tx.product.updateMany({
            where: { id: product.id, tenantId: product.tenantId, menuStock: { lte: 0 } },
            data: { isAvailable: false },
          });
        } else {
          const updated = await tx.product.update({
            where: { id: product.id },
            data: { menuStock: { decrement: quantity } },
            select: { menuStock: true },
          });
          const nextStock = updated.menuStock ?? 0;
          if (nextStock <= 0 && !product.allowNegativeMenuStock) {
            await tx.product.update({
              where: { id: product.id },
              data: { isAvailable: false },
            });
          }
          if (nextStock < 0) {
            discrepancies.push(`Stock de Carta en negativo para "${product.name}" (${nextStock})`);
          }
        }
      }
    } else if (!product.isService) {
      // INVENTORY físico — política por proveedor (sin proveedor => false por defecto)
      const supplierAllowsNegative = Boolean(product.defaultSupplier?.allowNegativeStock);
      const allowNegative = Boolean(options?.allowNegativeForOffline || supplierAllowsNegative);

      if (!allowNegative) {
        const res = await tx.product.updateMany({
          where: { id: product.id, tenantId: product.tenantId, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } },
        });
        if (res.count === 0) {
          throw new StockValidationError(
            `Stock insuficiente para "${product.name}". Disponible: ${product.stock}`,
          );
        }
      } else {
        const updated = await tx.product.update({
          where: { id: product.id },
          data: { stock: { decrement: quantity } },
          select: { stock: true },
        });
        if (Number(updated.stock) < 0 && options?.allowNegativeForOffline && !supplierAllowsNegative) {
          discrepancies.push(`Stock en negativo para "${product.name}" (${Number(updated.stock)})`);
        }
      }
    }
  }

  return { discrepancies };
}

/**
 * Repone atómicamente stock de Inventario o stock numérico de Carta al cancelar/anular.
 */
export async function restoreProductStockTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  items: StockDeductItem[],
): Promise<void> {
  if (items.length === 0) return;

  const qtyById = new Map<string, number>();
  for (const it of items) {
    if (!it.productId || it.quantity <= 0) continue;
    qtyById.set(it.productId, (qtyById.get(it.productId) ?? 0) + it.quantity);
  }

  for (const [productId, quantity] of qtyById.entries()) {
    const product = await tx.product.findFirst({
      where: { id: productId, tenantId },
      select: {
        id: true,
        scope: true,
        isService: true,
        isAvailable: true,
        trackMenuStock: true,
        menuStock: true,
      },
    });
    if (!product) continue;

    if (product.scope === 'MENU' && product.trackMenuStock) {
      const updated = await tx.product.update({
        where: { id: product.id },
        data: { menuStock: { increment: quantity } },
        select: { menuStock: true, isAvailable: true },
      });
      if ((updated.menuStock ?? 0) > 0 && !updated.isAvailable) {
        await tx.product.update({
          where: { id: product.id },
          data: { isAvailable: true },
        });
      }
    } else if (product.scope !== 'MENU' && !product.isService) {
      await tx.product.update({
        where: { id: product.id },
        data: { stock: { increment: quantity } },
      });
    }
  }
}

/**
 * Descuenta automáticamente lotes de compra (PurchaseItem.remainingQuantity)
 * siguiendo orden FEFO (First Expired, First Out — primero el que vence antes)
 * y FIFO (más antiguo primero) cuando no tienen fecha de vencimiento.
 * Si el producto no tiene lotes activos, no realiza escrituras.
 */
export async function deductPurchaseLotsFefoTx(
  tx: Prisma.TransactionClient,
  items: StockDeductItem[],
): Promise<void> {
  if (items.length === 0) return;

  const qtyByProduct = new Map<string, number>();
  for (const it of items) {
    if (!it.productId || it.quantity <= 0) continue;
    qtyByProduct.set(it.productId, (qtyByProduct.get(it.productId) ?? 0) + it.quantity);
  }

  const productIds = Array.from(qtyByProduct.keys());
  if (productIds.length === 0) return;

  const openLots = await tx.purchaseItem.findMany({
    where: {
      productId: { in: productIds },
      remainingQuantity: { gt: 0 },
      purchase: { deletedAt: null },
      OR: [{ lotNumber: { not: null } }, { expiryDate: { not: null } }],
    },
    select: { id: true, productId: true, remainingQuantity: true, expiryDate: true, purchase: { select: { purchaseDate: true, createdAt: true } } },
  });

  if (openLots.length === 0) return;

  // Agrupar por producto y ordenar FEFO (expiryDate asc, nulls al final) luego FIFO (purchaseDate asc)
  const lotsByProduct = new Map<string, typeof openLots>();
  for (const lot of openLots) {
    const arr = lotsByProduct.get(lot.productId) ?? [];
    arr.push(lot);
    lotsByProduct.set(lot.productId, arr);
  }

  for (const [productId, totalQty] of qtyByProduct.entries()) {
    const lots = lotsByProduct.get(productId);
    if (!lots || lots.length === 0) continue;

    lots.sort((a, b) => {
      const ea = a.expiryDate ? a.expiryDate.getTime() : Number.POSITIVE_INFINITY;
      const eb = b.expiryDate ? b.expiryDate.getTime() : Number.POSITIVE_INFINITY;
      if (ea !== eb) return ea - eb;
      const da = (a.purchase?.purchaseDate ?? a.purchase?.createdAt)?.getTime() ?? 0;
      const db = (b.purchase?.purchaseDate ?? b.purchase?.createdAt)?.getTime() ?? 0;
      return da - db;
    });

    let remaining = totalQty;
    for (const lot of lots) {
      if (remaining <= 0.0001) break;
      const avail = Number(lot.remainingQuantity ?? 0);
      if (avail <= 0) continue;
      const take = Math.min(avail, remaining);
      const nextRem = Math.max(0, Math.round((avail - take) * 1000) / 1000);
      await tx.purchaseItem.update({
        where: { id: lot.id },
        data: {
          remainingQuantity: nextRem,
          ...(nextRem <= 0.0001 ? { isDepleted: true } : {}),
        },
      });
      remaining = Math.round((remaining - take) * 1000) / 1000;
    }
  }
}
