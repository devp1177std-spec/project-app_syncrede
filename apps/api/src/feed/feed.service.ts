import {
  Inject,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import type {
  DynamicFeedResponseDto,
  ExhaustionInfoDto,
  FeedResponseDto,
  FeedTab,
  FeedTypeFilter,
  PoolExhaustionLevel,
  SuggestedAccountDto,
} from '@social/types';
import type { DynamicFeedRequestInput } from '@social/validation';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import {
  buildPublicFeedCacheKey,
  mapPostToDto,
  PUBLIC_FEED_VERSION_KEY,
} from '../posts/post.mapper';
import { FeedQueryDto } from './dto/feed-query.dto';
import { RecommendationService } from './recommendation.service';

const PUBLIC_FEED_CACHE_TTL_SEC = 20;
export const HOME_FOR_YOU_BATCH_SIZE = 3;

@Injectable()
export class FeedService {
  private readonly logger = new Logger(FeedService.name);

  constructor(
    private readonly prismaService: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
    @Optional() private readonly recommendationService?: RecommendationService,
  ) {}

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  private parseRankOffsetCursor(cursor?: string): number | null {
    if (!cursor) return null;
    try {
      const parsed = JSON.parse(Buffer.from(cursor, 'base64').toString('utf-8'));
      if (parsed && typeof parsed.rankOffset === 'number' && parsed.rankOffset >= 0) {
        return Math.floor(parsed.rankOffset);
      }
      return null;
    } catch {
      return null;
    }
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
        return {
          AND: [
            { type: { not: 'REEL' } },
            { OR: [{ type: 'POLL' }, { poll: { isNot: null } }] },
          ],
        };
      case 'ALL':
      default:
        return { type: { not: 'REEL' } };
    }
  }

  private async getViewerSocialGraph(viewerId: string): Promise<{
    excludedIds: Set<string>;
    hiddenPostIds: Set<string>;
    allowedFollowingIds: string[];
    followingSet: Set<string>;
  }> {
    const [follows, blocks, mutes, hiddenPosts, redisBlocks, redisMutes, redisHides] =
      await Promise.all([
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
        this.prisma.postHide
          ? this.prisma.postHide.findMany({
              where: { userId: viewerId },
              select: { postId: true },
            })
          : Promise.resolve([] as Array<{ postId: string }>),
        this.redisClient.smembers(`user:${viewerId}:blocks`).catch(() => [] as string[]),
        this.redisClient.smembers(`user:${viewerId}:mutes`).catch(() => [] as string[]),
        this.redisClient.smembers(`user:${viewerId}:hidden_posts`).catch(() => [] as string[]),
      ]);

    const excludedIds = new Set<string>([
      ...blocks.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId)),
      ...mutes.map((m) => m.mutedId),
      ...(Array.isArray(redisBlocks) ? redisBlocks : []),
      ...(Array.isArray(redisMutes) ? redisMutes : []),
    ]);
    excludedIds.delete(viewerId);

    const hiddenPostIds = new Set<string>([
      ...(Array.isArray(hiddenPosts) ? hiddenPosts.map((h) => h.postId) : []),
      ...(Array.isArray(redisHides) ? redisHides : []),
    ]);

    const allowedFollowingIds = Array.from(
      new Set(
        follows
          .map((f) => f.followingId)
          .filter((id) => id && !excludedIds.has(id)),
      ),
    );

    return {
      excludedIds,
      hiddenPostIds,
      allowedFollowingIds,
      followingSet: new Set(allowedFollowingIds),
    };
  }

  async getFeed(query: FeedQueryDto, viewerId?: string): Promise<FeedResponseDto> {
    const tab: FeedTab = query.tab ?? 'for-you';
    const type: FeedTypeFilter = query.type ?? 'ALL';
    const isAuthHomeForYou = Boolean(viewerId && tab === 'for-you' && type !== 'REEL');
    const limit = isAuthHomeForYou
      ? Math.min(Math.max(query.limit ?? HOME_FOR_YOU_BATCH_SIZE, 1), HOME_FOR_YOU_BATCH_SIZE)
      : Math.min(Math.max(query.limit ?? 15, 1), 50);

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
    let hiddenPostIds = new Set<string>();
    let allowedFollowingIds: string[] = [];
    let followingSet = new Set<string>();

    if (viewerId) {
      const graph = await this.getViewerSocialGraph(viewerId);
      excludedIds = graph.excludedIds;
      hiddenPostIds = graph.hiddenPostIds;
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
    if (hiddenPostIds.size > 0) {
      andConditions.push({
        id: { notIn: Array.from(hiddenPostIds) },
      });
    }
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
      const forYouExcludedAuthorIds = Array.from(new Set([...Array.from(excludedIds), viewerId]));
      andConditions.push({
        authorId: { notIn: forYouExcludedAuthorIds },
      });

      const visibilityBranches: Prisma.PostWhereInput[] = [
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
    const forYouExcludedList = viewerId
      ? Array.from(new Set([...excludedList, viewerId]))
      : excludedList;

    // Personalized "For You" ranking for authenticated users (falls back to latest on error)
    if (viewerId && tab === 'for-you' && this.recommendationService) {
      try {
        const rankOffset = this.parseRankOffsetCursor(query.cursor) ?? 0;
        const { ids: rankedIds } = await this.recommendationService.getRankedPostIds({
          userId: viewerId,
          type,
          excludedAuthorIds: excludedIds,
          hiddenPostIds,
          allowedFollowingIds,
          pageSize: limit,
        });

        if (rankedIds.length > 0 && rankOffset < rankedIds.length) {
          const pageIds = rankedIds.slice(rankOffset, rankOffset + limit);
          const rankedPosts = await this.prisma.post.findMany({
            where: {
              id: { in: pageIds },
              deletedAt: null,
              processingStatus: 'READY',
              authorId: { notIn: forYouExcludedList },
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
                  followerCount: true,
                },
              },
              media: { orderBy: { order: 'asc' } },
              liveSession: true,
              poll: {
                include: {
                  options: { orderBy: { order: 'asc' } },
                  votes: { where: { userId: viewerId }, select: { optionId: true } },
                },
              },
              likes: { where: { userId: viewerId }, select: { id: true } },
              saves: { where: { userId: viewerId }, select: { id: true } },
              comments: {
                where: {
                  deletedAt: null,
                  parentId: null,
                  ...(excludedList.length > 0 ? { userId: { notIn: excludedList } } : {}),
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

          const byId = new Map<string, any>();
          for (const p of rankedPosts) byId.set(p.id, p);
          const ordered = pageIds.map((id) => byId.get(id)).filter(Boolean);

          const hasMoreRanked = rankOffset + limit < rankedIds.length;
          const nextRankCursor = hasMoreRanked
            ? Buffer.from(JSON.stringify({ rankOffset: rankOffset + limit })).toString('base64')
            : undefined;

          return {
            items: ordered.map((p: any) =>
              mapPostToDto(
                {
                  ...p,
                  comments: Array.isArray(p.comments) ? [...p.comments].reverse() : undefined,
                },
                {
                  isFollowing: followingSet.has(p.authorId),
                  likedByMe: Boolean(p.likes?.length > 0),
                  savedByMe: Boolean(p.saves?.length > 0),
                },
              ),
            ),
            nextCursor: nextRankCursor,
            hasMore: hasMoreRanked,
          };
        }
      } catch (err: any) {
        this.logger.warn(`Personalized ranking failed, falling back to latest feed: ${err?.message}`);
      }
    }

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
            followerCount: true,
          },
        },
        media: { orderBy: { order: 'asc' } },
        liveSession: true,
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

  /**
   * Real-time dynamic batch recommendation endpoint (`POST /api/feed/next`).
   * Adapts immediately to latest behavior without invalidating already-displayed cards.
   */
  async getNextFeedBatch(
    input: DynamicFeedRequestInput,
    viewerId: string,
  ): Promise<DynamicFeedResponseDto> {
    const surface: 'HOME' | 'REELS' = input.surface === 'REELS' ? 'REELS' : 'HOME';
    const isAuthHomeForYou = surface === 'HOME' && input.tab === 'for-you' && input.type !== 'REEL';
    const limit = isAuthHomeForYou
      ? HOME_FOR_YOU_BATCH_SIZE
      : Math.min(Math.max(input.limit ?? (surface === 'REELS' ? 8 : 10), 1), 30);
    const graph = await this.getViewerSocialGraph(viewerId);

    const buildFallbackExhaustion = (
      isEmpty: boolean,
      batchId: string | null = null,
    ): ExhaustionInfoDto => ({
      type: isEmpty ? 'ALL_CONTENT_FINISHED' : 'NONE',
      level: isEmpty ? 'GLOBAL_EXHAUSTED' : 'NONE',
      surface,
      feedType: input.type,
      batchId,
      message: isEmpty
        ? `You've finished all available ${surface === 'REELS' ? 'Reels' : 'posts'} for now.`
        : '',
      detail: null,
      exhaustedTopics: [],
      lowTopics: [],
      exhaustedHashtags: [],
      remainingRelatedCount: 0,
      remainingPoolCount: isEmpty ? 0 : limit,
      remainingEligibleCount: isEmpty ? 0 : limit,
      canContinueWithRemaining: false,
    });

    if (input.tab === 'following' || !this.recommendationService) {
      const feed = await this.getFeed(
        {
          tab: input.tab,
          type: input.type,
          limit,
        },
        viewerId,
      );
      const excludeSet = new Set(input.excludePostIds ?? []);
      const filtered = feed.items.filter((i) => !excludeSet.has(i.id));
      const isEmpty = filtered.length === 0;
      return {
        items: filtered,
        hasMore: feed.hasMore && !isEmpty,
        nextCursor: feed.nextCursor,
        batchId: null,
        exhaustionLevel: isEmpty ? 'GLOBAL_EXHAUSTED' : 'NONE',
        exhaustion: buildFallbackExhaustion(isEmpty),
        configId: surface === 'REELS' ? 'reels' : 'home',
        configVersion: 1,
      };
    }

    const batch = await this.recommendationService.getDynamicBatch({
      userId: viewerId,
      type: input.type,
      surface,
      limit,
      sessionId: input.sessionId ?? null,
      excludePostIds: input.excludePostIds ?? [],
      excludedAuthorIds: graph.excludedIds,
      hiddenPostIds: graph.hiddenPostIds,
      allowedFollowingIds: graph.allowedFollowingIds,
      triggerReason: input.triggerReason ?? 'INITIAL',
      batchIndex: input.batchIndex ?? 0,
      includeRemaining: Boolean(input.includeRemaining),
      includeSeen: Boolean(input.includeSeen),
      exhaustionBatchId: input.exhaustionBatchId ?? null,
    });

    if (batch.postIds.length === 0) {
      return {
        items: [],
        hasMore: false,
        nextCursor: undefined,
        batchId: batch.batchId,
        exhaustionLevel: batch.exhaustionLevel,
        exhaustion: batch.exhaustion,
        configId: batch.configId,
        configVersion: batch.configVersion,
      };
    }

    const excludedList = Array.from(graph.excludedIds);
    const forYouExcludedList = Array.from(new Set([...excludedList, viewerId]));
    const posts = await this.prisma.post.findMany({
      where: {
        id: { in: batch.postIds },
        deletedAt: null,
        processingStatus: 'READY',
        authorId: { notIn: forYouExcludedList },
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
            followerCount: true,
          },
        },
        media: { orderBy: { order: 'asc' } },
        liveSession: true,
        poll: {
          include: {
            options: { orderBy: { order: 'asc' } },
            votes: { where: { userId: viewerId }, select: { optionId: true } },
          },
        },
        likes: { where: { userId: viewerId }, select: { id: true } },
        saves: { where: { userId: viewerId }, select: { id: true } },
        comments: {
          where: {
            deletedAt: null,
            parentId: null,
            ...(excludedList.length > 0 ? { userId: { notIn: excludedList } } : {}),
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

    const byId = new Map<string, any>();
    for (const p of posts) byId.set(p.id, p);
    const ordered = batch.postIds.map((id) => byId.get(id)).filter(Boolean);

    return {
      items: ordered.map((p: any) =>
        mapPostToDto(
          {
            ...p,
            comments: Array.isArray(p.comments) ? [...p.comments].reverse() : undefined,
          },
          {
            isFollowing: graph.followingSet.has(p.authorId),
            likedByMe: Boolean(p.likes?.length > 0),
            savedByMe: Boolean(p.saves?.length > 0),
          },
        ),
      ),
      nextCursor: undefined,
      hasMore: batch.hasMore,
      batchId: batch.batchId,
      exhaustionLevel: batch.exhaustionLevel,
      exhaustion: batch.exhaustion,
      configId: batch.configId,
      configVersion: batch.configVersion,
    };
  }

  /**
   * Suggests accounts based on friends of friends, shared interests (topics), and popular creators.
   * Always excludes the viewer, already followed users, blocked users, and muted users.
   */
  async getSuggestions(viewerId?: string, limit = 8): Promise<SuggestedAccountDto[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 20);
    const excludeUserIds = new Set<string>();
    const mutualCounts = new Map<string, number>();
    const sharedTopicsByUser = new Map<string, Set<string>>();

    if (viewerId) {
      excludeUserIds.add(viewerId);
      const graph = await this.getViewerSocialGraph(viewerId);
      for (const id of graph.excludedIds) excludeUserIds.add(id);
      for (const id of graph.allowedFollowingIds) excludeUserIds.add(id);

      // 1. Friends of friends (people followed by accounts the viewer follows)
      if (graph.allowedFollowingIds.length > 0) {
        const fofRows = await this.prisma.follow.findMany({
          where: {
            followerId: { in: graph.allowedFollowingIds },
            followingId: { notIn: Array.from(excludeUserIds) },
          },
          select: { followingId: true },
          take: 500,
        });
        for (const row of fofRows) {
          mutualCounts.set(row.followingId, (mutualCounts.get(row.followingId) ?? 0) + 1);
        }
      }

      // 2. Shared interests (creators posting in topics the viewer liked/saved)
      const [likedTopics, savedTopics] = await Promise.all([
        this.prisma.postLike.findMany({
          where: { userId: viewerId },
          orderBy: { createdAt: 'desc' },
          take: 40,
          select: {
            post: {
              select: {
                postTopics: {
                  select: { topicId: true, topic: { select: { name: true, isSystem: true } } },
                },
              },
            },
          },
        }),
        this.prisma.postSave.findMany({
          where: { userId: viewerId },
          orderBy: { createdAt: 'desc' },
          take: 40,
          select: {
            post: {
              select: {
                postTopics: {
                  select: { topicId: true, topic: { select: { name: true, isSystem: true } } },
                },
              },
            },
          },
        }),
      ]);

      const viewerTopicNames = new Map<string, string>();
      for (const entry of [...likedTopics, ...savedTopics]) {
        for (const pt of entry.post?.postTopics ?? []) {
          if (pt.topic && !pt.topic.isSystem) {
            viewerTopicNames.set(pt.topicId, pt.topic.name);
          }
        }
      }

      if (viewerTopicNames.size > 0) {
        const interestPosts = await this.prisma.postTopic.findMany({
          where: {
            topicId: { in: Array.from(viewerTopicNames.keys()) },
            post: {
              deletedAt: null,
              processingStatus: 'READY',
              visibility: 'PUBLIC',
              authorId: { notIn: Array.from(excludeUserIds) },
              author: { isPrivate: false },
            },
          },
          select: {
            topicId: true,
            post: { select: { authorId: true } },
          },
          take: 300,
        });

        for (const row of interestPosts) {
          const authorId = row.post.authorId;
          const topicName = viewerTopicNames.get(row.topicId);
          if (!topicName) continue;
          let set = sharedTopicsByUser.get(authorId);
          if (!set) {
            set = new Set<string>();
            sharedTopicsByUser.set(authorId, set);
          }
          set.add(topicName);
        }
      }
    }

    const candidateIds = new Set<string>([
      ...mutualCounts.keys(),
      ...sharedTopicsByUser.keys(),
    ]);

    const scoredCandidates: Array<{ id: string; score: number }> = [];
    for (const id of candidateIds) {
      if (excludeUserIds.has(id)) continue;
      const mutual = mutualCounts.get(id) ?? 0;
      const shared = sharedTopicsByUser.get(id)?.size ?? 0;
      scoredCandidates.push({ id, score: mutual * 3 + shared * 2 });
    }
    scoredCandidates.sort((a, b) => b.score - a.score);
    const topCandidateIds = scoredCandidates.slice(0, safeLimit * 2).map((c) => c.id);

    const [candidateUsers, popularUsers] = await Promise.all([
      topCandidateIds.length > 0
        ? this.prisma.user.findMany({
            where: {
              id: { in: topCandidateIds },
              username: { not: null },
            },
            select: {
              id: true,
              username: true,
              displayUsername: true,
              name: true,
              image: true,
              bio: true,
              isVerified: true,
              isPrivate: true,
              followerCount: true,
            },
          })
        : Promise.resolve([]),
      this.prisma.user.findMany({
        where: {
          username: { not: null },
          ...(excludeUserIds.size > 0 ? { id: { notIn: Array.from(excludeUserIds) } } : {}),
        },
        orderBy: [{ isVerified: 'desc' }, { followerCount: 'desc' }, { createdAt: 'desc' }],
        take: safeLimit * 2,
        select: {
          id: true,
          username: true,
          displayUsername: true,
          name: true,
          image: true,
          bio: true,
          isVerified: true,
          isPrivate: true,
          followerCount: true,
        },
      }),
    ]);

    const userMap = new Map<string, (typeof popularUsers)[number]>();
    for (const u of candidateUsers) userMap.set(u.id, u);

    const orderedUsers: Array<(typeof popularUsers)[number]> = [];
    const seen = new Set<string>();
    for (const id of topCandidateIds) {
      const u = userMap.get(id);
      if (u && !seen.has(u.id)) {
        seen.add(u.id);
        orderedUsers.push(u);
      }
    }
    for (const u of popularUsers) {
      if (orderedUsers.length >= safeLimit) break;
      if (!seen.has(u.id)) {
        seen.add(u.id);
        orderedUsers.push(u);
      }
    }

    return orderedUsers.slice(0, safeLimit).map((u) => {
      const mutualCount = mutualCounts.get(u.id) ?? 0;
      const sharedTopics = Array.from(sharedTopicsByUser.get(u.id) ?? []).slice(0, 3);
      const reason =
        mutualCount > 0
          ? 'mutual_friends'
          : sharedTopics.length > 0
            ? 'shared_interests'
            : 'popular';

      return {
        id: u.id,
        username: u.username || u.id,
        displayName: u.displayUsername || u.name || u.username || 'User',
        avatarUrl: u.image ?? null,
        bio: u.bio ?? null,
        isVerified: Boolean(u.isVerified),
        isPrivate: Boolean(u.isPrivate),
        followerCount: u.followerCount ?? 0,
        reason,
        mutualCount,
        sharedTopics,
        isFollowing: false,
      };
    });
  }
}
