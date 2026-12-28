-- AlterTable
ALTER TABLE "direct_conversations"
  ADD COLUMN IF NOT EXISTS "lastMessageSenderId" TEXT,
  ADD COLUMN IF NOT EXISTS "userALastReadAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "userALastReadMessageId" TEXT,
  ADD COLUMN IF NOT EXISTS "userBLastReadAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "userBLastReadMessageId" TEXT;

-- AlterTable
ALTER TABLE "group_members"
  ADD COLUMN IF NOT EXISTS "lastReadAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastReadMessageId" TEXT;

-- Backfill existing direct conversations so rollout does not flood users with historical unread dots
UPDATE "direct_conversations"
SET
  "userALastReadAt" = COALESCE("userALastReadAt", CURRENT_TIMESTAMP),
  "userBLastReadAt" = COALESCE("userBLastReadAt", CURRENT_TIMESTAMP);

-- Backfill lastMessageSenderId from the most recent message per conversation
UPDATE "direct_conversations" dc
SET "lastMessageSenderId" = sub."senderId"
FROM (
  SELECT DISTINCT ON ("conversationId") "conversationId", "senderId"
  FROM "direct_messages"
  ORDER BY "conversationId", "createdAt" DESC, "id" DESC
) sub
WHERE dc."id" = sub."conversationId"
  AND dc."lastMessageSenderId" IS NULL;

-- Backfill existing group memberships so rollout does not flood members with historical unread dots
UPDATE "group_members"
SET "lastReadAt" = COALESCE("lastReadAt", CURRENT_TIMESTAMP);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "direct_messages_unread_idx"
  ON "direct_messages"("conversationId", "senderId", "createdAt", "id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "group_messages_unread_idx"
  ON "group_messages"("conversationId", "senderId", "createdAt", "id");
