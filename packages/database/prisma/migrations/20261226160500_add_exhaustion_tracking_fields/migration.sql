-- AlterTable: Add nullable exhaustion and continuation tracking columns to recommendation_batches
ALTER TABLE "recommendation_batches"
ADD COLUMN IF NOT EXISTS "exhaustionType" TEXT,
ADD COLUMN IF NOT EXISTS "exhaustionMessage" TEXT,
ADD COLUMN IF NOT EXISTS "exhaustedCategory" TEXT,
ADD COLUMN IF NOT EXISTS "continuedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "continuedStatus" TEXT,
ADD COLUMN IF NOT EXISTS "loadedAfterContinueCount" INTEGER,
ADD COLUMN IF NOT EXISTS "continuedByBatchId" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "recommendation_batches_exhaustionType_feedSurface_createdAt_idx"
ON "recommendation_batches"("exhaustionType", "feedSurface", "createdAt" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "recommendation_batches_exhaustedCategory_createdAt_idx"
ON "recommendation_batches"("exhaustedCategory", "createdAt" DESC);
