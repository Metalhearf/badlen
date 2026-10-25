-- Retired on 2026-08-17, when the 38 migrations were flattened into `migrations/0_init`.
-- Prisma never reads this path; a live suite runs the statement below as it shipped.
--
-- Was: prisma/migrations/20260815090000_session_ip_unverifiable/migration.sql

-- Every address on a session recorded before this release was taken from the first hop of
-- `X-Forwarded-For`, which the client writes, and nothing says which ones were real.
-- They would not age out: `AuthService.rotate` copies the stored address into each new
-- token. `revokedAt` is left alone so nobody is signed out by an update.
-- `session-ip.live.test.ts` runs this statement as shipped.
UPDATE "RefreshToken"
SET "ip" = NULL
WHERE "ip" IS NOT NULL;
