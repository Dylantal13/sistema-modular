-- Integración OAuth de Mercado Pago QR Dinámico por comercio (tokens cifrados)
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "mpUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "mpAccessTokenEnc" TEXT,
  ADD COLUMN IF NOT EXISTS "mpRefreshTokenEnc" TEXT,
  ADD COLUMN IF NOT EXISTS "mpTokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "mpConnectedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "mpAccountEmail" TEXT;
