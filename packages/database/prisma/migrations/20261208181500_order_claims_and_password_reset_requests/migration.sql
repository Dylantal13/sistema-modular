-- AlterTable: MenuOrder claim fields for multi-employee WhatsApp order claiming
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "claimToken" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "claimedByName" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "claimedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "menu_orders_claimToken_key" ON "menu_orders"("claimToken");

-- CreateTable: password_reset_requests
CREATE TABLE IF NOT EXISTS "password_reset_requests" (
    "id" TEXT NOT NULL,
    "ticketCode" TEXT NOT NULL,
    "tenantId" TEXT,
    "tenantSlug" TEXT NOT NULL,
    "tenantName" TEXT,
    "userId" TEXT,
    "userEmail" TEXT NOT NULL,
    "userName" TEXT,
    "contactPhone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AUTO_SENT',
    "resetUrl" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "password_reset_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "password_reset_requests_status_createdAt_idx" ON "password_reset_requests"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "password_reset_requests_tenantSlug_createdAt_idx" ON "password_reset_requests"("tenantSlug", "createdAt");
