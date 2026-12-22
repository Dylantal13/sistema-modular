-- Franquicias v2: modo MULTI_BRANCH / FRANCHISE, código de invitación, liquidación de regalías y transferencias de stock
ALTER TABLE "franchises" ADD COLUMN IF NOT EXISTS "mode" TEXT NOT NULL DEFAULT 'MULTI_BRANCH';
ALTER TABLE "franchises" ADD COLUMN IF NOT EXISTS "inviteCode" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "franchises_inviteCode_key" ON "franchises"("inviteCode");

CREATE TABLE IF NOT EXISTS "royalty_settlements" (
  "id" TEXT NOT NULL,
  "franchiseId" TEXT NOT NULL,
  "branchTenantId" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "revenue" DECIMAL(14,2) NOT NULL,
  "royaltyPercent" DECIMAL(5,2) NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "paidAt" TIMESTAMP(3),
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "royalty_settlements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "royalty_settlements_franchiseId_fkey" FOREIGN KEY ("franchiseId") REFERENCES "franchises"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "royalty_settlements_franchiseId_branchTenantId_period_key"
  ON "royalty_settlements"("franchiseId", "branchTenantId", "period");
CREATE INDEX IF NOT EXISTS "royalty_settlements_franchiseId_period_idx"
  ON "royalty_settlements"("franchiseId", "period");

CREATE TABLE IF NOT EXISTS "stock_transfers" (
  "id" TEXT NOT NULL,
  "franchiseId" TEXT NOT NULL,
  "fromTenantId" TEXT NOT NULL,
  "toTenantId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "masterProductId" TEXT,
  "sku" TEXT,
  "quantity" INTEGER NOT NULL,
  "notes" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_transfers_franchiseId_fkey" FOREIGN KEY ("franchiseId") REFERENCES "franchises"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "stock_transfers_franchiseId_createdAt_idx"
  ON "stock_transfers"("franchiseId", "createdAt");
