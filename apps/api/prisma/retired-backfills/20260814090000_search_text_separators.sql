-- Retired on 2026-08-17, when the 38 migrations were flattened into `migrations/0_init`.
-- Prisma never reads this path; a live suite runs the statement below as it shipped.
--
-- Was: prisma/migrations/20260814090000_search_text_separators/migration.sql

-- `foldForSearch` gained a fourth step: the hyphen and the two apostrophes fold to a
-- space, so that `assurance vie` finds `ASSURANCE-VIE`. Stored rows do not refold
-- themselves, so without this statement the new terms would find nothing in old data.
--
-- A character map over the stored value is equivalent to a full refold only because the
-- new step is the last one and the first three never produce or consume these
-- characters. `search-fold.live.test.ts` holds the result against `transactionSearchText`.
UPDATE "Transaction"
SET "searchText" = translate("searchText", E'-\'’', '   ')
WHERE "searchText" ~ E'[-\'’]';
