-- AlterTable: Unidad de exhibición opcional del precio en Carta (ej: mostrar por 100g un producto cargado por kg)
ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "priceDisplayQty" DECIMAL(10,3),
  ADD COLUMN IF NOT EXISTS "priceDisplayUnit" TEXT;
