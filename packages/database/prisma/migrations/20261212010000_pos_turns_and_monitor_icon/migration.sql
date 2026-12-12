-- Migration: 20261212010000_pos_turns_and_monitor_icon
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "posTurnEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "orderMonitorIcon" TEXT NOT NULL DEFAULT 'chef';

ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "turnNumber" INTEGER;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "turnStatus" TEXT;
CREATE INDEX IF NOT EXISTS "sales_tenantId_turnStatus_createdAt_idx" ON "sales"("tenantId", "turnStatus", "createdAt");
