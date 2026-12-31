-- Renumerar pedidos correlativamente por comercio cuando existen números de pedido duplicados
WITH dup_tenants AS (
  SELECT DISTINCT "tenantId"
  FROM "menu_orders"
  GROUP BY "tenantId", "orderNumber"
  HAVING COUNT(*) > 1
),
ranked AS (
  SELECT
    mo."id",
    ROW_NUMBER() OVER (PARTITION BY mo."tenantId" ORDER BY mo."createdAt" ASC, mo."id" ASC) AS new_num
  FROM "menu_orders" mo
  INNER JOIN dup_tenants dt ON dt."tenantId" = mo."tenantId"
)
UPDATE "menu_orders" mo
SET "orderNumber" = r.new_num
FROM ranked r
WHERE mo."id" = r."id";
