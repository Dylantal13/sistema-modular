-- Configuración de turnos online (intervalo entre turnos y capacidad simultánea por horario)
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "bookingConfig" JSONB;
