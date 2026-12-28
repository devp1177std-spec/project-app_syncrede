import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { Queue } from 'bullmq';
import Redis from 'ioredis';
import type {
  ClearActivityHistoryResponseDto,
  FeedSurface,
  ImpressionOutcome,
  TrackEventsResponseDto,
  UserEventType,
} from '@social/types';
import type { TrackEventsBatchInput, VideoWatchSessionUpdateInput } from '@social/validation';
import { REC_EVENTS_QUEUE_TOKEN, REC_JOBS } from '../bullmq/bullmq.constants';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { REC_LIVE_CHANNEL } from '../sessions/sessions.service';

const EVENT_DEDUP_TTL_SEC = 24 * 60 * 60; // 24 hours
const SEEN_SET_TTL_SEC = 24 * 60 * 60; // 24 hours
const SESSION_SEEN_TTL_SEC = 6 * 60 * 60; // 6 hours
const SHORT_TERM_TTL_SEC = 6 * 60 * 60; // 6 hours
const LIVE_COUNTERS_TTL_SEC = 15 * 60; // 15 minutes
const DEFAULT_DIRTY_THRESHOLD = 3;

const SIGNAL_DIRTY_WEIGHTS: Partial<Record<UserEventType, number>> = {
  WATCH_PROGRESS: 0.75,
  COMPLETION: 3.0,
  REPLAY: 4.0,
  QUICK_SKIP: 1.5,
  LIKE: 2.5,
  UNLIKE: 1.5,
  SAVE: 4.0,
  UNSAVE: 2.0,
  COMMENT: 3.5,
  COMMENT_DELETE: 1.5,
  SHARE: 4.0,
  FOLLOW_FROM_POST: 3.5,
  UNFOLLOW: 2.5,
  NOT_INTERESTED: 8.0,
  REPORT_CONTENT: 10.0,
  HASHTAG_CLICK: 2.0,
  TOPIC_CLICK: 2.0,
  PROFILE_VIEW: 0.8,
  SEARCH_RESULT_CLICK: 1.5,
};

const OUTCOME_PRIORITY: Record<ImpressionOutcome, number> = {
  RECOMMENDED: 0,
  DISPLAYED: 1,
  WATCHED: 2,
  SKIPPED: 3,
  COMPLETED: 4,
};

function minuteBucketKey(nowMs = Date.now()): string {
  const bucket = Math.floor(nowMs / 60_000);
  return `rec:live:counters:${bucket}`;
}

@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private readonly prismaService: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
    @Optional() @Inject(REC_EVENTS_QUEUE_TOKEN) private readonly recEventsQueue?: Queue,
  ) {}

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  private async isRedisEventDuplicate(eventId: string): Promise<boolean> {
    if (!this.redisClient || typeof (this.redisClient as any).set !== 'function') {
      return false;
    }
    try {
      const res = await (this.redisClient as any).set(
        `ev:dedup:${eventId}`,
        '1',
        'EX',
        EVENT_DEDUP_TTL_SEC,
        'NX',
      );
      return res !== 'OK';
    } catch {
      return false;
    }
  }

  private async bumpLiveCounter(fields: Record<string, number>): Promise<void> {
    if (!this.redisClient || typeof (this.redisClient as any).hincrby !== 'function') return;
    const key = minuteBucketKey();
    try {
      const entries = Object.entries(fields).filter(([, v]) => v > 0);
      if (entries.length === 0) return;
      await Promise.all(entries.map(([field, delta]) => this.redisClient.hincrby(key, field, delta)));
      if (typeof this.redisClient.expire === 'function') {
        await this.redisClient.expire(key, LIVE_COUNTERS_TTL_SEC);
      }
    } catch {
      // Non-fatal
    }
  }

  private async publishLiveDelta(payload: Record<string, unknown>): Promise<void> {
    if (!this.redisClient || typeof (this.redisClient as any).publish !== 'function') return;
    try {
      await this.redisClient.publish(REC_LIVE_CHANNEL, JSON.stringify(payload));
    } catch {
      // Non-fatal
    }
  }

  private async markDirtyAndCheckThreshold(
    userId: string,
    surface: FeedSurface,
    deltaMagnitude: number,
  ): Promise<boolean> {
    if (deltaMagnitude <= 0) return false;
    try {
      if (typeof (this.redisClient as any).sadd === 'function') {
        await this.redisClient.sadd('rec:dirty_users', userId);
      }
      if (typeof (this.redisClient as any).incrbyfloat === 'function') {
        const key = `rec:dirty:${userId}:${surface}`;
        const nextVal = Number(await this.redisClient.incrbyfloat(key, deltaMagnitude));
        if (typeof this.redisClient.expire === 'function') {
          await this.redisClient.expire(key, SHORT_TERM_TTL_SEC);
        }
        return nextVal >= DEFAULT_DIRTY_THRESHOLD;
      }
    } catch {
      // Non-fatal
    }
    return false;
  }

  private async enqueueProcessBatch(payload: {
    userId: string;
    eventIds: string[];
    watchSessionIds: string[];
    surface?: FeedSurface | null;
  }): Promise<void> {
    if (!this.recEventsQueue) return;
    if (payload.eventIds.length === 0 && payload.watchSessionIds.length === 0) return;
    try {
      await this.recEventsQueue.add(REC_JOBS.PROCESS_EVENT_BATCH, payload, {
        removeOnComplete: true,
        removeOnFail: 200,
      });
    } catch (err: any) {
      this.logger.warn(`Failed to enqueue rec event batch: ${err?.message}`);
    }
  }

  /**
   * Batched, two-layer idempotent ingestion of client-side behavioral events
   * and video watch session updates. Never blocks video playback or feed loads.
   */
  async ingestBatch(
    userId: string,
    input: TrackEventsBatchInput,
  ): Promise<TrackEventsResponseDto> {
    const rawEvents = Array.isArray(input.events) ? input.events : [];
    const rawWatchSessions = Array.isArray(input.watchSessions) ? input.watchSessions : [];

    // 1. In-batch dedup
    const uniqueByEventId = new Map<string, TrackEventsBatchInput['events'][number]>();
    let batchDuplicates = 0;

    for (const ev of rawEvents) {
      if (uniqueByEventId.has(ev.eventId)) {
        batchDuplicates++;
        continue;
      }
      uniqueByEventId.set(ev.eventId, ev);
    }

    // 2. Validate referenced postIds (post-optional events pass through)
    const deduped = Array.from(uniqueByEventId.values());
    const referencedPostIds = Array.from(
      new Set([
        ...deduped.map((e) => e.postId).filter((id): id is string => Boolean(id)),
        ...rawWatchSessions.map((ws) => ws.postId).filter(Boolean),
      ]),
    );

    const existingPosts =
      referencedPostIds.length > 0
        ? await this.prisma.post.findMany({
            where: { id: { in: referencedPostIds }, deletedAt: null },
            select: { id: true },
          })
        : [];
    const validPostIds = new Set(existingPosts.map((p) => p.id));

    const postCheckedEvents = deduped.filter((e) => !e.postId || validPostIds.has(e.postId));
    const rejected = deduped.length - postCheckedEvents.length;

    // 3. Fast Redis dedup (Layer 1) before DB check
    const redisPassed: typeof postCheckedEvents = [];
    let redisDuplicates = 0;
    for (const ev of postCheckedEvents) {
      const dup = await this.isRedisEventDuplicate(ev.eventId);
      if (dup) {
        redisDuplicates++;
      } else {
        redisPassed.push(ev);
      }
    }

    // 4. DB dedup check (Layer 2) so side effects like shareCount ONLY run for genuinely NEW events
    let alreadyInDb = new Set<string>();
    if (redisPassed.length > 0 && typeof (this.prisma.userEvent as any).findMany === 'function') {
      try {
        const existingRows = await this.prisma.userEvent.findMany({
          where: { eventId: { in: redisPassed.map((e) => e.eventId) } },
          select: { eventId: true },
        });
        alreadyInDb = new Set(existingRows.map((r) => r.eventId));
      } catch {
        // Proceed with skipDuplicates fallback
      }
    }

    const brandNewEvents = redisPassed.filter((e) => !alreadyInDb.has(e.eventId));
    let accepted = 0;

    if (brandNewEvents.length > 0) {
      const createRes = await this.prisma.userEvent.createMany({
        data: brandNewEvents.map((ev) => ({
          eventId: ev.eventId,
          userId,
          postId: ev.postId ?? null,
          type: ev.type,
          watchPct: typeof ev.watchPct === 'number' ? Math.min(100, Math.max(0, ev.watchPct)) : null,
          watchDurationMs: ev.watchDurationMs ?? null,
          activeDurationMs: ev.activeDurationMs ?? null,
          replayCount: ev.replayCount ?? null,
          feedSurface: ev.feedSurface ?? null,
          targetEntityId: ev.targetEntityId ?? null,
          metadata: (ev.metadata as any) ?? undefined,
          sourceTab: ev.sourceTab ?? null,
          sessionId: ev.sessionId ?? null,
          createdAt: ev.createdAt ? new Date(ev.createdAt) : new Date(),
        })),
        skipDuplicates: true,
      });
      accepted = createRes.count;
    }

    const deduplicated =
      batchDuplicates + redisDuplicates + (postCheckedEvents.length - brandNewEvents.length) + Math.max(0, brandNewEvents.length - accepted);

    // 5. Upsert VideoWatchSessions (idempotent by watchSessionId)
    const validWatchSessions = rawWatchSessions.filter((ws) => validPostIds.has(ws.postId));
    let watchSessionsUpserted = 0;
    if (
      validWatchSessions.length > 0 &&
      this.prisma.videoWatchSession &&
      typeof this.prisma.videoWatchSession.upsert === 'function'
    ) {
      watchSessionsUpserted = await this.upsertWatchSessions(userId, validWatchSessions);
    }

    // 6. Side effects ONLY for brand-new accepted events (fixes shareCount over-counting bug)
    let dirtyHome = 0;
    let dirtyReels = 0;
    let primarySurface: FeedSurface = 'HOME';
    const counterDeltas: Record<string, number> = {};
    const seenHomePostIds: string[] = [];
    const seenReelsPostIds: string[] = [];
    const hidePostIds: string[] = [];
    const shareCounts = new Map<string, number>();

    if (accepted > 0) {
      for (const ev of brandNewEvents) {
        const surf: FeedSurface = (ev.feedSurface ?? (ev.type === 'REPLAY' ? 'REELS' : 'HOME')) as FeedSurface;
        primarySurface = surf;
        const mag = SIGNAL_DIRTY_WEIGHTS[ev.type] ?? 0;
        if (surf === 'REELS') dirtyReels += mag;
        else dirtyHome += mag;

        const shouldMarkSeen =
          Boolean(ev.postId) &&
          (ev.type === 'IMPRESSION' ||
            ev.type === 'COMPLETION' ||
            ev.type === 'REPLAY' ||
            ev.type === 'QUICK_SKIP' ||
            (ev.type === 'WATCH_PROGRESS' &&
              ((typeof ev.watchPct === 'number' && ev.watchPct >= 25) ||
                (typeof ev.activeDurationMs === 'number' && ev.activeDurationMs >= 3000))));

        if (shouldMarkSeen && ev.postId) {
          if (surf === 'REELS') seenReelsPostIds.push(ev.postId);
          else seenHomePostIds.push(ev.postId);
        }

        if (ev.type === 'IMPRESSION' && ev.postId) {
          counterDeltas.impressions = (counterDeltas.impressions ?? 0) + 1;
        } else if (ev.type === 'PLAYBACK_START') {
          counterDeltas.plays = (counterDeltas.plays ?? 0) + 1;
        } else if (ev.type === 'COMPLETION') {
          counterDeltas.completions = (counterDeltas.completions ?? 0) + 1;
        } else if (ev.type === 'REPLAY') {
          counterDeltas.replays = (counterDeltas.replays ?? 0) + 1;
        } else if (ev.type === 'QUICK_SKIP') {
          counterDeltas.skips = (counterDeltas.skips ?? 0) + 1;
        } else if (ev.type === 'SHARE' && ev.postId) {
          counterDeltas.shares = (counterDeltas.shares ?? 0) + 1;
          shareCounts.set(ev.postId, (shareCounts.get(ev.postId) ?? 0) + 1);
        } else if (ev.type === 'NOT_INTERESTED' && ev.postId) {
          counterDeltas.hides = (counterDeltas.hides ?? 0) + 1;
          hidePostIds.push(ev.postId);
        } else if (ev.type === 'REPORT_CONTENT' && ev.postId) {
          hidePostIds.push(ev.postId);
        }
      }

      // Only increment shareCount for genuinely accepted SHARE events
      if (shareCounts.size > 0) {
        await Promise.all(
          Array.from(shareCounts.entries()).map(([postId, count]) =>
            this.prisma.post
              .updateMany({
                where: { id: postId, deletedAt: null },
                data: { shareCount: { increment: count } },
              })
              .catch(() => {}),
          ),
        );
      }

      const uniqueHideIds = Array.from(new Set(hidePostIds));
      if (uniqueHideIds.length > 0) {
        await Promise.all(
          uniqueHideIds.map((postId) =>
            this.prisma.postHide
              .upsert({
                where: { userId_postId: { userId, postId } },
                update: { reason: 'NOT_INTERESTED' },
                create: { userId, postId, reason: 'NOT_INTERESTED' },
              })
              .catch(() => {}),
          ),
        );
        try {
          await this.redisClient.sadd(`user:${userId}:hidden_posts`, ...uniqueHideIds);
          await this.invalidateUserRecommendationCache(userId);
        } catch {
          // Non-fatal Redis error
        }
      }

      // Update fast Redis seen sets
      await Promise.all([
        this.addSeenPosts(userId, 'HOME', seenHomePostIds, brandNewEvents[0]?.sessionId),
        this.addSeenPosts(userId, 'REELS', seenReelsPostIds, brandNewEvents[0]?.sessionId),
      ]);

      // Update matching FeedImpression outcomes for IMPRESSION/PLAYBACK_START/COMPLETION/QUICK_SKIP
      await this.updateFeedImpressionOutcomes(userId, brandNewEvents);

      // Rolling minute counters + Pub/Sub for live admin dashboard
      void this.bumpLiveCounter(counterDeltas);
      void this.publishLiveDelta({
        kind: 'event_batch',
        userId,
        accepted,
        counters: counterDeltas,
        events: brandNewEvents.slice(0, 20).map((ev) => ({
          eventId: ev.eventId,
          postId: ev.postId ?? null,
          type: ev.type,
          watchPct: ev.watchPct ?? null,
          activeDurationMs: ev.activeDurationMs ?? null,
          feedSurface: ev.feedSurface ?? null,
          targetEntityId: ev.targetEntityId ?? null,
          createdAt: ev.createdAt || new Date().toISOString(),
        })),
      });
    }

    const rerankHome = await this.markDirtyAndCheckThreshold(userId, 'HOME', dirtyHome);
    const rerankReels = await this.markDirtyAndCheckThreshold(userId, 'REELS', dirtyReels);
    const hasImmediateHide = hidePostIds.length > 0;
    const shouldRerank = hasImmediateHide || rerankHome || rerankReels;

    // Enqueue async worker processing (never blocks response)
    void this.enqueueProcessBatch({
      userId,
      eventIds: brandNewEvents.map((e) => e.eventId),
      watchSessionIds: validWatchSessions.map((ws) => ws.watchSessionId),
      surface: primarySurface,
    });

    return {
      accepted,
      deduplicated,
      rejected,
      ...(watchSessionsUpserted > 0 ? { watchSessionsUpserted } : {}),
      ...(rawEvents.length > 0 || rawWatchSessions.length > 0 ? { shouldRerank } : {}),
    };
  }

  private async upsertWatchSessions(
    userId: string,
    sessions: VideoWatchSessionUpdateInput[],
  ): Promise<number> {
    let count = 0;
    for (const ws of sessions) {
      try {
        const safeActive = Math.min(ws.totalWatchMs, ws.activeWatchMs);
        await this.prisma.videoWatchSession.upsert({
          where: { watchSessionId: ws.watchSessionId },
          update: {
            videoDurationMs: ws.videoDurationMs,
            totalWatchMs: ws.totalWatchMs,
            activeWatchMs: safeActive,
            backgroundPlayMs: ws.backgroundPlayMs ?? 0,
            maxPositionMs: ws.maxPositionMs,
            completionPct: Math.min(100, Math.max(0, ws.completionPct)),
            completed: ws.completed,
            replayCount: ws.replayCount,
            skipped: ws.skipped,
            timeToScrollMs: ws.timeToScrollMs ?? null,
            pauseCount: ws.pauseCount,
            resumeCount: ws.resumeCount,
            wasMuted: ws.wasMuted,
            muteToggles: ws.muteToggles,
            wasVisible: ws.wasVisible,
            endedAt: ws.endedAt ? new Date(ws.endedAt) : null,
          },
          create: {
            watchSessionId: ws.watchSessionId,
            userId,
            sessionId: ws.sessionId ?? null,
            postId: ws.postId,
            feedSurface: ws.feedSurface ?? 'REELS',
            batchId: ws.batchId ?? null,
            videoDurationMs: ws.videoDurationMs,
            totalWatchMs: ws.totalWatchMs,
            activeWatchMs: safeActive,
            backgroundPlayMs: ws.backgroundPlayMs ?? 0,
            maxPositionMs: ws.maxPositionMs,
            completionPct: Math.min(100, Math.max(0, ws.completionPct)),
            completed: ws.completed,
            replayCount: ws.replayCount,
            skipped: ws.skipped,
            timeToScrollMs: ws.timeToScrollMs ?? null,
            pauseCount: ws.pauseCount,
            resumeCount: ws.resumeCount,
            wasMuted: ws.wasMuted,
            muteToggles: ws.muteToggles,
            wasVisible: ws.wasVisible,
            startedAt: ws.startedAt ? new Date(ws.startedAt) : new Date(),
            endedAt: ws.endedAt ? new Date(ws.endedAt) : null,
          },
        });
        count++;
      } catch (err: any) {
        this.logger.warn(`Failed to upsert watch session ${ws.watchSessionId}: ${err?.message}`);
      }
    }
    return count;
  }

  private async updateFeedImpressionOutcomes(
    userId: string,
    events: TrackEventsBatchInput['events'],
  ): Promise<void> {
    if (!this.prisma.feedImpression || typeof this.prisma.feedImpression.findFirst !== 'function') {
      return;
    }
    const desiredByPost = new Map<string, ImpressionOutcome>();
    for (const ev of events) {
      if (!ev.postId) continue;
      let next: ImpressionOutcome | null = null;
      if (ev.type === 'IMPRESSION') next = 'DISPLAYED';
      else if (ev.type === 'PLAYBACK_START' || ev.type === 'WATCH_PROGRESS') next = 'WATCHED';
      else if (ev.type === 'QUICK_SKIP') next = 'SKIPPED';
      else if (ev.type === 'COMPLETION' || ev.type === 'REPLAY') next = 'COMPLETED';
      if (!next) continue;
      const cur = desiredByPost.get(ev.postId);
      if (!cur || OUTCOME_PRIORITY[next] > OUTCOME_PRIORITY[cur]) {
        desiredByPost.set(ev.postId, next);
      }
    }

    for (const [postId, outcome] of desiredByPost.entries()) {
      try {
        const latest = await this.prisma.feedImpression.findFirst({
          where: { userId, postId },
          orderBy: { recommendedAt: 'desc' },
          select: { id: true, outcome: true, displayedAt: true, playbackStartedAt: true },
        });
        if (!latest) continue;
        if (OUTCOME_PRIORITY[outcome] <= OUTCOME_PRIORITY[latest.outcome as ImpressionOutcome]) {
          continue;
        }
        const now = new Date();
        await this.prisma.feedImpression.update({
          where: { id: latest.id },
          data: {
            outcome,
            ...(outcome === 'DISPLAYED' && !latest.displayedAt ? { displayedAt: now } : {}),
            ...(outcome === 'WATCHED' && !latest.playbackStartedAt ? { playbackStartedAt: now } : {}),
            ...(outcome === 'WATCHED' && !latest.displayedAt ? { displayedAt: now } : {}),
          },
        });
      } catch {
        // Non-fatal
      }
    }
  }

  private async addSeenPosts(
    userId: string,
    surface: FeedSurface,
    postIds: string[],
    sessionId?: string | null,
  ): Promise<void> {
    if (postIds.length === 0 || !this.redisClient || typeof this.redisClient.sadd !== 'function') {
      return;
    }
    const unique = Array.from(new Set(postIds));
    try {
      const userKey = `rec:seen:${userId}:${surface}`;
      await this.redisClient.sadd(userKey, ...unique);
      if (typeof this.redisClient.expire === 'function') {
        await this.redisClient.expire(userKey, SEEN_SET_TTL_SEC);
      }
      if (sessionId) {
        const sessKey = `rec:seen:sess:${sessionId}:${surface}`;
        await this.redisClient.sadd(sessKey, ...unique);
        if (typeof this.redisClient.expire === 'function') {
          await this.redisClient.expire(sessKey, SESSION_SEEN_TTL_SEC);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  /**
   * Records a server-derived event (LIKE, UNLIKE, SAVE, UNSAVE, COMMENT, COMMENT_DELETE,
   * FOLLOW_FROM_POST, UNFOLLOW, SHARE, NOT_INTERESTED, REPORT_CONTENT).
   * Non-fatal so primary mutations are never blocked if analytics logging fails.
   */
  async recordServerEvent(params: {
    eventId: string;
    userId: string;
    postId?: string | null;
    type: UserEventType;
    sourceTab?: string | null;
    feedSurface?: FeedSurface | null;
    targetEntityId?: string | null;
    sessionId?: string | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<void> {
    try {
      const res = await this.prisma.userEvent.createMany({
        data: [
          {
            eventId: params.eventId,
            userId: params.userId,
            postId: params.postId ?? null,
            type: params.type,
            feedSurface: params.feedSurface ?? null,
            targetEntityId: params.targetEntityId ?? null,
            sessionId: params.sessionId ?? null,
            metadata: (params.metadata as any) ?? undefined,
            sourceTab: params.sourceTab ?? 'server',
          },
        ],
        skipDuplicates: true,
      });

      if (res.count > 0) {
        const surf: FeedSurface = params.feedSurface ?? 'HOME';
        const mag = SIGNAL_DIRTY_WEIGHTS[params.type] ?? 0;
        void this.markDirtyAndCheckThreshold(params.userId, surf, mag);

        const counterField =
          params.type === 'LIKE'
            ? 'likes'
            : params.type === 'COMMENT'
              ? 'comments'
              : params.type === 'SAVE'
                ? 'saves'
                : params.type === 'SHARE'
                  ? 'shares'
                  : params.type === 'NOT_INTERESTED'
                    ? 'hides'
                    : null;
        if (counterField) {
          void this.bumpLiveCounter({ [counterField]: 1 });
        }

        void this.publishLiveDelta({
          kind: 'server_event',
          userId: params.userId,
          counters: counterField ? { [counterField]: 1 } : {},
          event: {
            eventId: params.eventId,
            postId: params.postId ?? null,
            type: params.type,
            feedSurface: surf,
            targetEntityId: params.targetEntityId ?? null,
            createdAt: new Date().toISOString(),
          },
        });

        void this.enqueueProcessBatch({
          userId: params.userId,
          eventIds: [params.eventId],
          watchSessionIds: [],
          surface: surf,
        });
      }
    } catch (err: any) {
      this.logger.warn(`Failed to record server event ${params.type}: ${err?.message}`);
    }
  }

  /**
   * Privacy setting: clears the user's activity history and resets ALL derived
   * personalization profiles, sessions, impressions, traces, hides, and caches.
   */
  async clearActivityHistory(userId: string): Promise<ClearActivityHistoryResponseDto> {
    const deleted = await this.prisma.userEvent.deleteMany({
      where: { userId },
    });

    // Clear all derived recommendation tables (guarding optional mocks in unit tests)
    await Promise.all([
      this.prisma.userInterest?.deleteMany?.({ where: { userId } }).catch(() => {}),
      this.prisma.userAuthorAffinity?.deleteMany?.({ where: { userId } }).catch(() => {}),
      this.prisma.userHashtagInterest?.deleteMany?.({ where: { userId } }).catch(() => {}),
      this.prisma.interestSnapshot?.deleteMany?.({ where: { userId } }).catch(() => {}),
      this.prisma.feedTrace?.deleteMany?.({ where: { userId } }).catch(() => {}),
      this.prisma.feedImpression?.deleteMany?.({ where: { userId } }).catch(() => {}),
      this.prisma.videoWatchSession?.deleteMany?.({ where: { userId } }).catch(() => {}),
      this.prisma.recommendationBatch?.deleteMany?.({ where: { userId } }).catch(() => {}),
      this.prisma.postHide?.deleteMany?.({ where: { userId } }).catch(() => {}),
    ]);

    await this.invalidateUserRecommendationCache(userId);
    try {
      await this.redisClient.del(`user:${userId}:hidden_posts`);
      await this.redisClient.del(
        `rec:short:${userId}:HOME`,
        `rec:short:${userId}:REELS`,
        `rec:seen:${userId}:HOME`,
        `rec:seen:${userId}:REELS`,
        `rec:dirty:${userId}:HOME`,
        `rec:dirty:${userId}:REELS`,
      );
      if (typeof (this.redisClient as any).srem === 'function') {
        await this.redisClient.srem('rec:dirty_users', userId);
      }
    } catch {
      // Non-fatal
    }

    return {
      deletedEvents: deleted.count,
      clearedAt: new Date().toISOString(),
    };
  }

  async invalidateUserRecommendationCache(userId: string): Promise<void> {
    try {
      const versionKey = `feed:foryou:${userId}:version`;
      await this.redisClient.incr(versionKey);
    } catch {
      // Non-fatal
    }
  }
}
