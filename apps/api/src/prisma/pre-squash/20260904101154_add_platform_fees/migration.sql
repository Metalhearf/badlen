-- What the reader declares their platform takes for holding an account: a flat amount per
-- year and a flat amount per operation, both in euros.
--
-- Additive and nothing else: two nullable columns, no default, no backfill. An existing
-- account comes out of this migration with both null, which is what the application reads
-- as "the reader has not told us" -- never as "this platform charges nothing".
--
-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "platformFeeAnnual" DECIMAL(38,2),
ADD COLUMN     "platformFeePerOperation" DECIMAL(38,2);
