-- Add employeeAllowedModules column on tenants (default: POS + Inventario/Servicios + Carta QR)
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "employeeAllowedModules" TEXT[] NOT NULL DEFAULT ARRAY['hasPOS', 'mod:inventory', 'hasMenu']::TEXT[];
