-- Which regulated product a 'savings' account is, so its payment ceiling can be read.
-- Nullable and left null on every existing row: the ceiling is per product, and nothing
-- in this database says which product a passbook is.
ALTER TABLE "Account" ADD COLUMN "savingsProduct" TEXT;
