-- AlterTable: Tenant.disabledModules
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "disabledModules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- AlterTable: Category.scope + unique index
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "scope" TEXT NOT NULL DEFAULT 'INVENTORY';
DROP INDEX IF EXISTS "categories_tenantId_name_key";
CREATE UNIQUE INDEX IF NOT EXISTS "categories_tenantId_name_scope_key" ON "categories"("tenantId", "name", "scope");
CREATE INDEX IF NOT EXISTS "categories_tenantId_scope_idx" ON "categories"("tenantId", "scope");

-- AlterTable: Product.scope, isService, durationMin
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "scope" TEXT NOT NULL DEFAULT 'INVENTORY';
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "isService" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "durationMin" INTEGER;
CREATE INDEX IF NOT EXISTS "products_tenantId_scope_idx" ON "products"("tenantId", "scope");

-- CreateTable: client_subscriptions
CREATE TABLE IF NOT EXISTS "client_subscriptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "billingDay" INTEGER NOT NULL DEFAULT 1,
    "frequency" TEXT NOT NULL DEFAULT 'MONTHLY',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "nextDueDate" TIMESTAMP(3) NOT NULL,
    "lastPaidAt" TIMESTAMP(3),
    "alertDaysBefore" INTEGER NOT NULL DEFAULT 5,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "client_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "client_subscriptions_tenantId_status_nextDueDate_idx" ON "client_subscriptions"("tenantId", "status", "nextDueDate");
CREATE INDEX IF NOT EXISTS "client_subscriptions_tenantId_clientId_idx" ON "client_subscriptions"("tenantId", "clientId");

ALTER TABLE "client_subscriptions"
  ADD CONSTRAINT "client_subscriptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "client_subscriptions"
  ADD CONSTRAINT "client_subscriptions_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: client_subscription_payments
CREATE TABLE IF NOT EXISTS "client_subscription_payments" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "periodLabel" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL DEFAULT 'TRANSFER',
    "notes" TEXT,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "client_subscription_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "client_subscription_payments_tenantId_paidAt_idx" ON "client_subscription_payments"("tenantId", "paidAt");
CREATE INDEX IF NOT EXISTS "client_subscription_payments_subscriptionId_idx" ON "client_subscription_payments"("subscriptionId");

ALTER TABLE "client_subscription_payments"
  ADD CONSTRAINT "client_subscription_payments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "client_subscription_payments"
  ADD CONSTRAINT "client_subscription_payments_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "client_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
