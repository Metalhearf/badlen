-- The letter to the reader's relatives: one row per reader, and a flag on each account
-- saying whether the letter lists it. Additive; dropping both undoes it.
-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "inLetter" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "HandOver" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "contacts" TEXT NOT NULL DEFAULT '',
    "papers" TEXT NOT NULL DEFAULT '',
    "untracked" TEXT NOT NULL DEFAULT '',
    "showAmounts" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HandOver_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HandOver_userId_key" ON "HandOver"("userId");

-- AddForeignKey
ALTER TABLE "HandOver" ADD CONSTRAINT "HandOver_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
