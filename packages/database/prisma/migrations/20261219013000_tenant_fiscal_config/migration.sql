-- AlterTable: Configuración fiscal del comercio (IVA, IIBB, Monotributo y tasas adicionales)
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "taxCondition" TEXT NOT NULL DEFAULT 'MONOTRIBUTO',
  ADD COLUMN IF NOT EXISTS "defaultIvaRate" TEXT NOT NULL DEFAULT 'IVA_21',
  ADD COLUMN IF NOT EXISTS "iibbRate" DECIMAL(5,2) NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "monotributoCategory" TEXT,
  ADD COLUMN IF NOT EXISTS "monotributoAnnualCap" DECIMAL(14,2),
  ADD COLUMN IF NOT EXISTS "monotributoMonthlyFee" DECIMAL(12,2),
  ADD COLUMN IF NOT EXISTS "customBusinessTaxes" JSONB;
