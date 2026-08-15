-- Three tables no code path has ever written, dropped.
--
-- `ImportBatch` and `StagedTransaction` arrived with the initial schema on 20 July 2026,
-- shaped for a two-step import: stage a file, review it row by row (`isDuplicate`,
-- `include`), then commit the batch or discard it. No route ever offered that. The import
-- that exists is one step, `POST /v1/import` writing canonical transactions straight into
-- `Transaction`, with `POST /v1/import/reconcile` as a dry run that keeps nothing between
-- the two calls. `MappingProfile` came the same day for the column mapping of a bank CSV,
-- and the API has never had a CSV route: the four import routes that might have filled it
-- were deleted on 31 July 2026 for having no caller, and none of them wrote it either.
--
-- So this drops nothing a reader owns, and the claim is checkable rather than asserted:
-- no `prisma.importBatch`, `prisma.stagedTransaction` or `prisma.mappingProfile` write
-- exists anywhere in `apps` or `packages`, which is what `import/import.service.test.ts`
-- held until tonight. The `DELETE` before each `DROP` is belt and braces for an instance
-- that somehow holds a row, so the count lands in the server log rather than in a silent
-- table drop, and it costs one sequential scan of an empty table.
--
-- The order is the foreign keys': the staged rows point at their batch, so they go first.
-- Dropping a table takes its indexes and its constraints with it, which is why none is
-- named here.
--
-- Rejected: keeping them empty until an import screen exists. A table that is declared,
-- migrated and never written is read by everyone who opens the schema and serves nobody,
-- and the day a staging area is wanted its shape follows the screen that needs it rather
-- than a guess made a month before.
DELETE FROM "StagedTransaction";
DELETE FROM "ImportBatch";
DELETE FROM "MappingProfile";

DROP TABLE "StagedTransaction";
DROP TABLE "ImportBatch";
DROP TABLE "MappingProfile";
