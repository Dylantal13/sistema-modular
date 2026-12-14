-- Add MENU_ONLY and CUSTOM to SubscriptionPlan enum
ALTER TYPE "SubscriptionPlan" ADD VALUE IF NOT EXISTS 'MENU_ONLY';
ALTER TYPE "SubscriptionPlan" ADD VALUE IF NOT EXISTS 'CUSTOM';

-- Add hasOnlineOrders, customModules, maxUsers on subscriptions
ALTER TABLE "subscriptions"
  ADD COLUMN IF NOT EXISTS "hasOnlineOrders" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "customModules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "maxUsers" INTEGER NOT NULL DEFAULT 1;

-- Preserve online orders & multi-user limit for existing PLUS/PRO/ENTERPRISE subscriptions
UPDATE "subscriptions"
SET "hasOnlineOrders" = true, "maxUsers" = CASE WHEN "plan"::text IN ('PRO', 'ENTERPRISE') THEN 999 ELSE 6 END
WHERE "plan"::text IN ('PLUS', 'PRO', 'ENTERPRISE');

-- Add customModules on subscription_transfer_proofs
ALTER TABLE "subscription_transfer_proofs"
  ADD COLUMN IF NOT EXISTS "customModules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Add editable pricingJson on platform_billing_config
ALTER TABLE "platform_billing_config"
  ADD COLUMN IF NOT EXISTS "pricingJson" JSONB;
