-- What the reader says they have paid into a capped envelope, and the day they said it.
-- Both null on every row that already exists, and null is the answer the screens draw as
-- "unknown": nothing here is derived from the orders or the operations already stored,
-- because a buy order is not a payment and this application has no way to tell the two
-- apart. Additive, so a database holding years of real transactions takes it without a
-- single row being read.
-- AlterTable
ALTER TABLE "Account" ADD COLUMN "contributionsEur" DECIMAL(38,2),
                      ADD COLUMN "contributionsStatedAt" TIMESTAMP(3);
