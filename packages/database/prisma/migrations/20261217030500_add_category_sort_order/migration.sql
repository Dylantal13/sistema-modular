-- Add sortOrder to categories for drag-and-drop ordering in Carta Digital
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;
