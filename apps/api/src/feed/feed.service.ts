import {
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import type {
  FeedResponseDto,
  FeedTab,
  FeedTypeFilter,
} from '@social/types';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import {
  buildPublicFeedCacheKey,
  mapPostToDto,
  PUBLIC_FEED_VERSION_KEY,
} from '../posts/post.mapper';
import { FeedQueryDto } from './dto/feed-query.dto';

const PUBLIC_FEED_CACHE_TTL_SEC = 20;

@Injectable()
export class FeedService {
  private readonly logger = new Logger(FeedService.name);

  constructor(
    private readonly prismaService: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
  ) {}

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  private parseCursor(cursor?: string): { id: string; createdAt: Date } | null {
    if (!cursor) return null;
    try {
      const parsed = JSON.parse(Buffer.from(cursor, 'base64').toString('utf-8'));
      if (
        parsed &&
        typeof parsed.id === 'string' &&
        typeof parsed.createdAt === 'string'
      ) {
        const dt = new Date(parsed.createdAt);
        if (!Number.isNaN(dt.getTime())) {
          return { id: parsed.id, createdAt: dt };
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  private buildTypeWhere(type: FeedTypeFilter): Prisma.PostWhereInput | null {
    switch (type) {
      case 'MEDIA':
        return { type: { in: ['IMAGE', 'VIDEO', 'ALBUM'] } };
      case 'REEL':
        return { type: 'REEL' };
      case 'TEXT':
        return { type: 'TEXT' };
      case 'POLL':
        return { OR: [{ type: 'POLL' }, { poll: { isNot: null } }] };
      case 'ALL':
      default:
        return null;
    }
  }

  private async getViewerSocialGraph(viewerId: string): Promise<{
    excludedIds: Set<string>;
    allowedFollowingIds: string[];
    followingSet: Set<string>;
  }> {
    const [follows, blocks, mutes, redisBlocks, redisMutes] = await Promise.all([
      this.prisma.follow.findMany({
        where: { followerId: viewerId },
        select: { followingId: true },
      }),
      this.prisma.block.findMany({
        where: {
          OR: [{ blockerId: viewerId }, { blockedId: viewerId }],
        },
        select: { blockerId: true, blockedId: true },
      }),
      this.prisma.mute.findMany({
        where: { muterId: viewerId },
        select: { mutedId: true },
      }),
      this.redisClient.smembers(`user:${viewerId}:blocks`).catch(() => [] as string[]),
      this.redisClient.smembers(`user:${viewerId}:mutes`).catch(() => [] as string[]),
    ]);

    const excludedIds = new Set<string>([
      ...blocks.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId)),
      ...mutes.map((m) => m.mutedId),
      ...(Array.isArray(redisBlocks) ? redisBlocks : []),
      ...(Array.isArray(redisMutes) ? redisMutes : []),
    ]);
    excludedIds.delete(viewerId);

    const allowedFollowingIds = Array.from(
      new Set(
        follows
          .map((f) => f.followingId)
          .filter((id) => id && !excludedIds.has(id)),
      ),
    );

    return {
      excludedIds,
      allowedFollowingIds,
      followingSet: new Set(allowedFollowingIds),
    };
  }

  async getFeed(query: FeedQueryDto, viewerId?: string): Promise<FeedResponseDto> {
    const tab: FeedTab = query.tab ?? 'for-you';
    const type: FeedTypeFilter = query.type ?? 'ALL';
    const limit = Math.min(Math.max(query.limit ?? 15, 1), 50);

    if (tab === 'following' && !viewerId) {
      throw new UnauthorizedException('Sign in required to view following feed');
    }

    const cursorObj = this.parseCursor(query.cursor);
    let cacheKey: string | null = null;
    if (!viewerId && !cursorObj) {
      let version = '0';
      try {
        version = (await this.redisClient.get(PUBLIC_FEED_VERSION_KEY)) || '0';
      } catch {
        version = '0';
      }
      cacheKey = buildPublicFeedCacheKey(type, limit, version);
    }

    if (cacheKey) {
      try {
        const cached = await this.redisClient.get(cacheKey);
        if (cached) {
          return JSON.parse(cached) as FeedResponseDto;
        }
      } catch {
        // Ignore Redis read failures and fall through to DB
      }
    }

    let excludedIds = new Set<string>();
    let allowedFollowingIds: string[] = [];
    let followingSet = new Set<string>();

    if (viewerId) {
      const graph = await this.getViewerSocialGraph(viewerId);
      excludedIds = graph.excludedIds;
      allowedFollowingIds = graph.allowedFollowingIds;
      followingSet = graph.followingSet;

      if (tab === 'following' && allowedFollowingIds.length === 0) {
        return {
          items: [],
          nextCursor: undefined,
          hasMore: false,
        };
      }
    }

    const andConditions: Prisma.PostWhereInput[] = [];
    const typeWhere = this.buildTypeWhere(type);
    if (typeWhere) {
      andConditions.push(typeWhere);
    }

    if (!viewerId) {
      andConditions.push({
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        author: { isPrivate: false },
      });
    } else if (tab === 'following') {
      andConditions.push({
        authorId: { in: allowedFollowingIds },
        processingStatus: 'READY',
      });
    } else {
      if (excludedIds.size > 0) {
        andConditions.push({
          authorId: { notIn: Array.from(excludedIds) },
        });
      }

      const visibilityBranches: Prisma.PostWhereInput[] = [
        {
          authorId: viewerId,
          processingStatus: { in: ['READY', 'PROCESSING', 'FAILED'] },
        },
        {
          visibility: 'PUBLIC',
          author: { isPrivate: false },
          processingStatus: 'READY',
        },
      ];

      if (allowedFollowingIds.length > 0) {
        visibilityBranches.push({
          authorId: { in: allowedFollowingIds },
          processingStatus: 'READY',
        });
      }

      andConditions.push({ OR: visibilityBranches });
    }

    if (cursorObj) {
      andConditions.push({
        OR: [
          { createdAt: { lt: cursorObj.createdAt } },
          { createdAt: cursorObj.createdAt, id: { lt: cursorObj.id } },
        ],
      });
    }

    const excludedList = Array.from(excludedIds);

    const posts = await this.prisma.post.findMany({
      where: {
        deletedAt: null,
        AND: andConditions,
      },
      take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
            votes: viewerId
              ? { where: { userId: viewerId }, select: { optionId: true } }
              : false,
          },
        },
        likes: viewerId ? { where: { userId: viewerId }, select: { id: true } } : false,
        saves: viewerId ? { where: { userId: viewerId }, select: { id: true } } : false,
        comments: {
          where: {
            deletedAt: null,
            parentId: null,
            ...(excludedList.length > 0 ? { userId: { notIn: excludedList } } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: 2,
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

    const hasMore = posts.length > limit;
    const slice = hasMore ? posts.slice(0, limit) : posts;

    let nextCursor: string | undefined = undefined;
    if (hasMore && slice.length > 0) {
      const last = slice[slice.length - 1];
      nextCursor = Buffer.from(
        JSON.stringify({ id: last.id, createdAt: last.createdAt.toISOString() }),
      ).toString('base64');
    }

    const items = slice.map((p: any) =>
      mapPostToDto(
        {
          ...p,
          comments: Array.isArray(p.comments) ? [...p.comments].reverse() : undefined,
        },
        {
          isFollowing: viewerId ? followingSet.has(p.authorId) : false,
          likedByMe: Boolean(viewerId && p.likes?.length > 0),
          savedByMe: Boolean(viewerId && p.saves?.length > 0),
        },
      ),
    );

    const response: FeedResponseDto = {
      items,
      nextCursor,
      hasMore,
    };

    if (cacheKey) {
      try {
        await this.redisClient.set(
          cacheKey,
          JSON.stringify(response),
          'EX',
          PUBLIC_FEED_CACHE_TTL_SEC,
        );
      } catch (err: any) {
        this.logger.warn(`Failed to write public feed cache: ${err?.message}`);
      }
    }

    return response;
  }
}
