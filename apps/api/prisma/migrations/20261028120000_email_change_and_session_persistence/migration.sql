-- An email change waits for the new address to be proved, and a session remembers whether
-- its reader asked to be remembered. Existing sessions keep the dated cookie they have.
ALTER TABLE "User" ADD COLUMN "pendingEmail" TEXT,
ADD COLUMN "emailTokenHash" TEXT,
ADD COLUMN "emailTokenExpiresAt" TIMESTAMP(3);
ALTER TABLE "RefreshToken" ADD COLUMN "persistent" BOOLEAN NOT NULL DEFAULT true;
