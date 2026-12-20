-- Rebalancear precios de módulos del Plan Personalizado para que todos los módulos + base sumen exactamente $100.000/mes
UPDATE "platform_billing_config"
SET "pricingJson" = jsonb_set(
  COALESCE("pricingJson", '{}'::jsonb),
  '{modules}',
  '{
    "hasPOS": 6000,
    "hasCashRegister": 3000,
    "hasOnlineOrders": 4000,
    "hasTables": 4000,
    "hasHR": 7000,
    "hasBilling": 8000,
    "hasCRM": 4000,
    "hasCreditAccount": 3000,
    "hasAppointments": 4000,
    "hasSuppliers": 4000,
    "hasExpenses": 2500,
    "hasQuotes": 2500,
    "hasExpiry": 2500,
    "hasFinancialReports": 6000,
    "hasLiveDashboard": 4000,
    "hasWhatsapp": 6000,
    "hasAutoPurchases": 4000,
    "hasNotifications": 2500,
    "hasPaymentGateway": 4000,
    "hasEcommerce": 4000,
    "hasFranchise": 7000
  }'::jsonb,
  true
)
WHERE "id" = 'default' AND "pricingJson" IS NOT NULL;
