-- Módulo centralizado de Billeteras / Medios de Pago (multi-cuenta por proveedor, una activa por proveedor)
CREATE TABLE IF NOT EXISTS "wallet_accounts" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "accountIdentifier" TEXT,
  "credentialsEnc" TEXT,
  "config" JSONB,
  "lastConnectedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "wallet_accounts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "wallet_accounts_tenantId_provider_idx" ON "wallet_accounts"("tenantId", "provider");
CREATE INDEX IF NOT EXISTS "wallet_accounts_tenantId_provider_isActive_idx" ON "wallet_accounts"("tenantId", "provider", "isActive");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wallet_accounts_tenantId_fkey') THEN
    ALTER TABLE "wallet_accounts" ADD CONSTRAINT "wallet_accounts_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
