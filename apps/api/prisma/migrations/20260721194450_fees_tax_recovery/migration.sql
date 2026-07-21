-- AlterTable
ALTER TABLE "Holding" ADD COLUMN     "feesTotal" DECIMAL(38,2);

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "fee" DECIMAL(38,2),
ADD COLUMN     "tax" DECIMAL(38,2);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "recoveryCodes" TEXT[] DEFAULT ARRAY[]::TEXT[];
