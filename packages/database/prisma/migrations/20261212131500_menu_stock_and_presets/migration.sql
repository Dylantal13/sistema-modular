-- AlterTable: Tenant preset de rubro
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "businessPreset" TEXT;

-- AlterTable: Product disponibilidad y stock numérico configurable en Carta Digital
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "isAvailable" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "trackMenuStock" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "menuStock" INTEGER;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "menuLowStockThreshold" INTEGER;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "allowNegativeMenuStock" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: MenuOrder control de descuento atómico de stock
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "stockDeducted" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: TableOrderItem control de descuento de stock por marcha
ALTER TABLE "table_order_items" ADD COLUMN IF NOT EXISTS "stockDeducted" BOOLEAN NOT NULL DEFAULT false;
