-- Migration: 20261213150000_subscription_grace_and_blocking
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "accountStatus" TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "isBlocked" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "subscriptions_isBlocked_paymentDueDate_idx" ON "subscriptions"("isBlocked", "paymentDueDate");
