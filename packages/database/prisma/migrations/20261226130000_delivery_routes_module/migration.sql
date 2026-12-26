-- Add hasRoutes feature flag to subscriptions and plans (idempotent)
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "hasRoutes" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "plans" ADD COLUMN IF NOT EXISTS "hasRoutes" BOOLEAN NOT NULL DEFAULT false;

-- Enable hasRoutes on existing PRO plans by default
UPDATE "plans" SET "hasRoutes" = true WHERE UPPER("name") LIKE '%PRO%';
UPDATE "subscriptions" SET "hasRoutes" = true WHERE "plan" = 'PRO';

-- Create delivery_routes table
CREATE TABLE IF NOT EXISTS "delivery_routes" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scheduledDate" TIMESTAMP(3),
    "isTemplate" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "assignedUserId" TEXT,
    "assignedName" TEXT,
    "priceListId" TEXT,
    "priceListName" TEXT,
    "originAddress" TEXT,
    "originLat" DOUBLE PRECISION,
    "originLng" DOUBLE PRECISION,
    "notes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "delivery_routes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "delivery_routes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "delivery_routes_tenantId_createdAt_idx" ON "delivery_routes"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "delivery_routes_tenantId_status_idx" ON "delivery_routes"("tenantId", "status");

-- Create delivery_route_stops table
CREATE TABLE IF NOT EXISTS "delivery_route_stops" (
    "id" TEXT NOT NULL,
    "routeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "stopType" TEXT NOT NULL DEFAULT 'DELIVERY',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "clientId" TEXT,
    "orderId" TEXT,
    "priceListId" TEXT,
    "priceListName" TEXT,
    "label" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "phone" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "amountToCollect" DECIMAL(12,2),
    "notes" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "delivery_route_stops_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "delivery_route_stops_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "delivery_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "delivery_route_stops_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "delivery_route_stops_routeId_sortOrder_idx" ON "delivery_route_stops"("routeId", "sortOrder");
CREATE INDEX IF NOT EXISTS "delivery_route_stops_tenantId_orderId_idx" ON "delivery_route_stops"("tenantId", "orderId");
