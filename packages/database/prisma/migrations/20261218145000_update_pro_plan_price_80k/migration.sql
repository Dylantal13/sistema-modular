-- Actualiza dinámicamente el precio del Plan Pro a $80.000/mes ($64.000/mes anual) en SuperAdmin y tabla de planes
UPDATE "plans"
SET "monthlyPrice" = 80000,
    "annualPrice" = 64000,
    "updatedAt" = NOW()
WHERE UPPER(TRIM("name")) IN ('PRO', 'PLAN PRO');

UPDATE "platform_billing_configs"
SET "pricingJson" = jsonb_set(
      COALESCE("pricingJson", '{"plans":{},"modules":{}}'::jsonb),
      '{plans,PRO}',
      '80000'::jsonb,
      true
    ),
    "updatedAt" = NOW()
WHERE "id" = 'default'
  AND "pricingJson" IS NOT NULL;
