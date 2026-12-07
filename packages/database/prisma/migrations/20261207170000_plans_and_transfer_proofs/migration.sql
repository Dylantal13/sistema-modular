-- Add PLUS to SubscriptionPlan enum
ALTER TYPE "SubscriptionPlan" ADD VALUE IF NOT EXISTS 'PLUS';

-- Create subscription_transfer_proofs table for bank transfer receipts (signup & upgrade)
CREATE TABLE IF NOT EXISTS "subscription_transfer_proofs" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "targetPlan" TEXT NOT NULL,
  "billingCycle" TEXT NOT NULL DEFAULT 'MONTHLY',
  "amount" DECIMAL(12, 2) NOT NULL,
  "receiptDataUrl" TEXT NOT NULL,
  "receiptFileName" TEXT,
  "type" TEXT NOT NULL DEFAULT 'SIGNUP',
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),

  CONSTRAINT "subscription_transfer_proofs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "subscription_transfer_proofs_tenantId_createdAt_idx"
  ON "subscription_transfer_proofs"("tenantId", "createdAt");

CREATE INDEX IF NOT EXISTS "subscription_transfer_proofs_status_createdAt_idx"
  ON "subscription_transfer_proofs"("status", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'subscription_transfer_proofs_tenantId_fkey'
  ) THEN
    ALTER TABLE "subscription_transfer_proofs"
      ADD CONSTRAINT "subscription_transfer_proofs_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
