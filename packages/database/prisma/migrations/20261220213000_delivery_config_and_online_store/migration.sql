-- Configuración de envíos a domicilio y metadatos de entrega/pago en pedidos online
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "deliveryConfig" JSONB;

ALTER TABLE "menu_orders"
  ADD COLUMN IF NOT EXISTS "deliveryFee" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "deliveryZone" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryNotes" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT,
  ADD COLUMN IF NOT EXISTS "mpOrderId" TEXT;
