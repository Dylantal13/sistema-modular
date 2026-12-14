-- Add menuSortMode on tenants and menuSortOrder on products
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "menuSortMode" TEXT NOT NULL DEFAULT 'CUSTOM';

ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "menuSortOrder" INTEGER NOT NULL DEFAULT 0;
