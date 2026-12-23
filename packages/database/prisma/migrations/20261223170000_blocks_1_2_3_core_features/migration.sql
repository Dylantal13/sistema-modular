-- Migración idempotente Bloques 1, 2 y 3: Pagos mixtos, cuotas, reglas de cobro, propinas, mermas, ficha cliente, señas/recordatorios de turnos y MP Suscripciones SaaS

ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "mpPreapprovalId" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "mpPreapprovalStatus" TEXT;

ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "isMixedPayment" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "tipAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "tipEmployeeId" TEXT;

ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "depositAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "depositStatus" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "depositPaymentUrl" TEXT;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reminder24hSentAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "sale_payments" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "saleId" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "installments" INTEGER NOT NULL DEFAULT 1,
  "surchargePct" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "surchargeAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "walletProvider" TEXT,
  "reference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_payments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "sale_payments_tenantId_saleId_idx" ON "sale_payments"("tenantId", "saleId");
CREATE INDEX IF NOT EXISTS "sale_payments_tenantId_method_createdAt_idx" ON "sale_payments"("tenantId", "method", "createdAt");
DO $$ BEGIN
  ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "payment_method_rules" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "paymentMethod" TEXT NOT NULL,
  "adjustmentPct" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "priceListId" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_method_rules_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "payment_method_rules_tenantId_paymentMethod_key" ON "payment_method_rules"("tenantId", "paymentMethod");
CREATE INDEX IF NOT EXISTS "payment_method_rules_tenantId_idx" ON "payment_method_rules"("tenantId");
DO $$ BEGIN
  ALTER TABLE "payment_method_rules" ADD CONSTRAINT "payment_method_rules_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "installment_plans" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "paymentMethod" TEXT NOT NULL DEFAULT 'CREDIT',
  "installments" INTEGER NOT NULL,
  "surchargePct" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "isInterestFree" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "installment_plans_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "installment_plans_tenantId_isActive_idx" ON "installment_plans"("tenantId", "isActive");
DO $$ BEGIN
  ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "stock_shrinkages" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "variantId" TEXT,
  "userId" TEXT,
  "quantity" DECIMAL(12,3) NOT NULL,
  "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL DEFAULT 'OTHER',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_shrinkages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "stock_shrinkages_tenantId_createdAt_idx" ON "stock_shrinkages"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "stock_shrinkages_tenantId_productId_idx" ON "stock_shrinkages"("tenantId", "productId");
DO $$ BEGIN
  ALTER TABLE "stock_shrinkages" ADD CONSTRAINT "stock_shrinkages_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stock_shrinkages" ADD CONSTRAINT "stock_shrinkages_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "client_notes" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "userId" TEXT,
  "category" TEXT NOT NULL DEFAULT 'GENERAL',
  "title" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "attachmentUrl" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "client_notes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "client_notes_tenantId_clientId_createdAt_idx" ON "client_notes"("tenantId", "clientId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "client_notes" ADD CONSTRAINT "client_notes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "client_notes" ADD CONSTRAINT "client_notes_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
