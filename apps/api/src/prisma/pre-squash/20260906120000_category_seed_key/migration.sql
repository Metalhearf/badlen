-- Which category of the default tree a row is, independently of what the reader has
-- since renamed it to.
--
-- The 84 rules of the keyword ruleset used to name their target by its French label, so
-- renaming `Logement` cut the link and the catch-up made a second `Logement` beside the
-- renamed one and filled it: the reader asked for a rename and got a duplicate.
--
-- Additive and nothing else: one nullable column and one index, no default and no
-- backfill. Every existing row comes out of this migration with `seedKey` null, and null
-- means "not established yet" and never "made by the reader". Establishing it is
-- `adoptSeedKeys` (apps/api/src/categories/seed-keys.ts), which runs on the first read
-- of the categories and before the catch-up files anything: it recognizes a parent by
-- its name, a parent the reader has renamed by the children still hanging under it, and
-- a child by its name under a parent it has recognized. Written there and not here
-- because that same rule has to answer for a restored backup too, and this whole change
-- is about a rule that had two implementations which disagreed.
--
-- Reversible in the full sense, and that is why the backfill can live outside: a key is
-- derived from the tree, never entered by anyone. Dropping this column loses nothing of
-- the reader's, and adding it back fills it in again from the same evidence.
--
-- The unique index is per user, and PostgreSQL never compares two NULLs equal, so it
-- binds the rows that carry a key and leaves every category the reader made themselves
-- free of it.
--
-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "seedKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Category_userId_seedKey_key" ON "Category"("userId", "seedKey");
