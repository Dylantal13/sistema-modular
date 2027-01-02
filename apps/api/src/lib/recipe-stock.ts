import { Prisma } from '@sistema-modular/database';

export class RecipeStockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecipeStockError';
  }
}

export interface RecipeDeductionResult {
  deductedCount: number;
  lowStockWarnings: string[];
}

/**
 * Descuenta automáticamente el stock de los insumos configurados en la receta/escandallo
 * de los productos vendidos, respetando la política de stock negativo de cada proveedor
 * (si el insumo no tiene proveedor asignado, `allowNegativeStock` es `false` por defecto).
 */
export async function deductRecipeIngredientsTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  soldItems: Array<{ productId: string; unitsSold: number }>,
): Promise<RecipeDeductionResult> {
  const productIds = Array.from(new Set(soldItems.map((i) => i.productId)));
  if (productIds.length === 0) return { deductedCount: 0, lowStockWarnings: [] };

  const recipes = await tx.recipeIngredient.findMany({
    where: { tenantId, productId: { in: productIds }, ingredient: { deletedAt: null } },
    include: {
      ingredient: {
        select: {
          id: true,
          name: true,
          stock: true,
          minStock: true,
          isService: true,
          defaultSupplier: { select: { allowNegativeStock: true } },
        },
      },
    },
  });

  if (recipes.length === 0) return { deductedCount: 0, lowStockWarnings: [] };

  // Acumular consumo total por insumo
  const usageByIngredient = new Map<
    string,
    { name: string; currentStock: number; minStock: number; consume: number; allowNegative: boolean }
  >();

  for (const sold of soldItems) {
    const itemRecipes = recipes.filter((r) => r.productId === sold.productId);
    for (const r of itemRecipes) {
      if (r.ingredient.isService) continue;
      const needed = Number(r.quantity) * sold.unitsSold;
      if (needed <= 0) continue;
      const existing = usageByIngredient.get(r.ingredientId);
      if (existing) {
        existing.consume += needed;
      } else {
        usageByIngredient.set(r.ingredientId, {
          name: r.ingredient.name,
          currentStock: Number(r.ingredient.stock),
          minStock: Number(r.ingredient.minStock),
          consume: needed,
          allowNegative: Boolean(r.ingredient.defaultSupplier?.allowNegativeStock),
        });
      }
    }
  }

  const lowStockWarnings: string[] = [];
  let deductedCount = 0;

  for (const [ingredientId, info] of usageByIngredient.entries()) {
    // Stock en DB es Decimal(12,3): respetamos consumo exacto redondeado a 3 decimales
    const decrementUnits = Math.round(info.consume * 1000) / 1000;
    if (decrementUnits <= 0) continue;
    const nextStock = Math.round((info.currentStock - decrementUnits) * 1000) / 1000;

    if (!info.allowNegative) {
      // Descuento atómico condicional para evitar TOCTOU en insumos
      const res = await tx.product.updateMany({
        where: { id: ingredientId, tenantId, deletedAt: null, stock: { gte: decrementUnits } },
        data: { stock: { decrement: decrementUnits } },
      });
      if (res.count === 0) {
        throw new RecipeStockError(
          `Insumo insuficiente para preparar el pedido: "${info.name}" (disponible: ${info.currentStock}, requerido: ${decrementUnits}).`,
        );
      }
    } else {
      await tx.product.update({
        where: { id: ingredientId },
        data: { stock: { decrement: decrementUnits } },
      });
    }
    deductedCount++;

    if (nextStock <= Math.max(0, info.minStock)) {
      lowStockWarnings.push(`${info.name} (${nextStock} u.)`);
    }
  }

  return { deductedCount, lowStockWarnings };
}

/**
 * Repone atómicamente los insumos de receta/escandallo cuando se anula una venta.
 */
export async function restoreRecipeIngredientsTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  soldItems: Array<{ productId: string; unitsSold: number }>,
): Promise<void> {
  const productIds = Array.from(new Set(soldItems.map((i) => i.productId)));
  if (productIds.length === 0) return;

  const recipes = await tx.recipeIngredient.findMany({
    where: { tenantId, productId: { in: productIds }, ingredient: { deletedAt: null } },
    include: {
      ingredient: { select: { id: true, isService: true } },
    },
  });
  if (recipes.length === 0) return;

  const restoreByIngredient = new Map<string, number>();
  for (const sold of soldItems) {
    const itemRecipes = recipes.filter((r) => r.productId === sold.productId);
    for (const r of itemRecipes) {
      if (r.ingredient.isService) continue;
      const qty = Number(r.quantity) * sold.unitsSold;
      if (qty <= 0) continue;
      restoreByIngredient.set(r.ingredientId, (restoreByIngredient.get(r.ingredientId) ?? 0) + qty);
    }
  }

  for (const [ingredientId, qty] of restoreByIngredient.entries()) {
    const incrementUnits = Math.round(qty * 1000) / 1000;
    if (incrementUnits <= 0) continue;
    await tx.product.updateMany({
      where: { id: ingredientId, tenantId, deletedAt: null },
      data: { stock: { increment: incrementUnits } },
    });
  }
}

/**
 * Recalcula automáticamente `costPrice` de todos los platos/productos que usan alguno de los
 * insumos indicados en `ingredientIds` (por ejemplo al registrar una Compra o editar un costo).
 */
export async function recalculateRecipeCostsForIngredientsTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  ingredientIds: string[],
): Promise<number> {
  const uniqueIds = Array.from(new Set(ingredientIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  const affectedLinks = await tx.recipeIngredient.findMany({
    where: { tenantId, ingredientId: { in: uniqueIds } },
    select: { productId: true },
  });
  const affectedProductIds = Array.from(new Set(affectedLinks.map((l) => l.productId)));
  if (affectedProductIds.length === 0) return 0;

  const allRecipeRows = await tx.recipeIngredient.findMany({
    where: { tenantId, productId: { in: affectedProductIds } },
    include: {
      ingredient: { select: { costPrice: true, price: true } },
    },
  });

  const costByProduct = new Map<string, number>();
  for (const row of allRecipeRows) {
    const unitCost = Number(row.ingredient.costPrice ?? row.ingredient.price ?? 0);
    const lineCost = Number(row.quantity) * unitCost;
    costByProduct.set(row.productId, (costByProduct.get(row.productId) ?? 0) + lineCost);
  }

  await Promise.all(
    affectedProductIds.map((pid) =>
      tx.product.update({
        where: { id: pid },
        data: { costPrice: Math.round((costByProduct.get(pid) ?? 0) * 100) / 100 },
      }),
    ),
  );
  return affectedProductIds.length;
}
