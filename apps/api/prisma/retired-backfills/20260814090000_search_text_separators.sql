-- Retired on 2026-08-17, when the 38 migrations were flattened into `migrations/0_init`.
-- Nothing runs this file: it sits outside `prisma/migrations`, which is the only path
-- Prisma reads. It is kept whole because a live suite runs the statement below as it
-- shipped rather than retyping it, and because the reasoning above the statement is the
-- record of a repair every database installed before that date has already had.
--
-- Was: prisma/migrations/20260814090000_search_text_separators/migration.sql

-- `foldForSearch` gained a fourth step: the hyphen and the two apostrophes fold to a
-- space, so that `assurance vie` finds `ASSURANCE-VIE` and `d'equipe` finds `d equipe`.
-- The query path folds the reader's term with the new rules from the moment the new code
-- runs; the `searchText` column does not fold itself. Without this statement every row
-- already in a database keeps the old spelling, and the two sides of the comparison
-- disagree exactly on the terms this change was made to answer: a search that used to
-- work would keep working, and the new one would find nothing, silently, on the only data
-- that matters, which is the data somebody already has.
--
-- The repair is a character map and not a recomputation, and that is the whole reason the
-- new step is the last one in the function. The first three steps neither produce nor
-- consume a hyphen or an apostrophe, so applying the fourth step to an already-folded
-- value gives the same answer as folding `label` and `note` again from scratch. No
-- `normalize()`, no regexp, no second copy of the ligature table to drift from the one in
-- the migration that created the column: one `translate()` over the stored text, which
-- also keeps this correct for a self-hoster whose rows were written by the code rather
-- than by that backfill.
--
-- `translate` maps character to character and preserves length, which is what makes the
-- change safe in the other direction too: a term that matched before still matches, since
-- both sides of the `LIKE` get the same per-character map. `search-fold.live.test.ts`
-- runs both backfills in order against a real PostgreSQL and holds the result against
-- `transactionSearchText` character for character.
--
-- The `WHERE` is not an optimisation of correctness but of time: on a real database most
-- labels carry no separator at all, and rewriting a row to the value it already holds
-- costs a dead tuple for nothing.
UPDATE "Transaction"
SET "searchText" = translate("searchText", E'-\'’', '   ')
WHERE "searchText" ~ E'[-\'’]';
