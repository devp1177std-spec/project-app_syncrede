import type { PrismaClient } from '@prisma/client';

/**
 * Pre-aggregates daily recommendation analytics metrics into `daily_recommendation_metrics`
 * across `ALL`, `HOME`, and `REELS` surfaces.
 */
export async function aggregateDailyMetrics(
  prisma: PrismaClient,
  targetDate = new Date(),
): Promise<{ date: string; dau: number; views: number; surfacesUpdated: number }> {
  const dayStart = new Date(
    Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate()),
  );
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  const prior7Start = new Date(dayStart.getTime() - 7 * 24 * 60 * 60 * 1000);

  const surfaces: Array<'ALL' | 'HOME' | 'REELS'> = ['ALL', 'HOME', 'REELS'];
  let allDau = 0;
  let allViews = 0;

  for (const surface of surfaces) {
    const evSurfaceWhere = surface === 'ALL' ? {} : { feedSurface: surface };
    const wsSurfaceWhere = surface === 'ALL' ? {} : { feedSurface: surface };
    const batchSurfaceWhere = surface === 'ALL' ? {} : { feedSurface: surface };

    const [
      eventGroups,
      activeUsers,
      likes,
      comments,
      saves,
      hides,
      watchAgg,
      forYouEvents,
      followingEvents,
      displayedCount,
      sessionAgg,
      exhaustionEvents,
    ] = await Promise.all([
      prisma.userEvent.groupBy({
        by: ['type'],
        where: { createdAt: { gte: dayStart, lt: dayEnd }, ...evSurfaceWhere },
        _count: { _all: true },
      }),
      prisma.userEvent.findMany({
        where: { createdAt: { gte: dayStart, lt: dayEnd }, ...evSurfaceWhere },
        distinct: ['userId'],
        select: { userId: true },
      }),
      surface === 'ALL'
        ? prisma.postLike.count({ where: { createdAt: { gte: dayStart, lt: dayEnd } } })
        : prisma.userEvent.count({
            where: { createdAt: { gte: dayStart, lt: dayEnd }, type: 'LIKE', ...evSurfaceWhere },
          }),
      surface === 'ALL'
        ? prisma.postComment.count({
            where: { createdAt: { gte: dayStart, lt: dayEnd }, deletedAt: null },
          })
        : prisma.userEvent.count({
            where: { createdAt: { gte: dayStart, lt: dayEnd }, type: 'COMMENT', ...evSurfaceWhere },
          }),
      surface === 'ALL'
        ? prisma.postSave.count({ where: { createdAt: { gte: dayStart, lt: dayEnd } } })
        : prisma.userEvent.count({
            where: { createdAt: { gte: dayStart, lt: dayEnd }, type: 'SAVE', ...evSurfaceWhere },
          }),
      surface === 'ALL'
        ? prisma.postHide.count({ where: { createdAt: { gte: dayStart, lt: dayEnd } } })
        : prisma.userEvent.count({
            where: {
              createdAt: { gte: dayStart, lt: dayEnd },
              type: 'NOT_INTERESTED',
              ...evSurfaceWhere,
            },
          }),
      prisma.videoWatchSession.aggregate({
        where: { startedAt: { gte: dayStart, lt: dayEnd }, ...wsSurfaceWhere },
        _avg: { completionPct: true, activeWatchMs: true },
        _sum: { activeWatchMs: true },
      }),
      prisma.userEvent.count({
        where: {
          createdAt: { gte: dayStart, lt: dayEnd },
          sourceTab: 'for-you',
          ...evSurfaceWhere,
        },
      }),
      prisma.userEvent.count({
        where: {
          createdAt: { gte: dayStart, lt: dayEnd },
          sourceTab: 'following',
          ...evSurfaceWhere,
        },
      }),
      prisma.feedImpression.count({
        where: {
          displayedAt: { gte: dayStart, lt: dayEnd },
          ...wsSurfaceWhere,
        },
      }),
      prisma.userSession.aggregate({
        where: { startedAt: { gte: dayStart, lt: dayEnd } },
        _avg: { activeDurationMs: true },
      }),
      prisma.recommendationBatch.count({
        where: {
          createdAt: { gte: dayStart, lt: dayEnd },
          OR: [
            { exhaustionType: { not: null } },
            { poolExhaustionLevel: { in: ['CANDIDATE_POOL_LOW', 'GLOBAL_EXHAUSTED'] } },
          ],
          ...batchSurfaceWhere,
        },
      }),
    ]);

    const byType = new Map<string, number>();
    for (const g of eventGroups) byType.set(g.type, g._count._all);

    const activeIds = activeUsers.map((u) => u.userId);
    let retained = 0;
    if (activeIds.length > 0) {
      const prior = await prisma.userEvent.findMany({
        where: {
          userId: { in: activeIds },
          createdAt: { gte: prior7Start, lt: dayStart },
        },
        distinct: ['userId'],
        select: { userId: true },
      });
      retained = prior.length;
    }

    const impressions = byType.get('IMPRESSION') ?? 0;
    const completions = byType.get('COMPLETION') ?? 0;
    const skips = byType.get('QUICK_SKIP') ?? 0;
    const replays = byType.get('REPLAY') ?? 0;
    const shares = byType.get('SHARE') ?? 0;
    const views = impressions + completions;
    const avgWatchPct = Number((watchAgg._avg.completionPct ?? 0).toFixed(1));
    const avgWatchDurationMs = Math.round(watchAgg._avg.activeWatchMs ?? 0);
    const totalWatchDurationMs = BigInt(Math.round(watchAgg._sum.activeWatchMs ?? 0));
    const avgActiveSessionMs = Math.round(sessionAgg._avg.activeDurationMs ?? 0);
    const retention7dPct =
      activeIds.length > 0 ? Number(((retained / activeIds.length) * 100).toFixed(1)) : 0;

    if (surface === 'ALL') {
      allDau = activeIds.length;
      allViews = views;
    }

    await prisma.dailyRecommendationMetric.upsert({
      where: { date_feedSurface: { date: dayStart, feedSurface: surface } },
      update: {
        dau: activeIds.length,
        views,
        impressions,
        displayed: displayedCount,
        completions,
        skips,
        replays,
        likes,
        comments,
        saves,
        shares,
        hides,
        avgWatchPct,
        avgWatchDurationMs,
        totalWatchDurationMs,
        avgActiveSessionMs,
        retention7dPct,
        forYouEvents,
        followingEvents,
        exhaustionEvents,
      },
      create: {
        date: dayStart,
        feedSurface: surface,
        dau: activeIds.length,
        views,
        impressions,
        displayed: displayedCount,
        completions,
        skips,
        replays,
        likes,
        comments,
        saves,
        shares,
        hides,
        avgWatchPct,
        avgWatchDurationMs,
        totalWatchDurationMs,
        avgActiveSessionMs,
        retention7dPct,
        forYouEvents,
        followingEvents,
        exhaustionEvents,
      },
    });
  }

  return {
    date: dayStart.toISOString().slice(0, 10),
    dau: allDau,
    views: allViews,
    surfacesUpdated: surfaces.length,
  };
}
