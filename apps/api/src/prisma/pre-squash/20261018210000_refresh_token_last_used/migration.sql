-- When a session was last renewed, so the sessions screen can tell a session opened
-- minutes ago from one kept alive for weeks. Null on every existing row and on a session
-- that has not been renewed yet: `createdAt` is what the screen falls back to.
ALTER TABLE "RefreshToken" ADD COLUMN "lastUsedAt" TIMESTAMP(3);
