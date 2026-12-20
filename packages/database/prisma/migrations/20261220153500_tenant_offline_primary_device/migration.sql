-- Equipo principal autorizado para operar sin conexión (Fase 2 PWA / contingencia)
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "offlinePrimaryDeviceId" TEXT;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "offlinePrimaryDeviceName" TEXT;
