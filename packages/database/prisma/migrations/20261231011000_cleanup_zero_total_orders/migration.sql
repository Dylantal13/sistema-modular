-- Eliminar pedidos bugueados con monto $0 sin venta asociada y sus paradas vinculadas
DELETE FROM "delivery_route_stops"
WHERE "orderId" IN (
  SELECT "id" FROM "menu_orders" WHERE "total" <= 0 AND "saleId" IS NULL
);

DELETE FROM "menu_orders"
WHERE "total" <= 0 AND "saleId" IS NULL;
