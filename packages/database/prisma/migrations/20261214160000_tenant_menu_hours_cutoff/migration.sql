-- Add optional public menu operating hours restriction & pre-closing order cutoff minutes
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "menuHoursEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "menuOrderCutoffMinutes" INTEGER NOT NULL DEFAULT 0;
