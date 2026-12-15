-- 1. Separar apertura y cierre automático de caja (con backfill de cuentas que ya tenían autoCashEnabled)
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "autoCashOpenEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "autoCashCloseEnabled" BOOLEAN NOT NULL DEFAULT false;

UPDATE "tenants"
SET "autoCashOpenEnabled" = true, "autoCashCloseEnabled" = true
WHERE "autoCashEnabled" = true
  AND "autoCashOpenEnabled" = false
  AND "autoCashCloseEnabled" = false;

-- 2. Backfill de hasOnlineOrders para planes PLUS y PRO ya existentes
UPDATE "subscriptions"
SET "hasOnlineOrders" = true
WHERE "plan" IN ('PLUS', 'PRO')
  AND "hasOnlineOrders" = false;

-- 3. Tabla de dispositivos vinculados al comercio
CREATE TABLE IF NOT EXISTS "tenant_devices" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deviceKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" TEXT,
    "browser" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdByRole" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "tenant_devices_tenantId_deviceKey_key" ON "tenant_devices"("tenantId", "deviceKey");
CREATE INDEX IF NOT EXISTS "tenant_devices_tenantId_idx" ON "tenant_devices"("tenantId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tenant_devices_tenantId_fkey'
  ) THEN
    ALTER TABLE "tenant_devices"
      ADD CONSTRAINT "tenant_devices_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
