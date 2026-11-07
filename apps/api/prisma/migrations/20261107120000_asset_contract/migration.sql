-- A chain token's identity, `<chain>:<contract address>`. Rows already filed by symbol keep NULL
-- and gain it at their next sync.
ALTER TABLE "Asset" ADD COLUMN "contract" TEXT;
