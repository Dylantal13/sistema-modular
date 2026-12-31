-- Add deposit user assignments to delivery_routes
ALTER TABLE "delivery_routes" ADD COLUMN IF NOT EXISTS "depositUserIds" JSONB;
ALTER TABLE "delivery_routes" ADD COLUMN IF NOT EXISTS "depositUserNames" JSONB;

-- Create deposit_batches table for numbered warehouse/delivery sheets
CREATE TABLE IF NOT EXISTS "deposit_batches" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "routeId" TEXT NOT NULL,
    "batchNumber" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdByName" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "confirmedByName" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedByName" TEXT,
    "completedSheetUrl" TEXT,
    "completedSheetName" TEXT,
    "completedSheetMime" TEXT,
    "completedSheetUploadedBy" TEXT,
    "completedSheetUploadedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deposit_batches_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "deposit_batches_tenantId_batchNumber_key" ON "deposit_batches"("tenantId", "batchNumber");
CREATE INDEX IF NOT EXISTS "deposit_batches_tenantId_status_createdAt_idx" ON "deposit_batches"("tenantId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "deposit_batches_routeId_status_idx" ON "deposit_batches"("routeId", "status");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deposit_batches_tenantId_fkey') THEN
    ALTER TABLE "deposit_batches" ADD CONSTRAINT "deposit_batches_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deposit_batches_routeId_fkey') THEN
    ALTER TABLE "deposit_batches" ADD CONSTRAINT "deposit_batches_routeId_fkey"
      FOREIGN KEY ("routeId") REFERENCES "delivery_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Add depositBatchId and driverCollectionReport to menu_orders
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "depositBatchId" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "driverCollectionReport" JSONB;

CREATE INDEX IF NOT EXISTS "menu_orders_depositBatchId_idx" ON "menu_orders"("depositBatchId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'menu_orders_depositBatchId_fkey') THEN
    ALTER TABLE "menu_orders" ADD CONSTRAINT "menu_orders_depositBatchId_fkey"
      FOREIGN KEY ("depositBatchId") REFERENCES "deposit_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
