-- Permitir turnos sin servicio obligatorio (serviceId opcional)
ALTER TABLE "appointments"
  ALTER COLUMN "serviceId" DROP NOT NULL;
