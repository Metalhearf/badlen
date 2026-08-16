-- Retired on 2026-08-17, when the 38 migrations were flattened into `migrations/0_init`.
-- Nothing runs this file: it sits outside `prisma/migrations`, which is the only path
-- Prisma reads. It is kept whole because a live suite runs the statement below as it
-- shipped rather than retyping it, and because the reasoning above the statement is the
-- record of a repair every database installed before that date has already had.
--
-- Was: prisma/migrations/20260815090000_session_ip_unverifiable/migration.sql

-- Every address on a session recorded before this release was taken from the first hop of
-- `X-Forwarded-For`, which is the one entry of that chain nobody but the client writes. So
-- each of these values is one the party signing in was free to choose, the owner's own
-- address included, on the single screen built to notice a sign-in that is not theirs. The
-- code above no longer reads the header that way. These rows cannot be repaired: there is
-- nothing left anywhere to say which of them was observed and which was claimed.
--
-- They do not age out either, which is why a statement is needed rather than patience.
-- `AuthService.rotate` copies the stored address into the token it issues, so a session
-- that keeps refreshing carries whatever it was first recorded with for as long as it
-- lives, well past REFRESH_TOKEN_TTL_DAYS.
--
-- So the claim goes and the session stays. `ip` is nullable and the security screen already
-- omits the address when it is absent, so a row emptied here shows its device and its dates
-- and says nothing it cannot stand behind. Nothing else is touched: `revokedAt` is left
-- alone on purpose, because signing every reader out of every device on an update is a
-- larger cost than a blank field, and because the sessions themselves were never the
-- problem. Rows written from the moment this release runs carry an address the connection
-- or a declared proxy produced, and are not affected: this runs once, at deploy.
--
-- Rejected: keeping the values and marking them unverified beside each one. It would need a
-- column, a string in both locales and a new visual state, to preserve information whose
-- only property is that it cannot be trusted.
--
-- The `WHERE` is for time rather than correctness: on most databases every session is one
-- reader's own machine, and rewriting a row to the value it already holds costs a dead
-- tuple for nothing. `session-ip.live.test.ts` runs this statement as shipped against a
-- real PostgreSQL and holds it to emptying the address while leaving the session standing.
UPDATE "RefreshToken"
SET "ip" = NULL
WHERE "ip" IS NOT NULL;
