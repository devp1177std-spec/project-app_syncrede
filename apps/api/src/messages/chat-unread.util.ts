export interface ReadWatermark {
  at: Date | null;
  messageId: string | null;
}

/**
 * Returns true if candidate watermark is strictly ahead of existing watermark,
 * using deterministic (timestamp, messageId) ordering.
 *
 * When a watermark has `at` set and `messageId === null` (e.g. from markAllRead
 * using a server cutoff timestamp), a candidate with the exact same timestamp
 * and a messageId is NOT considered ahead (messages strictly after `at` are unread).
 */
export function isWatermarkAhead(existing: ReadWatermark, candidate: { at: Date; messageId: string | null }): boolean {
  if (!existing.at) return true;

  const existingMs = existing.at.getTime();
  const candidateMs = candidate.at.getTime();

  if (candidateMs > existingMs) return true;
  if (candidateMs < existingMs) return false;

  // Same timestamp: compare messageId deterministically when both are present
  if (existing.messageId && candidate.messageId) {
    return candidate.messageId > existing.messageId;
  }

  // If existing already covered the entire timestamp (messageId === null),
  // do not regress it to a specific messageId at the same timestamp.
  if (existing.messageId === null) {
    return false;
  }

  // Candidate covers the entire timestamp (messageId === null) while existing
  // only covered up to a specific messageId at that timestamp -> advance!
  return candidate.messageId === null;
}

/**
 * Builds a Prisma `where` filter matching unread messages for `userId` in a
 * conversation given the user's current read watermark.
 */
export function buildUnreadMessageWhere(
  conversationId: string,
  userId: string,
  watermark: ReadWatermark,
): Record<string, any> {
  const base: Record<string, any> = {
    conversationId,
    senderId: { not: userId },
  };

  if (!watermark.at) {
    return base;
  }

  if (watermark.messageId) {
    return {
      ...base,
      OR: [
        { createdAt: { gt: watermark.at } },
        {
          createdAt: watermark.at,
          id: { gt: watermark.messageId },
        },
      ],
    };
  }

  return {
    ...base,
    createdAt: { gt: watermark.at },
  };
}

/**
 * Safely parses an optional client `upTo` ISO timestamp and clamps it to `<= serverNow`.
 */
export function parseClampedUpTo(upTo: string | undefined, serverNow: Date): Date | null {
  if (!upTo || !upTo.trim()) return null;
  const parsed = new Date(upTo.trim());
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.getTime() > serverNow.getTime() ? serverNow : parsed;
}
