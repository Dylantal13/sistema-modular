-- Habilitar Pedidos (hasOnlineOrders) también en el Plan Inicial (BASIC)
UPDATE "subscriptions"
SET "hasOnlineOrders" = true
WHERE "plan" IN ('BASIC', 'PLUS', 'PRO')
  AND "hasOnlineOrders" = false;
