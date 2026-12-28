-- CreateEnum
CREATE TYPE "UserEventType" AS ENUM (
  'IMPRESSION',
  'WATCH_PROGRESS',
  'COMPLETION',
  'REPLAY',
  'QUICK_SKIP',
  'SHARE',
  'NOT_INTERESTED',
  'FOLLOW_FROM_POST',
  'LIKE',
  'SAVE',
  'COMMENT'
);

-- CreateTable
CREATE TABLE "user_events" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "type" "UserEventType" NOT NULL,
    "watchPct" DOUBLE PRECISION,
    "sourceTab" TEXT,
    "sessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_events_eventId_key" ON "user_events"("eventId");

-- CreateIndex
CREATE INDEX "user_events_userId_createdAt_idx" ON "user_events"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "user_events_postId_type_createdAt_idx" ON "user_events"("postId", "type", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "user_events_type_createdAt_idx" ON "user_events"("type", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "user_events" ADD CONSTRAINT "user_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_events" ADD CONSTRAINT "user_events_postId_fkey" FOREIGN KEY ("postId") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
