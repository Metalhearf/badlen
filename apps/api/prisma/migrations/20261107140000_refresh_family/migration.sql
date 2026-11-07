-- The first row of the session a refresh token belongs to, so a spent token presented again ends
-- the session it was renewed into. Rows already open keep NULL and stand for their own session.
ALTER TABLE "RefreshToken" ADD COLUMN "familyId" TEXT;
