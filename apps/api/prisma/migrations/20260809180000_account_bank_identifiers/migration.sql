-- The IBAN and BIC an account may carry, both optional and both null on every row that
-- already exists: additive, so a database holding years of real transactions takes it
-- without touching a single one of them.
-- AlterTable
ALTER TABLE "Account" ADD COLUMN "iban" TEXT,
                      ADD COLUMN "bic" TEXT;
