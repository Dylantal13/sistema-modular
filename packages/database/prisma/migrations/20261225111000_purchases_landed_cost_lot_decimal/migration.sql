-- Compras: fecha de compra editable, costos extra con prorrateo, lote opcional, unidad y cantidades decimales
ALTER TABLE "purchases"
  ADD COLUMN IF NOT EXISTS "purchaseDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "extraCosts" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "extraCostsNotes" TEXT,
  ADD COLUMN IF NOT EXISTS "extraCostsSplitMode" TEXT NOT NULL DEFAULT 'PROPORTIONAL';

ALTER TABLE "purchase_items"
  ALTER COLUMN "quantity" TYPE DOUBLE PRECISION USING "quantity"::DOUBLE PRECISION,
  ALTER COLUMN "remainingQuantity" TYPE DOUBLE PRECISION USING "remainingQuantity"::DOUBLE PRECISION,
  ALTER COLUMN "remainingQuantity" SET DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "unit" TEXT NOT NULL DEFAULT 'u',
  ADD COLUMN IF NOT EXISTS "effectiveUnitCost" DECIMAL(12,2),
  ADD COLUMN IF NOT EXISTS "lotNumber" TEXT;
