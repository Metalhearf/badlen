-- The annual platform fee may be a percentage of the account's value; the per-operation
-- fee goes, since the commissions actually paid are typed on each order.
ALTER TABLE "Account" DROP COLUMN "platformFeePerOperation",
ADD COLUMN     "platformFeeAnnualPct" DECIMAL(9,4);
