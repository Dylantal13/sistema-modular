-- Add optional business hours and automatic cash register open/close flag on tenants
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "autoCashEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "businessHours" JSONB;
