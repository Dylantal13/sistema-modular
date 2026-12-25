-- Permitir stock y stock mínimo fraccionados (kg, g, lt, ml, m, cm) sin romper compatibilidad con enteros
ALTER TABLE "products"
  ALTER COLUMN "stock" TYPE DOUBLE PRECISION USING "stock"::DOUBLE PRECISION,
  ALTER COLUMN "stock" SET DEFAULT 0,
  ALTER COLUMN "minStock" TYPE DOUBLE PRECISION USING "minStock"::DOUBLE PRECISION,
  ALTER COLUMN "minStock" SET DEFAULT 0;
