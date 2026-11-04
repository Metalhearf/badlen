-- The last failed price fetch of an asset, for the administration's "Prices and sources".
ALTER TABLE "Asset" ADD COLUMN     "quoteError" TEXT,
ADD COLUMN     "quoteErrorAt" TIMESTAMP(3);
