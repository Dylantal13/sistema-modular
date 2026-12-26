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
      // INVENTORY físico — descuento atómico condicional
      if (!options?.allowNegativeForOffline) {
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
        if (updated.stock < 0) {
          discrepancies.push(`Stock en negativo para "${product.name}" (${updated.stock})`);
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
      const current = product.menuStock ?? 0;
      const nextStock = current + quantity;
      await tx.product.update({
        where: { id: product.id },
        data: {
          menuStock: nextStock,
          ...(current <= 0 && nextStock > 0 && !product.isAvailable ? { isAvailable: true } : {}),
        },
      });
    } else if (product.scope !== 'MENU' && !product.isService) {
      await tx.product.update({
        where: { id: product.id },
        data: { stock: { increment: quantity } },
      });
    }
  }
}
