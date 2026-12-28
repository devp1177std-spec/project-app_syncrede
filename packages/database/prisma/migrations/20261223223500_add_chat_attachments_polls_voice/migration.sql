-- CreateEnum
CREATE TYPE "ChatMessageType" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'VOICE', 'POLL');

-- AlterTable
ALTER TABLE "direct_messages"
  ADD COLUMN "type" "ChatMessageType" NOT NULL DEFAULT 'TEXT',
  ALTER COLUMN "text" SET DEFAULT '';

-- AlterTable
ALTER TABLE "group_messages"
  ADD COLUMN "type" "ChatMessageType" NOT NULL DEFAULT 'TEXT',
  ALTER COLUMN "text" SET DEFAULT '';

-- CreateTable
CREATE TABLE "chat_message_attachments" (
    "id" TEXT NOT NULL,
    "directMessageId" TEXT,
    "groupMessageId" TEXT,
    "storageKey" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "thumbnailKey" TEXT,
    "thumbnailUrl" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "durationMs" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "waveform" JSONB,
    "uploadStatus" TEXT NOT NULL DEFAULT 'READY',
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_message_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_polls" (
    "id" TEXT NOT NULL,
    "directMessageId" TEXT,
    "groupMessageId" TEXT,
    "question" TEXT NOT NULL,
    "allowMultiple" BOOLEAN NOT NULL DEFAULT false,
    "showResults" BOOLEAN NOT NULL DEFAULT true,
    "allowVoteChange" BOOLEAN NOT NULL DEFAULT true,
    "totalVotes" INTEGER NOT NULL DEFAULT 0,
    "totalVoters" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chat_polls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_poll_options" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "voteCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "chat_poll_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_poll_votes" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_poll_votes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chat_message_attachments_directMessageId_order_idx" ON "chat_message_attachments"("directMessageId", "order");

-- CreateIndex
CREATE INDEX "chat_message_attachments_groupMessageId_order_idx" ON "chat_message_attachments"("groupMessageId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "chat_polls_directMessageId_key" ON "chat_polls"("directMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "chat_polls_groupMessageId_key" ON "chat_polls"("groupMessageId");

-- CreateIndex
CREATE INDEX "chat_poll_options_pollId_order_idx" ON "chat_poll_options"("pollId", "order");

-- CreateIndex
CREATE INDEX "chat_poll_votes_pollId_userId_idx" ON "chat_poll_votes"("pollId", "userId");

-- CreateIndex
CREATE INDEX "chat_poll_votes_optionId_idx" ON "chat_poll_votes"("optionId");

-- CreateIndex
CREATE UNIQUE INDEX "chat_poll_votes_pollId_optionId_userId_key" ON "chat_poll_votes"("pollId", "optionId", "userId");

-- AddForeignKey
ALTER TABLE "chat_message_attachments" ADD CONSTRAINT "chat_message_attachments_directMessageId_fkey" FOREIGN KEY ("directMessageId") REFERENCES "direct_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_message_attachments" ADD CONSTRAINT "chat_message_attachments_groupMessageId_fkey" FOREIGN KEY ("groupMessageId") REFERENCES "group_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_polls" ADD CONSTRAINT "chat_polls_directMessageId_fkey" FOREIGN KEY ("directMessageId") REFERENCES "direct_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_polls" ADD CONSTRAINT "chat_polls_groupMessageId_fkey" FOREIGN KEY ("groupMessageId") REFERENCES "group_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_poll_options" ADD CONSTRAINT "chat_poll_options_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "chat_polls"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_poll_votes" ADD CONSTRAINT "chat_poll_votes_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "chat_polls"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_poll_votes" ADD CONSTRAINT "chat_poll_votes_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "chat_poll_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_poll_votes" ADD CONSTRAINT "chat_poll_votes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
