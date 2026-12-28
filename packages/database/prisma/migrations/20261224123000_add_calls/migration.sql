-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "CallType" AS ENUM ('VOICE', 'VIDEO');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "CallStatus" AS ENUM ('INITIATING', 'RINGING', 'CONNECTING', 'CONNECTED', 'DECLINED', 'MISSED', 'CANCELLED', 'ENDED', 'FAILED', 'BUSY');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterEnum
ALTER TYPE "ChatMessageType" ADD VALUE IF NOT EXISTS 'CALL';

-- AlterTable
ALTER TABLE "direct_messages" ADD COLUMN IF NOT EXISTS "callId" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "calls" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "callerId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "type" "CallType" NOT NULL,
    "status" "CallStatus" NOT NULL DEFAULT 'INITIATING',
    "roomName" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'livekit',
    "endReason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "durationSec" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "calls_roomName_key" ON "calls"("roomName");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "calls_conversationId_createdAt_idx" ON "calls"("conversationId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "calls_callerId_createdAt_idx" ON "calls"("callerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "calls_recipientId_status_idx" ON "calls"("recipientId", "status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "direct_messages_callId_key" ON "direct_messages"("callId");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "calls" ADD CONSTRAINT "calls_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "direct_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "calls" ADD CONSTRAINT "calls_callerId_fkey" FOREIGN KEY ("callerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "calls" ADD CONSTRAINT "calls_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_callId_fkey" FOREIGN KEY ("callId") REFERENCES "calls"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
