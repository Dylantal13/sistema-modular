-- 1. Tenants: delivery modes & table operation flag (#04)
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "operatesWithTables" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "deliveryModes" TEXT[] NOT NULL DEFAULT ARRAY['TABLE', 'TAKEAWAY', 'DELIVERY']::TEXT[];

-- 2. Users: onboarding tour preference (#08) & email change verification (#18)
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "hideOnboardingTour" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "emailChangeCode" TEXT,
  ADD COLUMN IF NOT EXISTS "emailChangePending" TEXT,
  ADD COLUMN IF NOT EXISTS "emailChangeExpiry" TIMESTAMP(3);

-- 3. Products: internal supply flag (#16)
ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "isInternalSupply" BOOLEAN NOT NULL DEFAULT false;

-- 4. Suppliers & Clients: soft-delete timestamp (#12, #14)
ALTER TABLE "suppliers"
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

ALTER TABLE "clients"
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

-- 5. Appointments: optional duration override (#13)
ALTER TABLE "appointments"
  ADD COLUMN IF NOT EXISTS "duration" INTEGER;

-- 6. Client Subscription Plans catalog (#01)
CREATE TABLE IF NOT EXISTS "client_subscription_plans" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "amount" DECIMAL(12, 2) NOT NULL,
  "frequency" TEXT NOT NULL DEFAULT 'MONTHLY',
  "weeklyLimit" INTEGER,
  "monthlyLimit" INTEGER,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "client_subscription_plans_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "client_subscription_plans_tenantId_name_key"
  ON "client_subscription_plans"("tenantId", "name");

CREATE INDEX IF NOT EXISTS "client_subscription_plans_tenantId_isActive_idx"
  ON "client_subscription_plans"("tenantId", "isActive");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_subscription_plans_tenantId_fkey'
  ) THEN
    ALTER TABLE "client_subscription_plans"
      ADD CONSTRAINT "client_subscription_plans_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 7. Client Subscriptions: link to catalog plan + attendance limits (#01)
ALTER TABLE "client_subscriptions"
  ADD COLUMN IF NOT EXISTS "planId" TEXT,
  ADD COLUMN IF NOT EXISTS "weeklyLimit" INTEGER,
  ADD COLUMN IF NOT EXISTS "monthlyLimit" INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_subscriptions_planId_fkey'
  ) THEN
    ALTER TABLE "client_subscriptions"
      ADD CONSTRAINT "client_subscriptions_planId_fkey"
      FOREIGN KEY ("planId") REFERENCES "client_subscription_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 8. Client Attendances / Check-in (#01)
CREATE TABLE IF NOT EXISTS "client_attendances" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "checkedInAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notes" TEXT,

  CONSTRAINT "client_attendances_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "client_attendances_tenantId_checkedInAt_idx"
  ON "client_attendances"("tenantId", "checkedInAt");

CREATE INDEX IF NOT EXISTS "client_attendances_subscriptionId_checkedInAt_idx"
  ON "client_attendances"("subscriptionId", "checkedInAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_attendances_tenantId_fkey'
  ) THEN
    ALTER TABLE "client_attendances"
      ADD CONSTRAINT "client_attendances_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_attendances_clientId_fkey'
  ) THEN
    ALTER TABLE "client_attendances"
      ADD CONSTRAINT "client_attendances_clientId_fkey"
      FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_attendances_subscriptionId_fkey'
  ) THEN
    ALTER TABLE "client_attendances"
      ADD CONSTRAINT "client_attendances_subscriptionId_fkey"
      FOREIGN KEY ("subscriptionId") REFERENCES "client_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
