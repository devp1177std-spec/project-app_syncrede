-- AlterTable
ALTER TABLE "recommendation_configs" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "recommendation_config_history" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "feed_traces" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceTab" TEXT NOT NULL DEFAULT 'for-you',
    "feedType" TEXT NOT NULL DEFAULT 'ALL',
    "configVersion" INTEGER NOT NULL DEFAULT 1,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "counts" JSONB NOT NULL,
    "candidates" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_traces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interest_snapshots" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "eventIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interest_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "feed_traces_userId_createdAt_idx" ON "feed_traces"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "feed_traces_createdAt_idx" ON "feed_traces"("createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "interest_snapshots_userId_topicId_date_key" ON "interest_snapshots"("userId", "topicId", "date");

-- CreateIndex
CREATE INDEX "interest_snapshots_userId_date_idx" ON "interest_snapshots"("userId", "date" DESC);

-- AddForeignKey
ALTER TABLE "feed_traces" ADD CONSTRAINT "feed_traces_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interest_snapshots" ADD CONSTRAINT "interest_snapshots_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interest_snapshots" ADD CONSTRAINT "interest_snapshots_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
