-- Add employeeAllowedModules column on Tenant (default: POS + Inventario/Servicios + Carta QR)
ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "employeeAllowedModules" TEXT[] NOT NULL DEFAULT ARRAY['hasPOS', 'mod:inventory', 'hasMenu']::TEXT[];
