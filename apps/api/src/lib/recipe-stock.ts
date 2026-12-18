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
 * de los productos vendidos, respetando `allowNegativeRecipeStock`.
 */
export async function deductRecipeIngredientsTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  soldItems: Array<{ productId: string; unitsSold: number }>,
  allowNegative: boolean,
): Promise<RecipeDeductionResult> {
  const productIds = Array.from(new Set(soldItems.map((i) => i.productId)));
  if (productIds.length === 0) return { deductedCount: 0, lowStockWarnings: [] };

  const recipes = await tx.recipeIngredient.findMany({
    where: { tenantId, productId: { in: productIds } },
    include: {
      ingredient: {
        select: { id: true, name: true, stock: true, minStock: true, isService: true },
      },
    },
  });

  if (recipes.length === 0) return { deductedCount: 0, lowStockWarnings: [] };

  // Acumular consumo total por insumo
  const usageByIngredient = new Map<
    string,
    { name: string; currentStock: number; minStock: number; consume: number }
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
          currentStock: r.ingredient.stock,
          minStock: r.ingredient.minStock,
          consume: needed,
        });
      }
    }
  }

  const lowStockWarnings: string[] = [];
  let deductedCount = 0;

  for (const [ingredientId, info] of usageByIngredient.entries()) {
    // Stock en DB es entero (redondeamos hacia arriba el consumo fraccionado para no sub-descontar)
    const decrementUnits = Math.max(1, Math.ceil(info.consume));
    const nextStock = info.currentStock - decrementUnits;

    if (!allowNegative && nextStock < 0) {
      throw new RecipeStockError(
        `Insumo insuficiente para preparar el pedido: "${info.name}" (disponible: ${info.currentStock}, requerido: ${decrementUnits}).`,
      );
    }

    await tx.product.update({
      where: { id: ingredientId },
      data: { stock: { decrement: decrementUnits } },
    });
    deductedCount++;

    if (nextStock <= Math.max(0, info.minStock)) {
      lowStockWarnings.push(`${info.name} (${nextStock} u.)`);
    }
  }

  return { deductedCount, lowStockWarnings };
}
