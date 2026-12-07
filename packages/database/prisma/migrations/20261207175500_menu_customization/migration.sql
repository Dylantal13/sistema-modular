-- Add public digital menu customization fields to tenants
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "menuBannerUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "menuSubtitle" TEXT,
  ADD COLUMN IF NOT EXISTS "menuAccentColor" TEXT;
