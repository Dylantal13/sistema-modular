-- Additive composite indexes for supplier AP health alerts and default supplier lookups
CREATE INDEX IF NOT EXISTS "products_tenantId_defaultSupplierId_idx" ON "products"("tenantId", "defaultSupplierId");
CREATE INDEX IF NOT EXISTS "purchases_tenantId_paymentStatus_dueDate_idx" ON "purchases"("tenantId", "paymentStatus", "dueDate");
