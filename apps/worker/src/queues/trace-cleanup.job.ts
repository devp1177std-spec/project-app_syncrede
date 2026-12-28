import type { PrismaClient } from '@prisma/client';

/**
 * Deletes FeedTrace rows older than `retentionDays` (default 14 days).
 */
export async function cleanupOldFeedTraces(
  prisma: PrismaClient,
  retentionDays = 14,
): Promise<{ deletedCount: number }> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const res = await prisma.feedTrace.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return { deletedCount: res.count };
}

/**
 * Runs approved retention policies:
 * - 14 days: feed_traces
 * - 30 days: feed_impressions, recommendation_batches
 * - 90 days: user_events, video_watch_sessions, user_sessions
 */
export async function runRetentionCleanup(prisma: PrismaClient): Promise<{
  feedTracesDeleted: number;
  impressionsDeleted: number;
  batchesDeleted: number;
  eventsDeleted: number;
  watchSessionsDeleted: number;
  sessionsDeleted: number;
}> {
  const now = Date.now();
  const d14 = new Date(now - 14 * 24 * 60 * 60 * 1000);
  const d30 = new Date(now - 30 * 24 * 60 * 60 * 1000);
  const d90 = new Date(now - 90 * 24 * 60 * 60 * 1000);

  const [traces, impressions, batches, events, watchSessions, sessions] = await Promise.all([
    prisma.feedTrace.deleteMany({ where: { createdAt: { lt: d14 } } }),
    prisma.feedImpression.deleteMany({ where: { recommendedAt: { lt: d30 } } }),
    prisma.recommendationBatch.deleteMany({ where: { createdAt: { lt: d30 } } }),
    prisma.userEvent.deleteMany({ where: { createdAt: { lt: d90 } } }),
    prisma.videoWatchSession.deleteMany({ where: { startedAt: { lt: d90 } } }),
    prisma.userSession.deleteMany({ where: { startedAt: { lt: d90 } } }),
  ]);

  return {
    feedTracesDeleted: traces.count,
    impressionsDeleted: impressions.count,
    batchesDeleted: batches.count,
    eventsDeleted: events.count,
    watchSessionsDeleted: watchSessions.count,
    sessionsDeleted: sessions.count,
  };
}

/**
 * Takes a daily snapshot of each user's current UserInterest scores linked to recent event IDs.
 */
export async function takeDailyInterestSnapshots(
  prisma: PrismaClient,
  targetDate = new Date(),
): Promise<{ snapshotsWritten: number }> {
  const dayStart = new Date(
    Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate()),
  );
  const since = new Date(dayStart.getTime() - 24 * 60 * 60 * 1000);

  const interests = await prisma.userInterest.findMany({
    select: {
      userId: true,
      topicId: true,
      score: true,
      shortTermScore: true,
      longTermScore: true,
      confidence: true,
    },
    take: 5000,
  });

  if (interests.length === 0) return { snapshotsWritten: 0 };

  const eventsByUser = new Map<string, string[]>();
  const recentEvents = await prisma.userEvent.findMany({
    where: { createdAt: { gte: since } },
    select: { id: true, userId: true },
    orderBy: { createdAt: 'desc' },
    take: 5000,
  });
  for (const ev of recentEvents) {
    const arr = eventsByUser.get(ev.userId) ?? [];
    if (arr.length < 20) {
      arr.push(ev.id);
      eventsByUser.set(ev.userId, arr);
    }
  }

  let written = 0;
  for (const row of interests) {
    await prisma.interestSnapshot.upsert({
      where: {
        userId_topicId_date: {
          userId: row.userId,
          topicId: row.topicId,
          date: dayStart,
        },
      },
      update: {
        score: row.score,
        shortTermScore: row.shortTermScore,
        longTermScore: row.longTermScore,
        confidence: row.confidence,
        eventIds: eventsByUser.get(row.userId) ?? [],
      },
      create: {
        userId: row.userId,
        topicId: row.topicId,
        date: dayStart,
        score: row.score,
        shortTermScore: row.shortTermScore,
        longTermScore: row.longTermScore,
        confidence: row.confidence,
        eventIds: eventsByUser.get(row.userId) ?? [],
      },
    });
    written++;
  }

  return { snapshotsWritten: written };
}
