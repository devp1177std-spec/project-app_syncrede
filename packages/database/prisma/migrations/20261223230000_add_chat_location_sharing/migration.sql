-- AlterEnum
ALTER TYPE "ChatMessageType" ADD VALUE 'LOCATION';

-- AlterTable
ALTER TABLE "direct_messages"
  ADD COLUMN "location" JSONB;

-- AlterTable
ALTER TABLE "group_messages"
  ADD COLUMN "location" JSONB;
