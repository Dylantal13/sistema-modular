-- Persistente: revocación de JWTs emitidos antes de un cambio o reset de contraseña
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "tokenRevokedBefore" TIMESTAMP(3);
