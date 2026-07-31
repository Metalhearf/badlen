-- CreateTable
CREATE TABLE "DeletedTransaction" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "dedupHash" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeletedTransaction_accountId_idx" ON "DeletedTransaction"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "DeletedTransaction_accountId_dedupHash_key" ON "DeletedTransaction"("accountId", "dedupHash");

-- AddForeignKey
ALTER TABLE "DeletedTransaction" ADD CONSTRAINT "DeletedTransaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
