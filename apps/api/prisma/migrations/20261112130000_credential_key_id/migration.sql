-- The key a credential was sealed under. Existing rows keep NULL until the next start reseals them.
ALTER TABLE "Credential" ADD COLUMN "keyId" TEXT;
