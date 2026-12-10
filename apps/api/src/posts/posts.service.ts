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
  PostPollDto,
  PostType,
  PostVisibility,
  MediaProcessingStatus,
} from '@social/types';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import {
  MAINTENANCE_JOBS,
  MAINTENANCE_QUEUE_TOKEN,
  VIDEO_PROCESSING_JOBS,
  VIDEO_PROCESSING_QUEUE_TOKEN,
} from '../bullmq/bullmq.constants';
import { CreatePostDto } from './dto/create-post.dto';
import {
  CreatePostCommentDto,
  GetPostCommentsQueryDto,
} from './dto/post-actions.dto';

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
    } catch {
      // Non-fatal cache invalidation error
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
    if (!poll) return null;
    const isExpired = Boolean(poll.expiresAt && new Date(poll.expiresAt) <= new Date());
    const voteFromInclude =
      Array.isArray(poll.votes) && poll.votes[0] ? poll.votes[0].optionId : null;

    return {
      id: poll.id,
      postId: poll.postId,
      question: poll.question,
      expiresAt: poll.expiresAt ? new Date(poll.expiresAt).toISOString() : null,
      isClosed: Boolean(poll.isClosed || isExpired),
      totalVotes: poll.totalVotes ?? 0,
      options: (poll.options || []).map((opt: any) => ({
        id: opt.id,
        text: opt.text,
        order: opt.order,
        voteCount: opt.voteCount ?? 0,
      })),
      userVotedOptionId:
        userVotedOptionId !== undefined ? userVotedOptionId : voteFromInclude,
    };
  }

  private mapPostToDto(
    p: any,
    viewerState: { isFollowing: boolean; likedByMe: boolean; savedByMe: boolean },
  ): FeedPostDto {
    const author = p.author || {};
    const username = author.username || `user_${String(p.authorId).slice(0, 6)}`;

    return {
      id: p.id,
      authorId: p.authorId,
      author: {
        id: author.id || p.authorId,
        username,
        displayName: author.displayUsername || author.name || username,
        avatarUrl: author.image ?? null,
        isVerified: Boolean(author.isVerified),
        location: author.location ?? null,
        isFollowing: viewerState.isFollowing,
      },
      type: p.type as PostType,
      visibility: (p.visibility || 'PUBLIC') as PostVisibility,
      caption: p.caption ?? null,
      location: p.location ?? null,
      tags: Array.isArray(p.tags) ? p.tags : [],
      media: (p.media || []).map((m: any) => ({
        id: m.id,
        url: m.url,
        path: m.path ?? null,
        thumbnailUrl: m.thumbnailUrl ?? null,
        thumbnailPath: m.thumbnailPath ?? null,
        type: m.type,
        mimeType: m.mimeType ?? null,
        size: m.size ?? null,
        width: m.width ?? null,
        height: m.height ?? null,
        durationMs: m.durationMs ?? null,
        processingStatus: (m.processingStatus || 'READY') as MediaProcessingStatus,
        order: m.order ?? 0,
      })),
      textOverlays: (p.textOverlays as any) ?? null,
      audio: (p.audio as any) ?? null,
      background: (p.background as any) ?? null,
      durationMs: p.durationMs ?? null,
      processingStatus: (p.processingStatus || 'READY') as MediaProcessingStatus,
      processingError: p.processingError ?? null,
      poll: this.mapPollToDto(p.poll),
      likeCount: p.likeCount ?? 0,
      commentCount: p.commentCount ?? 0,
      shareCount: p.shareCount ?? 0,
      viewCount: p.viewCount ?? 0,
      likedByMe: viewerState.likedByMe,
      savedByMe: viewerState.savedByMe,
      createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
      updatedAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : p.updatedAt,
    };
  }

  private mapCommentToDto(c: any): PostCommentDto {
    const u = c.user || {};
    const username = u.username || `user_${String(c.userId).slice(0, 6)}`;
    return {
      id: c.id,
      postId: c.postId,
      parentId: c.parentId ?? null,
      text: c.text,
      createdAt: c.createdAt instanceof Date ? c.createdAt.toISOString() : c.createdAt,
      updatedAt: c.updatedAt instanceof Date ? c.updatedAt.toISOString() : c.updatedAt,
      author: {
        id: u.id || c.userId,
        username,
        displayName: u.displayUsername || u.name || username,
        avatarUrl: u.image ?? null,
        isVerified: Boolean(u.isVerified),
      },
      replyCount: c._count?.replies,
    };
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
    const isAsyncVideo = type === 'VIDEO' || type === 'REEL';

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

    const mediaInputs = dto.media ?? [];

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
        },
      });

      // Only READY posts count toward User.postCount; VIDEO/REEL increment when READY
      if (!isAsyncVideo) {
        await tx.user.update({
          where: { id: userId },
          data: { postCount: { increment: 1 } },
        });
      }

      return post;
    });

    if (!isAsyncVideo) {
      await this.invalidatePopularCache(userId);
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
        poll: {
          include: {
            options: { orderBy: { order: 'asc' } },
            votes: viewerId ? { where: { userId: viewerId }, select: { optionId: true } } : false,
          },
        },
        likes: viewerId ? { where: { userId: viewerId }, select: { id: true } } : false,
        saves: viewerId ? { where: { userId: viewerId }, select: { id: true } } : false,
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
        author: { select: { isPrivate: true } },
      },
    });
  }

  async likePost(postId: string, userId: string): Promise<{ liked: boolean; likeCount: number }> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    try {
      const likeCount = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.postLike.findUnique({
          where: { postId_userId: { postId, userId } },
          select: { id: true },
        });
        if (existing) {
          const current = await tx.post.findUnique({
            where: { id: postId },
            select: { likeCount: true },
          });
          return current?.likeCount ?? post!.likeCount;
        }

        await tx.postLike.create({ data: { postId, userId } });
        const updated = await tx.post.update({
          where: { id: postId },
          data: { likeCount: { increment: 1 } },
          select: { likeCount: true },
        });
        return updated.likeCount;
      });

      await this.invalidatePopularCache(post!.authorId);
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

    const likeCount = await this.prisma.$transaction(async (tx) => {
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
      return current?.likeCount ?? 0;
    });

    await this.invalidatePopularCache(post!.authorId);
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

    return { saved: true };
  }

  async unsavePost(postId: string, userId: string): Promise<{ saved: boolean }> {
    const post = await this.loadPostForInteraction(postId);
    await this.assertCanAccessPost(post, userId, { allowOwnerProcessing: false });

    await this.prisma.$transaction(async (tx) => {
      await tx.postSave.deleteMany({
        where: { postId, userId },
      });
    });

    return { saved: false };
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

    if (cursorObj) {
      const cursorDate = new Date(cursorObj.createdAt);
      whereClause.OR = [
        { createdAt: { gt: cursorDate } },
        { createdAt: cursorDate, id: { gt: cursorObj.id } },
      ];
    }

    const comments = await this.prisma.postComment.findMany({
      where: whereClause,
      take: limit + 1,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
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

    const created = await this.prisma.$transaction(async (tx) => {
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

      await tx.post.update({
        where: { id: postId },
        data: { commentCount: { increment: 1 } },
      });

      return comment;
    });

    await this.invalidatePopularCache(post!.authorId);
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

    await this.prisma.$transaction(async (tx) => {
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
    });

    await this.invalidatePopularCache(post!.authorId);
    return { success: true, deletedCommentId: commentId };
  }

  // ==========================================
  // IMMUTABLE POLL VOTING (409 ON REPEAT VOTE)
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
      select: { id: true },
    });

    if (existingVote) {
      throw new ConflictException('You have already voted on this poll');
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
