-- The relay that sends the letter on when the reader goes silent, and its journal. Additive:
-- two new tables, dropped together to undo it.
-- CreateTable
CREATE TABLE "Relay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "relativeName" TEXT NOT NULL,
    "relativeEmail" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "inviteTokenHash" TEXT NOT NULL,
    "code" TEXT,
    "lastAliveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stage" INTEGER NOT NULL DEFAULT 0,
    "stageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aliveTokenHash" TEXT,
    "dossierTokenHash" TEXT,
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Relay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RelayEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "detail" TEXT,

    CONSTRAINT "RelayEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Relay_userId_key" ON "Relay"("userId");

-- CreateIndex
CREATE INDEX "RelayEvent_userId_at_idx" ON "RelayEvent"("userId", "at");

-- AddForeignKey
ALTER TABLE "Relay" ADD CONSTRAINT "Relay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RelayEvent" ADD CONSTRAINT "RelayEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
