-- Consentimiento legal (Ley 25.326 / Ley 24.240) registrado al momento del alta
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "acceptedTermsAt" TIMESTAMP(3);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "acceptedPrivacyAt" TIMESTAMP(3);
