import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  Inject,
  Optional,
  Logger,
} from '@nestjs/common';
import { PrismaClient, PostType, MediaType, FollowRequestStatus, VerificationStatus } from '@prisma/client';
import {
  OnboardingProfileInput,
  ReplaceLinksInput,
  BusinessDetailsInput,
  USERNAME_REGEX,
  isReservedUsername,
  normalizeUsername,
  computeProfileCompleteness,
} from '@social/validation';
import {
  UsernameCheckResponse,
  UserProfileResponse,
  UserRelationship,
  UserGridPostsResponse,
  UserGridPostItem,
  FollowListResponse,
  FollowUserItem,
  FollowActionResult,
  FollowRequestItem,
  VerificationRequestResponse,
  OnboardingStateResponse,
  ProfileCompletenessDto,
  ProfileLinkDto,
  BusinessDetailsDto,
  AccountType,
  AvatarCrop,
  CoverFocal,
} from '@social/types';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { NOTIFICATIONS_QUEUE_TOKEN, NOTIFICATION_JOBS } from '../bullmq/bullmq.constants';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { GetUserPostsDto } from './dto/get-user-posts.dto';
import { CursorPaginationQueryDto } from './dto/cursor-pagination.dto';
import { CreateVerificationRequestDto, ReviewVerificationDto } from './dto/verification.dto';

export function getOnboardingStatus(user: {
  onboardingCompletedAt?: Date | string | null;
  onboardingSkipped?: boolean;
}): 'COMPLETED' | 'SKIPPED' | 'NOT_COMPLETED' {
  if (user.onboardingCompletedAt) {
    return 'COMPLETED';
  }
  if (user.onboardingSkipped) {
    return 'SKIPPED';
  }
  return 'NOT_COMPLETED';
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);
  private _prismaOverride?: PrismaClient;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
    @Optional() @Inject(NOTIFICATIONS_QUEUE_TOKEN) private readonly notificationsQueue?: Queue,
    @Optional() private readonly prismaService?: PrismaService,
    @Optional() private readonly storageService?: StorageService,
  ) {}

  public get prisma(): PrismaClient {
    if (this._prismaOverride) {
      return this._prismaOverride;
    }
    if (!this.prismaService) {
      throw new Error('PrismaService is not initialized');
    }
    return this.prismaService.client;
  }

  public set prisma(client: PrismaClient) {
    this._prismaOverride = client;
  }

  private computeCompletenessForUser(user: any): ProfileCompletenessDto {
    return computeProfileCompleteness({
      accountType: (user.accountType as AccountType) || 'PERSONAL',
      avatarUrl: user.image,
      coverImage: user.coverImage,
      bio: user.bio,
      location: user.location,
      website: user.website,
      links: Array.isArray(user.links) ? user.links : undefined,
      businessDetails: user.businessDetails || null,
    });
  }

  private mapLinks(links: any[] | undefined): ProfileLinkDto[] | undefined {
    if (!Array.isArray(links)) return undefined;
    return links.map((link, idx) => ({
      id: link.id,
      url: link.url,
      title: link.title ?? null,
      position: typeof link.position === 'number' ? link.position : idx,
    }));
  }

  private mapBusinessDetails(bd: any): BusinessDetailsDto | null | undefined {
    if (bd === undefined) return undefined;
    if (bd === null) return null;
    return {
      category: bd.category ?? null,
      address: bd.address ?? null,
      hours: (bd.hours as any) ?? null,
      phone: bd.phone ?? null,
      contactEmail: bd.contactEmail ?? null,
      timezone: bd.timezone ?? null,
    };
  }

  private buildDirectionsUrl(address?: string | null, location?: string | null): string | null {
    const target = address?.trim() || location?.trim();
    if (!target) return null;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target)}`;
  }

  // ==========================================
  // PROFILE ENDPOINTS
  // ==========================================

  async getProfileByUsername(username: string, viewerId?: string): Promise<UserProfileResponse> {
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: username, mode: 'insensitive' } },
          { id: username },
        ],
      },
      include: {
        links: { orderBy: { position: 'asc' } },
        businessDetails: true,
      },
    });

    if (!user) {
      throw new NotFoundException(`User @${username} not found`);
    }

    // Check Redis presence key in parallel with viewer relationship queries
    const presenceKey = `user:presence:${user.id}`;

    let relationship: UserRelationship = {
      isFollowing: false,
      isFollowedBy: false,
      isBlocked: false,
      isBlocking: false,
      isMuted: false,
      requested: false,
    };

    let presenceVal: string | null = null;

    if (viewerId && viewerId !== user.id) {
      const [
        presenceResult,
        followingRel,
        followedByRel,
        blockedRel,
        blockingRel,
        mutedRel,
        pendingRequest,
      ] = await Promise.all([
        this.redisClient.get(presenceKey),
        this.prisma.follow.findUnique({
          where: { followerId_followingId: { followerId: viewerId, followingId: user.id } },
        }),
        this.prisma.follow.findUnique({
          where: { followerId_followingId: { followerId: user.id, followingId: viewerId } },
        }),
        this.prisma.block.findUnique({
          where: { blockerId_blockedId: { blockerId: user.id, blockedId: viewerId } },
        }),
        this.prisma.block.findUnique({
          where: { blockerId_blockedId: { blockerId: viewerId, blockedId: user.id } },
        }),
        this.prisma.mute.findUnique({
          where: { muterId_mutedId: { muterId: viewerId, mutedId: user.id } },
        }),
        this.prisma.followRequest.findFirst({
          where: {
            senderId: viewerId,
            receiverId: user.id,
            status: FollowRequestStatus.PENDING,
          },
        }),
      ]);

      presenceVal = presenceResult;
      relationship = {
        isFollowing: !!followingRel,
        isFollowedBy: !!followedByRel,
        isBlocked: !!blockedRel,
        isBlocking: !!blockingRel,
        isMuted: !!mutedRel,
        requested: !!pendingRequest,
      };
    } else {
      presenceVal = await this.redisClient.get(presenceKey);
    }

    const isOnline = !!presenceVal;
    const isOwner = Boolean(viewerId && viewerId === user.id);
    const anyUser = user as any;
    const mappedLinks = this.mapLinks(anyUser.links);
    const mappedBusiness = this.mapBusinessDetails(anyUser.businessDetails);

    return {
      id: user.id,
      displayName: user.name,
      username: user.username || username,
      bio: user.bio,
      avatar: user.image,
      cover: user.coverImage,
      location: user.location,
      website: user.website,
      verified: user.isVerified,
      isOnline,
      isPrivate: user.isPrivate,
      followerCount: user.followerCount,
      followingCount: user.followingCount,
      postCount: user.postCount,
      relationship,
      ...(anyUser.accountType !== undefined && { accountType: anyUser.accountType as AccountType }),
      ...(anyUser.avatarCrop !== undefined && { avatarCrop: anyUser.avatarCrop as AvatarCrop | null }),
      ...(anyUser.coverFocal !== undefined && { coverFocal: anyUser.coverFocal as CoverFocal | null }),
      ...(mappedLinks !== undefined && { links: mappedLinks }),
      ...(mappedBusiness !== undefined && { businessDetails: mappedBusiness }),
      ...(anyUser.accountType !== undefined && {
        directionsUrl: this.buildDirectionsUrl(
          anyUser.businessDetails?.address,
          user.location,
        ),
      }),
      ...(isOwner && anyUser.onboardingStep !== undefined && {
        onboardingStep: anyUser.onboardingStep,
      }),
      ...(isOwner && anyUser.accountType !== undefined && {
        completeness: this.computeCompletenessForUser(anyUser),
      }),
      ...(user.onboardingCompletedAt !== undefined && { onboardingCompletedAt: user.onboardingCompletedAt }),
      ...(user.onboardingSkipped !== undefined && { onboardingSkipped: user.onboardingSkipped }),
      ...((user.onboardingCompletedAt !== undefined || user.onboardingSkipped !== undefined) && {
        onboardingStatus: getOnboardingStatus(user),
      }),
    };
  }

  // ==========================================
  // POSTS GRID WITH REDIS-CACHED POPULAR RANKING
  // ==========================================

  async getUserPosts(
    username: string,
    query: GetUserPostsDto,
    viewerId?: string,
  ): Promise<UserGridPostsResponse> {
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: username, mode: 'insensitive' } },
          { id: username },
        ],
      },
    });

    if (!user) {
      throw new NotFoundException(`User @${username} not found`);
    }

    // Private account check: non-followers cannot view posts
    if (user.isPrivate && viewerId !== user.id) {
      let isFollowing = false;
      if (viewerId) {
        const follow = await this.prisma.follow.findUnique({
          where: { followerId_followingId: { followerId: viewerId, followingId: user.id } },
        });
        isFollowing = !!follow;
      }
      if (!isFollowing) {
        throw new ForbiddenException('This account is private. Follow to view posts.');
      }
    }

    const limit = Math.min(query.limit || 18, 50);
    const sort = query.sort || 'latest';
    const isOwner = Boolean(viewerId && viewerId === user.id);
    const statusFilter = isOwner
      ? { in: ['READY', 'PROCESSING'] as any }
      : ('READY' as any);

    if (sort === 'popular') {
      return this.getPopularUserPosts(user.id, limit, query.cursor, isOwner);
    }

    // Standard cursor pagination for 'latest' and 'old'
    let cursorObj: { id: string; createdAt: string } | null = null;
    if (query.cursor) {
      try {
        cursorObj = JSON.parse(Buffer.from(query.cursor, 'base64').toString('utf-8'));
      } catch {
        cursorObj = null;
      }
    }

    const isLatest = sort === 'latest';
    const whereClause: any = {
      authorId: user.id,
      deletedAt: null,
      processingStatus: statusFilter,
    };

    if (cursorObj) {
      const cursorDate = new Date(cursorObj.createdAt);
      if (isLatest) {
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

    const posts = await this.prisma.post.findMany({
      where: whereClause,
      take: limit + 1,
      orderBy: isLatest
        ? [{ createdAt: 'desc' }, { id: 'desc' }]
        : [{ createdAt: 'asc' }, { id: 'asc' }],
      include: {
        media: {
          orderBy: { order: 'asc' },
        },
      },
    });

    const hasMore = posts.length > limit;
    const itemsToReturn = hasMore ? posts.slice(0, limit) : posts;

    const items: UserGridPostItem[] = itemsToReturn.map((post) => {
      const firstMedia = post.media[0];
      return {
        id: post.id,
        thumbUrl: firstMedia ? firstMedia.thumbnailUrl || firstMedia.url : null,
        type: post.type as any,
        mediaCount: post.media.length,
        likeCount: post.likeCount,
        commentCount: post.commentCount,
        createdAt: post.createdAt.toISOString(),
      };
    });

    let nextCursor: string | undefined = undefined;
    if (hasMore && itemsToReturn.length > 0) {
      const lastItem = itemsToReturn[itemsToReturn.length - 1];
      nextCursor = Buffer.from(
        JSON.stringify({ id: lastItem.id, createdAt: lastItem.createdAt.toISOString() }),
      ).toString('base64');
    }

    return { items, nextCursor, hasMore };
  }

  /**
   * Popular posts ranking with Redis Sorted Set (ZSET) cache
   * Engagement formula: (likes * 2 + comments * 3 + shares * 4) / ((age_in_hours + 2) ^ 1.5)
   */
  private async getPopularUserPosts(
    userId: string,
    limit: number,
    cursor?: string,
    isOwner = false,
  ): Promise<UserGridPostsResponse> {
    const redisKey = `user:${userId}:popular_posts`;
    const exists = await this.redisClient.exists(redisKey);
    const statusFilter = isOwner
      ? { in: ['READY', 'PROCESSING'] as any }
      : ('READY' as any);

    if (!exists) {
      // Cache miss: compute popular ranking for user's READY posts over last 30 days
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const allPosts = await this.prisma.post.findMany({
        where: {
          authorId: userId,
          deletedAt: null,
          processingStatus: 'READY',
          createdAt: { gte: thirtyDaysAgo },
        },
        select: {
          id: true,
          likeCount: true,
          commentCount: true,
          shareCount: true,
          createdAt: true,
        },
      });

      if (allPosts.length > 0) {
        const pipeline = this.redisClient.pipeline();
        const nowMs = Date.now();

        for (const post of allPosts) {
          const ageHours = Math.max(0, (nowMs - post.createdAt.getTime()) / (1000 * 60 * 60));
          const score =
            (post.likeCount * 2 + post.commentCount * 3 + post.shareCount * 4) /
            Math.pow(ageHours + 2, 1.5);

          pipeline.zadd(redisKey, score, post.id);
        }

        pipeline.expire(redisKey, 900); // 15 minutes TTL
        await pipeline.exec();
      }
    }

    // Calculate offset from cursor
    let offset = 0;
    if (cursor) {
      try {
        const parsed = JSON.parse(Buffer.from(cursor, 'base64').toString('utf-8'));
        offset = Number(parsed.offset) || 0;
      } catch {
        offset = 0;
      }
    }

    // Retrieve post IDs ranked by descending engagement score
    const postIds = await this.redisClient.zrevrange(redisKey, offset, offset + limit);

    if (!postIds || postIds.length === 0) {
      // If no cached or window posts, fallback to latest posts directly
      const fallbackPosts = await this.prisma.post.findMany({
        where: {
          authorId: userId,
          deletedAt: null,
          processingStatus: statusFilter,
        },
        take: limit + 1,
        orderBy: [{ likeCount: 'desc' }, { createdAt: 'desc' }],
        include: { media: { orderBy: { order: 'asc' } } },
      });

      const hasMore = fallbackPosts.length > limit;
      const itemsToReturn = hasMore ? fallbackPosts.slice(0, limit) : fallbackPosts;
      return {
        items: itemsToReturn.map((post) => ({
          id: post.id,
          thumbUrl: post.media[0] ? post.media[0].thumbnailUrl || post.media[0].url : null,
          type: post.type as any,
          mediaCount: post.media.length,
          likeCount: post.likeCount,
          commentCount: post.commentCount,
          createdAt: post.createdAt.toISOString(),
        })),
        nextCursor: undefined,
        hasMore,
      };
    }

    const hasMore = postIds.length > limit;
    const idsToFetch = hasMore ? postIds.slice(0, limit) : postIds;

    const posts = await this.prisma.post.findMany({
      where: {
        id: { in: idsToFetch },
        deletedAt: null,
        processingStatus: statusFilter,
      },
      include: { media: { orderBy: { order: 'asc' } } },
    });

    // Preserve score order
    const postsMap = new Map(posts.map((p) => [p.id, p]));
    const orderedPosts = idsToFetch
      .map((id) => postsMap.get(id))
      .filter((p): p is (typeof posts)[0] => !!p);

    const items: UserGridPostItem[] = orderedPosts.map((post) => ({
      id: post.id,
      thumbUrl: post.media[0] ? post.media[0].thumbnailUrl || post.media[0].url : null,
      type: post.type as any,
      mediaCount: post.media.length,
      likeCount: post.likeCount,
      commentCount: post.commentCount,
      createdAt: post.createdAt.toISOString(),
    }));

    let nextCursor: string | undefined = undefined;
    if (hasMore) {
      nextCursor = Buffer.from(JSON.stringify({ offset: offset + limit })).toString('base64');
    }

    return { items, nextCursor, hasMore };
  }

  // ==========================================
  // FOLLOWING & FOLLOWERS TABS (NO N+1)
  // ==========================================

  async getFollowing(
    username: string,
    query: CursorPaginationQueryDto,
    viewerId?: string,
  ): Promise<FollowListResponse> {
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: username, mode: 'insensitive' } },
          { id: username },
        ],
      },
    });

    if (!user) {
      throw new NotFoundException(`User @${username} not found`);
    }

    // Privacy guard
    if (user.isPrivate && viewerId !== user.id) {
      const follow = viewerId
        ? await this.prisma.follow.findUnique({
            where: { followerId_followingId: { followerId: viewerId, followingId: user.id } },
          })
        : null;
      if (!follow) {
        throw new ForbiddenException('This account is private. Follow to view following.');
      }
    }

    const limit = Math.min(query.limit || 20, 50);

    const follows = await this.prisma.follow.findMany({
      where: { followerId: user.id },
      take: limit + 1,
      cursor: query.cursor ? { id: query.cursor } : undefined,
      skip: query.cursor ? 1 : 0,
      orderBy: { createdAt: 'desc' },
      include: { following: true },
    });

    const hasMore = follows.length > limit;
    const itemsToReturn = hasMore ? follows.slice(0, limit) : follows;
    const targetUserIds = itemsToReturn.map((f) => f.following.id);

    // Resolve viewer relationships in a single batch (no client N+1)
    let viewerFollowingSet = new Set<string>();
    let viewerFollowedBySet = new Set<string>();
    let viewerRequestedSet = new Set<string>();

    if (viewerId && targetUserIds.length > 0) {
      const [followingList, followedByList, requestList] = await Promise.all([
        this.prisma.follow.findMany({
          where: { followerId: viewerId, followingId: { in: targetUserIds } },
          select: { followingId: true },
        }),
        this.prisma.follow.findMany({
          where: { followerId: { in: targetUserIds }, followingId: viewerId },
          select: { followerId: true },
        }),
        this.prisma.followRequest.findMany({
          where: {
            senderId: viewerId,
            receiverId: { in: targetUserIds },
            status: FollowRequestStatus.PENDING,
          },
          select: { receiverId: true },
        }),
      ]);

      viewerFollowingSet = new Set(followingList.map((f) => f.followingId));
      viewerFollowedBySet = new Set(followedByList.map((f) => f.followerId));
      viewerRequestedSet = new Set(requestList.map((r) => r.receiverId));
    }

    const items: FollowUserItem[] = itemsToReturn.map((f) => {
      const u = f.following;
      return {
        id: u.id,
        username: u.username || '',
        displayName: u.name,
        avatar: u.image,
        bio: u.bio,
        verified: u.isVerified,
        relationship: {
          isFollowing: viewerFollowingSet.has(u.id),
          isFollowedBy: viewerFollowedBySet.has(u.id),
          requested: viewerRequestedSet.has(u.id),
        },
      };
    });

    let nextCursor: string | undefined = undefined;
    if (hasMore && itemsToReturn.length > 0) {
      nextCursor = itemsToReturn[itemsToReturn.length - 1].id;
    }

    return { items, nextCursor, hasMore };
  }

  async getFollowers(
    username: string,
    query: CursorPaginationQueryDto,
    viewerId?: string,
  ): Promise<FollowListResponse> {
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: username, mode: 'insensitive' } },
          { id: username },
        ],
      },
    });

    if (!user) {
      throw new NotFoundException(`User @${username} not found`);
    }

    if (user.isPrivate && viewerId !== user.id) {
      const follow = viewerId
        ? await this.prisma.follow.findUnique({
            where: { followerId_followingId: { followerId: viewerId, followingId: user.id } },
          })
        : null;
      if (!follow) {
        throw new ForbiddenException('This account is private. Follow to view followers.');
      }
    }

    const limit = Math.min(query.limit || 20, 50);

    const follows = await this.prisma.follow.findMany({
      where: { followingId: user.id },
      take: limit + 1,
      cursor: query.cursor ? { id: query.cursor } : undefined,
      skip: query.cursor ? 1 : 0,
      orderBy: { createdAt: 'desc' },
      include: { follower: true },
    });

    const hasMore = follows.length > limit;
    const itemsToReturn = hasMore ? follows.slice(0, limit) : follows;
    const followerIds = itemsToReturn.map((f) => f.follower.id);

    let viewerFollowingSet = new Set<string>();
    let viewerFollowedBySet = new Set<string>();
    let viewerRequestedSet = new Set<string>();

    if (viewerId && followerIds.length > 0) {
      const [followingList, followedByList, requestList] = await Promise.all([
        this.prisma.follow.findMany({
          where: { followerId: viewerId, followingId: { in: followerIds } },
          select: { followingId: true },
        }),
        this.prisma.follow.findMany({
          where: { followerId: { in: followerIds }, followingId: viewerId },
          select: { followerId: true },
        }),
        this.prisma.followRequest.findMany({
          where: {
            senderId: viewerId,
            receiverId: { in: followerIds },
            status: FollowRequestStatus.PENDING,
          },
          select: { receiverId: true },
        }),
      ]);

      viewerFollowingSet = new Set(followingList.map((f) => f.followingId));
      viewerFollowedBySet = new Set(followedByList.map((f) => f.followerId));
      viewerRequestedSet = new Set(requestList.map((r) => r.receiverId));
    }

    const items: FollowUserItem[] = itemsToReturn.map((f) => {
      const u = f.follower;
      return {
        id: u.id,
        username: u.username || '',
        displayName: u.name,
        avatar: u.image,
        bio: u.bio,
        verified: u.isVerified,
        relationship: {
          isFollowing: viewerFollowingSet.has(u.id),
          isFollowedBy: viewerFollowedBySet.has(u.id),
          requested: viewerRequestedSet.has(u.id),
        },
      };
    });

    let nextCursor: string | undefined = undefined;
    if (hasMore && itemsToReturn.length > 0) {
      nextCursor = itemsToReturn[itemsToReturn.length - 1].id;
    }

    return { items, nextCursor, hasMore };
  }

  // ==========================================
  // FOLLOW / UNFOLLOW WITH PRIVATE FLOW & COUNTERS
  // ==========================================

  async followUser(targetUsername: string, actorId: string): Promise<FollowActionResult> {
    const targetUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: targetUsername, mode: 'insensitive' } },
          { id: targetUsername },
        ],
      },
    });

    if (!targetUser) {
      throw new NotFoundException(`User @${targetUsername} not found`);
    }

    if (targetUser.id === actorId) {
      throw new BadRequestException('You cannot follow yourself');
    }

    // Check block relationship
    const isBlocked = await this.prisma.block.findFirst({
      where: {
        OR: [
          { blockerId: targetUser.id, blockedId: actorId },
          { blockerId: actorId, blockedId: targetUser.id },
        ],
      },
    });

    if (isBlocked) {
      throw new BadRequestException('Cannot follow this user');
    }

    // Check existing follow (Idempotent write)
    const existingFollow = await this.prisma.follow.findUnique({
      where: {
        followerId_followingId: {
          followerId: actorId,
          followingId: targetUser.id,
        },
      },
    });

    if (existingFollow) {
      return {
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
      };
    }

    // Private account flow: Create FollowRequest
    if (targetUser.isPrivate) {
      await this.prisma.followRequest.upsert({
        where: {
          senderId_receiverId: {
            senderId: actorId,
            receiverId: targetUser.id,
          },
        },
        create: {
          senderId: actorId,
          receiverId: targetUser.id,
          status: FollowRequestStatus.PENDING,
        },
        update: {
          status: FollowRequestStatus.PENDING,
        },
      });

      // Dispatch BullMQ notification job
      if (this.notificationsQueue) {
        await this.notificationsQueue.add(NOTIFICATION_JOBS.FOLLOW_REQUEST, {
          receiverId: targetUser.id,
          senderId: actorId,
          timestamp: new Date().toISOString(),
        });
      }

      return {
        status: 'REQUESTED',
        relationship: { isFollowing: false, requested: true },
      };
    }

    // Public account flow: Transactional follow creation + denormalized counter increments
    await this.prisma.$transaction([
      this.prisma.follow.create({
        data: {
          followerId: actorId,
          followingId: targetUser.id,
        },
      }),
      this.prisma.user.update({
        where: { id: targetUser.id },
        data: { followerCount: { increment: 1 } },
      }),
      this.prisma.user.update({
        where: { id: actorId },
        data: { followingCount: { increment: 1 } },
      }),
    ]);

    // Dispatch BullMQ notification job
    if (this.notificationsQueue) {
      await this.notificationsQueue.add(NOTIFICATION_JOBS.NEW_FOLLOWER, {
        targetUserId: targetUser.id,
        followerId: actorId,
        timestamp: new Date().toISOString(),
      });
    }

    return {
      status: 'FOLLOWING',
      relationship: { isFollowing: true, requested: false },
    };
  }

  async unfollowUser(targetUsername: string, actorId: string): Promise<FollowActionResult> {
    const targetUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: targetUsername, mode: 'insensitive' } },
          { id: targetUsername },
        ],
      },
    });

    if (!targetUser) {
      throw new NotFoundException(`User @${targetUsername} not found`);
    }

    const existingFollow = await this.prisma.follow.findUnique({
      where: {
        followerId_followingId: {
          followerId: actorId,
          followingId: targetUser.id,
        },
      },
    });

    if (existingFollow) {
      // Transactional delete + atomic counter decrements
      await this.prisma.$transaction([
        this.prisma.follow.delete({
          where: { id: existingFollow.id },
        }),
        this.prisma.user.update({
          where: { id: targetUser.id },
          data: { followerCount: { decrement: 1 } },
        }),
        this.prisma.user.update({
          where: { id: actorId },
          data: { followingCount: { decrement: 1 } },
        }),
      ]);
    }

    // Also remove any pending follow request
    await this.prisma.followRequest.deleteMany({
      where: {
        senderId: actorId,
        receiverId: targetUser.id,
      },
    });

    return {
      status: 'NONE',
      relationship: { isFollowing: false, requested: false },
    };
  }

  async getPendingFollowRequests(userId: string): Promise<FollowRequestItem[]> {
    const requests = await this.prisma.followRequest.findMany({
      where: {
        receiverId: userId,
        status: FollowRequestStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
      include: {
        sender: {
          select: {
            id: true,
            username: true,
            name: true,
            image: true,
            isVerified: true,
          },
        },
      },
    });

    return requests.map((req) => ({
      id: req.id,
      sender: {
        id: req.sender.id,
        username: req.sender.username || '',
        displayName: req.sender.name,
        avatar: req.sender.image,
        verified: req.sender.isVerified,
      },
      createdAt: req.createdAt.toISOString(),
    }));
  }

  async acceptFollowRequest(requestId: string, recipientId: string): Promise<FollowActionResult> {
    const request = await this.prisma.followRequest.findUnique({
      where: { id: requestId },
    });

    if (!request || request.receiverId !== recipientId) {
      throw new NotFoundException('Follow request not found');
    }

    if (request.status !== FollowRequestStatus.PENDING) {
      return {
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
      };
    }

    // Transaction: Accept request, create follow, increment counters
    await this.prisma.$transaction([
      this.prisma.followRequest.update({
        where: { id: requestId },
        data: { status: FollowRequestStatus.ACCEPTED },
      }),
      this.prisma.follow.upsert({
        where: {
          followerId_followingId: {
            followerId: request.senderId,
            followingId: recipientId,
          },
        },
        create: {
          followerId: request.senderId,
          followingId: recipientId,
        },
        update: {},
      }),
      this.prisma.user.update({
        where: { id: recipientId },
        data: { followerCount: { increment: 1 } },
      }),
      this.prisma.user.update({
        where: { id: request.senderId },
        data: { followingCount: { increment: 1 } },
      }),
    ]);

    // Dispatch BullMQ notification job
    if (this.notificationsQueue) {
      await this.notificationsQueue.add(NOTIFICATION_JOBS.FOLLOW_ACCEPTED, {
        recipientId: request.senderId,
        actorId: recipientId,
        timestamp: new Date().toISOString(),
      });
    }

    return {
      status: 'FOLLOWING',
      relationship: { isFollowing: true, requested: false },
    };
  }

  async rejectFollowRequest(requestId: string, recipientId: string): Promise<{ success: boolean }> {
    const request = await this.prisma.followRequest.findUnique({
      where: { id: requestId },
    });

    if (!request || request.receiverId !== recipientId) {
      throw new NotFoundException('Follow request not found');
    }

    await this.prisma.followRequest.update({
      where: { id: requestId },
      data: { status: FollowRequestStatus.REJECTED },
    });

    return { success: true };
  }

  // ==========================================
  // BLOCK & MUTE
  // ==========================================

  async blockUser(targetUsername: string, actorId: string): Promise<{ isBlocked: boolean }> {
    const targetUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: targetUsername, mode: 'insensitive' } },
          { id: targetUsername },
        ],
      },
    });

    if (!targetUser) {
      throw new NotFoundException(`User @${targetUsername} not found`);
    }

    if (targetUser.id === actorId) {
      throw new BadRequestException('Cannot block yourself');
    }

    // Cut mutual follow relationships and adjust counters
    const [actorFollowsTarget, targetFollowsActor] = await Promise.all([
      this.prisma.follow.findUnique({
        where: { followerId_followingId: { followerId: actorId, followingId: targetUser.id } },
      }),
      this.prisma.follow.findUnique({
        where: { followerId_followingId: { followerId: targetUser.id, followingId: actorId } },
      }),
    ]);

    const txOps: any[] = [
      this.prisma.block.upsert({
        where: { blockerId_blockedId: { blockerId: actorId, blockedId: targetUser.id } },
        create: { blockerId: actorId, blockedId: targetUser.id },
        update: {},
      }),
      this.prisma.followRequest.deleteMany({
        where: {
          OR: [
            { senderId: actorId, receiverId: targetUser.id },
            { senderId: targetUser.id, receiverId: actorId },
          ],
        },
      }),
    ];

    if (actorFollowsTarget) {
      txOps.push(this.prisma.follow.delete({ where: { id: actorFollowsTarget.id } }));
      txOps.push(
        this.prisma.user.update({
          where: { id: targetUser.id },
          data: { followerCount: { decrement: 1 } },
        }),
      );
      txOps.push(
        this.prisma.user.update({
          where: { id: actorId },
          data: { followingCount: { decrement: 1 } },
        }),
      );
    }

    if (targetFollowsActor) {
      txOps.push(this.prisma.follow.delete({ where: { id: targetFollowsActor.id } }));
      txOps.push(
        this.prisma.user.update({
          where: { id: actorId },
          data: { followerCount: { decrement: 1 } },
        }),
      );
      txOps.push(
        this.prisma.user.update({
          where: { id: targetUser.id },
          data: { followingCount: { decrement: 1 } },
        }),
      );
    }

    await this.prisma.$transaction(txOps);

    // Cache blocked ID in Redis set
    await this.redisClient.sadd(`user:${actorId}:blocks`, targetUser.id);

    return { isBlocked: true };
  }

  async unblockUser(targetUsername: string, actorId: string): Promise<{ isBlocked: boolean }> {
    const targetUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: targetUsername, mode: 'insensitive' } },
          { id: targetUsername },
        ],
      },
    });

    if (!targetUser) {
      throw new NotFoundException(`User @${targetUsername} not found`);
    }

    await this.prisma.block.deleteMany({
      where: { blockerId: actorId, blockedId: targetUser.id },
    });

    await this.redisClient.srem(`user:${actorId}:blocks`, targetUser.id);

    return { isBlocked: false };
  }

  async muteUser(targetUsername: string, actorId: string): Promise<{ isMuted: boolean }> {
    const targetUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: targetUsername, mode: 'insensitive' } },
          { id: targetUsername },
        ],
      },
    });

    if (!targetUser) {
      throw new NotFoundException(`User @${targetUsername} not found`);
    }

    if (targetUser.id === actorId) {
      throw new BadRequestException('Cannot mute yourself');
    }

    await this.prisma.mute.upsert({
      where: { muterId_mutedId: { muterId: actorId, mutedId: targetUser.id } },
      create: { muterId: actorId, mutedId: targetUser.id },
      update: {},
    });

    await this.redisClient.sadd(`user:${actorId}:mutes`, targetUser.id);

    return { isMuted: true };
  }

  async unmuteUser(targetUsername: string, actorId: string): Promise<{ isMuted: boolean }> {
    const targetUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: targetUsername, mode: 'insensitive' } },
          { id: targetUsername },
        ],
      },
    });

    if (!targetUser) {
      throw new NotFoundException(`User @${targetUsername} not found`);
    }

    await this.prisma.mute.deleteMany({
      where: { muterId: actorId, mutedId: targetUser.id },
    });

    await this.redisClient.srem(`user:${actorId}:mutes`, targetUser.id);

    return { isMuted: false };
  }

  // ==========================================
  // VERIFICATION SYSTEM
  // ==========================================

  async submitVerificationRequest(
    userId: string,
    data: CreateVerificationRequestDto,
  ): Promise<VerificationRequestResponse> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.isVerified) {
      throw new BadRequestException('User is already verified');
    }

    // Check for existing pending request
    const existing = await this.prisma.verificationRequest.findFirst({
      where: { userId, status: VerificationStatus.PENDING },
    });

    if (existing) {
      throw new BadRequestException('A verification request is already under review');
    }

    const request = await this.prisma.verificationRequest.create({
      data: {
        userId,
        category: data.category,
        legalName: data.legalName,
        documentType: data.documentType,
        documentUrl: data.documentUrl,
        additionalInfo: data.additionalInfo,
        status: VerificationStatus.PENDING,
      },
    });

    return {
      id: request.id,
      userId: request.userId,
      category: request.category,
      legalName: request.legalName,
      documentType: request.documentType,
      documentUrl: request.documentUrl,
      additionalInfo: request.additionalInfo,
      status: request.status as any,
      rejectionReason: request.rejectionReason,
      reviewedAt: request.reviewedAt ? request.reviewedAt.toISOString() : null,
      createdAt: request.createdAt.toISOString(),
    };
  }

  async getVerificationStatus(userId: string): Promise<VerificationRequestResponse | null> {
    const request = await this.prisma.verificationRequest.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    if (!request) {
      return null;
    }

    return {
      id: request.id,
      userId: request.userId,
      category: request.category,
      legalName: request.legalName,
      documentType: request.documentType,
      documentUrl: request.documentUrl,
      additionalInfo: request.additionalInfo,
      status: request.status as any,
      rejectionReason: request.rejectionReason,
      reviewedAt: request.reviewedAt ? request.reviewedAt.toISOString() : null,
      createdAt: request.createdAt.toISOString(),
    };
  }

  async adminApproveVerification(
    requestId: string,
    adminId: string,
  ): Promise<VerificationRequestResponse> {
    const request = await this.prisma.verificationRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException('Verification request not found');
    }

    const [updatedReq] = await this.prisma.$transaction([
      this.prisma.verificationRequest.update({
        where: { id: requestId },
        data: {
          status: VerificationStatus.APPROVED,
          reviewedBy: adminId,
          reviewedAt: new Date(),
        },
      }),
      this.prisma.user.update({
        where: { id: request.userId },
        data: { isVerified: true },
      }),
    ]);

    if (this.notificationsQueue) {
      await this.notificationsQueue.add(NOTIFICATION_JOBS.VERIFICATION_APPROVED, {
        userId: request.userId,
        timestamp: new Date().toISOString(),
      });
    }

    return {
      id: updatedReq.id,
      userId: updatedReq.userId,
      category: updatedReq.category,
      legalName: updatedReq.legalName,
      documentType: updatedReq.documentType,
      documentUrl: updatedReq.documentUrl,
      additionalInfo: updatedReq.additionalInfo,
      status: updatedReq.status as any,
      rejectionReason: updatedReq.rejectionReason,
      reviewedAt: updatedReq.reviewedAt ? updatedReq.reviewedAt.toISOString() : null,
      createdAt: updatedReq.createdAt.toISOString(),
    };
  }

  async adminRejectVerification(
    requestId: string,
    adminId: string,
    dto: ReviewVerificationDto,
  ): Promise<VerificationRequestResponse> {
    const request = await this.prisma.verificationRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException('Verification request not found');
    }

    const updatedReq = await this.prisma.verificationRequest.update({
      where: { id: requestId },
      data: {
        status: VerificationStatus.REJECTED,
        rejectionReason: dto.reason || 'Verification requirements not satisfied',
        reviewedBy: adminId,
        reviewedAt: new Date(),
      },
    });

    if (this.notificationsQueue) {
      await this.notificationsQueue.add(NOTIFICATION_JOBS.VERIFICATION_REJECTED, {
        userId: request.userId,
        reason: dto.reason,
        timestamp: new Date().toISOString(),
      });
    }

    return {
      id: updatedReq.id,
      userId: updatedReq.userId,
      category: updatedReq.category,
      legalName: updatedReq.legalName,
      documentType: updatedReq.documentType,
      documentUrl: updatedReq.documentUrl,
      additionalInfo: updatedReq.additionalInfo,
      status: updatedReq.status as any,
      rejectionReason: updatedReq.rejectionReason,
      reviewedAt: updatedReq.reviewedAt ? updatedReq.reviewedAt.toISOString() : null,
      createdAt: updatedReq.createdAt.toISOString(),
    };
  }

  // ==========================================
  // EXISTING PROFILE UPDATE & CHECK USERNAME
  // ==========================================

  private async generateUsernameSuggestions(base: string): Promise<string[]> {
    const cleanBase = normalizeUsername(base).slice(0, 22) || 'user';
    const candidates = [
      `${cleanBase}_m`,
      `${cleanBase}_1`,
      `${cleanBase}_studio`,
      `${cleanBase}${Math.floor(10 + Math.random() * 89)}`,
      `${cleanBase}_official`,
    ];

    const validCandidates = candidates.filter(
      (c) => c.length >= 3 && c.length <= 30 && USERNAME_REGEX.test(c) && !isReservedUsername(c),
    );

    if (validCandidates.length === 0) return [];

    const existingRows = await this.prisma.user.findMany?.({
      where: { username: { in: validCandidates } },
      select: { username: true },
    });

    if (Array.isArray(existingRows)) {
      const takenSet = new Set(existingRows.map((r) => r.username?.toLowerCase()));
      return validCandidates.filter((c) => !takenSet.has(c.toLowerCase())).slice(0, 3);
    }

    const suggestions: string[] = [];
    for (const candidate of validCandidates) {
      const exists = await this.prisma.user.findFirst({
        where: { username: { equals: candidate, mode: 'insensitive' } },
        select: { id: true },
      });
      if (!exists) {
        suggestions.push(candidate);
        if (suggestions.length >= 3) break;
      }
    }
    return suggestions;
  }

  private async invalidateUsernameCache(username?: string | null): Promise<void> {
    if (!username || !this.redisClient?.del) return;
    try {
      await this.redisClient.del(`username_check:${normalizeUsername(username)}`);
    } catch {
      // Ignore cache invalidation errors
    }
  }

  async updateProfile(userId: string, data: OnboardingProfileInput) {
    const currentUser = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    const previousAvatar = currentUser?.image ?? null;
    const previousCover = currentUser?.coverImage ?? null;
    const previousUsername = currentUser?.username ?? null;

    if (this.storageService) {
      if (data.avatarUrl && data.avatarUrl !== previousAvatar) {
        const check = await this.storageService.verifyOwnedImageFile(data.avatarUrl, userId);
        if (!check.valid) {
          throw new BadRequestException(check.reason || 'Invalid avatar image URL');
        }
      }
      if (data.coverImage && data.coverImage !== previousCover) {
        const check = await this.storageService.verifyOwnedImageFile(data.coverImage, userId);
        if (!check.valid) {
          throw new BadRequestException(check.reason || 'Invalid cover image URL');
        }
      }
    }

    const updateData: any = {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.bio !== undefined && { bio: data.bio }),
      ...(data.location !== undefined && { location: data.location }),
      ...(data.website !== undefined && { website: data.website || null }),
      ...(data.avatarUrl !== undefined && { image: data.avatarUrl || null }),
      ...(data.coverImage !== undefined && { coverImage: data.coverImage || null }),
      ...(data.avatarCrop !== undefined && { avatarCrop: data.avatarCrop }),
      ...(data.coverFocal !== undefined && { coverFocal: data.coverFocal }),
      ...(data.accountType !== undefined && { accountType: data.accountType }),
      ...(data.lat !== undefined && { lat: data.lat }),
      ...(data.lng !== undefined && { lng: data.lng }),
    };

    if (data.onboardingStep !== undefined) {
      const currentStep = (currentUser as any)?.onboardingStep ?? 1;
      updateData.onboardingStep = Math.max(currentStep, data.onboardingStep);
    }

    let normalizedUsername: string | undefined;
    if (data.username) {
      normalizedUsername = normalizeUsername(data.username);
      if (isReservedUsername(normalizedUsername)) {
        throw new BadRequestException('Username is reserved');
      }

      const existing = await this.prisma.user.findFirst({
        where: {
          username: {
            equals: normalizedUsername,
            mode: 'insensitive',
          },
          NOT: { id: userId },
        },
      });

      if (existing) {
        const suggestions = await this.generateUsernameSuggestions(normalizedUsername);
        throw new ConflictException({
          code: 'USERNAME_TAKEN',
          message: 'Username is already taken',
          details: { suggestions },
        });
      }

      updateData.username = normalizedUsername;
      updateData.displayUsername = normalizedUsername;
    }

    if (data.skip) {
      updateData.onboardingSkipped = true;
      updateData.onboardingCompletedAt = null;
    } else if (data.completeOnboarding === true) {
      updateData.onboardingCompletedAt = new Date();
      updateData.onboardingSkipped = false;
      updateData.onboardingStep = 4;
    } else if (data.completeOnboarding === undefined && data.onboardingStep === undefined) {
      // Legacy callers omitting both flags retain completion semantics
      updateData.onboardingCompletedAt = new Date();
      updateData.onboardingSkipped = false;
    }

    if (Array.isArray(data.links)) {
      updateData.website = data.links[0]?.url ?? null;
    }

    let updatedUser: any;
    try {
      updatedUser = await this.prisma.$transaction(async (tx: any) => {
        const userRow = await tx.user.update({
          where: { id: userId },
          data: updateData,
        });

        if (Array.isArray(data.links) && tx.profileLink) {
          await tx.profileLink.deleteMany({ where: { userId } });
          if (data.links.length > 0) {
            await tx.profileLink.createMany({
              data: data.links.map((link, index) => ({
                userId,
                url: link.url,
                title: link.title ?? null,
                position: typeof link.position === 'number' ? link.position : index,
              })),
            });
          }
        }

        if (data.businessDetails && tx.businessDetails) {
          await tx.businessDetails.upsert({
            where: { userId },
            create: {
              userId,
              category: data.businessDetails.category ?? null,
              address: data.businessDetails.address ?? null,
              hours: (data.businessDetails.hours as any) ?? undefined,
              phone: data.businessDetails.phone || null,
              contactEmail: data.businessDetails.contactEmail || null,
              timezone: data.businessDetails.timezone ?? null,
            },
            update: {
              ...(data.businessDetails.category !== undefined && {
                category: data.businessDetails.category ?? null,
              }),
              ...(data.businessDetails.address !== undefined && {
                address: data.businessDetails.address ?? null,
              }),
              ...(data.businessDetails.hours !== undefined && {
                hours: (data.businessDetails.hours as any) ?? null,
              }),
              ...(data.businessDetails.phone !== undefined && {
                phone: data.businessDetails.phone || null,
              }),
              ...(data.businessDetails.contactEmail !== undefined && {
                contactEmail: data.businessDetails.contactEmail || null,
              }),
              ...(data.businessDetails.timezone !== undefined && {
                timezone: data.businessDetails.timezone ?? null,
              }),
            },
          });
        }

        return userRow;
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const target = Array.isArray(err?.meta?.target) ? err.meta.target.join(',') : String(err?.meta?.target || '');
        if (!target || target.includes('username')) {
          const suggestions = normalizedUsername
            ? await this.generateUsernameSuggestions(normalizedUsername)
            : [];
          throw new ConflictException({
            code: 'USERNAME_TAKEN',
            message: 'Username is already taken',
            details: { suggestions },
          });
        }
      }
      throw err;
    }

    if (normalizedUsername && normalizedUsername !== previousUsername?.toLowerCase()) {
      await Promise.all([
        this.invalidateUsernameCache(previousUsername),
        this.invalidateUsernameCache(normalizedUsername),
      ]);
    }

    if (this.storageService) {
      if (data.avatarUrl !== undefined && previousAvatar && data.avatarUrl !== previousAvatar) {
        await this.storageService.deleteOwnedFileByUrl(previousAvatar, userId).catch(() => {});
      }
      if (data.coverImage !== undefined && previousCover && data.coverImage !== previousCover) {
        await this.storageService.deleteOwnedFileByUrl(previousCover, userId).catch(() => {});
      }
    }

    return updatedUser;
  }

  async replaceLinks(
    userId: string,
    input: ReplaceLinksInput,
  ): Promise<{ links: ProfileLinkDto[]; completeness: ProfileCompletenessDto }> {
    const normalizedLinks = input.links.slice(0, 5).map((link, index) => ({
      url: link.url,
      title: link.title ?? null,
      position: index,
    }));

    const user = await this.prisma.$transaction(async (tx: any) => {
      await tx.profileLink.deleteMany({ where: { userId } });
      if (normalizedLinks.length > 0) {
        await tx.profileLink.createMany({
          data: normalizedLinks.map((l) => ({
            userId,
            url: l.url,
            title: l.title,
            position: l.position,
          })),
        });
      }
      return tx.user.update({
        where: { id: userId },
        data: { website: normalizedLinks[0]?.url ?? null },
        include: {
          links: { orderBy: { position: 'asc' } },
          businessDetails: true,
        },
      });
    });

    return {
      links: this.mapLinks((user as any).links) || [],
      completeness: this.computeCompletenessForUser(user),
    };
  }

  async upsertBusinessDetails(
    userId: string,
    input: BusinessDetailsInput,
  ): Promise<{ businessDetails: BusinessDetailsDto; completeness: ProfileCompletenessDto }> {
    const user = await this.prisma.$transaction(async (tx: any) => {
      await tx.businessDetails.upsert({
        where: { userId },
        create: {
          userId,
          category: input.category ?? null,
          address: input.address ?? null,
          hours: (input.hours as any) ?? undefined,
          phone: input.phone || null,
          contactEmail: input.contactEmail || null,
          timezone: input.timezone ?? null,
        },
        update: {
          ...(input.category !== undefined && { category: input.category ?? null }),
          ...(input.address !== undefined && { address: input.address ?? null }),
          ...(input.hours !== undefined && { hours: (input.hours as any) ?? null }),
          ...(input.phone !== undefined && { phone: input.phone || null }),
          ...(input.contactEmail !== undefined && { contactEmail: input.contactEmail || null }),
          ...(input.timezone !== undefined && { timezone: input.timezone ?? null }),
        },
      });

      return tx.user.findUnique({
        where: { id: userId },
        include: {
          links: { orderBy: { position: 'asc' } },
          businessDetails: true,
        },
      });
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      businessDetails: this.mapBusinessDetails((user as any).businessDetails) || {},
      completeness: this.computeCompletenessForUser(user),
    };
  }

  async getOnboardingState(userId: string): Promise<OnboardingStateResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        links: { orderBy: { position: 'asc' } },
        businessDetails: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const anyUser = user as any;
    const links = this.mapLinks(anyUser.links) || [];
    if (links.length === 0 && user.website) {
      links.push({ url: user.website, position: 0, title: null });
    }

    return {
      step: anyUser.onboardingStep ?? 1,
      status: getOnboardingStatus(user),
      values: {
        name: user.name,
        username: user.username,
        avatarUrl: user.image,
        coverImage: user.coverImage,
        avatarCrop: (anyUser.avatarCrop as AvatarCrop) ?? null,
        coverFocal: (anyUser.coverFocal as CoverFocal) ?? null,
        bio: user.bio,
        accountType: (anyUser.accountType as AccountType) || 'PERSONAL',
        location: user.location,
        lat: anyUser.lat ?? null,
        lng: anyUser.lng ?? null,
        links,
        businessDetails: this.mapBusinessDetails(anyUser.businessDetails) ?? null,
      },
      completeness: this.computeCompletenessForUser(anyUser),
    };
  }

  async completeOnboarding(userId: string): Promise<UserProfileResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        links: { orderBy: { position: 'asc' } },
        businessDetails: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const errors: string[] = [];
    if (!user.name || user.name.trim().length < 2) {
      errors.push('Display name is required (at least 2 characters)');
    }
    const cleanUsername = user.username ? normalizeUsername(user.username) : '';
    if (
      !cleanUsername ||
      cleanUsername.length < 3 ||
      !USERNAME_REGEX.test(cleanUsername) ||
      isReservedUsername(cleanUsername)
    ) {
      errors.push('A valid, non-reserved username is required before completing setup');
    }

    if (errors.length > 0) {
      throw new BadRequestException({
        code: 'ONBOARDING_INCOMPLETE',
        message: errors[0],
        details: errors,
      });
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        onboardingCompletedAt: new Date(),
        onboardingSkipped: false,
        onboardingStep: 4,
      },
    });

    return this.getProfileByUsername(userId, userId);
  }

  async skipOnboarding(userId: string): Promise<{ status: 'SKIPPED' }> {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        onboardingSkipped: true,
        onboardingCompletedAt: null,
      },
    });
    return { status: 'SKIPPED' };
  }

  async checkUsername(username: string, viewerId?: string): Promise<UsernameCheckResponse> {
    const lowerUsername = normalizeUsername(username || '');
    if (
      !lowerUsername ||
      lowerUsername.length < 3 ||
      lowerUsername.length > 30 ||
      !USERNAME_REGEX.test(lowerUsername)
    ) {
      return { available: false, reason: 'INVALID' };
    }

    if (isReservedUsername(lowerUsername)) {
      const suggestions = await this.generateUsernameSuggestions(lowerUsername);
      return {
        available: false,
        reason: 'RESERVED',
        suggestions: suggestions.length > 0 ? suggestions : undefined,
      };
    }

    const cacheKey = `username_check:${lowerUsername}`;
    const cachedRaw = await this.redisClient.get(cacheKey);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw) as {
          available: boolean;
          ownerId?: string;
          suggestions?: string[];
        };
        if (cached.available) {
          return { available: true, reason: 'AVAILABLE' };
        }
        if (viewerId && cached.ownerId && cached.ownerId === viewerId) {
          return { available: true, reason: 'AVAILABLE' };
        }
        return {
          available: false,
          reason: 'TAKEN',
          suggestions: cached.suggestions,
        };
      } catch {
        // Ignore malformed cache entry
      }
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        username: {
          equals: lowerUsername,
          mode: 'insensitive',
        },
      },
      select: { id: true },
    });

    if (existing) {
      const suggestions = await this.generateUsernameSuggestions(lowerUsername);
      await this.redisClient.set(
        cacheKey,
        JSON.stringify({
          available: false,
          ownerId: existing.id,
          suggestions: suggestions.length > 0 ? suggestions : undefined,
        }),
        'EX',
        300,
      );

      if (viewerId && existing.id === viewerId) {
        return { available: true, reason: 'AVAILABLE' };
      }

      return {
        available: false,
        reason: 'TAKEN',
        suggestions: suggestions.length > 0 ? suggestions : undefined,
      };
    }

    await this.redisClient.set(cacheKey, JSON.stringify({ available: true }), 'EX', 300);

    return { available: true, reason: 'AVAILABLE' };
  }
}
