-- Add user profile avatar URL / base64 cropped image
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT;
