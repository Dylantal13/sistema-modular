-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN "hasMenu" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "plans" ADD COLUMN "hasMenu" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "products" ADD COLUMN "imageUrl" TEXT;
ALTER TABLE "products" ADD COLUMN "menuTags" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "products" ADD COLUMN "featured" BOOLEAN NOT NULL DEFAULT false;

-- Enable hasMenu for existing PRO/ENTERPRISE subscriptions and plans by default
UPDATE "subscriptions" SET "hasMenu" = true WHERE "hasPOS" = true;
UPDATE "plans" SET "hasMenu" = true WHERE "hasPOS" = true;
