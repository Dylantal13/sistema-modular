-- ================================================================================
-- Migración integral: WhatsApp, Soft Deletes, Idempotency, Expiry, OCR, Planes, ARCA
-- ================================================================================

-- ── WhatsApp ───────────────────────────────────────────────────────────────────
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "hasWhatsapp" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "hasExpiry" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "whatsapp_sessions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'disconnected',
    "phoneNumber" TEXT,
    "lastQrAt" TIMESTAMP(3),
    "lastActiveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "whatsapp_sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_sessions_tenantId_key" ON "whatsapp_sessions"("tenantId");

-- ── Soft Deletes ───────────────────────────────────────────────────────────────
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "quotes" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "returns" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "sale_items" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

-- ── Idempotency ─────────────────────────────────────────────────────────────────
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "sales_idempotencyKey_key" ON "sales"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "sales_tenantId_idempotencyKey_idx" ON "sales"("tenantId", "idempotencyKey");

-- ── Expiry / Lotes ──────────────────────────────────────────────────────────────
ALTER TABLE "purchase_items" ADD COLUMN IF NOT EXISTS "expiryDate" TIMESTAMP(3);
ALTER TABLE "purchase_items" ADD COLUMN IF NOT EXISTS "remainingQuantity" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "purchase_items" ADD COLUMN IF NOT EXISTS "isDepleted" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "expiry_alerts" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "batchId" TEXT,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "expiry_alerts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "expiry_alerts_tenantId_status_idx" ON "expiry_alerts"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "expiry_alerts_tenantId_expiryDate_idx" ON "expiry_alerts"("tenantId", "expiryDate");

-- ── OCR / Scanned Invoices ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "scanned_invoices" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "supplierId" TEXT,
    "purchaseId" TEXT,
    "rawOcrText" TEXT,
    "parsedData" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending_review',
    "imageBase64" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "scanned_invoices_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "scanned_invoices_tenantId_status_idx" ON "scanned_invoices"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "scanned_invoices_tenantId_createdAt_idx" ON "scanned_invoices"("tenantId", "createdAt");

-- ── IVA Rate en Product ────────────────────────────────────────────────────────
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "ivaRate" TEXT;

-- ── Planes ──────────────────────────────────────────────────────────────────────
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "planId" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "planId" TEXT;

CREATE TABLE IF NOT EXISTS "plans" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "monthlyPrice" DECIMAL(10,2) NOT NULL,
    "annualPrice" DECIMAL(10,2) NOT NULL,
    "maxUsers" INTEGER NOT NULL DEFAULT 5,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "hasPOS" BOOLEAN NOT NULL DEFAULT false,
    "hasBilling" BOOLEAN NOT NULL DEFAULT false,
    "hasStats" BOOLEAN NOT NULL DEFAULT false,
    "hasCashRegister" BOOLEAN NOT NULL DEFAULT false,
    "hasSuppliers" BOOLEAN NOT NULL DEFAULT false,
    "hasExpenses" BOOLEAN NOT NULL DEFAULT false,
    "hasQuotes" BOOLEAN NOT NULL DEFAULT false,
    "hasReturns" BOOLEAN NOT NULL DEFAULT false,
    "hasCRM" BOOLEAN NOT NULL DEFAULT false,
    "hasCreditAccount" BOOLEAN NOT NULL DEFAULT false,
    "hasFinancialReports" BOOLEAN NOT NULL DEFAULT false,
    "hasAutoPurchases" BOOLEAN NOT NULL DEFAULT false,
    "hasNotifications" BOOLEAN NOT NULL DEFAULT false,
    "hasBarcodeScanner" BOOLEAN NOT NULL DEFAULT false,
    "hasPaymentGateway" BOOLEAN NOT NULL DEFAULT false,
    "hasEcommerce" BOOLEAN NOT NULL DEFAULT false,
    "hasAppointments" BOOLEAN NOT NULL DEFAULT false,
    "hasMobileApp" BOOLEAN NOT NULL DEFAULT false,
    "hasLiveDashboard" BOOLEAN NOT NULL DEFAULT false,
    "hasWhatsapp" BOOLEAN NOT NULL DEFAULT false,
    "hasExpiry" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "plans_name_key" ON "plans"("name");

-- ── Invoice Sequence (números de comprobante atómicos) ─────────────────────────
CREATE TABLE IF NOT EXISTS "invoice_sequences" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "invoice_sequences_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "invoice_sequences_tenantId_docType_key" ON "invoice_sequences"("tenantId", "docType");

-- ── Billing Queue ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "billing_queue_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "invoiceData" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextRetryAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "billing_queue_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "billing_queue_items_tenantId_status_idx" ON "billing_queue_items"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "billing_queue_items_status_nextRetryAt_idx" ON "billing_queue_items"("status", "nextRetryAt");

-- ── Foreign Keys ───────────────────────────────────────────────────────────────
ALTER TABLE "whatsapp_sessions" DROP CONSTRAINT IF EXISTS "whatsapp_sessions_tenantId_fkey";
ALTER TABLE "whatsapp_sessions" ADD CONSTRAINT "whatsapp_sessions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "expiry_alerts" DROP CONSTRAINT IF EXISTS "expiry_alerts_tenantId_fkey";
ALTER TABLE "expiry_alerts" ADD CONSTRAINT "expiry_alerts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "expiry_alerts" DROP CONSTRAINT IF EXISTS "expiry_alerts_productId_fkey";
ALTER TABLE "expiry_alerts" ADD CONSTRAINT "expiry_alerts_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expiry_alerts" DROP CONSTRAINT IF EXISTS "expiry_alerts_batchId_fkey";
ALTER TABLE "expiry_alerts" ADD CONSTRAINT "expiry_alerts_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "purchase_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "scanned_invoices" DROP CONSTRAINT IF EXISTS "scanned_invoices_tenantId_fkey";
ALTER TABLE "scanned_invoices" ADD CONSTRAINT "scanned_invoices_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "scanned_invoices" DROP CONSTRAINT IF EXISTS "scanned_invoices_supplierId_fkey";
ALTER TABLE "scanned_invoices" ADD CONSTRAINT "scanned_invoices_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "scanned_invoices" DROP CONSTRAINT IF EXISTS "scanned_invoices_purchaseId_fkey";
ALTER TABLE "scanned_invoices" ADD CONSTRAINT "scanned_invoices_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "tenants" DROP CONSTRAINT IF EXISTS "tenants_planId_fkey";
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "subscriptions" DROP CONSTRAINT IF EXISTS "subscriptions_planId_fkey";
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "invoice_sequences" DROP CONSTRAINT IF EXISTS "invoice_sequences_tenantId_fkey";
ALTER TABLE "invoice_sequences" ADD CONSTRAINT "invoice_sequences_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "billing_queue_items" DROP CONSTRAINT IF EXISTS "billing_queue_items_tenantId_fkey";
ALTER TABLE "billing_queue_items" ADD CONSTRAINT "billing_queue_items_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "billing_queue_items" DROP CONSTRAINT IF EXISTS "billing_queue_items_saleId_fkey";
ALTER TABLE "billing_queue_items" ADD CONSTRAINT "billing_queue_items_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
