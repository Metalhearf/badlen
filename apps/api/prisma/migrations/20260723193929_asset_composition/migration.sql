-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "composition" JSONB,
ADD COLUMN     "compositionFetchedAt" TIMESTAMP(3);
