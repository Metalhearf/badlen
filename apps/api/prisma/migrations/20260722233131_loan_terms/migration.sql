-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "linkedAccountId" TEXT,
ADD COLUMN     "loanOriginalPrincipal" DECIMAL(38,2),
ADD COLUMN     "loanRatePct" DECIMAL(9,4),
ADD COLUMN     "loanTermMonths" INTEGER;
