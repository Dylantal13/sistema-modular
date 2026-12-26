-- Registrar confirmación de conexión real contra ARCA antes de habilitar emisión fiscal
ALTER TABLE "afip_configs"
  ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3);
