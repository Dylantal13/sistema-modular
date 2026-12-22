-- Additive composite indexes for high-frequency multi-tenant POS, Cash Register & CRM queries
CREATE INDEX IF NOT EXISTS "products_tenantId_scope_isActive_deletedAt_idx" ON "products"("tenantId", "scope", "isActive", "deletedAt");
CREATE INDEX IF NOT EXISTS "cash_movements_cashRegisterId_idx" ON "cash_movements"("cashRegisterId");
CREATE INDEX IF NOT EXISTS "clients_tenantId_isActive_deletedAt_name_idx" ON "clients"("tenantId", "isActive", "deletedAt", "name");
