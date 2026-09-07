-- What one account's gains are taxed at, when the reader says the ordinary case is not
-- theirs: the social levies, the income tax before the envelope's threshold, and the
-- income tax left once it is behind.
--
-- Additive and nothing else: three nullable columns, no default, no backfill. An existing
-- account comes out of this migration with all three null, which the application reads as
-- "the ordinary case" and estimates with the defaults in packages/shared/src/tax.ts --
-- never as a rate of zero.
--
-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "taxIncomePct" DECIMAL(9,4),
ADD COLUMN     "taxMaturedIncomePct" DECIMAL(9,4),
ADD COLUMN     "taxSocialPct" DECIMAL(9,4);
