-- Agregar configuración de correos automatizados (Zippin / Envíopack) en comercios
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "shippingProviderConfig" JSONB;

-- Agregar seguimiento de envíos (correo, servicio, guía, ID externo y etiqueta PDF) en pedidos online
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "shippingCarrier" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "shippingServiceName" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "trackingNumber" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "shippingExternalId" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "shippingLabelUrl" TEXT;

-- Limpiar nombre residual de la demo vieja "Ferretería El Tornillo"
UPDATE "tenants"
SET "name" = 'Comercio & Servicios Demo'
WHERE "slug" = 'demo-ferreteria'
  AND ("name" = 'Ferretería El Tornillo' OR "name" = 'Ferretería Demo');
