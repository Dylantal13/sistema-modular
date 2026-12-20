-- Equipo principal autorizado para operar sin conexión (Fase 2 PWA / contingencia)
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "offlinePrimaryDeviceId" TEXT,
  ADD COLUMN IF NOT EXISTS "offlinePrimaryDeviceName" TEXT;
