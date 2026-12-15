-- Agregar flag de asistente de configuración inicial en tenants
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false;

-- Marcar comercios ya existentes como completados para no interrumpir a cuentas actuales ni demos
UPDATE "tenants"
SET "onboardingCompleted" = true
WHERE "onboardingCompleted" = false;
