-- Hardware, Operativa Avanzada, Balanzas, Modificadores y Recetas/Escandallos (100% aditivo / opt-in)

ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "cashDrawerEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "cashDrawerAutoOpen" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "customerDisplayEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "weighingScaleEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "modifiersEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "recipesEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allowNegativeRecipeStock" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "kitchenSectorsConfig" JSONB,
  ADD COLUMN IF NOT EXISTS "mpPointEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "mpPosId" TEXT,
  ADD COLUMN IF NOT EXISTS "mpStoreId" TEXT;

ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "sellByWeight" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "unit" TEXT NOT NULL DEFAULT 'u',
  ADD COLUMN IF NOT EXISTS "scalePlu" TEXT,
  ADD COLUMN IF NOT EXISTS "modifierGroups" JSONB;

ALTER TABLE "sale_items"
  ADD COLUMN IF NOT EXISTS "weightQuantity" DECIMAL(10,3),
  ADD COLUMN IF NOT EXISTS "selectedModifiers" JSONB;

CREATE TABLE IF NOT EXISTS "recipe_ingredients" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "ingredientId" TEXT NOT NULL,
  "quantity" DECIMAL(10,3) NOT NULL,
  "unit" TEXT NOT NULL DEFAULT 'u',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "recipe_ingredients_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "recipe_ingredients_productId_ingredientId_key"
  ON "recipe_ingredients"("productId", "ingredientId");

CREATE INDEX IF NOT EXISTS "recipe_ingredients_tenantId_productId_idx"
  ON "recipe_ingredients"("tenantId", "productId");

CREATE INDEX IF NOT EXISTS "recipe_ingredients_tenantId_ingredientId_idx"
  ON "recipe_ingredients"("tenantId", "ingredientId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_ingredients_tenantId_fkey') THEN
    ALTER TABLE "recipe_ingredients"
      ADD CONSTRAINT "recipe_ingredients_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_ingredients_productId_fkey') THEN
    ALTER TABLE "recipe_ingredients"
      ADD CONSTRAINT "recipe_ingredients_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_ingredients_ingredientId_fkey') THEN
    ALTER TABLE "recipe_ingredients"
      ADD CONSTRAINT "recipe_ingredients_ingredientId_fkey"
      FOREIGN KEY ("ingredientId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
