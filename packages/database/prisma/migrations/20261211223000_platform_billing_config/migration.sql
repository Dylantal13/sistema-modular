-- Migration: 20261211223000_platform_billing_config
CREATE TABLE IF NOT EXISTS "platform_billing_config" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "alias" TEXT NOT NULL DEFAULT 'helmdevs',
  "holder" TEXT NOT NULL DEFAULT 'Thiago Manuel Molina',
  "bank" TEXT NOT NULL DEFAULT 'Brubank',
  "cbu" TEXT DEFAULT '1430001713051574620015',
  "instructions" TEXT DEFAULT 'Realizá la transferencia al alias indicado y subí el comprobante (imagen o PDF) para obtener acceso inmediato.',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_billing_config_pkey" PRIMARY KEY ("id")
);

INSERT INTO "platform_billing_config" ("id", "alias", "holder", "bank", "cbu", "instructions", "updatedAt")
VALUES (
  'default',
  'helmdevs',
  'Thiago Manuel Molina',
  'Brubank',
  '1430001713051574620015',
  'Realizá la transferencia al alias indicado y subí el comprobante (imagen o PDF) para obtener acceso inmediato.',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;
