import type { PrismaClient } from '@prisma/client';
import type Redis from 'ioredis';
import {
  DEFAULT_HOME_RECOMMENDATION_CONFIG,
  DEFAULT_REELS_RECOMMENDATION_CONFIG,
} from '@social/validation';

const REC_LIVE_CHANNEL = 'rec:live:channel';
const SHORT_TERM_TTL_SEC = 6 * 60 * 60; // 6 hours

interface RecConfigCacheEntry {
  config: any;
  fetchedAt: number;
}

const configCache = new Map<string, RecConfigCacheEntry>();

async function loadSurfaceConfig(prisma: PrismaClient, surface: 'HOME' | 'REELS') {
  const configId = surface === 'REELS' ? 'reels' : 'home';
  const fallback =
    surface === 'REELS' ? DEFAULT_REELS_RECOMMENDATION_CONFIG : DEFAULT_HOME_RECOMMENDATION_CONFIG;
  const cached = configCache.get(configId);
  if (cached && Date.now() - cached.fetchedAt < 30_000) {
    return cached.config;
  }
  try {
    const row = await prisma.recommendationConfig.findUnique({ where: { id: configId } });
    const raw = (row?.config as any) || fallback;
    const merged = {
      ...fallback,
      ...raw,
      eventWeights: { ...fallback.eventWeights, ...(raw.eventWeights || {}) },
      rankingWeights: { ...fallback.rankingWeights, ...(raw.rankingWeights || {}) },
    };
    configCache.set(configId, { config: merged, fetchedAt: Date.now() });
    return merged;
  } catch {
    return fallback;
  }
}

export function clearWorkerConfigCache(): void {
  configCache.clear();
}

export function computeSurfaceEventWeight(
  type: string,
  watchPct: number | null | undefined,
  activeDurationMs: number | null | undefined,
  eventWeights: Record<string, number>,
): number {
  switch (type) {
    case 'WATCH_PROGRESS': {
      if (typeof watchPct === 'number' && watchPct >= 75) return (eventWeights.watchOver50 ?? 1) * 1.5;
      if (typeof watchPct === 'number' && watchPct >= 50) return eventWeights.watchOver50 ?? 1;
      if (typeof activeDurationMs === 'number' && activeDurationMs >= 10_000) {
        return eventWeights.watchOver50 ?? 1;
      }
      return 0;
    }
    case 'COMPLETION':
      return eventWeights.completion ?? 3;
    case 'REPLAY':
      return eventWeights.replay ?? 3.5;
    case 'LIKE':
      return eventWeights.like ?? 3;
    case 'UNLIKE':
      return eventWeights.unlike ?? -1.5;
    case 'COMMENT':
      return eventWeights.comment ?? 5;
    case 'COMMENT_DELETE':
      return -(eventWeights.comment ?? 5) * 0.5;
    case 'SAVE':
      return eventWeights.save ?? 6;
    case 'UNSAVE':
      return eventWeights.unsave ?? -2.5;
    case 'SHARE':
      return eventWeights.share ?? 6;
    case 'FOLLOW_FROM_POST':
      return eventWeights.followFromPost ?? 3;
    case 'UNFOLLOW':
      return eventWeights.unfollow ?? -4;
    case 'PROFILE_VIEW':
      return eventWeights.profileView ?? 0.8;
    case 'HASHTAG_CLICK':
      return eventWeights.hashtagClick ?? 2.5;
    case 'TOPIC_CLICK':
      return eventWeights.topicClick ?? 2.5;
    case 'SEARCH_RESULT_CLICK':
      return eventWeights.searchClick ?? 2;
    case 'QUICK_SKIP':
      return eventWeights.quickSkip ?? -1;
    case 'NOT_INTERESTED':
      return eventWeights.notInterested ?? -8;
    case 'REPORT_CONTENT':
      return eventWeights.reportContent ?? -10;
    default:
      return 0;
  }
}

function computeConfidence(eventCount: number, k = 5): number {
  if (eventCount <= 0) return 0;
  return Number((1 - Math.exp(-eventCount / k)).toFixed(4));
}

function blendScore(
  shortTerm: number,
  longTerm: number,
  negative: number,
  shortTermWeight: number,
): number {
  const blended =
    shortTermWeight * shortTerm + (1 - shortTermWeight) * longTerm - 0.5 * negative;
  return Number(blended.toFixed(4));
}

function applyDecay(current: number, lastAt: Date | null | undefined, now: Date, halfLifeMinutes: number): number {
  if (!lastAt || !Number.isFinite(current) || current === 0 || halfLifeMinutes <= 0) return current || 0;
  const elapsedMin = Math.max(0, (now.getTime() - lastAt.getTime()) / 60_000);
  if (elapsedMin < 1) return current;
  return current * Math.pow(0.5, elapsedMin / halfLifeMinutes);
}

export interface ProcessRecEventBatchPayload {
  userId: string;
  eventIds: string[];
  watchSessionIds?: string[];
  surface?: 'HOME' | 'REELS' | null;
}

/**
 * Incrementally updates UserInterest, UserHashtagInterest, UserAuthorAffinity,
 * and Redis short-term session vectors for a newly ingested batch of events.
 */
export async function processRecEventBatchJob(
  prisma: PrismaClient,
  redis: Redis | null,
  payload: ProcessRecEventBatchPayload,
): Promise<{ eventsProcessed: number; topicsUpdated: number; hashtagsUpdated: number; authorsUpdated: number }> {
  if (!payload.userId || !payload.eventIds?.length) {
    return { eventsProcessed: 0, topicsUpdated: 0, hashtagsUpdated: 0, authorsUpdated: 0 };
  }

  const events = await prisma.userEvent.findMany({
    where: {
      userId: payload.userId,
      eventId: { in: payload.eventIds },
    },
    select: {
      id: true,
      eventId: true,
      type: true,
      watchPct: true,
      activeDurationMs: true,
      feedSurface: true,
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
    orderBy: { createdAt: 'asc' },
  });

  if (events.length === 0) {
    return { eventsProcessed: 0, topicsUpdated: 0, hashtagsUpdated: 0, authorsUpdated: 0 };
  }

  const now = new Date();
  const topicDeltas = new Map<string, { pos: number; neg: number; count: number; surface: 'HOME' | 'REELS' }>();
  const hashtagDeltas = new Map<string, { pos: number; neg: number; count: number; surface: 'HOME' | 'REELS' }>();
  const authorDeltas = new Map<
    string,
    { pos: number; neg: number; count: number; watches: number; skips: number; completions: number; surface: 'HOME' | 'REELS' }
  >();

  const [homeCfg, reelsCfg] = await Promise.all([
    loadSurfaceConfig(prisma, 'HOME'),
    loadSurfaceConfig(prisma, 'REELS'),
  ]);

  for (const ev of events) {
    const surface: 'HOME' | 'REELS' = ev.feedSurface === 'REELS' ? 'REELS' : 'HOME';
    const cfg = surface === 'REELS' ? reelsCfg : homeCfg;
    const rawWeight = computeSurfaceEventWeight(ev.type, ev.watchPct, ev.activeDurationMs, cfg.eventWeights);
    if (rawWeight === 0) continue;

    const pos = rawWeight > 0 ? rawWeight : 0;
    const neg = rawWeight < 0 ? Math.abs(rawWeight) : 0;

    // 1. Direct topic/hashtag/profile click events without postId
    if (ev.type === 'TOPIC_CLICK' && ev.targetEntityId) {
      const cur = topicDeltas.get(ev.targetEntityId) ?? { pos: 0, neg: 0, count: 0, surface };
      cur.pos += pos;
      cur.count += 1;
      topicDeltas.set(ev.targetEntityId, cur);
    } else if (ev.type === 'HASHTAG_CLICK' && ev.targetEntityId) {
      const cur = hashtagDeltas.get(ev.targetEntityId) ?? { pos: 0, neg: 0, count: 0, surface };
      cur.pos += pos;
      cur.count += 1;
      hashtagDeltas.set(ev.targetEntityId, cur);
    } else if (
      (ev.type === 'PROFILE_VIEW' || ev.type === 'FOLLOW_FROM_POST' || ev.type === 'UNFOLLOW') &&
      ev.targetEntityId &&
      ev.targetEntityId !== payload.userId
    ) {
      const cur = authorDeltas.get(ev.targetEntityId) ?? {
        pos: 0,
        neg: 0,
        count: 0,
        watches: 0,
        skips: 0,
        completions: 0,
        surface,
      };
      cur.pos += pos;
      cur.neg += neg;
      cur.count += 1;
      authorDeltas.set(ev.targetEntityId, cur);
    }

    // 2. Post-linked signals (never let self-interactions pollute personal interests)
    if (ev.post && ev.post.authorId !== payload.userId) {
      if (ev.post.authorId) {
        const cur = authorDeltas.get(ev.post.authorId) ?? {
          pos: 0,
          neg: 0,
          count: 0,
          watches: 0,
          skips: 0,
          completions: 0,
          surface,
        };
        cur.pos += pos * (ev.type === 'FOLLOW_FROM_POST' ? 1.5 : 0.7);
        cur.neg += neg * 0.7;
        cur.count += 1;
        if (ev.type === 'WATCH_PROGRESS') cur.watches += 1;
        if (ev.type === 'QUICK_SKIP') cur.skips += 1;
        if (ev.type === 'COMPLETION' || ev.type === 'REPLAY') cur.completions += 1;
        authorDeltas.set(ev.post.authorId, cur);
      }

      for (const pt of ev.post.postTopics ?? []) {
        const cur = topicDeltas.get(pt.topicId) ?? { pos: 0, neg: 0, count: 0, surface };
        cur.pos += pos;
        cur.neg += neg;
        cur.count += 1;
        topicDeltas.set(pt.topicId, cur);
      }

      for (const ph of ev.post.postHashtags ?? []) {
        const cur = hashtagDeltas.get(ph.hashtagId) ?? { pos: 0, neg: 0, count: 0, surface };
        cur.pos += pos;
        cur.neg += neg;
        cur.count += 1;
        hashtagDeltas.set(ph.hashtagId, cur);
      }
    }
  }

  // Persist topic deltas
  for (const [topicId, delta] of topicDeltas.entries()) {
    const cfg = delta.surface === 'REELS' ? reelsCfg : homeCfg;
    const shortHalfLife = cfg.shortTermHalfLifeMinutes ?? 60;
    const longHalfLife = (cfg.halfLifeDays ?? 14) * 24 * 60;
    const alpha = cfg.shortTermWeight ?? 0.4;

    const existing = await prisma.userInterest.findUnique({
      where: { userId_topicId: { userId: payload.userId, topicId } },
    });
    const nextShort =
      applyDecay(existing?.shortTermScore ?? 0, existing?.lastEventAt, now, shortHalfLife) +
      delta.pos -
      delta.neg * 0.6;
    const nextLong =
      applyDecay(existing?.longTermScore ?? existing?.score ?? 0, existing?.lastEventAt, now, longHalfLife) +
      delta.pos -
      delta.neg * 0.3;
    const nextNeg =
      applyDecay(existing?.negativeScore ?? 0, existing?.lastEventAt, now, longHalfLife) + delta.neg;
    const nextCount = (existing?.eventCount ?? 0) + delta.count;
    const nextConf = computeConfidence(nextCount);
    const nextScore = blendScore(nextShort, nextLong, nextNeg, alpha);

    await prisma.userInterest.upsert({
      where: { userId_topicId: { userId: payload.userId, topicId } },
      update: {
        score: nextScore,
        shortTermScore: Number(nextShort.toFixed(4)),
        longTermScore: Number(nextLong.toFixed(4)),
        negativeScore: Number(nextNeg.toFixed(4)),
        confidence: nextConf,
        eventCount: nextCount,
        lastEventAt: now,
      },
      create: {
        userId: payload.userId,
        topicId,
        score: nextScore,
        shortTermScore: Number(nextShort.toFixed(4)),
        longTermScore: Number(nextLong.toFixed(4)),
        negativeScore: Number(nextNeg.toFixed(4)),
        confidence: nextConf,
        eventCount: nextCount,
        lastEventAt: now,
      },
    });

    if (redis) {
      const key = `rec:short:${payload.userId}:${delta.surface}`;
      await redis.hset(key, `t:${topicId}`, String(Number(nextShort.toFixed(3)))).catch(() => {});
      await redis.expire(key, SHORT_TERM_TTL_SEC).catch(() => {});
    }
  }

  // Persist hashtag deltas
  for (const [hashtagId, delta] of hashtagDeltas.entries()) {
    const cfg = delta.surface === 'REELS' ? reelsCfg : homeCfg;
    const shortHalfLife = cfg.shortTermHalfLifeMinutes ?? 60;
    const longHalfLife = (cfg.halfLifeDays ?? 14) * 24 * 60;
    const alpha = cfg.shortTermWeight ?? 0.4;

    const existing = await prisma.userHashtagInterest.findUnique({
      where: { userId_hashtagId: { userId: payload.userId, hashtagId } },
    });
    const nextShort =
      applyDecay(existing?.shortTermScore ?? 0, existing?.lastEventAt, now, shortHalfLife) +
      delta.pos -
      delta.neg * 0.6;
    const nextLong =
      applyDecay(existing?.longTermScore ?? existing?.score ?? 0, existing?.lastEventAt, now, longHalfLife) +
      delta.pos -
      delta.neg * 0.3;
    const nextNeg =
      applyDecay(existing?.negativeScore ?? 0, existing?.lastEventAt, now, longHalfLife) + delta.neg;
    const nextCount = (existing?.eventCount ?? 0) + delta.count;
    const nextConf = computeConfidence(nextCount);
    const nextScore = blendScore(nextShort, nextLong, nextNeg, alpha);

    await prisma.userHashtagInterest.upsert({
      where: { userId_hashtagId: { userId: payload.userId, hashtagId } },
      update: {
        score: nextScore,
        shortTermScore: Number(nextShort.toFixed(4)),
        longTermScore: Number(nextLong.toFixed(4)),
        negativeScore: Number(nextNeg.toFixed(4)),
        confidence: nextConf,
        eventCount: nextCount,
        lastEventAt: now,
      },
      create: {
        userId: payload.userId,
        hashtagId,
        score: nextScore,
        shortTermScore: Number(nextShort.toFixed(4)),
        longTermScore: Number(nextLong.toFixed(4)),
        negativeScore: Number(nextNeg.toFixed(4)),
        confidence: nextConf,
        eventCount: nextCount,
        lastEventAt: now,
      },
    });

    if (redis) {
      const key = `rec:short:${payload.userId}:${delta.surface}`;
      await redis.hset(key, `h:${hashtagId}`, String(Number(nextShort.toFixed(3)))).catch(() => {});
      await redis.expire(key, SHORT_TERM_TTL_SEC).catch(() => {});
    }
  }

  // Persist author affinity deltas
  for (const [authorId, delta] of authorDeltas.entries()) {
    const cfg = delta.surface === 'REELS' ? reelsCfg : homeCfg;
    const shortHalfLife = cfg.shortTermHalfLifeMinutes ?? 60;
    const longHalfLife = (cfg.halfLifeDays ?? 14) * 24 * 60;
    const alpha = cfg.shortTermWeight ?? 0.4;

    const existing = await prisma.userAuthorAffinity.findUnique({
      where: { userId_authorId: { userId: payload.userId, authorId } },
    });
    const nextShort =
      applyDecay(existing?.shortTermScore ?? 0, existing?.lastEventAt, now, shortHalfLife) +
      delta.pos -
      delta.neg * 0.6;
    const nextLong =
      applyDecay(existing?.longTermScore ?? existing?.score ?? 0, existing?.lastEventAt, now, longHalfLife) +
      delta.pos -
      delta.neg * 0.3;
    const nextNeg =
      applyDecay(existing?.negativeScore ?? 0, existing?.lastEventAt, now, longHalfLife) + delta.neg;
    const watches = (existing?.watchCount ?? 0) + delta.watches;
    const skips = (existing?.skipCount ?? 0) + delta.skips;
    const completions = (existing?.completionCount ?? 0) + delta.completions;
    const nextConf = computeConfidence(watches + completions + delta.count);
    const nextScore = blendScore(nextShort, nextLong, nextNeg, alpha);

    await prisma.userAuthorAffinity.upsert({
      where: { userId_authorId: { userId: payload.userId, authorId } },
      update: {
        score: nextScore,
        shortTermScore: Number(nextShort.toFixed(4)),
        longTermScore: Number(nextLong.toFixed(4)),
        negativeScore: Number(nextNeg.toFixed(4)),
        watchCount: watches,
        skipCount: skips,
        completionCount: completions,
        confidence: nextConf,
        lastEventAt: now,
      },
      create: {
        userId: payload.userId,
        authorId,
        score: nextScore,
        shortTermScore: Number(nextShort.toFixed(4)),
        longTermScore: Number(nextLong.toFixed(4)),
        negativeScore: Number(nextNeg.toFixed(4)),
        watchCount: watches,
        skipCount: skips,
        completionCount: completions,
        confidence: nextConf,
        lastEventAt: now,
      },
    });

    if (redis) {
      const key = `rec:short:${payload.userId}:${delta.surface}`;
      await redis.hset(key, `a:${authorId}`, String(Number(nextShort.toFixed(3)))).catch(() => {});
      await redis.expire(key, SHORT_TERM_TTL_SEC).catch(() => {});
    }
  }

  // Publish live profile update for watched-user admin views
  if (redis && (topicDeltas.size > 0 || hashtagDeltas.size > 0 || authorDeltas.size > 0)) {
    await redis
      .publish(
        REC_LIVE_CHANNEL,
        JSON.stringify({
          kind: 'profile_updated',
          userId: payload.userId,
          surface: payload.surface ?? 'HOME',
          topicsUpdated: topicDeltas.size,
          hashtagsUpdated: hashtagDeltas.size,
          authorsUpdated: authorDeltas.size,
          ts: now.toISOString(),
        }),
      )
      .catch(() => {});
  }

  return {
    eventsProcessed: events.length,
    topicsUpdated: topicDeltas.size,
    hashtagsUpdated: hashtagDeltas.size,
    authorsUpdated: authorDeltas.size,
  };
}
