-- Control interno opcional del proveedor desde su portal público
ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "supplierConfirmedAt" TIMESTAMP(3);
