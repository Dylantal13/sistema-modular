-- Red multi-sucursal 100% dinámica + aprobación obligatoria + código efímero de 2 minutos
ALTER TABLE "franchises" ADD COLUMN IF NOT EXISTS "inviteCodeExpiresAt" TIMESTAMP(3);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "franchiseJoinStatus" TEXT NOT NULL DEFAULT 'APPROVED';

-- Limpiar copias estáticas heredadas (masterProductId IS NOT NULL) del viejo esquema de sincronización manual
-- 1) Eliminar físicamente las copias que no tienen ítems de venta asociados
DELETE FROM "products"
WHERE "masterProductId" IS NOT NULL
  AND "id" NOT IN (SELECT DISTINCT "productId" FROM "sale_items" WHERE "productId" IS NOT NULL)
  AND "id" NOT IN (SELECT DISTINCT "productId" FROM "purchase_items" WHERE "productId" IS NOT NULL);

-- 2) Soft-delete a las copias que sí tuvieron ventas/compras históricas para preservar integridad referencial
UPDATE "products"
SET "isActive" = false, "deletedAt" = COALESCE("deletedAt", NOW())
WHERE "masterProductId" IS NOT NULL
  AND "deletedAt" IS NULL;
