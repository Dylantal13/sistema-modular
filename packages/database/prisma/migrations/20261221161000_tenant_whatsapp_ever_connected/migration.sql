-- Desbloqueo único y permanente de Tienda Online una vez que el comercio vincula WhatsApp al menos una vez
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "whatsappEverConnected" BOOLEAN NOT NULL DEFAULT false;

-- Marcar automáticamente a comercios que ya tenían avisos por WhatsApp activados
UPDATE "tenants"
SET "whatsappEverConnected" = true
WHERE "orderNotifyWhatsappEnabled" = true
  AND array_length("orderNotifyWhatsappPhones", 1) > 0;
