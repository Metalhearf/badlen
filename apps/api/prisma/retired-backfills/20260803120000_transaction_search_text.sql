-- Retired on 2026-08-17, when the 38 migrations were flattened into `migrations/0_init`.
-- Prisma never reads this path; a live suite runs the statement below as it shipped.
--
-- Was: prisma/migrations/20260803120000_transaction_search_text/migration.sql

-- The column a search reads: `label` and `note` folded down to no case and no accents,
-- so that typing `cafe` finds `Café`. See `transactionSearchText` in @badlen/shared.
-- The default is dropped after the backfill so a write path that forgets the column
-- fails to compile.
-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "searchText" TEXT NOT NULL DEFAULT '';

-- The same steps as the TypeScript fold, in the same order: NFD, drop the marks,
-- lowercase, spell out the three ligatures that do not decompose. Not `unaccent`:
-- `CREATE EXTENSION` needs superuser, which a managed Postgres does not grant.
--
-- `[̀-ͯ]` covers the marks of Latin, Greek and Cyrillic text, narrower than
-- `\p{M}` in TypeScript; a row in another script matches the TypeScript fold the next
-- time it is written.
UPDATE "Transaction"
SET "searchText" = replace(
      replace(
        replace(
          lower(
            regexp_replace(
              normalize("label" || COALESCE(E'\n' || NULLIF("note", ''), ''), NFD),
              E'[\u0300-\u036F]',
              '',
              'g'
            )
          ),
          'œ', 'oe'
        ),
        'æ', 'ae'
      ),
      'ß', 'ss'
    );

ALTER TABLE "Transaction" ALTER COLUMN "searchText" DROP DEFAULT;
