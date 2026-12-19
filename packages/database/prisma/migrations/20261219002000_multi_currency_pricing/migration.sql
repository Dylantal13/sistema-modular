-- AlterTable: Configuración multimoneda (USD/EUR con Dólar Blue Venta) y selector público en Carta QR
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "multiCurrencyEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "usdRateMode" TEXT NOT NULL DEFAULT 'BLUE_VENTA',
  ADD COLUMN IF NOT EXISTS "usdRateValue" DECIMAL(12,2),
  ADD COLUMN IF NOT EXISTS "eurRateValue" DECIMAL(12,2),
  ADD COLUMN IF NOT EXISTS "currencyRoundTo" INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS "currencyRateUpdatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "publicCurrencySwitcher" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'ARS',
  ADD COLUMN IF NOT EXISTS "foreignPrice" DECIMAL(12,2);
