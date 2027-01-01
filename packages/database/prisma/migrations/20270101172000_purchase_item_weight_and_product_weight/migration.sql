-- Peso total comprado (opcional) en ítems de compra y seguimiento de stock en kg para piezas pesables
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "stockWeightKg" DECIMAL(12, 3);
ALTER TABLE "purchase_items" ADD COLUMN IF NOT EXISTS "weightKg" DECIMAL(12, 3);
