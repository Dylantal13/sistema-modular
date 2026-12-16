-- Multi-categorías por producto, etiqueta especial Promociones, etiquetas editables por comercio y tema claro/oscuro de Carta Pública
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "menuTheme" TEXT NOT NULL DEFAULT 'DARK',
  ADD COLUMN IF NOT EXISTS "menuPromoTitle" TEXT NOT NULL DEFAULT 'Promociones',
  ADD COLUMN IF NOT EXISTS "customProductTags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "extraCategoryIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "isPromo" BOOLEAN NOT NULL DEFAULT false;
