import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import type { SessionEndInput, SessionHeartbeatInput, SessionStartInput } from '@social/validation';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';

export const ACTIVE_SESSIONS_ZSET = 'rec:session:active';
export const REC_LIVE_CHANNEL = 'rec:live:channel';
const SESSION_META_TTL_SEC = 300; // 5 minutes

@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    private readonly prismaService: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
  ) {}

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  private async publishSessionDelta(payload: Record<string, unknown>): Promise<void> {
    try {
      await this.redisClient.publish(REC_LIVE_CHANNEL, JSON.stringify(payload));
    } catch {
      // Non-fatal
    }
  }

  async startSession(userId: string, username: string | null | undefined, input: SessionStartInput) {
    const now = new Date();
    const session = await this.prisma.userSession.upsert({
      where: { clientSessionId: input.clientSessionId },
      update: {
        endedAt: null,
        lastHeartbeatAt: now,
        currentSurface: input.surface ?? 'HOME',
      },
      create: {
        userId,
        clientSessionId: input.clientSessionId,
        startedAt: now,
        lastHeartbeatAt: now,
        currentSurface: input.surface ?? 'HOME',
        deviceInfo: (input.deviceInfo as any) ?? undefined,
      },
    });

    try {
      await this.redisClient.zadd(ACTIVE_SESSIONS_ZSET, now.getTime(), input.clientSessionId);
      await this.redisClient.hset(`rec:session:meta:${input.clientSessionId}`, {
        userId,
        username: username || userId,
        surface: input.surface ?? 'HOME',
        postId: '',
        activeMs: '0',
        watchMs: '0',
        updatedAt: now.toISOString(),
      });
      await this.redisClient.expire(`rec:session:meta:${input.clientSessionId}`, SESSION_META_TTL_SEC);
    } catch {
      // Non-fatal Redis update
    }

    void this.publishSessionDelta({
      kind: 'session_started',
      userId,
      username: username || userId,
      clientSessionId: input.clientSessionId,
      surface: input.surface ?? 'HOME',
      ts: now.toISOString(),
    });

    return { sessionId: session.id, clientSessionId: session.clientSessionId, startedAt: session.startedAt.toISOString() };
  }

  async heartbeat(userId: string, username: string | null | undefined, input: SessionHeartbeatInput) {
    const now = new Date();
    const existing = await this.prisma.userSession.findUnique({
      where: { clientSessionId: input.clientSessionId },
      select: { id: true, userId: true, totalDurationMs: true, activeDurationMs: true },
    });

    if (existing && existing.userId !== userId) {
      return { ok: false };
    }

    const safeTotal = Math.max(existing?.totalDurationMs ?? 0, input.totalDurationMs);
    const safeActive = Math.min(safeTotal, Math.max(existing?.activeDurationMs ?? 0, input.activeDurationMs));

    await this.prisma.userSession.upsert({
      where: { clientSessionId: input.clientSessionId },
      update: {
        lastHeartbeatAt: now,
        totalDurationMs: safeTotal,
        activeDurationMs: safeActive,
        homeFeedMs: input.homeFeedMs ?? 0,
        reelsFeedMs: input.reelsFeedMs ?? 0,
        videoWatchMs: input.videoWatchMs ?? 0,
        currentSurface: input.currentSurface ?? null,
        currentPostId: input.currentPostId ?? null,
        videosDisplayed: input.videosDisplayed ?? 0,
        videosWatched: input.videosWatched ?? 0,
        videosSkipped: input.videosSkipped ?? 0,
        interactionsCount: input.interactionsCount ?? 0,
      },
      create: {
        userId,
        clientSessionId: input.clientSessionId,
        startedAt: now,
        lastHeartbeatAt: now,
        totalDurationMs: safeTotal,
        activeDurationMs: safeActive,
        homeFeedMs: input.homeFeedMs ?? 0,
        reelsFeedMs: input.reelsFeedMs ?? 0,
        videoWatchMs: input.videoWatchMs ?? 0,
        currentSurface: input.currentSurface ?? 'HOME',
        currentPostId: input.currentPostId ?? null,
        videosDisplayed: input.videosDisplayed ?? 0,
        videosWatched: input.videosWatched ?? 0,
        videosSkipped: input.videosSkipped ?? 0,
        interactionsCount: input.interactionsCount ?? 0,
      },
    });

    try {
      await this.redisClient.zadd(ACTIVE_SESSIONS_ZSET, now.getTime(), input.clientSessionId);
      await this.redisClient.hset(`rec:session:meta:${input.clientSessionId}`, {
        userId,
        username: username || userId,
        surface: input.currentSurface ?? 'HOME',
        postId: input.currentPostId ?? '',
        activeMs: String(safeActive),
        watchMs: String(input.videoWatchMs ?? 0),
        updatedAt: now.toISOString(),
      });
      await this.redisClient.expire(`rec:session:meta:${input.clientSessionId}`, SESSION_META_TTL_SEC);
    } catch {
      // Non-fatal
    }

    void this.publishSessionDelta({
      kind: 'session_heartbeat',
      userId,
      username: username || userId,
      clientSessionId: input.clientSessionId,
      surface: input.currentSurface ?? 'HOME',
      postId: input.currentPostId ?? null,
      activeDurationMs: safeActive,
      videoWatchMs: input.videoWatchMs ?? 0,
      ts: now.toISOString(),
    });

    return { ok: true };
  }

  async endSession(userId: string, username: string | null | undefined, input: SessionEndInput) {
    const now = input.endedAt ? new Date(input.endedAt) : new Date();
    const existing = await this.prisma.userSession.findUnique({
      where: { clientSessionId: input.clientSessionId },
      select: { id: true, userId: true, totalDurationMs: true, activeDurationMs: true },
    });

    if (existing && existing.userId !== userId) {
      return { ok: false };
    }

    const safeTotal = Math.max(existing?.totalDurationMs ?? 0, input.totalDurationMs);
    const safeActive = Math.min(safeTotal, Math.max(existing?.activeDurationMs ?? 0, input.activeDurationMs));

    await this.prisma.userSession.upsert({
      where: { clientSessionId: input.clientSessionId },
      update: {
        endedAt: now,
        lastHeartbeatAt: now,
        totalDurationMs: safeTotal,
        activeDurationMs: safeActive,
        homeFeedMs: input.homeFeedMs ?? 0,
        reelsFeedMs: input.reelsFeedMs ?? 0,
        videoWatchMs: input.videoWatchMs ?? 0,
        currentSurface: input.currentSurface ?? null,
        currentPostId: null,
        videosDisplayed: input.videosDisplayed ?? 0,
        videosWatched: input.videosWatched ?? 0,
        videosSkipped: input.videosSkipped ?? 0,
        interactionsCount: input.interactionsCount ?? 0,
      },
      create: {
        userId,
        clientSessionId: input.clientSessionId,
        startedAt: now,
        endedAt: now,
        lastHeartbeatAt: now,
        totalDurationMs: safeTotal,
        activeDurationMs: safeActive,
        homeFeedMs: input.homeFeedMs ?? 0,
        reelsFeedMs: input.reelsFeedMs ?? 0,
        videoWatchMs: input.videoWatchMs ?? 0,
        currentSurface: input.currentSurface ?? 'HOME',
        videosDisplayed: input.videosDisplayed ?? 0,
        videosWatched: input.videosWatched ?? 0,
        videosSkipped: input.videosSkipped ?? 0,
        interactionsCount: input.interactionsCount ?? 0,
      },
    });

    try {
      await this.redisClient.zrem(ACTIVE_SESSIONS_ZSET, input.clientSessionId);
      await this.redisClient.del(`rec:session:meta:${input.clientSessionId}`);
    } catch {
      // Non-fatal
    }

    void this.publishSessionDelta({
      kind: 'session_ended',
      userId,
      username: username || userId,
      clientSessionId: input.clientSessionId,
      activeDurationMs: safeActive,
      ts: now.toISOString(),
    });

    return { ok: true };
  }
}
