import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import type {
  BatchTriggerReason,
  ExhaustionContinueStatus,
  ExhaustionInfoDto,
  ExhaustionType,
  FeedSurface,
  FeedTypeFilter,
  PoolExhaustionLevel,
  RecommendationConfigId,
  RecommendationWeightsConfigDto,
} from '@social/types';
import { recommendationWeightsConfigSchema } from '@social/validation';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { REC_LIVE_CHANNEL } from '../sessions/sessions.service';
import {
  cloneDefaultConfig,
  cloneHomeDefaultConfig,
  cloneReelsDefaultConfig,
  computeEffectiveInterestScore,
  computeEventWeight,
  computeTimeDecay,
  rankAndDiversifyWithTrace,
  type RankablePostCandidate,
  type ScoredCandidate,
  type TracedCandidateResult,
} from './ranking.engine';

const RANKED_CACHE_TTL_SEC = 60; // 1 minute
const CONFIG_CACHE_TTL_SEC = 60;
const HOME_EXCLUDED_SURFACE_HASHTAGS = new Set(['reels', 'reel', 'shorts', 'short']);

export interface TopicExhaustionDetail {
  id: string;
  slug: string;
  name: string;
  available: number;
  remaining: number;
}

export interface ExhaustionDetails {
  type: ExhaustionType;
  level: PoolExhaustionLevel;
  relatedExhausted: boolean;
  feedSurface: FeedSurface;
  feedType: FeedTypeFilter;
  message: string;
  detail: string | null;
  exhaustedCategory: string | null;
  unseenCount: number;
  remainingRelatedCount: number;
  remainingPoolCount: number;
  remainingEligibleCount: number;
  canContinueWithRemaining: boolean;
  expandedCount: number;
  exhaustedTopics: TopicExhaustionDetail[];
  lowTopics: TopicExhaustionDetail[];
  exhaustedHashtags: string[];
}

export interface RankingPipelineStats {
  configId: RecommendationConfigId;
  configVersion: number;
  config: RecommendationWeightsConfigDto;
  candidatesCount: number;
  bySource: { followed: number; interests: number; trending_or_new: number; expanded: number };
  afterFilterCount: number;
  byFilterReason: { seen: number; duplicate: number; excluded_author: number; hidden_post: number };
  scoredCount: number;
  exhaustionLevel: PoolExhaustionLevel;
  exhaustionDetails: ExhaustionDetails;
  hasMoreEligible: boolean;
  drivingEventIds: string[];
  topRanked: ScoredCandidate[];
  tracedCandidates: TracedCandidateResult[];
}

export interface DynamicBatchResult {
  postIds: string[];
  batchId: string | null;
  exhaustionLevel: PoolExhaustionLevel;
  exhaustion: ExhaustionInfoDto;
  hasMore: boolean;
  configId: RecommendationConfigId;
  configVersion: number;
}

function surfaceNoun(surface: FeedSurface, feedType?: FeedTypeFilter): { singular: string; plural: string } {
  if (surface === 'REELS' || feedType === 'REEL') return { singular: 'Reel', plural: 'Reels' };
  if (feedType === 'POLL') return { singular: 'poll', plural: 'polls' };
  if (feedType === 'TEXT') return { singular: 'text post', plural: 'text posts' };
  if (feedType === 'MEDIA') return { singular: 'media post', plural: 'media posts' };
  return { singular: 'post', plural: 'posts' };
}

export function buildExhaustionPresentation(params: {
  type: ExhaustionType;
  surface: FeedSurface;
  feedType: FeedTypeFilter;
  exhaustedTopics: TopicExhaustionDetail[];
  exhaustedHashtags: string[];
  remainingEligibleCount: number;
  isRemainingMode?: boolean;
}): { message: string; detail: string | null; exhaustedCategory: string | null } {
  const noun = surfaceNoun(params.surface, params.feedType);
  const topicNames = params.exhaustedTopics.map((t) => t.name).filter(Boolean);
  const hashtagLabels = params.exhaustedHashtags.slice(0, 3).map((t) => `#${t.replace(/^#+/, '')}`);
  const categoryLabels = [...topicNames, ...hashtagLabels];
  const primaryCategory = topicNames[0] || hashtagLabels[0] || null;
  const detail = categoryLabels.length > 0 ? categoryLabels.slice(0, 4).join(', ') : null;

  switch (params.type) {
    case 'RELATED_REELS_FINISHED':
      return {
        message: detail
          ? `You've watched all eligible Reels related to ${detail}.`
          : `No more Reels matching your current interests.`,
        detail,
        exhaustedCategory: primaryCategory || 'Related Reels',
      };
    case 'RELATED_CONTENT_FINISHED':
      return {
        message: detail
          ? `You've viewed all eligible ${noun.plural} related to ${detail}.`
          : `No more ${noun.plural} matching your current interests.`,
        detail,
        exhaustedCategory: primaryCategory || 'Related content',
      };
    case 'CANDIDATE_POOL_EXHAUSTED':
      return {
        message:
          params.remainingEligibleCount > 0
            ? `No more eligible ${noun.plural} in the current recommendation pool. ${params.remainingEligibleCount} more ${params.remainingEligibleCount === 1 ? noun.singular : noun.plural} available.`
            : `No more eligible ${noun.plural} in the current recommendation pool.`,
        detail: detail || `${params.remainingEligibleCount} remaining`,
        exhaustedCategory: primaryCategory || 'Recommendation pool',
      };
    case 'ALL_CONTENT_FINISHED':
      return {
        message: `You've finished all available ${noun.plural} for now.`,
        detail: params.isRemainingMode ? null : detail,
        exhaustedCategory: params.isRemainingMode
          ? `All ${noun.plural}`
          : primaryCategory || `All ${noun.plural}`,
      };
    case 'NONE':
    default:
      return {
        message: '',
        detail: null,
        exhaustedCategory: null,
      };
  }
}

@Injectable()
export class RecommendationService {
  private readonly logger = new Logger(RecommendationService.name);

  constructor(
    private readonly prismaService: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
  ) {}

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  async getConfigForId(
    configId: RecommendationConfigId = 'home',
  ): Promise<{ id: RecommendationConfigId; version: number; config: RecommendationWeightsConfigDto }> {
    const cacheKey = `rec:cfg:${configId}`;
    const fallback =
      configId === 'reels'
        ? cloneReelsDefaultConfig()
        : configId === 'home'
          ? cloneHomeDefaultConfig()
          : cloneDefaultConfig();

    try {
      const cached = await this.redisClient.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.config && typeof parsed.version === 'number') {
          return { id: configId, version: parsed.version, config: parsed.config };
        }
      }
    } catch {
      // Fall through to DB
    }

    try {
      if (!this.prisma.recommendationConfig) {
        return { id: configId, version: 1, config: fallback };
      }
      const row =
        (await this.prisma.recommendationConfig.findUnique({ where: { id: configId } })) ??
        (configId !== 'default'
          ? await this.prisma.recommendationConfig.findUnique({ where: { id: 'default' } })
          : null);
      if (!row?.config) {
        return { id: configId, version: row?.version ?? 1, config: fallback };
      }
      const parsed = recommendationWeightsConfigSchema.safeParse(row.config);
      const merged: RecommendationWeightsConfigDto = parsed.success
        ? {
            ...fallback,
            ...(parsed.data as any),
            eventWeights: { ...fallback.eventWeights, ...((parsed.data as any).eventWeights || {}) },
            rankingWeights: { ...fallback.rankingWeights, ...((parsed.data as any).rankingWeights || {}) },
          }
        : fallback;

      const result = { id: (row.id as RecommendationConfigId) || configId, version: row.version ?? 1, config: merged };
      try {
        await this.redisClient.set(cacheKey, JSON.stringify(result), 'EX', CONFIG_CACHE_TTL_SEC);
      } catch {
        // Non-fatal
      }
      return result;
    } catch {
      return { id: configId, version: 1, config: fallback };
    }
  }

  async getConfigWithVersion(
    surface?: FeedSurface,
  ): Promise<{ id: RecommendationConfigId; version: number; config: RecommendationWeightsConfigDto }> {
    const configId: RecommendationConfigId = surface === 'REELS' ? 'reels' : 'home';
    return this.getConfigForId(configId);
  }

  async getConfig(surface?: FeedSurface): Promise<RecommendationWeightsConfigDto> {
    const { config } = await this.getConfigWithVersion(surface);
    return config;
  }

  async invalidateConfigCache(configId: RecommendationConfigId): Promise<void> {
    try {
      await this.redisClient.del(`rec:cfg:${configId}`);
    } catch {
      // Non-fatal
    }
  }

  async invalidateUserCache(userId: string): Promise<void> {
    try {
      await this.redisClient.incr(`feed:foryou:${userId}:version`);
    } catch {
      // Non-fatal cache invalidation
    }
  }

  private async getCacheVersion(userId: string): Promise<string> {
    try {
      return (await this.redisClient.get(`feed:foryou:${userId}:version`)) || '0';
    } catch {
      return '0';
    }
  }

  private async readShortTermRedisVectors(userId: string, surface: FeedSurface) {
    const shortTopic = new Map<string, number>();
    const shortHashtag = new Map<string, number>();
    const shortAuthor = new Map<string, number>();
    try {
      if (typeof (this.redisClient as any).hgetall !== 'function') {
        return { shortTopic, shortHashtag, shortAuthor };
      }
      const raw = await this.redisClient.hgetall(`rec:short:${userId}:${surface}`);
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
          const num = Number(v);
          if (!Number.isFinite(num)) continue;
          if (k.startsWith('t:')) shortTopic.set(k.slice(2), num);
          else if (k.startsWith('h:')) shortHashtag.set(k.slice(2), num);
          else if (k.startsWith('a:')) shortAuthor.set(k.slice(2), num);
        }
      }
    } catch {
      // Non-fatal
    }
    return { shortTopic, shortHashtag, shortAuthor };
  }

  private async readSeenRedisSets(userId: string, surface: FeedSurface, sessionId?: string | null): Promise<Set<string>> {
    const seen = new Set<string>();
    try {
      const [userSeen, sessSeen] = await Promise.all([
        this.redisClient.smembers?.(`rec:seen:${userId}:${surface}`).catch(() => []) ?? [],
        sessionId
          ? this.redisClient.smembers?.(`rec:seen:sess:${sessionId}:${surface}`).catch(() => []) ?? []
          : Promise.resolve([]),
      ]);
      for (const id of userSeen) seen.add(id);
      for (const id of sessSeen) seen.add(id);
    } catch {
      // Non-fatal
    }
    return seen;
  }

  private async readTrendingPostIds(surface: FeedSurface, limit = 100): Promise<string[]> {
    try {
      if (typeof (this.redisClient as any).zrevrange !== 'function') return [];
      const ids = await this.redisClient.zrevrange(`rec:trending:${surface}`, 0, limit - 1);
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  }

  private async publishLiveEvent(payload: Record<string, unknown>): Promise<void> {
    try {
      if (typeof (this.redisClient as any).publish === 'function') {
        await this.redisClient.publish(REC_LIVE_CHANNEL, JSON.stringify(payload));
      }
    } catch {
      // Non-fatal
    }
  }

  /**
   * Non-blocking trace writer capturing the EXACT config snapshot, batchId, drivingEventIds,
   * and exhaustion status used for every ranking decision.
   */
  private recordFeedTraceAsync(params: {
    userId: string;
    sourceTab: string;
    feedType: string;
    feedSurface: FeedSurface;
    sessionId?: string | null;
    batchId?: string | null;
    triggerReason: BatchTriggerReason;
    durationMs: number;
    cacheHit: boolean;
    pipeline: RankingPipelineStats;
    finalShown: number;
  }): void {
    void (async () => {
      try {
        if (!this.prisma.feedTrace) return;
        await this.prisma.feedTrace.create({
          data: {
            userId: params.userId,
            sourceTab: params.sourceTab,
            feedType: params.feedType,
            feedSurface: params.feedSurface,
            sessionId: params.sessionId ?? null,
            batchId: params.batchId ?? null,
            configId: params.pipeline.configId,
            configVersion: params.pipeline.configVersion,
            configSnapshot: params.pipeline.config as any,
            triggerReason: params.triggerReason,
            drivingEventIds: params.pipeline.drivingEventIds,
            exhaustionStatus: params.pipeline.exhaustionDetails as any,
            durationMs: Math.max(0, Math.round(params.durationMs)),
            cacheHit: params.cacheHit,
            counts: {
              candidates: params.pipeline.candidatesCount,
              bySource: params.pipeline.bySource,
              filtered: params.pipeline.afterFilterCount,
              byFilterReason: params.pipeline.byFilterReason,
              scored: params.pipeline.scoredCount,
              finalShown: params.finalShown,
            } as any,
            candidates: params.pipeline.tracedCandidates.slice(0, 80).map((c) => ({
              postId: c.postId,
              authorId: c.authorId,
              source: c.source,
              isExploration: c.isExploration,
              filterReason: c.moveReason === 'seen_demoted' ? 'seen' : null,
              scoreParts: c.breakdown,
              totalScore: c.score,
              preDiversityPos: c.preDiversityPos,
              postDiversityPos: c.postDiversityPos,
              moveReason: c.moveReason,
            })) as any,
          },
        });
      } catch {
        // Never break or slow down feed requests
      }
    })();
  }

  /**
   * Backward-compatible ranked ID list used by `GET /api/feed`.
   */
  async getRankedPostIds(params: {
    userId: string;
    type: FeedTypeFilter;
    excludedAuthorIds: Set<string>;
    hiddenPostIds: Set<string>;
    allowedFollowingIds: string[];
    pageSize: number;
  }): Promise<{ ids: string[]; cacheHit: boolean }> {
    const startedAt = Date.now();
    const surface: FeedSurface = params.type === 'REEL' ? 'REELS' : 'HOME';
    const version = await this.getCacheVersion(params.userId);
    const cacheKey = `feed:foryou:${params.userId}:v${version}:${params.type}`;

    try {
      const cached = await this.redisClient.get(cacheKey);
      if (cached) {
        const ids = JSON.parse(cached) as string[];
        if (Array.isArray(ids)) {
          return { ids, cacheHit: true };
        }
      }
    } catch {
      // Fall through to compute
    }

    const pipeline = await this.runRankingPipeline({
      userId: params.userId,
      type: params.type,
      surface,
      excludedAuthorIds: params.excludedAuthorIds,
      hiddenPostIds: params.hiddenPostIds,
      allowedFollowingIds: params.allowedFollowingIds,
      pageSize: params.pageSize,
    });

    const ids = pipeline.topRanked.map((c) => c.postId);

    try {
      await this.redisClient.set(cacheKey, JSON.stringify(ids), 'EX', RANKED_CACHE_TTL_SEC);
    } catch {
      // Non-fatal
    }

    this.recordFeedTraceAsync({
      userId: params.userId,
      sourceTab: 'for-you',
      feedType: params.type,
      feedSurface: surface,
      triggerReason: 'INITIAL',
      durationMs: Date.now() - startedAt,
      cacheHit: false,
      pipeline,
      finalShown: Math.min(params.pageSize, ids.length),
    });

    if (
      pipeline.exhaustionLevel !== 'NONE' ||
      pipeline.exhaustionDetails.relatedExhausted
    ) {
      void this.emitExhaustionAlert({
        userId: params.userId,
        batchId: null,
        details: pipeline.exhaustionDetails,
      });
    }

    return { ids, cacheHit: false };
  }

  private async emitExhaustionAlert(params: {
    userId: string;
    batchId: string | null;
    details: ExhaustionDetails;
    continuedAt?: string | null;
    continuedStatus?: ExhaustionContinueStatus | null;
    loadedAfterContinueCount?: number | null;
    continuedByBatchId?: string | null;
    isUpdate?: boolean;
  }): Promise<void> {
    let username = params.userId;
    try {
      const u = await this.prisma.user.findUnique({
        where: { id: params.userId },
        select: { username: true },
      });
      if (u?.username) username = u.username;
    } catch {
      // Non-fatal
    }

    void this.publishLiveEvent({
      kind: 'exhaustion_alert',
      id: params.batchId || `ex_${params.userId}_${Date.now()}`,
      userId: params.userId,
      username,
      batchId: params.batchId,
      surface: params.details.feedSurface,
      feedType: params.details.feedType,
      exhaustionLevel: params.details.level,
      exhaustionType: params.details.type,
      exhaustionMessage: params.details.message,
      exhaustedCategory: params.details.exhaustedCategory,
      relatedExhausted: params.details.relatedExhausted,
      exhaustedTopics: params.details.exhaustedTopics,
      lowTopics: params.details.lowTopics,
      exhaustedHashtags: params.details.exhaustedHashtags,
      remainingCount: params.details.unseenCount,
      remainingEligibleCount: params.details.remainingEligibleCount,
      expandedCount: params.details.expandedCount,
      continuedAt: params.continuedAt ?? null,
      continuedStatus: params.continuedStatus ?? null,
      loadedAfterContinueCount: params.loadedAfterContinueCount ?? null,
      continuedByBatchId: params.continuedByBatchId ?? null,
      isUpdate: Boolean(params.isUpdate),
      ts: new Date().toISOString(),
    });
  }

  private toExhaustionInfoDto(
    details: ExhaustionDetails,
    batchId: string | null,
  ): ExhaustionInfoDto {
    const surface: 'HOME' | 'REELS' = details.feedSurface === 'REELS' ? 'REELS' : 'HOME';
    return {
      type: details.type,
      level: details.level,
      surface,
      feedType: details.feedType,
      batchId,
      message: details.message,
      detail: details.detail,
      exhaustedTopics: details.exhaustedTopics,
      lowTopics: details.lowTopics,
      exhaustedHashtags: details.exhaustedHashtags,
      remainingRelatedCount: details.remainingRelatedCount,
      remainingPoolCount: details.remainingPoolCount,
      remainingEligibleCount: details.remainingEligibleCount,
      canContinueWithRemaining: details.canContinueWithRemaining,
    };
  }

  /**
   * Real-time dynamic batch endpoint (`POST /api/feed/next`).
   * Re-ranks fresh candidates using live Redis short-term vectors, excludes seen/displayed posts,
   * records RecommendationBatch + FeedImpression + FeedTrace with exact configSnapshot,
   * stops at exhaustion points instead of silently mixing unrelated content,
   * and tracks "Continue with remaining" user actions + outcomes.
   */
  async getDynamicBatch(params: {
    userId: string;
    type: FeedTypeFilter;
    surface: FeedSurface;
    limit: number;
    sessionId?: string | null;
    excludePostIds: string[];
    excludedAuthorIds: Set<string>;
    hiddenPostIds: Set<string>;
    allowedFollowingIds: string[];
    triggerReason: BatchTriggerReason;
    batchIndex: number;
    includeRemaining?: boolean;
    includeSeen?: boolean;
    exhaustionBatchId?: string | null;
  }): Promise<DynamicBatchResult> {
    const startedAt = Date.now();
    const excludeSet = new Set(params.excludePostIds);
    const isRemainingMode = Boolean(
      params.includeRemaining || params.includeSeen || params.triggerReason === 'EXHAUSTION_EXPAND',
    );

    let pipeline: RankingPipelineStats;
    try {
      pipeline = await this.runRankingPipeline({
        userId: params.userId,
        type: params.type,
        surface: params.surface,
        sessionId: params.sessionId,
        excludePostIds: excludeSet,
        excludedAuthorIds: params.excludedAuthorIds,
        hiddenPostIds: params.hiddenPostIds,
        allowedFollowingIds: params.allowedFollowingIds,
        pageSize: params.limit,
        includeRemaining: isRemainingMode,
        includeSeen: Boolean(params.includeSeen),
        triggerReason: params.triggerReason,
        batchIndex: params.batchIndex,
      });
    } catch (err) {
      if (params.exhaustionBatchId && this.prisma.recommendationBatch?.updateMany) {
        try {
          await this.prisma.recommendationBatch.updateMany({
            where: { id: params.exhaustionBatchId, userId: params.userId },
            data: {
              continuedAt: new Date(),
              continuedStatus: 'FAILED',
              loadedAfterContinueCount: 0,
            },
          });
        } catch {
          // Non-fatal
        }
      }
      throw err;
    }

    const selected = pipeline.topRanked.slice(0, params.limit);
    const postIds = selected.map((c) => c.postId);
    const hasMore =
      pipeline.exhaustionDetails.type === 'NONE' &&
      (pipeline.topRanked.length > params.limit || pipeline.hasMoreEligible);

    // Reset dirty accumulator after fresh re-rank
    try {
      await this.redisClient.del?.(`rec:dirty:${params.userId}:${params.surface}`);
    } catch {
      // Non-fatal
    }

    const isExhaustionEvent =
      pipeline.exhaustionDetails.type !== 'NONE' ||
      pipeline.exhaustionLevel !== 'NONE';

    // Avoid duplicate exhaustion alert rows when refreshing/revisiting the same exhaustion state in a session
    let batchId: string | null = null;
    let reusedExhaustionBatch = false;
    try {
      if (
        this.prisma.recommendationBatch &&
        postIds.length === 0 &&
        pipeline.exhaustionDetails.type !== 'NONE' &&
        params.sessionId &&
        typeof this.prisma.recommendationBatch.findFirst === 'function'
      ) {
        const recentSame = await this.prisma.recommendationBatch.findFirst({
          where: {
            userId: params.userId,
            sessionId: params.sessionId,
            feedSurface: params.surface,
            feedType: params.type,
            exhaustionType: pipeline.exhaustionDetails.type,
            exhaustedCategory: pipeline.exhaustionDetails.exhaustedCategory ?? null,
            createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (recentSame?.id) {
          batchId = recentSame.id;
          reusedExhaustionBatch = true;
        }
      }

      const shouldPersistBatch = !reusedExhaustionBatch && (postIds.length > 0 || isExhaustionEvent);
      if (this.prisma.recommendationBatch && shouldPersistBatch) {
        const batch = await this.prisma.recommendationBatch.create({
          data: {
            userId: params.userId,
            sessionId: params.sessionId ?? null,
            feedSurface: params.surface,
            feedType: params.type,
            tab: 'for-you',
            batchIndex: params.batchIndex,
            configId: pipeline.configId,
            configVersion: pipeline.configVersion,
            configSnapshot: {
              ...(pipeline.config as any),
              _exhaustionDetails: pipeline.exhaustionDetails,
            } as any,
            triggerReason: params.triggerReason,
            poolExhaustionLevel: pipeline.exhaustionLevel,
            exhaustionType:
              pipeline.exhaustionDetails.type !== 'NONE' ? pipeline.exhaustionDetails.type : null,
            exhaustionMessage:
              pipeline.exhaustionDetails.type !== 'NONE' ? pipeline.exhaustionDetails.message : null,
            exhaustedCategory:
              pipeline.exhaustionDetails.type !== 'NONE'
                ? pipeline.exhaustionDetails.exhaustedCategory
                : null,
            recommendedCount: postIds.length,
          },
          select: { id: true },
        });
        batchId = batch.id;

        if (this.prisma.feedImpression && postIds.length > 0) {
          const tracedById = new Map(pipeline.tracedCandidates.map((t) => [t.postId, t]));
          await this.prisma.feedImpression.createMany({
            data: selected.map((cand, idx) => {
              const traced = tracedById.get(cand.postId);
              return {
                impressionKey: `${batch.id}:${cand.postId}`,
                userId: params.userId,
                sessionId: params.sessionId ?? null,
                batchId: batch.id,
                postId: cand.postId,
                feedSurface: params.surface,
                rankPosition: idx + 1,
                score: cand.score,
                isExploration: traced?.isExploration ?? false,
                candidateSource: traced?.source ?? 'trending_or_new',
                outcome: 'RECOMMENDED',
              };
            }),
            skipDuplicates: true,
          });
        }
      }
    } catch (err: any) {
      this.logger.warn(`Failed to persist recommendation batch: ${err?.message}`);
    }

    // Track "Continue with remaining" user action & post-continue load outcome on the source exhaustion batch
    if (
      params.triggerReason === 'EXHAUSTION_EXPAND' &&
      params.exhaustionBatchId &&
      this.prisma.recommendationBatch
    ) {
      const continuedAt = new Date();
      const continuedStatus: ExhaustionContinueStatus = postIds.length > 0 ? 'LOADED' : 'EMPTY';
      try {
        if (typeof this.prisma.recommendationBatch.updateMany === 'function') {
          await this.prisma.recommendationBatch.updateMany({
            where: { id: params.exhaustionBatchId, userId: params.userId },
            data: {
              continuedAt,
              continuedStatus,
              loadedAfterContinueCount: postIds.length,
              continuedByBatchId: batchId,
            },
          });
        }

        let sourceDetails = pipeline.exhaustionDetails;
        if (typeof this.prisma.recommendationBatch.findFirst === 'function') {
          const src = await this.prisma.recommendationBatch.findFirst({
            where: { id: params.exhaustionBatchId, userId: params.userId },
            select: { configSnapshot: true, exhaustionType: true, exhaustionMessage: true, exhaustedCategory: true },
          });
          const exSnap = (src?.configSnapshot as any)?._exhaustionDetails;
          if (exSnap) {
            sourceDetails = {
              ...exSnap,
              type: (src?.exhaustionType as ExhaustionType) || exSnap.type || 'NONE',
              message: src?.exhaustionMessage || exSnap.message || '',
              exhaustedCategory: src?.exhaustedCategory || exSnap.exhaustedCategory || null,
            };
          }
        }

        void this.emitExhaustionAlert({
          userId: params.userId,
          batchId: params.exhaustionBatchId,
          details: sourceDetails,
          continuedAt: continuedAt.toISOString(),
          continuedStatus,
          loadedAfterContinueCount: postIds.length,
          continuedByBatchId: batchId,
          isUpdate: true,
        });
      } catch (err: any) {
        this.logger.warn(`Failed to update continuation tracking: ${err?.message}`);
      }
    }

    this.recordFeedTraceAsync({
      userId: params.userId,
      sourceTab: 'for-you',
      feedType: params.type,
      feedSurface: params.surface,
      sessionId: params.sessionId,
      batchId,
      triggerReason: params.triggerReason,
      durationMs: Date.now() - startedAt,
      cacheHit: false,
      pipeline,
      finalShown: postIds.length,
    });

    void this.publishLiveEvent({
      kind: 'batch_created',
      userId: params.userId,
      batchId,
      surface: params.surface,
      feedType: params.type,
      recommendedCount: postIds.length,
      triggerReason: params.triggerReason,
      exhaustionLevel: pipeline.exhaustionLevel,
      exhaustionType: pipeline.exhaustionDetails.type,
      relatedExhausted: pipeline.exhaustionDetails.relatedExhausted,
      ts: new Date().toISOString(),
    });

    if (
      !reusedExhaustionBatch &&
      (pipeline.exhaustionDetails.type !== 'NONE' || pipeline.exhaustionLevel !== 'NONE')
    ) {
      void this.emitExhaustionAlert({
        userId: params.userId,
        batchId,
        details: pipeline.exhaustionDetails,
      });
    }

    return {
      postIds,
      batchId,
      exhaustionLevel: pipeline.exhaustionLevel,
      exhaustion: this.toExhaustionInfoDto(pipeline.exhaustionDetails, batchId),
      hasMore,
      configId: pipeline.configId,
      configVersion: pipeline.configVersion,
    };
  }

  /**
   * Executes candidate generation (Followed + Interests + Hashtags + Trending, or explicit
   * Remaining expansion when requested by the user), filtering, scoring, diversity pass,
   * and accurate DB-verified exhaustion detection.
   */
  async runRankingPipeline(params: {
    userId: string;
    type: FeedTypeFilter;
    surface?: FeedSurface;
    sessionId?: string | null;
    excludePostIds?: Set<string>;
    excludedAuthorIds: Set<string>;
    hiddenPostIds: Set<string>;
    allowedFollowingIds: string[];
    pageSize: number;
    overrideConfig?: RecommendationWeightsConfigDto;
    includeRemaining?: boolean;
    includeSeen?: boolean;
    triggerReason?: BatchTriggerReason;
    batchIndex?: number;
  }): Promise<RankingPipelineStats> {
    const surface: FeedSurface = params.surface ?? (params.type === 'REEL' ? 'REELS' : 'HOME');
    const loaded = await this.getConfigWithVersion(surface);
    const config = params.overrideConfig ?? loaded.config;
    const poolSize = config.candidatePoolSize || 500;
    const followLimit = Math.round(poolSize * (surface === 'REELS' ? 0.3 : 0.45));
    const interestLimit = Math.round(poolSize * (surface === 'REELS' ? 0.45 : 0.35));
    const exploreLimit = Math.max(25, poolSize - followLimit - interestLimit);

    const seenSince = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const [
      interests,
      hashtagInterests,
      affinities,
      recentEvents,
      seenEventRows,
      seenImpressionRows,
      redisShort,
      redisSeen,
      trendingIds,
      recentImpressions,
    ] = await Promise.all([
      this.prisma.userInterest.findMany({
        where: { userId: params.userId },
        select: { topicId: true, score: true, shortTermScore: true, longTermScore: true, negativeScore: true },
        orderBy: { score: 'desc' },
        take: 30,
      }),
      this.prisma.userHashtagInterest
        ? this.prisma.userHashtagInterest.findMany({
            where: { userId: params.userId },
            select: { hashtagId: true, score: true, shortTermScore: true, longTermScore: true, negativeScore: true },
            orderBy: { score: 'desc' },
            take: 40,
          })
        : Promise.resolve([]),
      this.prisma.userAuthorAffinity.findMany({
        where: { userId: params.userId },
        select: { authorId: true, score: true, shortTermScore: true, longTermScore: true, negativeScore: true },
        orderBy: { score: 'desc' },
        take: 100,
      }),
      this.prisma.userEvent.findMany({
        where: { userId: params.userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, postId: true, type: true },
      }),
      typeof this.prisma.userEvent?.findMany === 'function'
        ? this.prisma.userEvent
            .findMany({
              where: {
                userId: params.userId,
                postId: { not: null },
                createdAt: { gte: seenSince },
                OR: [{ feedSurface: surface }, { feedSurface: null }],
                AND: [
                  {
                    OR: [
                      { type: { in: ['IMPRESSION', 'COMPLETION', 'REPLAY', 'QUICK_SKIP'] as any } },
                      {
                        type: 'WATCH_PROGRESS' as any,
                        OR: [
                          { watchPct: { gte: 25 } },
                          { activeDurationMs: { gte: 3000 } },
                        ],
                      },
                    ],
                  },
                ],
              },
              distinct: ['postId'],
              orderBy: { createdAt: 'desc' },
              take: 2000,
              select: { postId: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof this.prisma.feedImpression?.findMany === 'function'
        ? this.prisma.feedImpression
            .findMany({
              where: {
                userId: params.userId,
                feedSurface: surface,
                recommendedAt: { gte: seenSince },
                outcome: { in: ['DISPLAYED', 'WATCHED', 'COMPLETED', 'SKIPPED'] as any },
              },
              distinct: ['postId'],
              orderBy: { recommendedAt: 'desc' },
              take: 2000,
              select: { postId: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      this.readShortTermRedisVectors(params.userId, surface),
      this.readSeenRedisSets(params.userId, surface, params.sessionId),
      this.readTrendingPostIds(surface, 120),
      surface === 'HOME' &&
      params.pageSize <= 5 &&
      typeof this.prisma.feedImpression?.findMany === 'function'
        ? this.prisma.feedImpression
            .findMany({
              where: {
                userId: params.userId,
                feedSurface: surface,
                ...(params.sessionId ? { sessionId: params.sessionId } : {}),
              },
              orderBy: { recommendedAt: 'desc' },
              take: 9,
              select: { postId: true, outcome: true, post: { select: { authorId: true, type: true } } },
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const shortWeight = typeof config.shortTermWeight === 'number' ? config.shortTermWeight : 0.4;

    const shortTopicScores = new Map<string, number>();
    const shortHashtagScores = new Map<string, number>();
    const shortAuthorScores = new Map<string, number>();

    const topicScores = new Map<string, number>();
    const negativeTopicScores = new Map<string, number>();
    const positiveDbTopicIds = new Set<string>();
    const negativeDbTopicIds = new Set<string>();
    for (const i of interests) {
      const redisShortVal = redisShort.shortTopic.has(i.topicId)
        ? redisShort.shortTopic.get(i.topicId)!
        : undefined;
      const effectiveShort =
        redisShortVal !== undefined
          ? redisShortVal
          : typeof i.shortTermScore === 'number'
            ? i.shortTermScore
            : undefined;
      const effectiveNet = computeEffectiveInterestScore(
        {
          score: i.score,
          shortTermScore: effectiveShort,
          longTermScore: i.longTermScore,
          negativeScore: i.negativeScore,
        },
        shortWeight,
      );
      topicScores.set(i.topicId, effectiveNet);
      if (effectiveNet > 0) {
        positiveDbTopicIds.add(i.topicId);
        if (typeof effectiveShort === 'number' && effectiveShort > 0) {
          shortTopicScores.set(i.topicId, effectiveShort);
        }
      } else if (effectiveNet < 0) {
        negativeDbTopicIds.add(i.topicId);
      }
      if (i.negativeScore && i.negativeScore > 0) negativeTopicScores.set(i.topicId, i.negativeScore);
    }
    // Include Redis-only short-term topics not yet persisted in DB
    for (const [tid, val] of redisShort.shortTopic.entries()) {
      if (!topicScores.has(tid) && val !== 0) {
        shortTopicScores.set(tid, val);
      }
    }

    const hashtagScores = new Map<string, number>();
    const negativeHashtagScores = new Map<string, number>();
    const positiveDbHashtagIds = new Set<string>();
    const negativeDbHashtagIds = new Set<string>();
    for (const h of hashtagInterests) {
      const redisShortVal = redisShort.shortHashtag.has(h.hashtagId)
        ? redisShort.shortHashtag.get(h.hashtagId)!
        : undefined;
      const effectiveShort =
        redisShortVal !== undefined
          ? redisShortVal
          : typeof h.shortTermScore === 'number'
            ? h.shortTermScore
            : undefined;
      const effectiveNet = computeEffectiveInterestScore(
        {
          score: h.score,
          shortTermScore: effectiveShort,
          longTermScore: h.longTermScore,
          negativeScore: h.negativeScore,
        },
        shortWeight,
      );
      hashtagScores.set(h.hashtagId, effectiveNet);
      if (effectiveNet > 0) {
        positiveDbHashtagIds.add(h.hashtagId);
        if (typeof effectiveShort === 'number' && effectiveShort > 0) {
          shortHashtagScores.set(h.hashtagId, effectiveShort);
        }
      } else if (effectiveNet < 0) {
        negativeDbHashtagIds.add(h.hashtagId);
      }
      if (h.negativeScore && h.negativeScore > 0) negativeHashtagScores.set(h.hashtagId, h.negativeScore);
    }
    for (const [hid, val] of redisShort.shortHashtag.entries()) {
      if (!hashtagScores.has(hid) && val !== 0) {
        shortHashtagScores.set(hid, val);
      }
    }

    const authorScores = new Map<string, number>();
    const negativeAuthorScores = new Map<string, number>();
    for (const a of affinities) {
      const redisShortVal = redisShort.shortAuthor.has(a.authorId)
        ? redisShort.shortAuthor.get(a.authorId)!
        : undefined;
      const effectiveShort =
        redisShortVal !== undefined
          ? redisShortVal
          : typeof a.shortTermScore === 'number'
            ? a.shortTermScore
            : undefined;
      const effectiveNet = computeEffectiveInterestScore(
        {
          score: a.score,
          shortTermScore: effectiveShort,
          longTermScore: a.longTermScore,
          negativeScore: a.negativeScore,
        },
        shortWeight,
      );
      authorScores.set(a.authorId, effectiveNet);
      if (effectiveNet > 0 && typeof effectiveShort === 'number' && effectiveShort > 0) {
        shortAuthorScores.set(a.authorId, effectiveShort);
      }
      if (a.negativeScore && a.negativeScore > 0) negativeAuthorScores.set(a.authorId, a.negativeScore);
    }
    for (const [aid, val] of redisShort.shortAuthor.entries()) {
      if (!authorScores.has(aid) && val !== 0) {
        shortAuthorScores.set(aid, val);
      }
    }

    let recentAuthorCounts: Map<string, number> | undefined = undefined;
    let recentPostTypes: Map<string, number> | undefined = undefined;
    let recentlyRecommendedPostIds: Set<string> | undefined = undefined;
    if (surface === 'HOME' && params.pageSize <= 5) {
      const counts = new Map<string, number>();
      const typeCounts = new Map<string, number>();
      const recIds = new Set<string>();
      const isRefresh = params.triggerReason === 'INITIAL' || params.batchIndex === 0;
      for (const imp of recentImpressions.slice(0, 6)) {
        const aid = imp?.post?.authorId;
        if (aid) counts.set(aid, (counts.get(aid) ?? 0) + 1);
        const ptype = imp?.post?.type;
        if (ptype) typeCounts.set(ptype, (typeCounts.get(ptype) ?? 0) + 1);
      }
      if (isRefresh) {
        for (const imp of recentImpressions) {
          if (imp?.outcome === 'RECOMMENDED' && imp?.postId) {
            recIds.add(imp.postId);
          }
        }
      }
      if (counts.size > 0) recentAuthorCounts = counts;
      if (typeCounts.size > 0) recentPostTypes = typeCounts;
      if (recIds.size > 0) recentlyRecommendedPostIds = recIds;
    }

    const includeSeen = Boolean(params.includeSeen);
    const seenPostIds = new Set<string>(includeSeen ? [] : redisSeen);
    const drivingEventIds: string[] = [];
    for (const ev of recentEvents) {
      if (!includeSeen && ev.type === 'IMPRESSION' && ev.postId) seenPostIds.add(ev.postId);
      if (drivingEventIds.length < 15 && ev.type !== 'IMPRESSION') {
        drivingEventIds.push(ev.id);
      }
    }
    if (!includeSeen) {
      for (const row of seenEventRows) {
        if (row?.postId) seenPostIds.add(row.postId);
      }
      for (const row of seenImpressionRows) {
        if (row?.postId) seenPostIds.add(row.postId);
      }
    }
    if (params.excludePostIds) {
      for (const id of params.excludePostIds) seenPostIds.add(id);
    }

    const effectiveAllowedFollowingIds = params.allowedFollowingIds.filter(
      (id) => Boolean(id) && id !== params.userId && !params.excludedAuthorIds.has(id),
    );
    const followingSet = new Set(effectiveAllowedFollowingIds);
    const positiveTopicIds = Array.from(
      new Set([
        ...Array.from(positiveDbTopicIds),
        ...Array.from(shortTopicScores.entries())
          .filter(([k, v]) => v > 0 && !negativeDbTopicIds.has(k))
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([k]) => k),
      ]),
    );
    let positiveHashtagIds = Array.from(
      new Set([
        ...Array.from(positiveDbHashtagIds),
        ...Array.from(shortHashtagScores.entries())
          .filter(([k, v]) => v > 0 && !negativeDbHashtagIds.has(k))
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([k]) => k),
      ]),
    );

    const typeFilter =
      params.type === 'MEDIA'
        ? { type: { in: ['IMAGE', 'VIDEO', 'ALBUM'] as any } }
        : params.type === 'REEL' || surface === 'REELS'
          ? { type: 'REEL' as any }
          : params.type === 'TEXT'
            ? { type: 'TEXT' as any }
            : params.type === 'POLL'
              ? {
                  AND: [
                    { type: { not: 'REEL' as any } },
                    { OR: [{ type: 'POLL' as any }, { poll: { isNot: null } }] },
                  ],
                }
              : { type: { not: 'REEL' as any } };

    // Option A surface separation (no DB migration): prevent Reels-only / surface-marker
    // hashtags (e.g. #reels) from contaminating HOME recommendations or exhaustion banners.
    if (surface === 'HOME' && positiveHashtagIds.length > 0) {
      const excludedHomeHashIds = new Set<string>();
      const hashMeta =
        typeof this.prisma.hashtag?.findMany === 'function'
          ? await this.prisma.hashtag
              .findMany({
                where: { id: { in: positiveHashtagIds } },
                select: { id: true, tag: true },
              })
              .catch(() => [])
          : [];
      for (const h of hashMeta) {
        const normalized = (h?.tag || '').toLowerCase().replace(/^#+/, '').trim();
        if (HOME_EXCLUDED_SURFACE_HASHTAGS.has(normalized)) {
          excludedHomeHashIds.add(h.id);
        }
      }

      const remainingToCheck = positiveHashtagIds.filter((id) => !excludedHomeHashIds.has(id));
      if (
        remainingToCheck.length > 0 &&
        hashMeta.length > 0 &&
        typeof this.prisma.postHashtag?.findMany === 'function'
      ) {
        const activeSurfaceHashes = await this.prisma.postHashtag
          .findMany({
            where: {
              hashtagId: { in: remainingToCheck },
              post: {
                deletedAt: null,
                processingStatus: 'READY',
                ...typeFilter,
              },
            },
            distinct: ['hashtagId'],
            select: { hashtagId: true },
          })
          .catch(() => null);
        if (Array.isArray(activeSurfaceHashes)) {
          const presentOnSurface = new Set(activeSurfaceHashes.map((r) => r.hashtagId));
          for (const id of remainingToCheck) {
            if (!presentOnSurface.has(id)) {
              excludedHomeHashIds.add(id);
            }
          }
        }
      }

      if (excludedHomeHashIds.size > 0) {
        positiveHashtagIds = positiveHashtagIds.filter((id) => !excludedHomeHashIds.has(id));
        for (const id of excludedHomeHashIds) {
          hashtagScores.delete(id);
          shortHashtagScores.delete(id);
          negativeHashtagScores.delete(id);
        }
      }
    }

    const excludeAuthorArr = Array.from(
      new Set([...Array.from(params.excludedAuthorIds), params.userId].filter(Boolean)),
    );
    const hidePostArr = Array.from(params.hiddenPostIds);
    const explicitExcludeArr = params.excludePostIds ? Array.from(params.excludePostIds) : [];
    const hardExcludePosts = Array.from(new Set([...hidePostArr, ...explicitExcludeArr]));

    const baseWhere: any = {
      deletedAt: null,
      processingStatus: 'READY',
      ...typeFilter,
      ...(excludeAuthorArr.length > 0 ? { authorId: { notIn: excludeAuthorArr } } : {}),
      ...(hardExcludePosts.length > 0 ? { id: { notIn: hardExcludePosts } } : {}),
    };

    const selectShape = {
      id: true,
      authorId: true,
      type: true,
      createdAt: true,
      likeCount: true,
      commentCount: true,
      shareCount: true,
      viewCount: true,
      score: true,
      postTopics: { select: { topicId: true } },
      postHashtags: { select: { hashtagId: true } },
    };

    const [followRows, interestRows, exploreRows] = await Promise.all([
      effectiveAllowedFollowingIds.length > 0
        ? this.prisma.post.findMany({
            where: {
              ...baseWhere,
              authorId: { in: effectiveAllowedFollowingIds, notIn: excludeAuthorArr },
            },
            orderBy: { createdAt: 'desc' },
            take: followLimit,
            select: selectShape,
          })
        : Promise.resolve([]),
      positiveTopicIds.length > 0 || positiveHashtagIds.length > 0
        ? this.prisma.post.findMany({
            where: {
              ...baseWhere,
              visibility: 'PUBLIC',
              author: { isPrivate: false },
              OR: [
                ...(positiveTopicIds.length > 0
                  ? [{ postTopics: { some: { topicId: { in: positiveTopicIds } } } }]
                  : []),
                ...(positiveHashtagIds.length > 0
                  ? [{ postHashtags: { some: { hashtagId: { in: positiveHashtagIds } } } }]
                  : []),
              ],
            },
            orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
            take: interestLimit,
            select: selectShape,
          })
        : Promise.resolve([]),
      trendingIds.length > 0
        ? this.prisma.post.findMany({
            where: {
              ...baseWhere,
              id: {
                in: trendingIds,
                ...(hardExcludePosts.length > 0 ? { notIn: hardExcludePosts } : {}),
              },
              visibility: 'PUBLIC',
              author: { isPrivate: false },
            },
            orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
            take: exploreLimit,
            select: selectShape,
          })
        : this.prisma.post.findMany({
            where: { ...baseWhere, visibility: 'PUBLIC', author: { isPrivate: false } },
            orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
            take: exploreLimit,
            select: selectShape,
          }),
    ]);

    const dedupMap = new Map<
      string,
      RankablePostCandidate & { source: 'followed' | 'interests' | 'trending_or_new' | 'expanded' }
    >();
    let duplicateCount = 0;

    const addRows = (
      rows: typeof followRows,
      source: 'followed' | 'interests' | 'trending_or_new' | 'expanded',
    ) => {
      for (const row of rows) {
        if (row.authorId === params.userId) continue;
        if (dedupMap.has(row.id)) {
          duplicateCount++;
          continue;
        }
        dedupMap.set(row.id, {
          id: row.id,
          authorId: row.authorId,
          postType: (row as any).type,
          topicIds: (row.postTopics ?? []).map((pt) => pt.topicId),
          hashtagIds: (row.postHashtags ?? []).map((ph) => ph.hashtagId),
          createdAt: row.createdAt,
          likeCount: row.likeCount,
          commentCount: row.commentCount,
          shareCount: row.shareCount,
          viewCount: row.viewCount,
          trendingScore: row.score ?? 0,
          source,
        });
      }
    };

    addRows(followRows, 'followed');
    addRows(interestRows, 'interests');
    addRows(exploreRows, 'trending_or_new');

    const isRemainingMode = Boolean(
      params.includeRemaining || params.includeSeen || params.triggerReason === 'EXHAUSTION_EXPAND',
    );
    const hasRelatedSignals =
      positiveTopicIds.length > 0 ||
      positiveHashtagIds.length > 0 ||
      effectiveAllowedFollowingIds.length > 0;

    // Exclude already-seen posts when checking remaining DB eligibility
    const unseenHardExcludePosts = Array.from(
      new Set([...hardExcludePosts, ...Array.from(seenPostIds)]),
    );

    const eligibleVisibilityBranch: any = {
      OR: [
        ...(effectiveAllowedFollowingIds.length > 0
          ? [{ authorId: { in: effectiveAllowedFollowingIds } }]
          : []),
        { visibility: 'PUBLIC', author: { isPrivate: false } },
      ],
    };

    const countEligibleDb = async (extraAnd: Record<string, any>[] = []): Promise<number> => {
      if (typeof this.prisma.post?.count !== 'function') return 0;
      try {
        const andList: any[] = [typeFilter, eligibleVisibilityBranch, ...extraAnd];
        return await this.prisma.post.count({
          where: {
            deletedAt: null,
            processingStatus: 'READY',
            ...(excludeAuthorArr.length > 0 ? { authorId: { notIn: excludeAuthorArr } } : {}),
            ...(unseenHardExcludePosts.length > 0 ? { id: { notIn: unseenHardExcludePosts } } : {}),
            AND: andList,
          },
        });
      } catch {
        return 0;
      }
    };

    const relatedOrBranches: any[] = [
      ...(effectiveAllowedFollowingIds.length > 0
        ? [{ authorId: { in: effectiveAllowedFollowingIds } }]
        : []),
      ...(positiveTopicIds.length > 0
        ? [{ postTopics: { some: { topicId: { in: positiveTopicIds } } } }]
        : []),
      ...(positiveHashtagIds.length > 0
        ? [{ postHashtags: { some: { hashtagId: { in: positiveHashtagIds } } } }]
        : []),
    ];

    let expandedRows: typeof followRows = [];
    const positiveTopicSet = new Set(positiveTopicIds);
    const positiveHashtagSet = new Set(positiveHashtagIds);

    const isRelatedCandidate = (row: {
      authorId: string;
      topicIds: string[];
      hashtagIds?: string[];
    }): boolean => {
      if (followingSet.has(row.authorId)) return true;
      if (row.topicIds.some((tid) => positiveTopicSet.has(tid))) return true;
      if ((row.hashtagIds ?? []).some((hid) => positiveHashtagSet.has(hid))) return true;
      return false;
    };

    if (isRemainingMode) {
      // User explicitly asked to continue with remaining eligible content — exclude seen/shown IDs
      const existingIds = Array.from(dedupMap.keys());
      const remainingExclude = Array.from(
        new Set([...existingIds, ...unseenHardExcludePosts]),
      );
      expandedRows = await this.prisma.post.findMany({
        where: {
          deletedAt: null,
          processingStatus: 'READY',
          ...(excludeAuthorArr.length > 0 ? { authorId: { notIn: excludeAuthorArr } } : {}),
          ...(remainingExclude.length > 0 ? { id: { notIn: remainingExclude } } : {}),
          AND: [typeFilter, eligibleVisibilityBranch],
        },
        orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
        take: Math.max(40, params.pageSize * 4),
        select: selectShape,
      });
      addRows(expandedRows, 'expanded');
    } else if (hasRelatedSignals) {
      // Check if we ran out of unseen RELATED items in the initial candidate pool window
      let relatedUnseenInPool = 0;
      for (const c of dedupMap.values()) {
        if (!seenPostIds.has(c.id) && isRelatedCandidate(c)) relatedUnseenInPool++;
      }

      if (relatedUnseenInPool === 0) {
        // Double-check DB outside the candidate pool window so we NEVER falsely report related exhaustion
        const extraRelatedRows = await this.prisma.post.findMany({
          where: {
            deletedAt: null,
            processingStatus: 'READY',
            ...(excludeAuthorArr.length > 0 ? { authorId: { notIn: excludeAuthorArr } } : {}),
            ...(unseenHardExcludePosts.length > 0
              ? { id: { notIn: unseenHardExcludePosts } }
              : {}),
            AND: [typeFilter, eligibleVisibilityBranch, { OR: relatedOrBranches }],
          },
          orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
          take: Math.max(20, params.pageSize * 2),
          select: selectShape,
        });
        if (extraRelatedRows.length > 0) {
          addRows(extraRelatedRows, 'interests');
        }
      }
    } else if (trendingIds.length > 0) {
      // Cold-start fallback: if Redis trending window is exhausted or thin, pull unseen eligible posts from DB
      let unseenInPool = 0;
      for (const c of dedupMap.values()) {
        if (!seenPostIds.has(c.id)) unseenInPool++;
      }
      if (unseenInPool < params.pageSize) {
        const existingIds = Array.from(dedupMap.keys());
        const fallbackExclude = Array.from(
          new Set([...existingIds, ...unseenHardExcludePosts]),
        );
        const fallbackRows = await this.prisma.post.findMany({
          where: {
            deletedAt: null,
            processingStatus: 'READY',
            visibility: 'PUBLIC',
            author: { isPrivate: false },
            ...(excludeAuthorArr.length > 0 ? { authorId: { notIn: excludeAuthorArr } } : {}),
            ...(fallbackExclude.length > 0 ? { id: { notIn: fallbackExclude } } : {}),
            AND: [typeFilter],
          },
          orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
          take: Math.max(20, params.pageSize * 3),
          select: selectShape,
        });
        if (fallbackRows.length > 0) {
          addRows(fallbackRows, 'trending_or_new');
        }
      }
    }

    // Separate pool candidates vs what we are allowed to return in current mode
    const allPoolCandidates = Array.from(dedupMap.values());
    const poolUnseenCount = allPoolCandidates.filter((c) => !seenPostIds.has(c.id)).length;
    const relatedPoolUnseenCount = hasRelatedSignals
      ? allPoolCandidates.filter((c) => !seenPostIds.has(c.id) && isRelatedCandidate(c)).length
      : 0;

    // In default mode with active related signals, NEVER silently mix unrelated posts when related runs out
    const eligibleCandidatesForRanking =
      !isRemainingMode && hasRelatedSignals
        ? allPoolCandidates.filter((c) => isRelatedCandidate(c))
        : allPoolCandidates;

    const tracedCandidates = rankAndDiversifyWithTrace(
      eligibleCandidatesForRanking,
      {
        topicScores,
        hashtagScores,
        authorScores,
        shortTermTopicScores: shortTopicScores,
        shortTermHashtagScores: shortHashtagScores,
        shortTermAuthorScores: shortAuthorScores,
        negativeTopicScores,
        negativeHashtagScores,
        negativeAuthorScores,
        followingIds: followingSet,
        seenPostIds,
        recentAuthorCounts,
        recentPostTypes,
        recentlyRecommendedPostIds,
        batchIndex: params.batchIndex,
      },
      config,
      params.pageSize,
    );

    const activeRanked = tracedCandidates.filter((c) => c.moveReason !== 'seen_demoted');
    const seenDemotedCount = tracedCandidates.length - activeRanked.length;

    // Never return already-seen or already-excluded posts from the current session or history
    // (guards against ranking.engine fallback recycling seen candidates when unseen === 0)
    const finalTop = activeRanked.filter(
      (c) => !seenPostIds.has(c.postId) && !params.excludePostIds?.has(c.postId),
    );

    // Accurate DB counts (only run extra COUNT queries when we are near/at exhaustion)
    const needsDbCounts =
      finalTop.length === 0 ||
      finalTop.length <= params.pageSize ||
      poolUnseenCount <= params.pageSize;

    const [dbRemainingEligible, dbRemainingRelated] = needsDbCounts
      ? await Promise.all([
          countEligibleDb(),
          hasRelatedSignals && relatedOrBranches.length > 0
            ? countEligibleDb([{ OR: relatedOrBranches }])
            : Promise.resolve(0),
        ])
      : [
          Math.max(poolUnseenCount, finalTop.length),
          Math.max(relatedPoolUnseenCount, finalTop.length),
        ];

    const remainingEligibleCount = needsDbCounts
      ? Math.max(dbRemainingEligible, poolUnseenCount)
      : Math.max(poolUnseenCount, finalTop.length);
    const remainingRelatedCount = hasRelatedSignals
      ? needsDbCounts
        ? Math.max(dbRemainingRelated, relatedPoolUnseenCount)
        : Math.max(relatedPoolUnseenCount, finalTop.length)
      : 0;

    // Count items remaining AFTER this batch is displayed to the user
    const shownInThisBatchCount = Math.min(finalTop.length, params.pageSize);
    const batchPostIdSet = new Set(finalTop.slice(0, shownInThisBatchCount).map((c) => c.postId));
    const remainingRelatedAfterBatch = hasRelatedSignals
      ? Math.max(0, remainingRelatedCount - shownInThisBatchCount)
      : 0;
    const remainingEligibleAfterBatch = Math.max(
      0,
      remainingEligibleCount - shownInThisBatchCount,
    );
    const isFinalBatch = finalTop.length <= params.pageSize;

    // Detect per-topic & per-hashtag exhaustion details accurately against DB inventory
    // (treating items returned in this final batch as consumed when the batch ends related/all content)
    const exhaustedTopics: TopicExhaustionDetail[] = [];
    const lowTopics: TopicExhaustionDetail[] = [];
    const exhaustedHashtags: string[] = [];

    const topicsToCheck = Array.from(
      new Set(positiveTopicIds.filter((tid) => !negativeDbTopicIds.has(tid))),
    );

    const willEndRelatedOrAll =
      isFinalBatch &&
      ((!isRemainingMode && hasRelatedSignals && remainingRelatedAfterBatch === 0) ||
        remainingEligibleAfterBatch === 0);

    if (topicsToCheck.length > 0 && needsDbCounts) {
      const availByTopic = new Map<string, number>();
      const remByTopic = new Map<string, number>();
      for (const c of allPoolCandidates) {
        const isUnseen = !seenPostIds.has(c.id) && !(willEndRelatedOrAll && batchPostIdSet.has(c.id));
        for (const tid of c.topicIds) {
          availByTopic.set(tid, (availByTopic.get(tid) ?? 0) + 1);
          if (isUnseen) remByTopic.set(tid, (remByTopic.get(tid) ?? 0) + 1);
        }
      }

      // Verify candidate-pool-zero topics against DB before marking them finished
      const candidateZeroTopics = topicsToCheck.filter((tid) => (remByTopic.get(tid) ?? 0) === 0);
      if (candidateZeroTopics.length > 0 && typeof this.prisma.post?.count === 'function') {
        const batchExcludeForTopic = willEndRelatedOrAll && batchPostIdSet.size > 0
          ? [{ id: { notIn: Array.from(batchPostIdSet) } }]
          : [];
        const dbChecks = await Promise.all(
          candidateZeroTopics.map(async (tid) => {
            const dbRem = await countEligibleDb([
              { postTopics: { some: { topicId: tid } } },
              ...batchExcludeForTopic,
            ]);
            return { tid, dbRem };
          }),
        );
        for (const { tid, dbRem } of dbChecks) {
          if (dbRem > 0) remByTopic.set(tid, dbRem);
        }
      }

      const topicMeta = this.prisma.topic?.findMany
        ? await this.prisma.topic
            .findMany({
              where: { id: { in: topicsToCheck }, isSystem: false },
              select: { id: true, slug: true, name: true },
            })
            .catch(() => [])
        : [];
      for (const t of topicMeta) {
        const available = availByTopic.get(t.id) ?? 0;
        const remaining = remByTopic.get(t.id) ?? 0;
        if (remaining === 0 && (available > 0 || positiveTopicIds.includes(t.id))) {
          exhaustedTopics.push({ id: t.id, slug: t.slug, name: t.name, available, remaining });
        } else if (remaining > 0 && remaining <= 2 && positiveTopicIds.includes(t.id)) {
          lowTopics.push({ id: t.id, slug: t.slug, name: t.name, available, remaining });
        }
      }
      const byTopicAffinityDesc = (a: TopicExhaustionDetail, b: TopicExhaustionDetail) =>
        (topicScores.get(b.id) ?? 0) - (topicScores.get(a.id) ?? 0);
      exhaustedTopics.sort(byTopicAffinityDesc);
      lowTopics.sort(byTopicAffinityDesc);
    }

    if (positiveHashtagIds.length > 0 && needsDbCounts) {
      const remByHash = new Map<string, number>();
      for (const c of allPoolCandidates) {
        if (seenPostIds.has(c.id) || (willEndRelatedOrAll && batchPostIdSet.has(c.id))) continue;
        for (const hid of c.hashtagIds ?? []) {
          remByHash.set(hid, (remByHash.get(hid) ?? 0) + 1);
        }
      }
      const emptyHashIds = positiveHashtagIds
        .filter((hid) => (remByHash.get(hid) ?? 0) === 0)
        .slice(0, 8);
      if (emptyHashIds.length > 0 && this.prisma.hashtag?.findMany) {
        const hashRows = await this.prisma.hashtag
          .findMany({
            where: { id: { in: emptyHashIds } },
            select: { tag: true },
          })
          .catch(() => []);
        for (const h of hashRows) exhaustedHashtags.push(h.tag);
      }
    }

    // Classify exact canonical ExhaustionType (never emit wrong message when eligible content exists!)
    let exhaustionType: ExhaustionType = 'NONE';
    let effectiveExhaustionLevel: PoolExhaustionLevel = 'NONE';
    let canContinueWithRemaining = false;

    if (!isRemainingMode && hasRelatedSignals) {
      if (isFinalBatch && remainingRelatedAfterBatch === 0) {
        if (remainingEligibleAfterBatch > 0) {
          exhaustionType =
            surface === 'REELS' ? 'RELATED_REELS_FINISHED' : 'RELATED_CONTENT_FINISHED';
          effectiveExhaustionLevel = 'CANDIDATE_POOL_LOW';
          canContinueWithRemaining = true;
        } else {
          exhaustionType = 'ALL_CONTENT_FINISHED';
          effectiveExhaustionLevel = 'GLOBAL_EXHAUSTED';
          canContinueWithRemaining = false;
        }
      } else if (finalTop.length < params.pageSize && remainingRelatedAfterBatch > 0) {
        effectiveExhaustionLevel = 'BUFFER_LOW';
      }
    } else if (finalTop.length === 0) {
      if (remainingEligibleCount > 0) {
        exhaustionType = 'CANDIDATE_POOL_EXHAUSTED';
        effectiveExhaustionLevel = 'CANDIDATE_POOL_LOW';
        canContinueWithRemaining = true;
      } else {
        exhaustionType = 'ALL_CONTENT_FINISHED';
        effectiveExhaustionLevel = 'GLOBAL_EXHAUSTED';
        canContinueWithRemaining = false;
      }
    } else if (isFinalBatch && remainingEligibleAfterBatch === 0) {
      exhaustionType = 'ALL_CONTENT_FINISHED';
      effectiveExhaustionLevel = 'GLOBAL_EXHAUSTED';
      canContinueWithRemaining = false;
    } else if (remainingEligibleAfterBatch < params.pageSize) {
      effectiveExhaustionLevel = 'BUFFER_LOW';
    }

    const reportedRemainingEligible =
      exhaustionType !== 'NONE' && finalTop.length > 0
        ? remainingEligibleAfterBatch
        : remainingEligibleCount;
    const reportedRemainingRelated =
      exhaustionType !== 'NONE' && finalTop.length > 0
        ? remainingRelatedAfterBatch
        : remainingRelatedCount;

    const relatedExhausted =
      exhaustionType === 'RELATED_CONTENT_FINISHED' ||
      exhaustionType === 'RELATED_REELS_FINISHED' ||
      (exhaustionType === 'ALL_CONTENT_FINISHED' &&
        (exhaustedTopics.length > 0 || exhaustedHashtags.length > 0));

    const presentation = buildExhaustionPresentation({
      type: exhaustionType,
      surface,
      feedType: params.type,
      exhaustedTopics,
      exhaustedHashtags,
      remainingEligibleCount: reportedRemainingEligible,
      isRemainingMode,
    });

    const exhaustionDetails: ExhaustionDetails = {
      type: exhaustionType,
      level: effectiveExhaustionLevel,
      relatedExhausted,
      feedSurface: surface,
      feedType: params.type,
      message: presentation.message,
      detail: presentation.detail,
      exhaustedCategory: presentation.exhaustedCategory,
      unseenCount: finalTop.length,
      remainingRelatedCount: reportedRemainingRelated,
      remainingPoolCount: poolUnseenCount,
      remainingEligibleCount: reportedRemainingEligible,
      canContinueWithRemaining,
      expandedCount: expandedRows.length,
      exhaustedTopics,
      lowTopics,
      exhaustedHashtags,
    };

    const hasMoreEligible =
      exhaustionType === 'NONE' &&
      (finalTop.length > params.pageSize ||
        (!isRemainingMode && hasRelatedSignals
          ? remainingRelatedAfterBatch > 0
          : remainingEligibleAfterBatch > 0));

    return {
      configId: loaded.id,
      configVersion: loaded.version,
      config,
      candidatesCount: followRows.length + interestRows.length + exploreRows.length + expandedRows.length,
      bySource: {
        followed: followRows.length,
        interests: interestRows.length,
        trending_or_new: exploreRows.length,
        expanded: expandedRows.length,
      },
      afterFilterCount: eligibleCandidatesForRanking.length,
      byFilterReason: {
        seen: seenDemotedCount,
        duplicate: duplicateCount,
        excluded_author: params.excludedAuthorIds.size,
        hidden_post: params.hiddenPostIds.size,
      },
      scoredCount: finalTop.length,
      exhaustionLevel: effectiveExhaustionLevel,
      exhaustionDetails,
      hasMoreEligible,
      drivingEventIds,
      topRanked: finalTop,
      tracedCandidates,
    };
  }

  /**
   * Recomputes UserInterest and UserAuthorAffinity for a single user from their UserEvent history.
   */
  async rebuildUserProfile(userId: string): Promise<{ topicsUpdated: number; authorsUpdated: number }> {
    const config = await this.getConfig('HOME');
    const now = Date.now();
    const since = new Date(now - 90 * 24 * 60 * 60 * 1000);
    const shortHalfLifeMin =
      typeof config.shortTermHalfLifeMinutes === 'number' && config.shortTermHalfLifeMinutes > 0
        ? config.shortTermHalfLifeMinutes
        : 90;
    const shortWeight = typeof config.shortTermWeight === 'number' ? config.shortTermWeight : 0.35;

    const events = await this.prisma.userEvent.findMany({
      where: { userId, createdAt: { gte: since } },
      select: {
        type: true,
        watchPct: true,
        createdAt: true,
        post: {
          select: {
            authorId: true,
            postTopics: { select: { topicId: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });

    type Bucket = { short: number; long: number; neg: number; count: number; lastAt: Date };
    const topicTotals = new Map<string, Bucket>();
    const authorTotals = new Map<string, Bucket>();

    const bump = (map: Map<string, Bucket>, key: string, weight: number, createdAt: Date) => {
      const ageMin = Math.max(0, (now - createdAt.getTime()) / 60_000);
      const ageDays = ageMin / (24 * 60);
      const longDecay = computeTimeDecay(ageDays, config.halfLifeDays);
      const shortDecay = Math.pow(0.5, ageMin / shortHalfLifeMin);
      const pos = weight > 0 ? weight : 0;
      const neg = weight < 0 ? Math.abs(weight) : 0;
      const cur = map.get(key) ?? { short: 0, long: 0, neg: 0, count: 0, lastAt: createdAt };
      cur.short += (pos - neg * 0.6) * shortDecay;
      cur.long += (pos - neg * 0.3) * longDecay;
      cur.neg += neg * longDecay;
      cur.count += 1;
      if (createdAt > cur.lastAt) cur.lastAt = createdAt;
      map.set(key, cur);
    };

    for (const ev of events) {
      const weight = computeEventWeight(ev.type as any, ev.watchPct, config);
      if (weight === 0) continue;
      if (ev.post && ev.post.authorId === userId) continue;

      if (ev.post?.authorId) {
        bump(authorTotals, ev.post.authorId, weight * 0.7, ev.createdAt);
      }
      for (const pt of ev.post?.postTopics ?? []) {
        bump(topicTotals, pt.topicId, weight, ev.createdAt);
      }
    }

    const toConfidence = (count: number) =>
      count <= 0 ? 0 : Number((1 - Math.exp(-count / 5)).toFixed(4));

    await this.prisma.$transaction(async (tx) => {
      for (const [topicId, b] of topicTotals.entries()) {
        const net = computeEffectiveInterestScore(
          { shortTermScore: b.short, longTermScore: b.long, negativeScore: b.neg },
          shortWeight,
        );
        await tx.userInterest.upsert({
          where: { userId_topicId: { userId, topicId } },
          update: {
            score: net,
            shortTermScore: Number(b.short.toFixed(4)),
            longTermScore: Number(b.long.toFixed(4)),
            negativeScore: Number(b.neg.toFixed(4)),
            confidence: toConfidence(b.count),
            eventCount: b.count,
            lastEventAt: b.lastAt,
          },
          create: {
            userId,
            topicId,
            score: net,
            shortTermScore: Number(b.short.toFixed(4)),
            longTermScore: Number(b.long.toFixed(4)),
            negativeScore: Number(b.neg.toFixed(4)),
            confidence: toConfidence(b.count),
            eventCount: b.count,
            lastEventAt: b.lastAt,
          },
        });
      }
      for (const [authorId, b] of authorTotals.entries()) {
        const net = computeEffectiveInterestScore(
          { shortTermScore: b.short, longTermScore: b.long, negativeScore: b.neg },
          shortWeight,
        );
        await tx.userAuthorAffinity.upsert({
          where: { userId_authorId: { userId, authorId } },
          update: {
            score: net,
            shortTermScore: Number(b.short.toFixed(4)),
            longTermScore: Number(b.long.toFixed(4)),
            negativeScore: Number(b.neg.toFixed(4)),
            confidence: toConfidence(b.count),
            lastEventAt: b.lastAt,
          },
          create: {
            userId,
            authorId,
            score: net,
            shortTermScore: Number(b.short.toFixed(4)),
            longTermScore: Number(b.long.toFixed(4)),
            negativeScore: Number(b.neg.toFixed(4)),
            confidence: toConfidence(b.count),
            lastEventAt: b.lastAt,
          },
        });
      }
    });

    await this.invalidateUserCache(userId);
    return { topicsUpdated: topicTotals.size, authorsUpdated: authorTotals.size };
  }

  async saveOnboardingInterests(userId: string, topicIds: string[]): Promise<{ saved: number }> {
    const clean = Array.from(new Set(topicIds.map((t) => t.trim()).filter(Boolean))).slice(0, 10);
    if (clean.length === 0) return { saved: 0 };

    const validTopics = await this.prisma.topic.findMany({
      where: {
        isActive: true,
        isSystem: false,
        OR: [{ id: { in: clean } }, { slug: { in: clean.map((t) => t.toLowerCase()) } }],
      },
      select: { id: true },
    });

    await this.prisma.$transaction(
      validTopics.map((t) =>
        this.prisma.userInterest.upsert({
          where: { userId_topicId: { userId, topicId: t.id } },
          update: { score: { increment: 5 }, longTermScore: { increment: 5 } },
          create: { userId, topicId: t.id, score: 5, longTermScore: 5, confidence: 0.4, eventCount: 1 },
        }),
      ),
    );

    await this.invalidateUserCache(userId);
    return { saved: validTopics.length };
  }
}
