import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import {
  LiveCommentDto,
  LiveSessionDto,
  LiveStatus,
  LiveTokenResponseDto,
  SocketEvents,
  StartLiveResponseDto,
} from '@social/types';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import {
  NOTIFICATION_JOBS,
  NOTIFICATIONS_QUEUE_TOKEN,
} from '../bullmq/bullmq.constants';
import {
  LiveSocketHandler,
  RealtimeGateway,
} from '../realtime/realtime.gateway';
import {
  LIVE_PROVIDER_TOKEN,
  LiveProvider,
} from './providers/live-provider.interface';
import { EndLiveDto, StartLiveDto } from './dto/live.dto';
import { invalidatePublicFeedCache } from '../posts/post.mapper';

const VIEWER_TTL_MS = 45_000;
const COMMENT_RL_LIMIT = 5;
const COMMENT_RL_WINDOW_SEC = 10;

@Injectable()
export class LiveService implements OnModuleInit, LiveSocketHandler {
  private readonly logger = new Logger(LiveService.name);

  constructor(
    private readonly prismaService: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
    @Inject(LIVE_PROVIDER_TOKEN) private readonly liveProvider: LiveProvider,
    @Optional() private readonly realtimeGateway?: RealtimeGateway,
    @Optional()
    @Inject(NOTIFICATIONS_QUEUE_TOKEN)
    private readonly notificationsQueue?: Queue,
  ) {}

  onModuleInit(): void {
    this.realtimeGateway?.registerLiveHandler(this);
  }

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  private viewerKey(liveId: string): string {
    return `live:${liveId}:viewers`;
  }

  private commentRateLimitKey(liveId: string, userId: string): string {
    return `live:${liveId}:comment_rl:${userId}`;
  }

  private mapSessionToDto(s: any, liveViewerCount?: number): LiveSessionDto {
    const host = s.host || {};
    const hostId = host.id || s.hostId;
    const username = host.username || hostId;
    const viewerCount = liveViewerCount !== undefined ? liveViewerCount : (s.viewerCount ?? 0);

    return {
      id: s.id,
      hostId: s.hostId,
      postId: s.post?.id ?? s.postId ?? null,
      host: {
        id: hostId,
        username,
        displayName: host.displayUsername || host.name || host.username || 'User',
        avatarUrl: host.image ?? null,
        isVerified: Boolean(host.isVerified),
      },
      title: s.title ?? null,
      status: s.status as LiveStatus,
      roomName: s.roomName,
      provider: s.provider,
      thumbnailUrl: s.thumbnailUrl ?? null,
      playbackUrl: s.playbackUrl ?? null,
      recordingUrl: s.recordingUrl ?? null,
      viewerCount,
      peakViewerCount: Math.max(s.peakViewerCount ?? 0, viewerCount),
      startedAt: s.startedAt instanceof Date ? s.startedAt.toISOString() : s.startedAt,
      endedAt: s.endedAt
        ? s.endedAt instanceof Date
          ? s.endedAt.toISOString()
          : s.endedAt
        : null,
    };
  }

  private mapCommentToDto(c: any): LiveCommentDto {
    const u = c.user || {};
    const userId = u.id || c.userId;
    const username = u.username || userId;
    return {
      id: c.id,
      liveSessionId: c.liveSessionId,
      userId: c.userId,
      username,
      displayName: u.displayUsername || u.name || u.username || 'User',
      avatarUrl: u.image ?? null,
      text: c.text,
      createdAt: c.createdAt instanceof Date ? c.createdAt.toISOString() : c.createdAt,
    };
  }

  private async getLiveViewerCount(liveId: string): Promise<number> {
    const key = this.viewerKey(liveId);
    const cutoff = Date.now() - VIEWER_TTL_MS;
    try {
      await this.redisClient.zremrangebyscore(key, '-inf', cutoff);
      return await this.redisClient.zcard(key);
    } catch {
      return 0;
    }
  }

  private async isBlockedEitherWay(viewerId: string, hostId: string): Promise<boolean> {
    if (!viewerId || viewerId === hostId) return false;
    const block = await this.prisma.block.findFirst({
      where: {
        OR: [
          { blockerId: viewerId, blockedId: hostId },
          { blockerId: hostId, blockedId: viewerId },
        ],
      },
      select: { id: true },
    });
    return Boolean(block);
  }

  async startLive(userId: string, dto: StartLiveDto): Promise<StartLiveResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        displayUsername: true,
        name: true,
        image: true,
        isVerified: true,
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const activeExisting = await this.prisma.liveSession.findFirst({
      where: { hostId: userId, status: 'LIVE' },
      select: { id: true },
    });
    if (activeExisting) {
      throw new ConflictException('You already have an active live session');
    }

    const roomName = `live_${userId}_${Date.now()}`;
    await this.liveProvider.createRoom(roomName);

    const displayName = user.displayUsername || user.name || user.username || 'Host';
    const tokenRes = await this.liveProvider.createPublishToken(
      roomName,
      userId,
      displayName,
    );

    const created = await this.prisma.liveSession.create({
      data: {
        hostId: userId,
        title: dto.title?.trim() || null,
        thumbnailUrl: dto.thumbnailUrl || null,
        playbackUrl: tokenRes.livekitUrl || null,
        status: 'LIVE',
        roomName,
        provider: this.liveProvider.providerName,
        post: {
          create: {
            authorId: userId,
            type: 'LIVE',
            visibility: 'PUBLIC',
            caption: dto.title?.trim() || null,
            processingStatus: 'READY',
          },
        },
      },
      include: {
        host: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
            isVerified: true,
          },
        },
        post: {
          select: { id: true },
        },
      },
    });

    await invalidatePublicFeedCache(this.redisClient);

    const sessionDto = this.mapSessionToDto(created, 0);
    this.realtimeGateway?.emitGlobal(SocketEvents.LIVE_STARTED, sessionDto);

    if (this.notificationsQueue) {
      try {
        await this.notificationsQueue.add(NOTIFICATION_JOBS.LIVE_STARTED, {
          liveId: created.id,
          hostId: userId,
          title: sessionDto.title,
          timestamp: new Date().toISOString(),
        });
      } catch (err: any) {
        this.logger.warn(`Failed to enqueue live_started notification: ${err?.message}`);
      }
    }

    return {
      session: sessionDto,
      livekitUrl: tokenRes.livekitUrl,
      token: tokenRes.token,
    };
  }

  async endLive(
    liveId: string,
    userId: string,
    userRole = 'user',
    dto?: EndLiveDto,
  ): Promise<LiveSessionDto> {
    const existing = await this.prisma.liveSession.findUnique({
      where: { id: liveId },
      include: {
        host: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
            isVerified: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Live session not found');
    }

    if (existing.hostId !== userId && userRole !== 'admin') {
      throw new ForbiddenException('Only the host can end this live session');
    }

    if (existing.status === 'ENDED') {
      return this.mapSessionToDto(existing, 0);
    }

    await this.liveProvider.endRoom(existing.roomName).catch(() => {});

    const currentCount = await this.getLiveViewerCount(liveId);
    const updated = await this.prisma.liveSession.update({
      where: { id: liveId },
      data: {
        status: 'ENDED',
        endedAt: new Date(),
        viewerCount: 0,
        peakViewerCount: Math.max(existing.peakViewerCount, currentCount),
        ...(dto?.recordingUrl ? { recordingUrl: dto.recordingUrl } : {}),
      },
      include: {
        host: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
            isVerified: true,
          },
        },
        post: {
          select: { id: true },
        },
      },
    });

    await this.redisClient.del(this.viewerKey(liveId)).catch(() => {});
    await invalidatePublicFeedCache(this.redisClient);

    const sessionDto = this.mapSessionToDto(updated, 0);
    this.realtimeGateway?.emitToRoom(`live:${liveId}`, SocketEvents.LIVE_ENDED, sessionDto);
    this.realtimeGateway?.emitGlobal(SocketEvents.LIVE_ENDED, {
      id: liveId,
      endedAt: sessionDto.endedAt,
      recordingUrl: sessionDto.recordingUrl ?? null,
    });

    return sessionDto;
  }

  async getActiveLives(viewerId?: string): Promise<LiveSessionDto[]> {
    let excludedHostIds: string[] = [];
    let followingSet = new Set<string>();

    if (viewerId) {
      const [follows, blocks, mutes, redisBlocks, redisMutes] = await Promise.all([
        this.prisma.follow.findMany({
          where: { followerId: viewerId },
          select: { followingId: true },
        }),
        this.prisma.block.findMany({
          where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
          select: { blockerId: true, blockedId: true },
        }),
        this.prisma.mute.findMany({
          where: { muterId: viewerId },
          select: { mutedId: true },
        }),
        this.redisClient.smembers(`user:${viewerId}:blocks`).catch(() => [] as string[]),
        this.redisClient.smembers(`user:${viewerId}:mutes`).catch(() => [] as string[]),
      ]);

      followingSet = new Set(follows.map((f) => f.followingId));
      const excluded = new Set<string>([
        ...blocks.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId)),
        ...mutes.map((m) => m.mutedId),
        ...(Array.isArray(redisBlocks) ? redisBlocks : []),
        ...(Array.isArray(redisMutes) ? redisMutes : []),
      ]);
      excluded.delete(viewerId);
      excludedHostIds = Array.from(excluded);
    }

    const sessions = await this.prisma.liveSession.findMany({
      where: {
        status: 'LIVE',
        ...(excludedHostIds.length > 0 ? { hostId: { notIn: excludedHostIds } } : {}),
      },
      orderBy: { startedAt: 'desc' },
      take: 30,
      include: {
        host: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
            isVerified: true,
            isPrivate: true,
          },
        },
      },
    });

    const visibleSessions = sessions.filter((s: any) => {
      if (!s.host?.isPrivate) return true;
      if (!viewerId) return false;
      return s.hostId === viewerId || followingSet.has(s.hostId);
    });

    const counts = await Promise.all(
      visibleSessions.map((s) => this.getLiveViewerCount(s.id)),
    );

    return visibleSessions.map((s, idx) => this.mapSessionToDto(s, counts[idx]));
  }

  async getLiveById(liveId: string, viewerId?: string): Promise<LiveSessionDto> {
    const session = await this.prisma.liveSession.findUnique({
      where: { id: liveId },
      include: {
        host: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
            isVerified: true,
            isPrivate: true,
          },
        },
      },
    });

    if (!session) {
      throw new NotFoundException('Live session not found');
    }

    if (viewerId && viewerId !== session.hostId) {
      const blocked = await this.isBlockedEitherWay(viewerId, session.hostId);
      if (blocked) {
        throw new ForbiddenException('You do not have access to this live session');
      }
    }

    if (session.host?.isPrivate && viewerId !== session.hostId) {
      if (!viewerId) {
        throw new ForbiddenException('This live session is private');
      }
      const follow = await this.prisma.follow.findUnique({
        where: {
          followerId_followingId: {
            followerId: viewerId,
            followingId: session.hostId,
          },
        },
        select: { id: true },
      });
      if (!follow) {
        throw new ForbiddenException('This live session is private');
      }
    }

    const count =
      session.status === 'LIVE' ? await this.getLiveViewerCount(liveId) : 0;
    return this.mapSessionToDto(session, count);
  }

  async issueViewerToken(liveId: string, userId: string): Promise<LiveTokenResponseDto> {
    const session = await this.getLiveById(liveId, userId);
    if (session.status !== 'LIVE') {
      throw new BadRequestException('Live session has already ended');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, displayUsername: true, name: true },
    });
    const displayName = user?.displayUsername || user?.name || user?.username || 'Viewer';

    const tokenRes = await this.liveProvider.createViewerToken(
      session.roomName,
      userId,
      displayName,
    );

    return {
      liveId: session.id,
      roomName: session.roomName,
      provider: tokenRes.provider,
      livekitUrl: tokenRes.livekitUrl,
      token: tokenRes.token,
    };
  }

  private async upsertViewerHeartbeat(
    liveId: string,
    userId: string,
  ): Promise<{ viewerCount: number }> {
    const session = await this.prisma.liveSession.findUnique({
      where: { id: liveId },
      select: { id: true, hostId: true, status: true, peakViewerCount: true },
    });

    if (!session || session.status !== 'LIVE') {
      throw new NotFoundException('Active live session not found');
    }

    if (userId !== session.hostId && (await this.isBlockedEitherWay(userId, session.hostId))) {
      throw new ForbiddenException('You cannot join this live session');
    }

    const key = this.viewerKey(liveId);
    const now = Date.now();
    await this.redisClient.zadd(key, now, userId);
    await this.redisClient.zremrangebyscore(key, '-inf', now - VIEWER_TTL_MS);
    await this.redisClient.expire(key, 120);
    const viewerCount = await this.redisClient.zcard(key);

    if (viewerCount > session.peakViewerCount) {
      await Promise.resolve(
        this.prisma.liveSession.updateMany({
          where: { id: liveId, peakViewerCount: { lt: viewerCount } },
          data: { viewerCount, peakViewerCount: viewerCount },
        }),
      ).catch(() => {});
    }

    return { viewerCount };
  }

  async handleViewerJoin(liveId: string, userId: string): Promise<{ viewerCount: number }> {
    return this.upsertViewerHeartbeat(liveId, userId);
  }

  async handleViewerHeartbeat(liveId: string, userId: string): Promise<{ viewerCount: number }> {
    return this.upsertViewerHeartbeat(liveId, userId);
  }

  async handleViewerLeave(liveId: string, userId: string): Promise<{ viewerCount: number }> {
    const key = this.viewerKey(liveId);
    try {
      await this.redisClient.zrem(key, userId);
      await this.redisClient.zremrangebyscore(key, '-inf', Date.now() - VIEWER_TTL_MS);
      const viewerCount = await this.redisClient.zcard(key);
      return { viewerCount };
    } catch {
      return { viewerCount: 0 };
    }
  }

  async getComments(
    liveId: string,
    limit = 50,
    viewerId?: string,
  ): Promise<LiveCommentDto[]> {
    await this.getLiveById(liveId, viewerId);

    const safeLimit = Math.min(Math.max(limit || 50, 1), 100);
    const comments = await this.prisma.liveComment.findMany({
      where: { liveSessionId: liveId },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
      include: {
        user: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
          },
        },
      },
    });

    return comments.reverse().map((c) => this.mapCommentToDto(c));
  }

  async handleLiveComment(
    liveId: string,
    userId: string,
    rawText: string,
  ): Promise<LiveCommentDto> {
    const text = rawText?.trim();
    if (!text) {
      throw new BadRequestException('Comment cannot be empty');
    }

    const session = await this.prisma.liveSession.findUnique({
      where: { id: liveId },
      select: { id: true, hostId: true, status: true },
    });

    if (!session || session.status !== 'LIVE') {
      throw new BadRequestException('Live session is not active');
    }

    if (userId !== session.hostId && (await this.isBlockedEitherWay(userId, session.hostId))) {
      throw new ForbiddenException('You cannot comment on this live session');
    }

    // Per-user Redis rate limit: max 5 comments per 10 seconds
    const rlKey = this.commentRateLimitKey(liveId, userId);
    const count = await this.redisClient.incr(rlKey);
    if (count === 1) {
      await this.redisClient.expire(rlKey, COMMENT_RL_WINDOW_SEC);
    }
    if (count > COMMENT_RL_LIMIT) {
      throw new HttpException(
        'You are commenting too fast. Please slow down.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const created = await this.prisma.liveComment.create({
      data: {
        liveSessionId: liveId,
        userId,
        text,
      },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
          },
        },
      },
    });

    return this.mapCommentToDto(created);
  }

  async postCommentViaRest(
    liveId: string,
    userId: string,
    rawText: string,
  ): Promise<LiveCommentDto> {
    const comment = await this.handleLiveComment(liveId, userId, rawText);
    this.realtimeGateway?.emitToRoom(`live:${liveId}`, SocketEvents.LIVE_NEW_COMMENT, comment);
    return comment;
  }
}
