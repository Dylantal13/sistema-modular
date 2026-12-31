-- Eliminar ventas en $0 sin CAE (filtradas antes del bloqueo) junto con su cola ARCA, pagos, ítems y documentos
DELETE FROM "billing_queue_items"
WHERE "saleId" IN (
  SELECT "id" FROM "sales" WHERE "total" <= 0 AND "cae" IS NULL
);

DELETE FROM "sale_documents"
WHERE "saleId" IN (
  SELECT "id" FROM "sales" WHERE "total" <= 0 AND "cae" IS NULL
);

DELETE FROM "sale_payments"
WHERE "saleId" IN (
  SELECT "id" FROM "sales" WHERE "total" <= 0 AND "cae" IS NULL
);

DELETE FROM "sale_items"
WHERE "saleId" IN (
  SELECT "id" FROM "sales" WHERE "total" <= 0 AND "cae" IS NULL
);

UPDATE "menu_orders"
SET "saleId" = NULL
WHERE "saleId" IN (
  SELECT "id" FROM "sales" WHERE "total" <= 0 AND "cae" IS NULL
);

DELETE FROM "sales"
WHERE "total" <= 0 AND "cae" IS NULL;

-- También limpiar pedidos en $0 que hayan quedado huérfanos sin venta
DELETE FROM "delivery_route_stops"
WHERE "orderId" IN (
  SELECT "id" FROM "menu_orders" WHERE "total" <= 0 AND "saleId" IS NULL
);

DELETE FROM "menu_orders"
WHERE "total" <= 0 AND "saleId" IS NULL;
