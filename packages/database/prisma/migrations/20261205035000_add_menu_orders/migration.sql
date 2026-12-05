-- CreateTable
CREATE TABLE "menu_orders" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orderNumber" INTEGER NOT NULL,
    "tableNumber" TEXT,
    "customerName" TEXT,
    "orderType" TEXT NOT NULL DEFAULT 'TABLE',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "items" JSONB NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "notes" TEXT,
    "saleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menu_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "menu_orders_tenantId_status_createdAt_idx" ON "menu_orders"("tenantId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "menu_orders" ADD CONSTRAINT "menu_orders_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
