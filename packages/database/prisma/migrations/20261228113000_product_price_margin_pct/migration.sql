-- AlterTable: agregar porcentaje puntual por producto por lista en product_prices (idempotente)
ALTER TABLE "product_prices" ADD COLUMN IF NOT EXISTS "marginPct" DECIMAL(6,2);
