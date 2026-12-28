-- CreateIndex: índice compuesto para consultas FEFO/FIFO y lotes activos en POS e Inventario (idempotente)
CREATE INDEX IF NOT EXISTS "purchase_items_productId_isDepleted_expiryDate_idx"
  ON "purchase_items" ("productId", "isDepleted", "expiryDate");
