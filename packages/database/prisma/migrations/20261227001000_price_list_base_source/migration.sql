-- Permite calcular listas de precios sobre el precio de venta (PRICE) o sobre el costo unitario (COST)
ALTER TABLE "price_lists" ADD COLUMN IF NOT EXISTS "baseSource" TEXT NOT NULL DEFAULT 'PRICE';
