-- CreateEnum
CREATE TYPE "FeedSurface" AS ENUM ('HOME', 'REELS', 'PROFILE', 'SEARCH');

-- CreateEnum
CREATE TYPE "ImpressionOutcome" AS ENUM ('RECOMMENDED', 'DISPLAYED', 'WATCHED', 'COMPLETED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "PoolExhaustionLevel" AS ENUM ('NONE', 'BUFFER_LOW', 'CANDIDATE_POOL_LOW', 'GLOBAL_EXHAUSTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "UserEventType" ADD VALUE 'PLAYBACK_START';
ALTER TYPE "UserEventType" ADD VALUE 'VIDEO_PAUSE';
ALTER TYPE "UserEventType" ADD VALUE 'VIDEO_RESUME';
ALTER TYPE "UserEventType" ADD VALUE 'MUTE_TOGGLE';
ALTER TYPE "UserEventType" ADD VALUE 'REPORT_CONTENT';
ALTER TYPE "UserEventType" ADD VALUE 'UNFOLLOW';
ALTER TYPE "UserEventType" ADD VALUE 'UNLIKE';
ALTER TYPE "UserEventType" ADD VALUE 'UNSAVE';
ALTER TYPE "UserEventType" ADD VALUE 'COMMENT_DELETE';
ALTER TYPE "UserEventType" ADD VALUE 'PROFILE_VIEW';
ALTER TYPE "UserEventType" ADD VALUE 'HASHTAG_CLICK';
ALTER TYPE "UserEventType" ADD VALUE 'TOPIC_CLICK';
ALTER TYPE "UserEventType" ADD VALUE 'SEARCH_QUERY';
ALTER TYPE "UserEventType" ADD VALUE 'SEARCH_RESULT_CLICK';
ALTER TYPE "UserEventType" ADD VALUE 'SESSION_START';
ALTER TYPE "UserEventType" ADD VALUE 'SESSION_END';

-- DropIndex
DROP INDEX "daily_recommendation_metrics_date_key";

-- AlterTable
ALTER TABLE "daily_recommendation_metrics" ADD COLUMN     "avgActiveSessionMs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "avgWatchDurationMs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "completions" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "displayed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "exhaustionEvents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "feedSurface" TEXT NOT NULL DEFAULT 'ALL',
ADD COLUMN     "impressions" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "replays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "skips" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "totalWatchDurationMs" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "feed_traces" ADD COLUMN     "batchId" TEXT,
ADD COLUMN     "configId" TEXT NOT NULL DEFAULT 'default',
ADD COLUMN     "configSnapshot" JSONB,
ADD COLUMN     "drivingEventIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "exhaustionStatus" JSONB,
ADD COLUMN     "feedSurface" "FeedSurface" NOT NULL DEFAULT 'HOME',
ADD COLUMN     "sessionId" TEXT,
ADD COLUMN     "triggerReason" TEXT NOT NULL DEFAULT 'INITIAL';

-- AlterTable
ALTER TABLE "interest_snapshots" ADD COLUMN     "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "longTermScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "shortTermScore" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "user_author_affinities" ADD COLUMN     "completionCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "lastEventAt" TIMESTAMP(3),
ADD COLUMN     "longTermScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "negativeScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "shortTermScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "skipCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "watchCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "user_events" ADD COLUMN     "activeDurationMs" INTEGER,
ADD COLUMN     "feedSurface" "FeedSurface",
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "replayCount" INTEGER,
ADD COLUMN     "targetEntityId" TEXT,
ADD COLUMN     "watchDurationMs" INTEGER,
ALTER COLUMN "postId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "user_interests" ADD COLUMN     "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "eventCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastEventAt" TIMESTAMP(3),
ADD COLUMN     "longTermScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "negativeScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "shortTermScore" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientSessionId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "lastHeartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalDurationMs" INTEGER NOT NULL DEFAULT 0,
    "activeDurationMs" INTEGER NOT NULL DEFAULT 0,
    "homeFeedMs" INTEGER NOT NULL DEFAULT 0,
    "reelsFeedMs" INTEGER NOT NULL DEFAULT 0,
    "videoWatchMs" INTEGER NOT NULL DEFAULT 0,
    "currentSurface" "FeedSurface",
    "currentPostId" TEXT,
    "videosDisplayed" INTEGER NOT NULL DEFAULT 0,
    "videosWatched" INTEGER NOT NULL DEFAULT 0,
    "videosSkipped" INTEGER NOT NULL DEFAULT 0,
    "interactionsCount" INTEGER NOT NULL DEFAULT 0,
    "deviceInfo" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_watch_sessions" (
    "id" TEXT NOT NULL,
    "watchSessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT,
    "postId" TEXT NOT NULL,
    "feedSurface" "FeedSurface" NOT NULL DEFAULT 'REELS',
    "batchId" TEXT,
    "videoDurationMs" INTEGER NOT NULL DEFAULT 0,
    "totalWatchMs" INTEGER NOT NULL DEFAULT 0,
    "activeWatchMs" INTEGER NOT NULL DEFAULT 0,
    "backgroundPlayMs" INTEGER NOT NULL DEFAULT 0,
    "maxPositionMs" INTEGER NOT NULL DEFAULT 0,
    "completionPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "replayCount" INTEGER NOT NULL DEFAULT 0,
    "skipped" BOOLEAN NOT NULL DEFAULT false,
    "timeToScrollMs" INTEGER,
    "pauseCount" INTEGER NOT NULL DEFAULT 0,
    "resumeCount" INTEGER NOT NULL DEFAULT 0,
    "wasMuted" BOOLEAN NOT NULL DEFAULT true,
    "muteToggles" INTEGER NOT NULL DEFAULT 0,
    "wasVisible" BOOLEAN NOT NULL DEFAULT true,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_watch_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recommendation_batches" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT,
    "feedSurface" "FeedSurface" NOT NULL DEFAULT 'HOME',
    "feedType" TEXT NOT NULL DEFAULT 'ALL',
    "tab" TEXT NOT NULL DEFAULT 'for-you',
    "batchIndex" INTEGER NOT NULL DEFAULT 0,
    "configId" TEXT NOT NULL DEFAULT 'home',
    "configVersion" INTEGER NOT NULL DEFAULT 1,
    "configSnapshot" JSONB NOT NULL,
    "triggerReason" TEXT NOT NULL DEFAULT 'INITIAL',
    "poolExhaustionLevel" "PoolExhaustionLevel" NOT NULL DEFAULT 'NONE',
    "recommendedCount" INTEGER NOT NULL DEFAULT 0,
    "displayedCount" INTEGER NOT NULL DEFAULT 0,
    "watchedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recommendation_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_impressions" (
    "id" TEXT NOT NULL,
    "impressionKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT,
    "batchId" TEXT,
    "postId" TEXT NOT NULL,
    "feedSurface" "FeedSurface" NOT NULL DEFAULT 'HOME',
    "rankPosition" INTEGER NOT NULL DEFAULT 0,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isExploration" BOOLEAN NOT NULL DEFAULT false,
    "candidateSource" TEXT NOT NULL DEFAULT 'trending_or_new',
    "recommendedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "displayedAt" TIMESTAMP(3),
    "playbackStartedAt" TIMESTAMP(3),
    "outcome" "ImpressionOutcome" NOT NULL DEFAULT 'RECOMMENDED',
    "watchSessionId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feed_impressions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_hashtag_interests" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "hashtagId" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shortTermScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "longTermScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "negativeScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "eventCount" INTEGER NOT NULL DEFAULT 0,
    "lastEventAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_hashtag_interests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_clientSessionId_key" ON "user_sessions"("clientSessionId");

-- CreateIndex
CREATE INDEX "user_sessions_userId_startedAt_idx" ON "user_sessions"("userId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "user_sessions_endedAt_lastHeartbeatAt_idx" ON "user_sessions"("endedAt", "lastHeartbeatAt");

-- CreateIndex
CREATE UNIQUE INDEX "video_watch_sessions_watchSessionId_key" ON "video_watch_sessions"("watchSessionId");

-- CreateIndex
CREATE INDEX "video_watch_sessions_userId_startedAt_idx" ON "video_watch_sessions"("userId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "video_watch_sessions_postId_startedAt_idx" ON "video_watch_sessions"("postId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "video_watch_sessions_sessionId_idx" ON "video_watch_sessions"("sessionId");

-- CreateIndex
CREATE INDEX "recommendation_batches_userId_feedSurface_createdAt_idx" ON "recommendation_batches"("userId", "feedSurface", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "recommendation_batches_sessionId_createdAt_idx" ON "recommendation_batches"("sessionId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "feed_impressions_impressionKey_key" ON "feed_impressions"("impressionKey");

-- CreateIndex
CREATE INDEX "feed_impressions_userId_feedSurface_displayedAt_idx" ON "feed_impressions"("userId", "feedSurface", "displayedAt" DESC);

-- CreateIndex
CREATE INDEX "feed_impressions_batchId_rankPosition_idx" ON "feed_impressions"("batchId", "rankPosition");

-- CreateIndex
CREATE INDEX "feed_impressions_userId_postId_idx" ON "feed_impressions"("userId", "postId");

-- CreateIndex
CREATE INDEX "user_hashtag_interests_userId_score_idx" ON "user_hashtag_interests"("userId", "score" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "user_hashtag_interests_userId_hashtagId_key" ON "user_hashtag_interests"("userId", "hashtagId");

-- CreateIndex
CREATE UNIQUE INDEX "daily_recommendation_metrics_date_feedSurface_key" ON "daily_recommendation_metrics"("date", "feedSurface");

-- CreateIndex
CREATE INDEX "feed_traces_userId_feedSurface_createdAt_idx" ON "feed_traces"("userId", "feedSurface", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "feed_traces_batchId_idx" ON "feed_traces"("batchId");

-- CreateIndex
CREATE INDEX "user_events_userId_feedSurface_createdAt_idx" ON "user_events"("userId", "feedSurface", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "user_events_sessionId_createdAt_idx" ON "user_events"("sessionId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_watch_sessions" ADD CONSTRAINT "video_watch_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_watch_sessions" ADD CONSTRAINT "video_watch_sessions_postId_fkey" FOREIGN KEY ("postId") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recommendation_batches" ADD CONSTRAINT "recommendation_batches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_impressions" ADD CONSTRAINT "feed_impressions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_impressions" ADD CONSTRAINT "feed_impressions_postId_fkey" FOREIGN KEY ("postId") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_impressions" ADD CONSTRAINT "feed_impressions_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "recommendation_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_hashtag_interests" ADD CONSTRAINT "user_hashtag_interests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_hashtag_interests" ADD CONSTRAINT "user_hashtag_interests_hashtagId_fkey" FOREIGN KEY ("hashtagId") REFERENCES "hashtags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_traces" ADD CONSTRAINT "feed_traces_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "recommendation_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
