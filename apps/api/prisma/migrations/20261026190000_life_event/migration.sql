-- What a reader states about their own life, for the Parcours page. Everything else on
-- that page is derived from the accounts, loans, goals and profile on every read.
-- CreateTable
CREATE TABLE "LifeEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "note" TEXT,
    "startsOn" TIMESTAMP(3) NOT NULL,
    "precision" TEXT NOT NULL DEFAULT 'day',
    "approximate" BOOLEAN NOT NULL DEFAULT false,
    "endsOn" TIMESTAMP(3),
    "endPrecision" TEXT,
    "accountId" TEXT,
    "onCharts" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LifeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LifeEvent_userId_idx" ON "LifeEvent"("userId");

-- AddForeignKey
ALTER TABLE "LifeEvent" ADD CONSTRAINT "LifeEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LifeEvent" ADD CONSTRAINT "LifeEvent_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

