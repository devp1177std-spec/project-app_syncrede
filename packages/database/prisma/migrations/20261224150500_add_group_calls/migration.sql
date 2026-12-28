-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "GroupCallStatus" AS ENUM ('RINGING', 'ACTIVE', 'ENDED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "CallParticipantStatus" AS ENUM ('INVITED', 'RINGING', 'JOINED', 'DECLINED', 'LEFT', 'DISCONNECTED', 'MISSED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable
ALTER TABLE "group_messages" ADD COLUMN IF NOT EXISTS "groupCallId" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "group_calls" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "initiatorId" TEXT NOT NULL,
    "type" "CallType" NOT NULL,
    "status" "GroupCallStatus" NOT NULL DEFAULT 'RINGING',
    "roomName" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'livekit',
    "endReason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "durationSec" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "group_call_participants" (
    "id" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "CallParticipantStatus" NOT NULL DEFAULT 'INVITED',
    "invitedById" TEXT,
    "isMuted" BOOLEAN NOT NULL DEFAULT false,
    "isCameraOn" BOOLEAN NOT NULL DEFAULT false,
    "invitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "joinedAt" TIMESTAMP(3),
    "leftAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_call_participants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "group_calls_roomName_key" ON "group_calls"("roomName");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "group_calls_groupId_createdAt_idx" ON "group_calls"("groupId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "group_calls_groupId_status_idx" ON "group_calls"("groupId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "group_calls_conversationId_createdAt_idx" ON "group_calls"("conversationId", "createdAt" DESC);

-- Partial unique index: at most one RINGING or ACTIVE call per group
CREATE UNIQUE INDEX IF NOT EXISTS "group_calls_one_active_per_group_idx"
ON "group_calls" ("groupId")
WHERE "status" IN ('RINGING', 'ACTIVE');

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "group_call_participants_callId_userId_key" ON "group_call_participants"("callId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "group_call_participants_userId_status_idx" ON "group_call_participants"("userId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "group_call_participants_callId_status_idx" ON "group_call_participants"("callId", "status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "group_messages_groupCallId_key" ON "group_messages"("groupCallId");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "group_calls" ADD CONSTRAINT "group_calls_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "group_calls" ADD CONSTRAINT "group_calls_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "group_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "group_calls" ADD CONSTRAINT "group_calls_initiatorId_fkey" FOREIGN KEY ("initiatorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "group_call_participants" ADD CONSTRAINT "group_call_participants_callId_fkey" FOREIGN KEY ("callId") REFERENCES "group_calls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "group_call_participants" ADD CONSTRAINT "group_call_participants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "group_messages" ADD CONSTRAINT "group_messages_groupCallId_fkey" FOREIGN KEY ("groupCallId") REFERENCES "group_calls"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
