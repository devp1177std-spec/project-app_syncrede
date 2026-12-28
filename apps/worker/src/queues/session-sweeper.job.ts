import type { PrismaClient } from '@prisma/client';
import type Redis from 'ioredis';

const ACTIVE_SESSIONS_ZSET = 'rec:session:active';
const STALE_THRESHOLD_MS = 90_000; // 90 seconds without heartbeat

/**
 * Closes UserSession records that have missed heartbeats past STALE_THRESHOLD_MS
 * and prunes stale entries from Redis active sessions ZSET.
 */
export async function closeStaleSessions(
  prisma: PrismaClient,
  redis: Redis | null,
): Promise<{ closedCount: number }> {
  const cutoff = new Date(Date.now() - STALE_THRESHOLD_MS);

  const stale = await prisma.userSession.findMany({
    where: {
      endedAt: null,
      lastHeartbeatAt: { lt: cutoff },
    },
    select: { id: true, clientSessionId: true, lastHeartbeatAt: true },
    take: 500,
  });

  if (stale.length === 0) {
    if (redis) {
      await redis.zremrangebyscore(ACTIVE_SESSIONS_ZSET, 0, cutoff.getTime()).catch(() => {});
    }
    return { closedCount: 0 };
  }

  for (const s of stale) {
    await prisma.userSession.update({
      where: { id: s.id },
      data: {
        endedAt: s.lastHeartbeatAt,
        currentPostId: null,
      },
    });
    if (redis) {
      await redis.zrem(ACTIVE_SESSIONS_ZSET, s.clientSessionId).catch(() => {});
      await redis.del(`rec:session:meta:${s.clientSessionId}`).catch(() => {});
    }
  }

  if (redis) {
    await redis.zremrangebyscore(ACTIVE_SESSIONS_ZSET, 0, cutoff.getTime()).catch(() => {});
  }

  return { closedCount: stale.length };
}
