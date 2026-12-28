import type { PrismaClient } from '@prisma/client';
import type Redis from 'ioredis';
import { DEFAULT_HOME_RECOMMENDATION_CONFIG } from '@social/validation';
import { computeSurfaceEventWeight } from './rec-events.job';

function computeConfidence(eventCount: number, k = 5): number {
  if (eventCount <= 0) return 0;
  return Number((1 - Math.exp(-eventCount / k)).toFixed(4));
}

async function rebuildSingleUser(
  prisma: PrismaClient,
  userId: string,
  weights: Record<string, number>,
  halfLifeDays: number,
  shortHalfLifeMin: number,
  shortWeight: number,
  since: Date,
  now: number,
) {
  const events = await prisma.userEvent.findMany({
    where: { userId, createdAt: { gte: since } },
    select: {
      type: true,
      watchPct: true,
      activeDurationMs: true,
      targetEntityId: true,
      createdAt: true,
      post: {
        select: {
          authorId: true,
          postTopics: { select: { topicId: true } },
          postHashtags: { select: { hashtagId: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 2000,
  });

  const topicMap = new Map<string, { short: number; long: number; neg: number; count: number; lastAt: Date }>();
  const hashtagMap = new Map<string, { short: number; long: number; neg: number; count: number; lastAt: Date }>();
  const authorMap = new Map<
    string,
    { short: number; long: number; neg: number; count: number; watches: number; skips: number; completions: number; lastAt: Date }
  >();

  for (const ev of events) {
    const w = computeSurfaceEventWeight(ev.type, ev.watchPct, ev.activeDurationMs, weights);
    if (w === 0) continue;
    const ageMin = Math.max(0, (now - ev.createdAt.getTime()) / 60_000);
    const ageDays = ageMin / (24 * 60);
    const longDecay = Math.pow(0.5, ageDays / halfLifeDays);
    const shortDecay = Math.pow(0.5, ageMin / shortHalfLifeMin);

    const pos = w > 0 ? w : 0;
    const neg = w < 0 ? Math.abs(w) : 0;

    const bumpTopic = (topicId: string) => {
      const cur = topicMap.get(topicId) ?? { short: 0, long: 0, neg: 0, count: 0, lastAt: ev.createdAt };
      cur.short += (pos - neg * 0.6) * shortDecay;
      cur.long += (pos - neg * 0.3) * longDecay;
      cur.neg += neg * longDecay;
      cur.count += 1;
      if (ev.createdAt > cur.lastAt) cur.lastAt = ev.createdAt;
      topicMap.set(topicId, cur);
    };

    const bumpHashtag = (hashtagId: string) => {
      const cur = hashtagMap.get(hashtagId) ?? { short: 0, long: 0, neg: 0, count: 0, lastAt: ev.createdAt };
      cur.short += (pos - neg * 0.6) * shortDecay;
      cur.long += (pos - neg * 0.3) * longDecay;
      cur.neg += neg * longDecay;
      cur.count += 1;
      if (ev.createdAt > cur.lastAt) cur.lastAt = ev.createdAt;
      hashtagMap.set(hashtagId, cur);
    };

    const bumpAuthor = (authorId: string, mult = 1) => {
      if (!authorId || authorId === userId) return;
      const cur = authorMap.get(authorId) ?? {
        short: 0,
        long: 0,
        neg: 0,
        count: 0,
        watches: 0,
        skips: 0,
        completions: 0,
        lastAt: ev.createdAt,
      };
      cur.short += (pos - neg * 0.6) * mult * shortDecay;
      cur.long += (pos - neg * 0.3) * mult * longDecay;
      cur.neg += neg * mult * longDecay;
      cur.count += 1;
      if (ev.type === 'WATCH_PROGRESS') cur.watches += 1;
      if (ev.type === 'QUICK_SKIP') cur.skips += 1;
      if (ev.type === 'COMPLETION' || ev.type === 'REPLAY') cur.completions += 1;
      if (ev.createdAt > cur.lastAt) cur.lastAt = ev.createdAt;
      authorMap.set(authorId, cur);
    };

    if (ev.type === 'TOPIC_CLICK' && ev.targetEntityId) bumpTopic(ev.targetEntityId);
    if (ev.type === 'HASHTAG_CLICK' && ev.targetEntityId) bumpHashtag(ev.targetEntityId);
    if (
      (ev.type === 'PROFILE_VIEW' || ev.type === 'FOLLOW_FROM_POST' || ev.type === 'UNFOLLOW') &&
      ev.targetEntityId
    ) {
      bumpAuthor(ev.targetEntityId, 1);
    }

    if (ev.post && ev.post.authorId !== userId) {
      bumpAuthor(ev.post.authorId, 0.7);
      for (const pt of ev.post.postTopics ?? []) bumpTopic(pt.topicId);
      for (const ph of ev.post.postHashtags ?? []) bumpHashtag(ph.hashtagId);
    }
  }

  let interestRows = 0;
  let hashtagRows = 0;
  let affinityRows = 0;

  for (const [topicId, t] of topicMap.entries()) {
    const score = Number((shortWeight * t.short + (1 - shortWeight) * t.long - 0.5 * t.neg).toFixed(4));
    await prisma.userInterest.upsert({
      where: { userId_topicId: { userId, topicId } },
      update: {
        score,
        shortTermScore: Number(t.short.toFixed(4)),
        longTermScore: Number(t.long.toFixed(4)),
        negativeScore: Number(t.neg.toFixed(4)),
        confidence: computeConfidence(t.count),
        eventCount: t.count,
        lastEventAt: t.lastAt,
      },
      create: {
        userId,
        topicId,
        score,
        shortTermScore: Number(t.short.toFixed(4)),
        longTermScore: Number(t.long.toFixed(4)),
        negativeScore: Number(t.neg.toFixed(4)),
        confidence: computeConfidence(t.count),
        eventCount: t.count,
        lastEventAt: t.lastAt,
      },
    });
    interestRows++;
  }

  for (const [hashtagId, h] of hashtagMap.entries()) {
    const score = Number((shortWeight * h.short + (1 - shortWeight) * h.long - 0.5 * h.neg).toFixed(4));
    await prisma.userHashtagInterest.upsert({
      where: { userId_hashtagId: { userId, hashtagId } },
      update: {
        score,
        shortTermScore: Number(h.short.toFixed(4)),
        longTermScore: Number(h.long.toFixed(4)),
        negativeScore: Number(h.neg.toFixed(4)),
        confidence: computeConfidence(h.count),
        eventCount: h.count,
        lastEventAt: h.lastAt,
      },
      create: {
        userId,
        hashtagId,
        score,
        shortTermScore: Number(h.short.toFixed(4)),
        longTermScore: Number(h.long.toFixed(4)),
        negativeScore: Number(h.neg.toFixed(4)),
        confidence: computeConfidence(h.count),
        eventCount: h.count,
        lastEventAt: h.lastAt,
      },
    });
    hashtagRows++;
  }

  for (const [authorId, a] of authorMap.entries()) {
    const score = Number((shortWeight * a.short + (1 - shortWeight) * a.long - 0.5 * a.neg).toFixed(4));
    await prisma.userAuthorAffinity.upsert({
      where: { userId_authorId: { userId, authorId } },
      update: {
        score,
        shortTermScore: Number(a.short.toFixed(4)),
        longTermScore: Number(a.long.toFixed(4)),
        negativeScore: Number(a.neg.toFixed(4)),
        watchCount: a.watches,
        skipCount: a.skips,
        completionCount: a.completions,
        confidence: computeConfidence(a.count),
        lastEventAt: a.lastAt,
      },
      create: {
        userId,
        authorId,
        score,
        shortTermScore: Number(a.short.toFixed(4)),
        longTermScore: Number(a.long.toFixed(4)),
        negativeScore: Number(a.neg.toFixed(4)),
        watchCount: a.watches,
        skipCount: a.skips,
        completionCount: a.completions,
        confidence: computeConfidence(a.count),
        lastEventAt: a.lastAt,
      },
    });
    affinityRows++;
  }

  return { interestRows, hashtagRows, affinityRows };
}

async function loadBaseConfig(prisma: PrismaClient) {
  const row =
    (await prisma.recommendationConfig.findUnique({ where: { id: 'home' } })) ??
    (await prisma.recommendationConfig.findUnique({ where: { id: 'default' } }));
  const cfg = (row?.config as any) || DEFAULT_HOME_RECOMMENDATION_CONFIG;
  return {
    weights: {
      ...DEFAULT_HOME_RECOMMENDATION_CONFIG.eventWeights,
      ...(cfg.eventWeights || {}),
    } as Record<string, number>,
    halfLifeDays:
      typeof cfg.halfLifeDays === 'number' && cfg.halfLifeDays > 0
        ? cfg.halfLifeDays
        : DEFAULT_HOME_RECOMMENDATION_CONFIG.halfLifeDays,
    shortHalfLifeMin:
      typeof cfg.shortTermHalfLifeMinutes === 'number' && cfg.shortTermHalfLifeMinutes > 0
        ? cfg.shortTermHalfLifeMinutes
        : DEFAULT_HOME_RECOMMENDATION_CONFIG.shortTermHalfLifeMinutes,
    shortWeight:
      typeof cfg.shortTermWeight === 'number'
        ? cfg.shortTermWeight
        : DEFAULT_HOME_RECOMMENDATION_CONFIG.shortTermWeight,
  };
}

/**
 * Drains `rec:dirty_users` in Redis and recomputes decayed topic/hashtag/author
 * profiles only for users with recent behavioral activity.
 */
export async function rebuildDirtyUsers(
  prisma: PrismaClient,
  redis: Redis | null,
  batchSize = 50,
  lookbackDays = 90,
): Promise<{ usersProcessed: number; interestRows: number; hashtagRows: number; affinityRows: number }> {
  if (!redis) {
    return { usersProcessed: 0, interestRows: 0, hashtagRows: 0, affinityRows: 0 };
  }

  const userIds: string[] = [];
  for (let i = 0; i < batchSize; i++) {
    const uid = await redis.spop('rec:dirty_users').catch(() => null);
    if (!uid) break;
    userIds.push(uid);
  }

  if (userIds.length === 0) {
    return { usersProcessed: 0, interestRows: 0, hashtagRows: 0, affinityRows: 0 };
  }

  const { weights, halfLifeDays, shortHalfLifeMin, shortWeight } = await loadBaseConfig(prisma);
  const now = Date.now();
  const since = new Date(now - lookbackDays * 24 * 60 * 60 * 1000);

  let interestRows = 0;
  let hashtagRows = 0;
  let affinityRows = 0;

  for (const userId of userIds) {
    const res = await rebuildSingleUser(
      prisma,
      userId,
      weights,
      halfLifeDays,
      shortHalfLifeMin,
      shortWeight,
      since,
      now,
    );
    interestRows += res.interestRows;
    hashtagRows += res.hashtagRows;
    affinityRows += res.affinityRows;
  }

  return { usersProcessed: userIds.length, interestRows, hashtagRows, affinityRows };
}

/**
 * Full rebuild helper retained for manual/CLI backfills.
 */
export async function rebuildAllUserRecommendations(
  prisma: PrismaClient,
  lookbackDays = 90,
): Promise<{ usersProcessed: number; interestRows: number; hashtagRows: number; affinityRows: number }> {
  const { weights, halfLifeDays, shortHalfLifeMin, shortWeight } = await loadBaseConfig(prisma);
  const now = Date.now();
  const since = new Date(now - lookbackDays * 24 * 60 * 60 * 1000);

  const activeUsers = await prisma.userEvent.findMany({
    where: { createdAt: { gte: since } },
    distinct: ['userId'],
    select: { userId: true },
  });

  let interestRows = 0;
  let hashtagRows = 0;
  let affinityRows = 0;

  for (const { userId } of activeUsers) {
    const res = await rebuildSingleUser(
      prisma,
      userId,
      weights,
      halfLifeDays,
      shortHalfLifeMin,
      shortWeight,
      since,
      now,
    );
    interestRows += res.interestRows;
    hashtagRows += res.hashtagRows;
    affinityRows += res.affinityRows;
  }

  return { usersProcessed: activeUsers.length, interestRows, hashtagRows, affinityRows };
}
