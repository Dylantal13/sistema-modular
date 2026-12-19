-- AlterTable: Régimen de aportes por empleado (Generales, Exento o Particulares)
ALTER TABLE "employee_profiles"
  ADD COLUMN IF NOT EXISTS "taxRegime" TEXT NOT NULL DEFAULT 'GENERAL',
  ADD COLUMN IF NOT EXISTS "customTaxRules" JSONB;
