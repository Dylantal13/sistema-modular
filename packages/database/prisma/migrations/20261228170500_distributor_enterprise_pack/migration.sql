-- Bloque 1-5: Configuración de copias/pagos, ubicaciones, pesables duales, logística/pesaje, alertas de morosidad, portal proveedor y multi-offline
-- 100% idempotente y retrocompatible con comercios activos.

ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "ticketCopies" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "disabledPaymentMethods" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "storageLocations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "creditAlertDays" INTEGER,
  ADD COLUMN IF NOT EXISTS "creditAlertMaxAmount" DECIMAL(12, 2),
  ADD COLUMN IF NOT EXISTS "multiOfflineEnabled" BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "sellByPieceVariableWeight" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "estimatedPieceWeight" DECIMAL(10, 3),
  ADD COLUMN IF NOT EXISTS "maxWeightMarginGrams" INTEGER,
  ADD COLUMN IF NOT EXISTS "storageLocation" TEXT;

ALTER TABLE "suppliers"
  ADD COLUMN IF NOT EXISTS "portalEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "portalToken" TEXT,
  ADD COLUMN IF NOT EXISTS "portalPinHash" TEXT,
  ADD COLUMN IF NOT EXISTS "portalShowSoldColumn" BOOLEAN NOT NULL DEFAULT TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS "suppliers_portalToken_key" ON "suppliers"("portalToken");

ALTER TABLE "menu_orders"
  ADD COLUMN IF NOT EXISTS "routeId" TEXT,
  ADD COLUMN IF NOT EXISTS "routeName" TEXT,
  ADD COLUMN IF NOT EXISTS "weighingStatus" TEXT NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "weighedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "weighedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "confirmedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "confirmedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "auditHistory" JSONB;

CREATE INDEX IF NOT EXISTS "menu_orders_tenantId_routeId_createdAt_idx" ON "menu_orders"("tenantId", "routeId", "createdAt");
