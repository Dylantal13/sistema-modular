-- Add customizable system theme accent color per tenant
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "themeAccentColor" TEXT;
