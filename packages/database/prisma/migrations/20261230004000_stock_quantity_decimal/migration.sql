-- Migrar columnas de stock y cantidades de compra de DOUBLE PRECISION (Float) a DECIMAL(12, 3)
-- Operación no destructiva: redondea a 3 decimales preservando todos los valores existentes.

ALTER TABLE "products"
  ALTER COLUMN "stock" TYPE DECIMAL(12, 3) USING ROUND("stock"::numeric, 3),
  ALTER COLUMN "stock" SET DEFAULT 0,
  ALTER COLUMN "minStock" TYPE DECIMAL(12, 3) USING ROUND("minStock"::numeric, 3),
  ALTER COLUMN "minStock" SET DEFAULT 0;

ALTER TABLE "purchase_items"
  ALTER COLUMN "quantity" TYPE DECIMAL(12, 3) USING ROUND("quantity"::numeric, 3),
  ALTER COLUMN "remainingQuantity" TYPE DECIMAL(12, 3) USING ROUND("remainingQuantity"::numeric, 3),
  ALTER COLUMN "remainingQuantity" SET DEFAULT 0;
