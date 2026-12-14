-- Add ticket print/PDF tracking and cancellation metadata on menu_orders
ALTER TABLE "menu_orders"
  ADD COLUMN IF NOT EXISTS "ticketPrintCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "ticketPrintedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "ticketPdfSaved" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "ticketPdfFileName" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelledByName" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelReason" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3);
