-- Variantes reales de producto, Listas de precios múltiples, Cuenta corriente de Proveedores y Vales/Gift Cards

-- 1. Columnas aditivas en tablas existentes
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "hasVariants" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "cuit" TEXT;

ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "invoiceNumber" TEXT;
ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "invoiceType" TEXT;
ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "netAmount" DECIMAL(12,2);
ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "ivaAmount" DECIMAL(12,2);
ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "paymentStatus" TEXT NOT NULL DEFAULT 'PAID';
ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "paidAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "dueDate" TIMESTAMP(3);

ALTER TABLE "purchase_items" ADD COLUMN IF NOT EXISTS "variantId" TEXT;
ALTER TABLE "purchase_items" ADD COLUMN IF NOT EXISTS "variantName" TEXT;

ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "priceListId" TEXT;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "priceListName" TEXT;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "voucherCode" TEXT;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "voucherDiscount" DECIMAL(10,2) NOT NULL DEFAULT 0;

ALTER TABLE "sale_items" ADD COLUMN IF NOT EXISTS "variantId" TEXT;
ALTER TABLE "sale_items" ADD COLUMN IF NOT EXISTS "variantName" TEXT;

ALTER TABLE "returns" ADD COLUMN IF NOT EXISTS "refundDestination" TEXT NOT NULL DEFAULT 'CASH';
ALTER TABLE "returns" ADD COLUMN IF NOT EXISTS "voucherId" TEXT;

ALTER TABLE "return_items" ADD COLUMN IF NOT EXISTS "variantId" TEXT;
ALTER TABLE "return_items" ADD COLUMN IF NOT EXISTS "variantName" TEXT;

ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "defaultPriceListId" TEXT;

-- Backfill seguro: compras existentes sin paidAmount marcado quedan como pagadas por su total
UPDATE "purchases"
SET "paidAmount" = "total"
WHERE "paymentStatus" = 'PAID' AND "paidAmount" = 0 AND "total" > 0;

-- 2. Tabla product_variants
CREATE TABLE IF NOT EXISTS "product_variants" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "attributes" JSONB,
  "sku" TEXT,
  "barcode" TEXT,
  "price" DECIMAL(10,2),
  "costPrice" DECIMAL(10,2),
  "stock" INTEGER NOT NULL DEFAULT 0,
  "minStock" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "product_variants_tenantId_productId_idx" ON "product_variants"("tenantId", "productId");
CREATE INDEX IF NOT EXISTS "product_variants_tenantId_barcode_idx" ON "product_variants"("tenantId", "barcode");
CREATE INDEX IF NOT EXISTS "product_variants_tenantId_sku_idx" ON "product_variants"("tenantId", "sku");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_variants_tenantId_fkey') THEN
    ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_variants_productId_fkey') THEN
    ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. Tablas price_lists y product_prices
CREATE TABLE IF NOT EXISTS "price_lists" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'PERCENTAGE',
  "adjustmentPct" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "autoPaymentMethod" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "price_lists_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "price_lists_tenantId_name_key" ON "price_lists"("tenantId", "name");
CREATE INDEX IF NOT EXISTS "price_lists_tenantId_isActive_idx" ON "price_lists"("tenantId", "isActive");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_lists_tenantId_fkey') THEN
    ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clients_defaultPriceListId_fkey') THEN
    ALTER TABLE "clients" ADD CONSTRAINT "clients_defaultPriceListId_fkey"
      FOREIGN KEY ("defaultPriceListId") REFERENCES "price_lists"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "product_prices" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "priceListId" TEXT NOT NULL,
  "price" DECIMAL(10,2) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_prices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "product_prices_productId_priceListId_key" ON "product_prices"("productId", "priceListId");
CREATE INDEX IF NOT EXISTS "product_prices_tenantId_priceListId_idx" ON "product_prices"("tenantId", "priceListId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_prices_tenantId_fkey') THEN
    ALTER TABLE "product_prices" ADD CONSTRAINT "product_prices_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_prices_productId_fkey') THEN
    ALTER TABLE "product_prices" ADD CONSTRAINT "product_prices_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_prices_priceListId_fkey') THEN
    ALTER TABLE "product_prices" ADD CONSTRAINT "product_prices_priceListId_fkey"
      FOREIGN KEY ("priceListId") REFERENCES "price_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Tabla supplier_payments
CREATE TABLE IF NOT EXISTS "supplier_payments" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "purchaseId" TEXT,
  "userId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "method" TEXT NOT NULL DEFAULT 'TRANSFER',
  "checkNumber" TEXT,
  "checkDueDate" TIMESTAMP(3),
  "notes" TEXT,
  "cashMovementId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "supplier_payments_tenantId_supplierId_createdAt_idx" ON "supplier_payments"("tenantId", "supplierId", "createdAt");
CREATE INDEX IF NOT EXISTS "supplier_payments_tenantId_purchaseId_idx" ON "supplier_payments"("tenantId", "purchaseId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_payments_tenantId_fkey') THEN
    ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_payments_supplierId_fkey') THEN
    ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_supplierId_fkey"
      FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_payments_purchaseId_fkey') THEN
    ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_purchaseId_fkey"
      FOREIGN KEY ("purchaseId") REFERENCES "purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 5. Tablas store_vouchers y voucher_redemptions
CREATE TABLE IF NOT EXISTS "store_vouchers" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'RETURN_CREDIT',
  "initialAmount" DECIMAL(12,2) NOT NULL,
  "balance" DECIMAL(12,2) NOT NULL,
  "clientId" TEXT,
  "originReturnId" TEXT,
  "notes" TEXT,
  "expiresAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "store_vouchers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "store_vouchers_tenantId_code_key" ON "store_vouchers"("tenantId", "code");
CREATE INDEX IF NOT EXISTS "store_vouchers_tenantId_status_idx" ON "store_vouchers"("tenantId", "status");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_vouchers_tenantId_fkey') THEN
    ALTER TABLE "store_vouchers" ADD CONSTRAINT "store_vouchers_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_vouchers_clientId_fkey') THEN
    ALTER TABLE "store_vouchers" ADD CONSTRAINT "store_vouchers_clientId_fkey"
      FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "voucher_redemptions" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "voucherId" TEXT NOT NULL,
  "saleId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "voucher_redemptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "voucher_redemptions_tenantId_voucherId_idx" ON "voucher_redemptions"("tenantId", "voucherId");
CREATE INDEX IF NOT EXISTS "voucher_redemptions_tenantId_saleId_idx" ON "voucher_redemptions"("tenantId", "saleId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'voucher_redemptions_tenantId_fkey') THEN
    ALTER TABLE "voucher_redemptions" ADD CONSTRAINT "voucher_redemptions_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'voucher_redemptions_voucherId_fkey') THEN
    ALTER TABLE "voucher_redemptions" ADD CONSTRAINT "voucher_redemptions_voucherId_fkey"
      FOREIGN KEY ("voucherId") REFERENCES "store_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'voucher_redemptions_saleId_fkey') THEN
    ALTER TABLE "voucher_redemptions" ADD CONSTRAINT "voucher_redemptions_saleId_fkey"
      FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
