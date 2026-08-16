-- Retired on 2026-08-17, when the 38 migrations were flattened into `migrations/0_init`.
-- Nothing runs this file: it sits outside `prisma/migrations`, which is the only path
-- Prisma reads. It is kept whole because a live suite runs the statement below as it
-- shipped rather than retyping it, and because the reasoning above the statement is the
-- record of a repair every database installed before that date has already had.
--
-- Was: prisma/migrations/20260803120000_transaction_search_text/migration.sql

-- The column a search reads: `label` and `note` folded down to no case and no accents,
-- so that typing `cafe` finds `Café`. See `transactionSearchText` in @badlen/shared, which
-- is what every write path calls and what the query path folds the reader's term with.
--
-- Added with a default so the existing rows get a value, then backfilled, then the default
-- dropped: the schema declares the column NOT NULL with no default on purpose, so a write
-- path that forgets it fails to compile instead of writing a row no search can find.
-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "searchText" TEXT NOT NULL DEFAULT '';

-- The backfill, in SQL and in this migration rather than in a script somebody has to
-- remember: a real database holds thousands of operations, and leaving them unfolded would
-- keep the search broken for exactly the data that matters.
--
-- The same three steps the TypeScript fold takes, in the same order: NFD splits an accented
-- letter into the letter and its mark, the mark is dropped, the rest is lowercased, and the
-- three ligatures that do not decompose are spelled out. `unaccent` would say this in one
-- call and is not available: `CREATE EXTENSION` needs superuser, which a self-hosted
-- instance on a managed Postgres does not have, so the fold has to be something the
-- application owns. `normalize()` is core Postgres (13 and up) and needs no extension.
--
-- Folded once over the joined text rather than once per column, which is the same answer:
-- every step is per character, and the newline keeps the two texts from touching.
--
-- One difference from the TypeScript, bounded and stated: `\p{M}` there drops every
-- combining mark Unicode has, while `[\u0300-\u036F]` here is the block canonical
-- decomposition produces for Latin, Greek and Cyrillic text, which is what a bank label
-- and a reader's note are written in. A label in a script whose marks live in another
-- block keeps its mark in this backfilled value, and comes out identical to the
-- TypeScript fold the first time the row is written again.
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
