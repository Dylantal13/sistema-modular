-- Visibilidad pública opcional de listas de precios (INTERNAL | PRIMARY | SECONDARY)
ALTER TABLE "price_lists" ADD COLUMN IF NOT EXISTS "publicVisibility" TEXT NOT NULL DEFAULT 'INTERNAL';
