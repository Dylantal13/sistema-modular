-- Migration: 20261211210000_mesas_multicaja_hr_franchise
-- Idempotent migration for Franchise hierarchy, Multi-Cashier, Table Management, HR/Payroll, RBAC & UI Mode

-- 1. Extend Role enum with FRANCHISE_ADMIN
DO $$ BEGIN
  ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'FRANCHISE_ADMIN';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Franchises table
CREATE TABLE IF NOT EXISTS "franchises" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "royaltyPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "allowBranchPriceOverride" BOOLEAN NOT NULL DEFAULT false,
  "allowBranchStockOverride" BOOLEAN NOT NULL DEFAULT true,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "franchises_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "franchises_slug_key" ON "franchises"("slug");

-- 3. Extend tenants
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "franchiseId" TEXT;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "branchCode" TEXT;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "isHeadquarters" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "tenants_franchiseId_idx" ON "tenants"("franchiseId");
DO $$ BEGIN
  ALTER TABLE "tenants" ADD CONSTRAINT "tenants_franchiseId_fkey"
    FOREIGN KEY ("franchiseId") REFERENCES "franchises"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 4. Extend users (RBAC permissions, uiMode, franchiseId)
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "permissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "uiMode" TEXT NOT NULL DEFAULT 'STANDARD';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "franchiseId" TEXT;
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_franchiseId_fkey"
    FOREIGN KEY ("franchiseId") REFERENCES "franchises"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5. Extend subscriptions & plans feature flags
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "hasTables" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "hasHR" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "hasFranchise" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "plans" ADD COLUMN IF NOT EXISTS "hasTables" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "plans" ADD COLUMN IF NOT EXISTS "hasHR" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "plans" ADD COLUMN IF NOT EXISTS "hasFranchise" BOOLEAN NOT NULL DEFAULT false;

-- Backfill existing active subscriptions according to their plan tier
UPDATE "subscriptions" SET "hasTables" = true WHERE "plan" IN ('BASIC', 'PLUS', 'PRO', 'ENTERPRISE') AND "hasMenu" = true;
UPDATE "subscriptions" SET "hasHR" = true WHERE "plan" IN ('PLUS', 'PRO', 'ENTERPRISE');
UPDATE "subscriptions" SET "hasFranchise" = true WHERE "plan" IN ('PRO', 'ENTERPRISE');

-- 6. Extend products for franchise catalog sync
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "masterProductId" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "priceLockedByHq" BOOLEAN NOT NULL DEFAULT false;

-- 7. Multi-Cashier: cash_terminals + extend cash_registers & sales
CREATE TABLE IF NOT EXISTS "cash_terminals" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cash_terminals_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "cash_terminals_tenantId_name_key" ON "cash_terminals"("tenantId", "name");
CREATE INDEX IF NOT EXISTS "cash_terminals_tenantId_isActive_idx" ON "cash_terminals"("tenantId", "isActive");
DO $$ BEGIN
  ALTER TABLE "cash_terminals" ADD CONSTRAINT "cash_terminals_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "cash_registers" ADD COLUMN IF NOT EXISTS "terminalId" TEXT;
ALTER TABLE "cash_registers" ADD COLUMN IF NOT EXISTS "terminalName" TEXT NOT NULL DEFAULT 'Caja Principal';
CREATE INDEX IF NOT EXISTS "cash_registers_tenantId_status_idx" ON "cash_registers"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "cash_registers_tenantId_terminalId_status_idx" ON "cash_registers"("tenantId", "terminalId", "status");
DO $$ BEGIN
  ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_terminalId_fkey"
    FOREIGN KEY ("terminalId") REFERENCES "cash_terminals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 8. Table Management: floor_zones, restaurant_tables, table_sessions, table_order_items
CREATE TABLE IF NOT EXISTS "floor_zones" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "width" INTEGER NOT NULL DEFAULT 900,
  "height" INTEGER NOT NULL DEFAULT 560,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "floor_zones_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "floor_zones_tenantId_name_key" ON "floor_zones"("tenantId", "name");
CREATE INDEX IF NOT EXISTS "floor_zones_tenantId_sortOrder_idx" ON "floor_zones"("tenantId", "sortOrder");
DO $$ BEGIN
  ALTER TABLE "floor_zones" ADD CONSTRAINT "floor_zones_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "restaurant_tables" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "zoneId" TEXT NOT NULL,
  "number" TEXT NOT NULL,
  "label" TEXT,
  "capacity" INTEGER NOT NULL DEFAULT 4,
  "shape" TEXT NOT NULL DEFAULT 'SQUARE',
  "posX" INTEGER NOT NULL DEFAULT 40,
  "posY" INTEGER NOT NULL DEFAULT 40,
  "width" INTEGER NOT NULL DEFAULT 96,
  "height" INTEGER NOT NULL DEFAULT 96,
  "status" TEXT NOT NULL DEFAULT 'FREE',
  "reservedFor" TEXT,
  "reservedAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "restaurant_tables_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "restaurant_tables_tenantId_number_key" ON "restaurant_tables"("tenantId", "number");
CREATE INDEX IF NOT EXISTS "restaurant_tables_tenantId_zoneId_isActive_idx" ON "restaurant_tables"("tenantId", "zoneId", "isActive");
DO $$ BEGIN
  ALTER TABLE "restaurant_tables" ADD CONSTRAINT "restaurant_tables_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "restaurant_tables" ADD CONSTRAINT "restaurant_tables_zoneId_fkey"
    FOREIGN KEY ("zoneId") REFERENCES "floor_zones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "table_sessions" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "tableId" TEXT NOT NULL,
  "waiterId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "guestsCount" INTEGER NOT NULL DEFAULT 2,
  "mergedTableIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "notes" TEXT,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "table_sessions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "table_sessions_tenantId_status_idx" ON "table_sessions"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "table_sessions_tableId_status_idx" ON "table_sessions"("tableId", "status");
DO $$ BEGIN
  ALTER TABLE "table_sessions" ADD CONSTRAINT "table_sessions_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "table_sessions" ADD CONSTRAINT "table_sessions_tableId_fkey"
    FOREIGN KEY ("tableId") REFERENCES "restaurant_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "table_sessions" ADD CONSTRAINT "table_sessions_waiterId_fkey"
    FOREIGN KEY ("waiterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "table_order_items" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "productId" TEXT,
  "name" TEXT NOT NULL,
  "unitPrice" DECIMAL(10,2) NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "notes" TEXT,
  "courseBatch" INTEGER NOT NULL DEFAULT 1,
  "kdsStatus" TEXT NOT NULL DEFAULT 'DRAFT',
  "menuOrderId" TEXT,
  "splitGroup" TEXT,
  "isPaid" BOOLEAN NOT NULL DEFAULT false,
  "sentAt" TIMESTAMP(3),
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "table_order_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "table_order_items_sessionId_kdsStatus_idx" ON "table_order_items"("sessionId", "kdsStatus");
DO $$ BEGIN
  ALTER TABLE "table_order_items" ADD CONSTRAINT "table_order_items_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "table_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Link sales & menu_orders to cash_registers and table_sessions
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "cashRegisterId" TEXT;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "tableSessionId" TEXT;
CREATE INDEX IF NOT EXISTS "sales_tenantId_cashRegisterId_idx" ON "sales"("tenantId", "cashRegisterId");
DO $$ BEGIN
  ALTER TABLE "sales" ADD CONSTRAINT "sales_cashRegisterId_fkey"
    FOREIGN KEY ("cashRegisterId") REFERENCES "cash_registers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "sales" ADD CONSTRAINT "sales_tableSessionId_fkey"
    FOREIGN KEY ("tableSessionId") REFERENCES "table_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "tableId" TEXT;
ALTER TABLE "menu_orders" ADD COLUMN IF NOT EXISTS "tableSessionId" TEXT;
CREATE INDEX IF NOT EXISTS "menu_orders_tenantId_tableSessionId_idx" ON "menu_orders"("tenantId", "tableSessionId");
DO $$ BEGIN
  ALTER TABLE "menu_orders" ADD CONSTRAINT "menu_orders_tableId_fkey"
    FOREIGN KEY ("tableId") REFERENCES "restaurant_tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "menu_orders" ADD CONSTRAINT "menu_orders_tableSessionId_fkey"
    FOREIGN KEY ("tableSessionId") REFERENCES "table_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 9. HR & Payroll tables
CREATE TABLE IF NOT EXISTS "employee_profiles" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "legajo" TEXT,
  "cuil" TEXT,
  "jobCategory" TEXT NOT NULL DEFAULT 'General',
  "contractType" TEXT NOT NULL DEFAULT 'FULL_TIME',
  "payType" TEXT NOT NULL DEFAULT 'FIXED',
  "baseSalary" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "hourlyRate" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "overtimeMultiplier" DECIMAL(4,2) NOT NULL DEFAULT 1.5,
  "commissionPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "tipWeight" DECIMAL(4,2) NOT NULL DEFAULT 1,
  "hireDate" TIMESTAMP(3),
  "bankCbu" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "employee_profiles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "employee_profiles_userId_key" ON "employee_profiles"("userId");
CREATE INDEX IF NOT EXISTS "employee_profiles_tenantId_idx" ON "employee_profiles"("tenantId");
DO $$ BEGIN
  ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "attendance_logs" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "clockIn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "clockOut" TIMESTAMP(3),
  "breakMinutes" INTEGER NOT NULL DEFAULT 0,
  "regularHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "overtimeHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "isDayOff" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "attendance_logs_tenantId_userId_clockIn_idx" ON "attendance_logs"("tenantId", "userId", "clockIn");
DO $$ BEGIN
  ALTER TABLE "attendance_logs" ADD CONSTRAINT "attendance_logs_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "attendance_logs" ADD CONSTRAINT "attendance_logs_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "payroll_tax_rules" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'EMPLOYEE_DEDUCTION',
  "ratePercent" DECIMAL(5,2) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payroll_tax_rules_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_tax_rules_tenantId_name_key" ON "payroll_tax_rules"("tenantId", "name");
CREATE INDEX IF NOT EXISTS "payroll_tax_rules_tenantId_isActive_idx" ON "payroll_tax_rules"("tenantId", "isActive");
DO $$ BEGIN
  ALTER TABLE "payroll_tax_rules" ADD CONSTRAINT "payroll_tax_rules_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "payroll_periods" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "periodLabel" TEXT NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "totalGross" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalDeductions" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalEmployer" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalNet" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "expenseId" TEXT,
  "notes" TEXT,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payroll_periods_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_periods_tenantId_periodLabel_key" ON "payroll_periods"("tenantId", "periodLabel");
CREATE INDEX IF NOT EXISTS "payroll_periods_tenantId_status_idx" ON "payroll_periods"("tenantId", "status");
DO $$ BEGIN
  ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "payroll_entries" (
  "id" TEXT NOT NULL,
  "periodId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "regularHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "overtimeHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "basePay" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "overtimePay" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "salesTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "commissionPay" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "tipsPay" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "grossPay" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "employeeDeductions" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "employerTaxes" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "netPay" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "taxBreakdown" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payroll_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_entries_periodId_userId_key" ON "payroll_entries"("periodId", "userId");
DO $$ BEGIN
  ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_periodId_fkey"
    FOREIGN KEY ("periodId") REFERENCES "payroll_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
