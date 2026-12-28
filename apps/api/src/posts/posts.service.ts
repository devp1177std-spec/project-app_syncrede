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
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import {
  markPostReady,
  MarkPostReadyParams,
  MarkPostReadyResult,
} from '@social/database';
import {
  FeedPostDto,
  PostCommentDto,
  PostCommentsResponseDto,
  PostCreatedPayload,
  PostDeletedPayload,
  PostEngagementUpdatedPayload,
  PostPollDto,
  PostType,
  PostVisibility,
  MediaProcessingStatus,
  SocketEvents,
} from '@social/types';
import {
  extractHashtags,
  MAX_POST_HASHTAGS,
  MAX_POST_TOPICS,
  normalizeHashtag,
  UNCATEGORIZED_TOPIC_SLUG,
} from '@social/validation';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { EventsService } from '../events/events.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import {
  MAINTENANCE_JOBS,
  MAINTENANCE_QUEUE_TOKEN,
  NOTIFICATION_JOBS,
  NOTIFICATIONS_QUEUE_TOKEN,
  VIDEO_PROCESSING_JOBS,
  VIDEO_PROCESSING_QUEUE_TOKEN,
} from '../bullmq/bullmq.constants';
import { CreatePostDto } from './dto/create-post.dto';
import {
  CreatePostCommentDto,
  GetPostCommentsQueryDto,
} from './dto/post-actions.dto';
import {
  invalidatePublicFeedCache,
  mapCommentToDto as sharedMapCommentToDto,
  mapPollToDto as sharedMapPollToDto,
  mapPostToDto as sharedMapPostToDto,
} from './post.mapper';

function isPrismaUniqueConstraintError(err: unknown): boolean {
  return (
    Boolean(err) &&
    typeof err === 'object' &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  );
}

const MAX_CONCURRENT_PROCESSING_PER_USER = 3;
const STUCK_SWEEPER_INTERVAL_MS = 5 * 60 * 1000;
const ORPHAN_SWEEPER_INTERVAL_MS = 24 * 60 * 60 * 1000;
const POST_VIEW_DEDUP_TTL_SEC = 300;

@Injectable()
export class PostsService implements OnModuleInit {
  private readonly logger = new Logger(PostsService.name);

  constructor(
    private readonly prismaService: PrismaService,
    private readonly storageService: StorageService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
    @Optional() private readonly configService?: ConfigService,
    @Optional() @Inject(VIDEO_PROCESSING_QUEUE_TOKEN) private readonly videoProcessingQueue?: Queue,
    @Optional() @Inject(MAINTENANCE_QUEUE_TOKEN) private readonly maintenanceQueue?: Queue,
    @Optional() @Inject(NOTIFICATIONS_QUEUE_TOKEN) private readonly notificationsQueue?: Queue,
    @Optional() private readonly realtimeGateway?: RealtimeGateway,
    @Optional() private readonly eventsService?: EventsService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.maintenanceQueue) {
      return;
    }

    try {
      await Promise.all([
        this.maintenanceQueue.add(
          MAINTENANCE_JOBS.FAIL_STUCK_PROCESSING,
          {},
          {
            jobId: 'post-fail-stuck-processing-repeatable',
            repeat: { every: STUCK_SWEEPER_INTERVAL_MS },
            removeOnComplete: true,
            removeOnFail: 50,
          },
        ),
        this.maintenanceQueue.add(
          MAINTENANCE_JOBS.CLEANUP_ORPHANS,
          {},
          {
            jobId: 'storage-cleanup-orphans-repeatable',
            repeat: { every: ORPHAN_SWEEPER_INTERVAL_MS },
            removeOnComplete: true,
            removeOnFail: 50,
          },
        ),
      ]);
      this.logger.log('Scheduled repeatable post:fail_stuck_processing and storage:cleanup_orphans jobs');
    } catch (err: any) {
      this.logger.warn(`Failed to schedule maintenance jobs: ${err?.message}`);
    }
  }

  public get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  private getSoftDeleteGraceDays(): number {
    return this.configService?.get<number>('SOFT_DELETE_MEDIA_GRACE_DAYS') ?? 7;
  }

  private getMaxReelDurationSec(): number {
    return this.configService?.get<number>('MAX_REEL_DURATION_SEC') ?? 30;
  }

  private async invalidatePopularCache(authorId: string): Promise<void> {
    try {
      await this.redisClient.del(`user:${authorId}:popular_posts`);
      await this.redisClient.incr?.(`feed:foryou:${authorId}:version`);
    } catch {
      // Non-fatal cache invalidation error
    }
    await invalidatePublicFeedCache(this.redisClient);
  }

  private emitPostCreated(payload: Omit<PostCreatedPayload, 'createdAt'>): void {
    if (!this.realtimeGateway) return;
    try {
      const eventPayload: PostCreatedPayload = {
        ...payload,
        createdAt: new Date().toISOString(),
      };
      this.realtimeGateway.emitGlobal(SocketEvents.POST_CREATED, eventPayload);
    } catch {
      // Non-fatal realtime emission error
    }
  }

  private emitPostDeleted(payload: Omit<PostDeletedPayload, 'deletedAt'>): void {
    if (!this.realtimeGateway) return;
    try {
      const eventPayload: PostDeletedPayload = {
        ...payload,
        deletedAt: new Date().toISOString(),
      };
      this.realtimeGateway.emitGlobal(SocketEvents.POST_DELETED, eventPayload);
    } catch {
      // Non-fatal realtime emission error
    }
  }

  private emitEngagementUpdate(
    payload: Omit<PostEngagementUpdatedPayload, 'updatedAt'>,
  ): void {
    if (!this.realtimeGateway) return;
    try {
      const eventPayload: PostEngagementUpdatedPayload = {
        ...payload,
        updatedAt: new Date().toISOString(),
      };
      this.realtimeGateway.emitGlobal(SocketEvents.POST_ENGAGEMENT_UPDATED, eventPayload);
    } catch {
      // Non-fatal realtime emission error
    }
  }

  private async isBlockedEitherWay(viewerId: string, authorId: string): Promise<boolean> {
    if (!viewerId || viewerId === authorId) return false;
    const block = await this.prisma.block.findFirst({
      where: {
        OR: [
          { blockerId: viewerId, blockedId: authorId },
          { blockerId: authorId, blockedId: viewerId },
        ],
      },
      select: { id: true },
    });
    return Boolean(block);
  }

  private async assertCanAccessPost(
    post: {
      id: string;
      authorId: string;
      deletedAt: Date | null;
      processingStatus: string;
      visibility: string;
      author: { isPrivate: boolean };
    } | null,
    viewerId?: string,
    options: { allowOwnerProcessing?: boolean } = {},
  ): Promise<{ isFollowing?: boolean }> {
    if (!post || post.deletedAt !== null) {
      throw new NotFoundException('Post not found');
    }

    const isOwner = Boolean(viewerId && viewerId === post.authorId);

    if (post.processingStatus !== 'READY') {
      if (isOwner && options.allowOwnerProcessing) {
        return { isFollowing: false };
      }
      if (!isOwner) {
        throw new NotFoundException('Post not found');
      }
      throw new BadRequestException('Post media is still processing or failed');
    }

    if (viewerId && !isOwner) {
      const blocked = await this.isBlockedEitherWay(viewerId, post.authorId);
      if (blocked) {
        throw new ForbiddenException('You do not have access to this post');
      }
    }

    if (!isOwner && (post.author.isPrivate || post.visibility === 'FOLLOWERS')) {
      if (!viewerId) {
        throw new ForbiddenException('This post is only visible to followers');
      }
      const follow = await this.prisma.follow.findUnique({
        where: {
          followerId_followingId: {
            followerId: viewerId,
            followingId: post.authorId,
          },
        },
        select: { id: true },
      });
      if (!follow) {
        throw new ForbiddenException('This post is only visible to followers');
      }
      return { isFollowing: true };
    }

    return {};
  }

  private mapPollToDto(poll: any, userVotedOptionId?: string | null): PostPollDto | null {
    return sharedMapPollToDto(poll, userVotedOptionId);
  }

  private mapPostToDto(
    p: any,
    viewerState: { isFollowing: boolean; likedByMe: boolean; savedByMe: boolean },
  ): FeedPostDto {
    return sharedMapPostToDto(p, viewerState);
  }

  private mapCommentToDto(c: any): PostCommentDto {
    return sharedMapCommentToDto(c);
  }

  // ==========================================
  // CREATE, READ, DELETE & READY TRANSITION
  // ==========================================

  async createPost(userId: string, dto: CreatePostDto): Promise<FeedPostDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const type: PostType = dto.type ?? 'IMAGE';
    const mediaInputs = dto.media ?? [];
    const isAsyncVideo =
      (type === 'VIDEO' || type === 'REEL') && mediaInputs.length > 0;

    if (isAsyncVideo) {
      const inFlightCount = await this.prisma.post.count({
        where: {
          authorId: userId,
          deletedAt: null,
          processingStatus: { in: ['UPLOADING', 'PROCESSING'] },
        },
      });
      if (inFlightCount >= MAX_CONCURRENT_PROCESSING_PER_USER) {
        throw new HttpException(
          'You already have 3 videos processing. Please wait for an existing upload to finish.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const verifiedMedia: Array<typeof mediaInputs[number] & { verifiedPath: string | null }> = [];
    for (const item of mediaInputs) {
      const check = await this.storageService.verifyOwnedMediaFile({
        mediaUrl: item.url,
        mediaPath: item.path,
        mediaType: item.type,
        mediaMimeType: item.mimeType,
        mediaSize: item.size,
        userId,
      });
      if (!check.valid) {
        throw new BadRequestException(check.reason || 'Invalid post media upload');
      }
      verifiedMedia.push({
        ...item,
        verifiedPath: check.fileKey ?? item.path ?? null,
      });
    }

    const initialStatus: MediaProcessingStatus = isAsyncVideo ? 'PROCESSING' : 'READY';

    const cleanTags = Array.from(
      new Set(
        (dto.tags ?? [])
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    );

    // Validate topics (if provided): deduplicated, 1..3 active non-system topics
    let resolvedTopics: Array<{ id: string }> = [];
    if (dto.topicIds !== undefined) {
      const requestedTopics = Array.from(
        new Set(dto.topicIds.map((t) => t.trim()).filter(Boolean)),
      );
      if (requestedTopics.length === 0 || requestedTopics.length > MAX_POST_TOPICS) {
        throw new BadRequestException(`Please select between 1 and ${MAX_POST_TOPICS} topics`);
      }
      if (requestedTopics.some((t) => t.toLowerCase() === UNCATEGORIZED_TOPIC_SLUG)) {
        throw new BadRequestException('Uncategorized cannot be selected for new posts');
      }
      const matchedTopics = await this.prisma.topic.findMany({
        where: {
          isActive: true,
          isSystem: false,
          OR: [
            { id: { in: requestedTopics } },
            { slug: { in: requestedTopics.map((t) => t.toLowerCase()) } },
          ],
        },
        select: { id: true, slug: true },
      });
      const matchedKeys = new Set<string>();
      for (const topic of matchedTopics) {
        matchedKeys.add(topic.id);
        matchedKeys.add(topic.slug.toLowerCase());
      }
      const missing = requestedTopics.filter(
        (req) => !matchedKeys.has(req) && !matchedKeys.has(req.toLowerCase()),
      );
      if (missing.length > 0) {
        throw new BadRequestException(`Invalid or inactive topic(s): ${missing.join(', ')}`);
      }
      resolvedTopics = matchedTopics.map((t) => ({ id: t.id }));
    }

    // Parse hashtags from caption and merge with optional explicit hashtags
    const mergedHashtags = Array.from(
      new Set(
        [
          ...extractHashtags(dto.caption, MAX_POST_HASHTAGS),
          ...(dto.hashtags ?? []).map((h) => normalizeHashtag(h)),
        ].filter(Boolean),
      ),
    ).slice(0, MAX_POST_HASHTAGS);

    const pollExpiresAt =
      dto.poll?.expiresInHours && dto.poll.expiresInHours > 0
        ? new Date(Date.now() + dto.poll.expiresInHours * 3600 * 1000)
        : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const post = await tx.post.create({
        data: {
          authorId: userId,
          type,
          visibility: dto.visibility ?? 'PUBLIC',
          caption: dto.caption?.trim() || null,
          location: dto.location?.trim() || null,
          tags: cleanTags,
          textOverlays: (dto.textOverlays as any) ?? Prisma.JsonNull,
          audio: (dto.audio as any) ?? Prisma.JsonNull,
          background: (dto.background as any) ?? Prisma.JsonNull,
          durationMs: dto.durationMs ?? null,
          processingStatus: initialStatus,
          ...(resolvedTopics.length > 0
            ? {
                postTopics: {
                  create: resolvedTopics.map((t) => ({
                    topicId: t.id,
                  })),
                },
              }
            : {}),
          ...(verifiedMedia.length > 0
            ? {
                media: {
                  create: verifiedMedia.map((m, idx) => ({
                    url: m.url,
                    path: m.verifiedPath,
                    thumbnailUrl: m.thumbnailUrl ?? null,
                    thumbnailPath: m.thumbnailPath ?? null,
                    type: m.type,
                    mimeType: m.mimeType ?? null,
                    size: m.size ?? null,
                    width: m.width ?? null,
                    height: m.height ?? null,
                    durationMs: m.durationMs ?? null,
                    processingStatus: initialStatus,
                    order: m.order ?? idx,
                  })),
                },
              }
            : {}),
          ...(dto.poll
            ? {
                poll: {
                  create: {
                    question: dto.poll.question.trim(),
                    expiresAt: pollExpiresAt,
                    options: {
                      create: dto.poll.options.map((text, idx) => ({
                        text: text.trim(),
                        order: idx,
                      })),
                    },
                  },
                },
              }
            : {}),
        },
        include: {
          author: {
            select: {
              id: true,
              username: true,
              displayUsername: true,
              name: true,
              image: true,
              isVerified: true,
              location: true,
              isPrivate: true,
            },
          },
          media: { orderBy: { order: 'asc' } },
          poll: {
            include: { options: { orderBy: { order: 'asc' } } },
          },
          postTopics: {
            include: {
              topic: {
                select: { id: true, slug: true, name: true, isSystem: true, sortOrder: true },
              },
            },
          },
        },
      });

      let createdHashtags: Array<{ hashtag: { tag: string } }> = [];
      if (mergedHashtags.length > 0 && tx.hashtag && tx.postHashtag) {
        const hashtagRows = await Promise.all(
          mergedHashtags.map((tag) =>
            tx.hashtag.upsert({
              where: { tag },
              update: { postCount: { increment: 1 } },
              create: { tag, postCount: 1 },
              select: { id: true, tag: true },
            }),
          ),
        );
        await tx.postHashtag.createMany({
          data: hashtagRows.map((h) => ({ postId: post.id, hashtagId: h.id })),
          skipDuplicates: true,
        });
        createdHashtags = hashtagRows.map((h) => ({ hashtag: { tag: h.tag } }));
      }

      // Only READY posts count toward User.postCount; VIDEO/REEL increment when READY
      if (!isAsyncVideo) {
        await tx.user.update({
          where: { id: userId },
          data: { postCount: { increment: 1 } },
        });
      }

      return { ...post, postHashtags: createdHashtags };
    });

    if (!isAsyncVideo) {
      await this.invalidatePopularCache(userId);
      // Privacy guard: only broadcast public posts from non-private accounts globally
      if (created.visibility === 'PUBLIC' && !(created as any).author?.isPrivate) {
        this.emitPostCreated({
          postId: created.id,
          authorId: userId,
          postType: type,
        });
      }
    } else if (this.videoProcessingQueue && created.media[0]) {
      const requestedLimitSec = dto.durationMs ? Math.ceil(dto.durationMs / 1000) : undefined;
      try {
        await this.videoProcessingQueue.add(
          VIDEO_PROCESSING_JOBS.PROCESS_VIDEO,
          {
            postId: created.id,
            mediaId: created.media[0].id,
            userId,
            fileKey: created.media[0].path,
            type,
            requestedLimitSec,
            maxDurationSec:
              type === 'REEL'
                ? this.getMaxReelDurationSec()
                : (this.configService?.get<number>('MAX_VIDEO_DURATION_SEC') ?? 180),
          },
          {
            jobId: `video-process-${created.id}`,
            attempts: 3,
            backoff: {
              type: 'exponential',
              delay: 5000,
            },
            removeOnComplete: { count: 100 },
            removeOnFail: { count: 200 },
          },
        );
      } catch (err: any) {
        this.logger.warn(`Failed to enqueue video processing for post ${created.id}: ${err?.message}`);
      }
    }

    return this.mapPostToDto(created, {
      isFollowing: false,
      likedByMe: false,
      savedByMe: false,
    });
  }

  /**
   * Shared idempotent PROCESSING -> READY transition delegating to @social/database.
   */
  async transitionPostToReady(params: MarkPostReadyParams): Promise<MarkPostReadyResult> {
    const result = await markPostReady(this.prisma, params);
    if (result.transitioned && result.authorId) {
      await this.invalidatePopularCache(result.authorId);
    }
    return result;
  }

  async getPostById(postId: string, viewerId?: string): Promise<FeedPostDto> {
    let blockedUserIds: string[] = [];
    if (viewerId) {
      const blocks = await this.prisma.block.findMany({
        where: {
          OR: [{ blockerId: viewerId }, { blockedId: viewerId }],
        },
        select: { blockerId: true, blockedId: true },
      });
      blockedUserIds = blocks.map((b) =>
        b.blockerId === viewerId ? b.blockedId : b.blockerId,
      );
    }

    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: {
        author: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
            isVerified: true,
            location: true,
            isPrivate: true,
          },
        },
        media: { orderBy: { order: 'asc' } },
        liveSession: true,
        poll: {
          include: {
            options: { orderBy: { order: 'asc' } },
            votes: viewerId ? { where: { userId: viewerId }, select: { optionId: true } } : false,
          },
        },
        likes: viewerId ? { where: { userId: viewerId }, select: { id: true } } : false,
        saves: viewerId ? { where: { userId: viewerId }, select: { id: true } } : false,
        comments: {
          where: {
            deletedAt: null,
            parentId: null,
            ...(blockedUserIds.length > 0 ? { userId: { notIn: blockedUserIds } } : {}),
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 3,
          include: {
            user: {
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
        },
      },
    });

    const access = await this.assertCanAccessPost(post as any, viewerId, {
      allowOwnerProcessing: true,
    });

    let isFollowing = Boolean(access.isFollowing);
    if (
      access.isFollowing === undefined &&
      viewerId &&
      viewerId !== post!.authorId &&
      post!.processingStatus === 'READY'
    ) {
      const follow = await this.prisma.follow.findUnique({
        where: {
          followerId_followingId: {
            followerId: viewerId,
            followingId: post!.authorId,
          },
        },
        select: { id: true },
      });
      isFollowing = Boolean(follow);
    }

    return this.mapPostToDto(post, {
      isFollowing,
      likedByMe: Boolean(viewerId && (post as any).likes?.length > 0),
      savedByMe: Boolean(viewerId && (post as any).saves?.length > 0),
    });
  }

  async deletePost(
    postId: string,
    userId: string,
    userRole = 'user',
  ): Promise<{ success: boolean; deletedPostId: string }> {
    const existing = await this.prisma.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        authorId: true,
        deletedAt: true,
        processingStatus: true,
        media: {
          select: {
            path: true,
            url: true,
            thumbnailPath: true,
            thumbnailUrl: true,
          },
        },
      },
    });

    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundException('Post not found');
    }

    if (existing.authorId !== userId && userRole !== 'admin') {
      throw new ForbiddenException('You can only delete your own posts');
    }

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.post.updateMany({
        where: { id: postId, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      if (updated.count === 0) {
        throw new NotFoundException('Post not found');
      }

      if (existing.processingStatus === 'READY') {
        await tx.user.updateMany({
          where: { id: existing.authorId, postCount: { gt: 0 } },
          data: { postCount: { decrement: 1 } },
        });
      }
    });

    await this.invalidatePopularCache(existing.authorId);
    this.emitPostDeleted({
      postId,
      authorId: existing.authorId,
    });

    const fileKeys = Array.from(
      new Set(
        existing.media
          .flatMap((m) => [
            m.path || this.storageService.extractOwnedStorageKey(m.url, existing.authorId),
            m.thumbnailPath ||
              (m.thumbnailUrl
                ? this.storageService.extractOwnedStorageKey(m.thumbnailUrl, existing.authorId)
                : null),
          ])
          .filter((key): key is string => Boolean(key)),
      ),
    );

    if (fileKeys.length > 0 && this.maintenanceQueue) {
      const graceDays = this.getSoftDeleteGraceDays();
      const delayMs = graceDays * 24 * 60 * 60 * 1000;
      try {
        await this.maintenanceQueue.add(
          MAINTENANCE_JOBS.POST_PURGE_MEDIA,
          { postId, fileKeys },
          {
            jobId: `post-purge-media-${postId}`,
            delay: delayMs,
            removeOnComplete: true,
            removeOnFail: 100,
          },
        );
      } catch (err: any) {
        this.logger.warn(`Failed to enqueue post:purge_media for ${postId}: ${err?.message}`);
      }
    }

    return { success: true, deletedPostId: postId };
  }

  // ==========================================
  // LIKES & SAVES (IDEMPOTENT + TRANSACTIONAL)
  // ==========================================

  private async loadPostForInteraction(postId: string) {
    return this.prisma.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        authorId: true,
        deletedAt: true,
        processingStatus: true,
        visibility: true,
        likeCount: true,
        commentCount: true,
        viewCount: true,
        author: { select: { isPrivate: true } },
      },
    });
  }

  async recordView(
    postId: string,
    viewerId?: string,
  ): Promise<{ postId: string; viewCount: number; counted: boolean }> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, viewerId, { allowOwnerProcessing: false });

    // Do not count self-views from the post author
    if (viewerId && viewerId === post!.authorId) {
      return {
        postId,
        viewCount: post!.viewCount ?? 0,
        counted: false,
      };
    }

    // Deduplicate repeated views from the same authenticated viewer within TTL window
    if (viewerId && this.redisClient && typeof (this.redisClient as any).set === 'function') {
      const dedupKey = `post:view:${postId}:${viewerId}`;
      try {
        const result = await (this.redisClient as any).set(
          dedupKey,
          '1',
          'EX',
          POST_VIEW_DEDUP_TTL_SEC,
          'NX',
        );
        if (result !== 'OK') {
          return {
            postId,
            viewCount: post!.viewCount ?? 0,
            counted: false,
          };
        }
      } catch {
        // Non-fatal Redis error: proceed to record view
      }
    }

    const updated = await this.prisma.post.update({
      where: { id: postId },
      data: { viewCount: { increment: 1 } },
      select: { viewCount: true },
    });

    this.emitEngagementUpdate({
      postId,
      authorId: post!.authorId,
      viewCount: updated.viewCount,
    });

    return {
      postId,
      viewCount: updated.viewCount,
      counted: true,
    };
  }

  async likePost(postId: string, userId: string): Promise<{ liked: boolean; likeCount: number }> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    try {
      const { likeCount, createdNewLike } = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.postLike.findUnique({
          where: { postId_userId: { postId, userId } },
          select: { id: true },
        });
        if (existing) {
          const current = await tx.post.findUnique({
            where: { id: postId },
            select: { likeCount: true },
          });
          return {
            likeCount: current?.likeCount ?? post!.likeCount,
            createdNewLike: false,
          };
        }

        await tx.postLike.create({ data: { postId, userId } });
        const updated = await tx.post.update({
          where: { id: postId },
          data: { likeCount: { increment: 1 } },
          select: { likeCount: true },
        });
        return { likeCount: updated.likeCount, createdNewLike: true };
      });

      await this.invalidatePopularCache(post!.authorId);

      if (createdNewLike) {
        this.emitEngagementUpdate({
          postId,
          authorId: post!.authorId,
          likeCount,
        });
      }

      if (createdNewLike && post!.authorId !== userId && this.notificationsQueue) {
        this.notificationsQueue
          .add(
            NOTIFICATION_JOBS.POST_LIKED,
            {
              postId,
              authorId: post!.authorId,
              actorId: userId,
              timestamp: new Date().toISOString(),
            },
            { removeOnComplete: true, removeOnFail: 100 },
          )
          .catch(() => {});
      }

      void this.eventsService?.recordServerEvent({
        eventId: `like:${userId}:${postId}`,
        userId,
        postId,
        type: 'LIKE',
      });
      return { liked: true, likeCount };
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        const current = await this.prisma.post.findUnique({
          where: { id: postId },
          select: { likeCount: true },
        });
        return { liked: true, likeCount: current?.likeCount ?? post!.likeCount };
      }
      throw err;
    }
  }

  async unlikePost(postId: string, userId: string): Promise<{ liked: boolean; likeCount: number }> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    const { likeCount, removedLike } = await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.postLike.deleteMany({
        where: { postId, userId },
      });

      if (deleted.count > 0) {
        await tx.post.updateMany({
          where: { id: postId, likeCount: { gt: 0 } },
          data: { likeCount: { decrement: 1 } },
        });
      }

      const current = await tx.post.findUnique({
        where: { id: postId },
        select: { likeCount: true },
      });
      return { likeCount: current?.likeCount ?? 0, removedLike: deleted.count > 0 };
    });

    await this.invalidatePopularCache(post!.authorId);

    if (removedLike) {
      this.emitEngagementUpdate({
        postId,
        authorId: post!.authorId,
        likeCount,
      });
      void this.eventsService?.recordServerEvent({
        eventId: `unlike:${userId}:${postId}:${Date.now()}`,
        userId,
        postId,
        type: 'UNLIKE',
      });
    }

    return { liked: false, likeCount };
  }

  async savePost(postId: string, userId: string): Promise<{ saved: boolean }> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    try {
      await this.prisma.$transaction(async (tx) => {
        const existing = await tx.postSave.findUnique({
          where: { postId_userId: { postId, userId } },
          select: { id: true },
        });
        if (!existing) {
          await tx.postSave.create({ data: { postId, userId } });
        }
      });
    } catch (err) {
      if (!isPrismaUniqueConstraintError(err)) {
        throw err;
      }
    }

    void this.eventsService?.recordServerEvent({
      eventId: `save:${userId}:${postId}`,
      userId,
      postId,
      type: 'SAVE',
    });
    return { saved: true };
  }

  async unsavePost(postId: string, userId: string): Promise<{ saved: boolean }> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    const removed = await this.prisma.$transaction(async (tx) => {
      const del = await tx.postSave.deleteMany({
        where: { postId, userId },
      });
      return del.count > 0;
    });

    if (removed) {
      void this.eventsService?.recordServerEvent({
        eventId: `unsave:${userId}:${postId}:${Date.now()}`,
        userId,
        postId,
        type: 'UNSAVE',
      });
    }

    return { saved: false };
  }

  async sharePost(
    postId: string,
    userId: string,
    surface?: 'HOME' | 'REELS',
    channel?: string,
  ): Promise<{ postId: string; shareCount: number }> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    const updated = await this.prisma.post.update({
      where: { id: postId },
      data: { shareCount: { increment: 1 } },
      select: { shareCount: true, type: true },
    });

    void this.eventsService?.recordServerEvent({
      eventId: `share:${userId}:${postId}:${Date.now()}`,
      userId,
      postId,
      type: 'SHARE',
      feedSurface: surface ?? (updated.type === 'REEL' ? 'REELS' : 'HOME'),
      metadata: channel ? { channel } : undefined,
    });

    return { postId, shareCount: updated.shareCount };
  }

  // ==========================================
  // NOT INTERESTED / HIDE POST (Phase 2)
  // ==========================================

  async markNotInterested(
    postId: string,
    userId: string,
  ): Promise<{ hidden: boolean; postId: string }> {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, deletedAt: true },
    });
    if (!post || post.deletedAt !== null) {
      throw new NotFoundException('Post not found');
    }

    await this.prisma.postHide.upsert({
      where: { userId_postId: { userId, postId } },
      update: { reason: 'NOT_INTERESTED' },
      create: { userId, postId, reason: 'NOT_INTERESTED' },
    });

    try {
      await this.redisClient.sadd(`user:${userId}:hidden_posts`, postId);
    } catch {
      // Non-fatal Redis cache update
    }

    void this.eventsService?.recordServerEvent({
      eventId: `notint:${userId}:${postId}:${Date.now()}`,
      userId,
      postId,
      type: 'NOT_INTERESTED',
    });
    void this.eventsService?.invalidateUserRecommendationCache(userId);

    return { hidden: true, postId };
  }

  async unmarkNotInterested(
    postId: string,
    userId: string,
  ): Promise<{ hidden: boolean; postId: string }> {
    await this.prisma.postHide.deleteMany({
      where: { userId, postId },
    });

    try {
      await this.redisClient.srem(`user:${userId}:hidden_posts`, postId);
    } catch {
      // Non-fatal Redis cache update
    }

    return { hidden: false, postId };
  }

  // ==========================================
  // COMMENTS & REPLIES
  // ==========================================

  async getComments(
    postId: string,
    query: GetPostCommentsQueryDto,
    viewerId?: string,
  ): Promise<PostCommentsResponseDto> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, viewerId, { allowOwnerProcessing: false });

    const limit = Math.min(query.limit || 20, 50);

    let cursorObj: { id: string; createdAt: string } | null = null;
    if (query.cursor) {
      try {
        cursorObj = JSON.parse(Buffer.from(query.cursor, 'base64').toString('utf-8'));
      } catch {
        cursorObj = null;
      }
    }

    let blockedUserIds: string[] = [];
    if (viewerId) {
      const blocks = await this.prisma.block.findMany({
        where: {
          OR: [{ blockerId: viewerId }, { blockedId: viewerId }],
        },
        select: { blockerId: true, blockedId: true },
      });
      blockedUserIds = blocks.map((b) =>
        b.blockerId === viewerId ? b.blockedId : b.blockerId,
      );
    }

    const whereClause: any = {
      postId,
      deletedAt: null,
      parentId: query.parentId ?? null,
      ...(blockedUserIds.length > 0 ? { userId: { notIn: blockedUserIds } } : {}),
    };

    const isDesc = query.order === 'desc';

    if (cursorObj) {
      const cursorDate = new Date(cursorObj.createdAt);
      if (isDesc) {
        whereClause.OR = [
          { createdAt: { lt: cursorDate } },
          { createdAt: cursorDate, id: { lt: cursorObj.id } },
        ];
      } else {
        whereClause.OR = [
          { createdAt: { gt: cursorDate } },
          { createdAt: cursorDate, id: { gt: cursorObj.id } },
        ];
      }
    }

    const comments = await this.prisma.postComment.findMany({
      where: whereClause,
      take: limit + 1,
      orderBy: isDesc
        ? [{ createdAt: 'desc' }, { id: 'desc' }]
        : [{ createdAt: 'asc' }, { id: 'asc' }],
      include: {
        user: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
            isVerified: true,
          },
        },
        _count: {
          select: {
            replies: { where: { deletedAt: null } },
          },
        },
      },
    });

    const hasMore = comments.length > limit;
    const itemsToReturn = hasMore ? comments.slice(0, limit) : comments;

    let nextCursor: string | undefined = undefined;
    if (hasMore && itemsToReturn.length > 0) {
      const last = itemsToReturn[itemsToReturn.length - 1];
      nextCursor = Buffer.from(
        JSON.stringify({ id: last.id, createdAt: last.createdAt.toISOString() }),
      ).toString('base64');
    }

    return {
      items: itemsToReturn.map((c) => this.mapCommentToDto(c)),
      nextCursor,
      hasMore,
    };
  }

  async createComment(
    postId: string,
    userId: string,
    dto: CreatePostCommentDto,
  ): Promise<PostCommentDto> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    if (dto.parentId) {
      const parent = await this.prisma.postComment.findUnique({
        where: { id: dto.parentId },
        select: { id: true, postId: true, deletedAt: true },
      });
      if (!parent || parent.deletedAt !== null || parent.postId !== postId) {
        throw new BadRequestException('Parent comment not found on this post');
      }
    }

    const { comment: created, commentCount } = await this.prisma.$transaction(async (tx) => {
      const comment = await tx.postComment.create({
        data: {
          postId,
          userId,
          parentId: dto.parentId ?? null,
          text: dto.text.trim(),
        },
        include: {
          user: {
            select: {
              id: true,
              username: true,
              displayUsername: true,
              name: true,
              image: true,
              isVerified: true,
            },
          },
          _count: { select: { replies: true } },
        },
      });

      const updatedPost = await tx.post.update({
        where: { id: postId },
        data: { commentCount: { increment: 1 } },
        select: { commentCount: true },
      });

      return { comment, commentCount: updatedPost?.commentCount };
    });

    await this.invalidatePopularCache(post!.authorId);

    if (typeof commentCount === 'number') {
      this.emitEngagementUpdate({
        postId,
        authorId: post!.authorId,
        commentCount,
      });
    }

    if (post!.authorId !== userId && this.notificationsQueue) {
      this.notificationsQueue
        .add(
          NOTIFICATION_JOBS.POST_COMMENTED,
          {
            postId,
            commentId: created.id,
            authorId: post!.authorId,
            actorId: userId,
            timestamp: new Date().toISOString(),
          },
          { removeOnComplete: true, removeOnFail: 100 },
        )
        .catch(() => {});
    }

    void this.eventsService?.recordServerEvent({
      eventId: `comment:${created.id}`,
      userId,
      postId,
      type: 'COMMENT',
    });

    return this.mapCommentToDto(created);
  }

  async deleteComment(
    postId: string,
    commentId: string,
    userId: string,
    userRole = 'user',
  ): Promise<{ success: boolean; deletedCommentId: string }> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    const comment = await this.prisma.postComment.findUnique({
      where: { id: commentId },
      select: {
        id: true,
        postId: true,
        userId: true,
        deletedAt: true,
      },
    });

    if (!comment || comment.deletedAt !== null || comment.postId !== postId) {
      throw new NotFoundException('Comment not found');
    }

    if (comment.userId !== userId && post!.authorId !== userId && userRole !== 'admin') {
      throw new ForbiddenException('You can only delete your own comments');
    }

    const commentCount = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.postComment.updateMany({
        where: { id: commentId, postId, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      if (updated.count === 0) {
        throw new NotFoundException('Comment not found');
      }

      await tx.post.updateMany({
        where: { id: postId, commentCount: { gt: 0 } },
        data: { commentCount: { decrement: 1 } },
      });

      const current = await tx.post.findUnique({
        where: { id: postId },
        select: { commentCount: true },
      });
      return current?.commentCount;
    });

    await this.invalidatePopularCache(post!.authorId);

    if (typeof commentCount === 'number') {
      this.emitEngagementUpdate({
        postId,
        authorId: post!.authorId,
        commentCount,
      });
    }

    void this.eventsService?.recordServerEvent({
      eventId: `comment_del:${commentId}`,
      userId,
      postId,
      type: 'COMMENT_DELETE',
    });

    return { success: true, deletedCommentId: commentId };
  }

  // ==========================================
  // POLL VOTING (SUPPORTS CHANGING VOTE WHILE OPEN)
  // ==========================================

  async votePoll(postId: string, userId: string, optionId: string): Promise<PostPollDto> {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        authorId: true,
        deletedAt: true,
        processingStatus: true,
        visibility: true,
        author: { select: { isPrivate: true } },
        poll: {
          include: {
            options: { orderBy: { order: 'asc' } },
          },
        },
      },
    });

    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    if (!post!.poll) {
      throw new NotFoundException('Post does not have a poll');
    }

    const poll = post!.poll;
    if (poll.isClosed || (poll.expiresAt && poll.expiresAt <= new Date())) {
      throw new BadRequestException('This poll has closed');
    }

    const targetOption = poll.options.find((opt) => opt.id === optionId);
    if (!targetOption) {
      throw new BadRequestException('Invalid poll option');
    }

    const existingVote = await this.prisma.postPollVote.findUnique({
      where: {
        pollId_userId: { pollId: poll.id, userId },
      },
      select: { id: true, optionId: true },
    });

    if (existingVote) {
      if (existingVote.optionId === optionId) {
        return this.mapPollToDto(poll, optionId)!;
      }

      const updatedPoll = await this.prisma.$transaction(async (tx) => {
        await tx.postPollVote.update({
          where: { id: existingVote.id },
          data: { optionId },
        });

        await tx.postPollOption.update({
          where: { id: existingVote.optionId },
          data: { voteCount: { decrement: 1 } },
        });

        await tx.postPollOption.update({
          where: { id: optionId },
          data: { voteCount: { increment: 1 } },
        });

        return tx.postPoll.findUniqueOrThrow({
          where: { id: poll.id },
          include: {
            options: { orderBy: { order: 'asc' } },
          },
        });
      });

      return this.mapPollToDto(updatedPoll, optionId)!;
    }

    try {
      const updatedPoll = await this.prisma.$transaction(async (tx) => {
        await tx.postPollVote.create({
          data: {
            pollId: poll.id,
            optionId,
            userId,
          },
        });

        await tx.postPollOption.update({
          where: { id: optionId },
          data: { voteCount: { increment: 1 } },
        });

        return tx.postPoll.update({
          where: { id: poll.id },
          data: { totalVotes: { increment: 1 } },
          include: {
            options: { orderBy: { order: 'asc' } },
          },
        });
      });

      return this.mapPollToDto(updatedPoll, optionId)!;
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw new ConflictException('You have already voted on this poll');
      }
      throw err;
    }
  }
}
