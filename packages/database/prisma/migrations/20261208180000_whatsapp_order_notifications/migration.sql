-- AlterTable: Tenant WhatsApp order notification bot settings
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "orderNotifyWhatsappEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "orderNotifyWhatsappPhones" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
