-- AlterEnum
ALTER TYPE "PostType" ADD VALUE 'LIVE';

-- AlterTable
ALTER TABLE "posts" ADD COLUMN     "liveSessionId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "posts_liveSessionId_key" ON "posts"("liveSessionId");

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_liveSessionId_fkey" FOREIGN KEY ("liveSessionId") REFERENCES "live_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
