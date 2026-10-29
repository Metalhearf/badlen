-- How long the relay waits without a sign of life, chosen by the reader among 60, 90 and 180 days.
-- Additive: one column whose default keeps every existing relay on 90, dropped to undo it.
ALTER TABLE "Relay" ADD COLUMN "silenceDays" INTEGER NOT NULL DEFAULT 90;
