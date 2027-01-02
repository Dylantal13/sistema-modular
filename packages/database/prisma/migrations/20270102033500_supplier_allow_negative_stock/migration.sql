-- Configuración de venta con stock negativo a nivel de proveedor (por defecto false)
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "allowNegativeStock" BOOLEAN NOT NULL DEFAULT false;
