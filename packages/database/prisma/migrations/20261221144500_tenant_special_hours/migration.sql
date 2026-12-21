-- Feriados y horarios especiales por fecha puntual (YYYY-MM-DD)
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "specialHours" JSONB;
