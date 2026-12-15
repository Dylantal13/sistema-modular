-- 1. Extensiones en clients (código secuencial, teléfono normalizado, saldo de puntos, origen)
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "customerCode" TEXT;
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "phoneNormalized" TEXT;
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "pointsBalance" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'MANUAL';

CREATE INDEX IF NOT EXISTS "clients_tenantId_phoneNormalized_idx" ON "clients"("tenantId", "phoneNormalized");
CREATE INDEX IF NOT EXISTS "clients_tenantId_customerCode_idx" ON "clients"("tenantId", "customerCode");

-- Backfill de phoneNormalized y customerCode para clientes existentes
UPDATE "clients"
SET "phoneNormalized" = regexp_replace("phone", '[^0-9]', '', 'g')
WHERE "phone" IS NOT NULL
  AND "phoneNormalized" IS NULL
  AND length(regexp_replace("phone", '[^0-9]', '', 'g')) >= 6;

WITH numbered AS (
  SELECT id, "tenantId",
         ROW_NUMBER() OVER (PARTITION BY "tenantId" ORDER BY "createdAt" ASC, id ASC) AS rn
  FROM "clients"
  WHERE "customerCode" IS NULL
)
UPDATE "clients" c
SET "customerCode" = 'CLI-' || LPAD(n.rn::text, 4, '0')
FROM numbered n
WHERE c.id = n.id;

-- 2. Extensiones en sales y menu_orders
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "clientId" TEXT;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "pointsEarned" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "pointsRedeemed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "rewardAppliedName" TEXT;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "rewardDiscount" DECIMAL(10, 2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "sales_tenantId_clientId_idx" ON "sales"("tenantId", "clientId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_clientId_fkey') THEN
    ALTER TABLE "sales" ADD CONSTRAINT "sales_clientId_fkey"
      FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "clientId" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "pointsEarned" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "pointsAwarded" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "menu_orders_tenantId_clientId_idx" ON "menu_orders"("tenantId", "clientId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'menu_orders_clientId_fkey') THEN
    ALTER TABLE "menu_orders" ADD CONSTRAINT "menu_orders_clientId_fkey"
      FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. Tablas de fidelidad (aisladas por tenantId)
CREATE TABLE IF NOT EXISTS "loyalty_programs" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "isEnabled" BOOLEAN NOT NULL DEFAULT false,
  "pointsLabel" TEXT NOT NULL DEFAULT 'Puntos',
  "earnMode" TEXT NOT NULL DEFAULT 'AMOUNT',
  "pointsPerAmount" INTEGER NOT NULL DEFAULT 1,
  "amountPerPoint" DECIMAL(12, 2) NOT NULL DEFAULT 1000,
  "roundingMode" TEXT NOT NULL DEFAULT 'FLOOR',
  "awardOnQrMenu" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "loyalty_programs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "loyalty_programs_tenantId_key" ON "loyalty_programs"("tenantId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_programs_tenantId_fkey') THEN
    ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "loyalty_item_rules" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "targetType" TEXT NOT NULL DEFAULT 'CATEGORY',
  "productId" TEXT,
  "categoryId" TEXT,
  "targetName" TEXT,
  "pointsPerUnit" INTEGER NOT NULL DEFAULT 1,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "loyalty_item_rules_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "loyalty_item_rules_tenantId_isActive_idx" ON "loyalty_item_rules"("tenantId", "isActive");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_item_rules_tenantId_fkey') THEN
    ALTER TABLE "loyalty_item_rules" ADD CONSTRAINT "loyalty_item_rules_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "loyalty_rewards" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "pointsCost" INTEGER NOT NULL,
  "rewardType" TEXT NOT NULL DEFAULT 'FREE_ITEM',
  "productId" TEXT,
  "categoryId" TEXT,
  "targetName" TEXT,
  "discountValue" DECIMAL(12, 2),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "loyalty_rewards_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "loyalty_rewards_tenantId_isActive_idx" ON "loyalty_rewards"("tenantId", "isActive");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_rewards_tenantId_fkey') THEN
    ALTER TABLE "loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "point_ledger" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "saleId" TEXT,
  "menuOrderId" TEXT,
  "orderRef" TEXT,
  "source" TEXT NOT NULL DEFAULT 'POS',
  "type" TEXT NOT NULL,
  "pointsDelta" INTEGER NOT NULL,
  "balanceAfter" INTEGER NOT NULL,
  "description" TEXT NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "point_ledger_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "point_ledger_tenantId_clientId_createdAt_idx" ON "point_ledger"("tenantId", "clientId", "createdAt");
CREATE INDEX IF NOT EXISTS "point_ledger_tenantId_saleId_idx" ON "point_ledger"("tenantId", "saleId");
CREATE INDEX IF NOT EXISTS "point_ledger_tenantId_menuOrderId_idx" ON "point_ledger"("tenantId", "menuOrderId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'point_ledger_tenantId_fkey') THEN
    ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'point_ledger_clientId_fkey') THEN
    ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_clientId_fkey"
      FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'point_ledger_saleId_fkey') THEN
    ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_saleId_fkey"
      FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'point_ledger_menuOrderId_fkey') THEN
    ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_menuOrderId_fkey"
      FOREIGN KEY ("menuOrderId") REFERENCES "menu_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Habilitar Clientes y Puntos (hasCRM) desde Plan Inicial (BASIC) para comercios existentes
UPDATE "subscriptions"
SET "hasCRM" = true
WHERE "plan" IN ('BASIC', 'PLUS', 'PRO')
  AND "hasCRM" = false;
