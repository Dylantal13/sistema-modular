-- Add shared ticket printing settings on tenants
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "ticketPaperSize" TEXT NOT NULL DEFAULT '80mm',
  ADD COLUMN IF NOT EXISTS "ticketFooterText" TEXT DEFAULT '¡Gracias por tu compra!',
  ADD COLUMN IF NOT EXISTS "ticketAutoSavePdf" BOOLEAN NOT NULL DEFAULT false;
