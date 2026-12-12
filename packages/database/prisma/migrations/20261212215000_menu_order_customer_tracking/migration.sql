-- AlterTable: agregar teléfono y dirección del cliente a menu_orders para tracking y avisos WhatsApp
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "customerPhone" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "deliveryAddress" TEXT;
