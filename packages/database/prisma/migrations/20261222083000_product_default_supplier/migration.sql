-- Proveedor habitual opcional en productos para Reposición Automática
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "defaultSupplierId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'products_defaultSupplierId_fkey'
  ) THEN
    ALTER TABLE "products"
      ADD CONSTRAINT "products_defaultSupplierId_fkey"
      FOREIGN KEY ("defaultSupplierId") REFERENCES "suppliers"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "products_tenantId_defaultSupplierId_idx"
  ON "products"("tenantId", "defaultSupplierId");
