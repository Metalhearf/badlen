-- The avatar a reader picks: two nullable columns, null being the initial as before. Dropped to undo it.
ALTER TABLE "User" ADD COLUMN "avatarIcon" TEXT,
ADD COLUMN "avatarColor" TEXT;
