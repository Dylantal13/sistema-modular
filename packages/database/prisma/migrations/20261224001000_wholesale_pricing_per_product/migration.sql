-- Precios Mayoristas por producto (cantidad/peso mínimo) + visibilidad en Tienda Online (100% aditivo)
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "showWholesaleInStore" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "wholesalePrice" DECIMAL(10,2);
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "wholesaleMinQty" DECIMAL(10,3);
