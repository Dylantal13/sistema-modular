-- Políticas configurables de red, movimientos unificados (transferencias + ventas cruzadas + confirmación) y pedidos con inventario compartido
ALTER TABLE "franchises" ADD COLUMN IF NOT EXISTS "shareInventoryBetweenStores" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "franchises" ADD COLUMN IF NOT EXISTS "allowCrossBranchPosSales" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "franchises" ADD COLUMN IF NOT EXISTS "allowBranchStockTransfers" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "franchises" ADD COLUMN IF NOT EXISTS "requireTransferConfirmation" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "franchises" ADD COLUMN IF NOT EXISTS "shareInventoryInOnlineStore" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "stock_transfers" ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'TRANSFER';
ALTER TABLE "stock_transfers" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'COMPLETED';
ALTER TABLE "stock_transfers" ADD COLUMN IF NOT EXISTS "sourceProductId" TEXT;
ALTER TABLE "stock_transfers" ADD COLUMN IF NOT EXISTS "amount" DECIMAL(12, 2);
ALTER TABLE "stock_transfers" ADD COLUMN IF NOT EXISTS "saleId" TEXT;
ALTER TABLE "stock_transfers" ADD COLUMN IF NOT EXISTS "confirmedByName" TEXT;
ALTER TABLE "stock_transfers" ADD COLUMN IF NOT EXISTS "confirmedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "stock_transfers_franchiseId_status_idx" ON "stock_transfers"("franchiseId", "status");

ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "requiresSharedInventory" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "sharedInventoryDetails" JSONB;
