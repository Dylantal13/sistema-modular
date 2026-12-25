-- Adjunto opcional de factura de compra (imagen o PDF)
ALTER TABLE "purchases"
  ADD COLUMN IF NOT EXISTS "invoiceFileUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "invoiceFileName" TEXT;
