-- Integración OAuth de Mercado Pago QR Dinámico por comercio (tokens cifrados)
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "mpUserId" TEXT;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "mpAccessTokenEnc" TEXT;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "mpRefreshTokenEnc" TEXT;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "mpTokenExpiresAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "mpConnectedAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "mpAccountEmail" TEXT;
