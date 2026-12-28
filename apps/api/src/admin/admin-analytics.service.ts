import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type Redis from 'ioredis';
import type {
  ExhaustionAlertRecordDto,
  ExhaustionAlertsResponseDto,
  ExhaustionContinueStatus,
  ExhaustionSummaryStatsDto,
  ExhaustionType,
  FeedSurface,
  RecommendationConfigId,
  RecommendationWeightsConfigDto,
} from '@social/types';
import {
  type AdminExhaustionAlertsQueryInput,
  MAX_POST_TOPICS,
  recommendationWeightsConfigSchema,
  UNCATEGORIZED_TOPIC_SLUG,
} from '@social/validation';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { RecommendationService } from '../feed/recommendation.service';
import { CoverageService } from '../feed/coverage.service';
import {
  cloneDefaultConfig,
  cloneHomeDefaultConfig,
  cloneReelsDefaultConfig,
} from '../feed/ranking.engine';
import { ACTIVE_SESSIONS_ZSET, REC_LIVE_CHANNEL } from '../sessions/sessions.service';

function parseDateRange(from?: string, to?: string): { start: Date; end: Date } {
  const end = to ? new Date(to) : new Date();
  if (Number.isNaN(end.getTime())) {
    throw new BadRequestException('Invalid "to" date');
  }
  const start = from ? new Date(from) : new Date(end.getTime() - 14 * 24 * 60 * 60 * 1000);
  if (Number.isNaN(start.getTime())) {
    throw new BadRequestException('Invalid "from" date');
  }
  return { start, end };
}

@Injectable()
export class AdminAnalyticsService {
  constructor(
    private readonly prismaService: PrismaService,
    @Optional() private readonly recommendationService?: RecommendationService,
    @Optional() private readonly coverageService?: CoverageService,
    @Optional() @Inject(REDIS_CLIENT) private readonly redisClient?: Redis,
  ) {}

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  async getOverview(from?: string, to?: string) {
    const { start, end } = parseDateRange(from, to);

    const [events, likesCount, commentsCount, savesCount, hidesCount, activeUsers, watchAgg, dailyRows] =
      await Promise.all([
        this.prisma.userEvent.groupBy({
          by: ['type'],
          where: { createdAt: { gte: start, lte: end } },
          _count: { _all: true },
        }),
        this.prisma.postLike.count({ where: { createdAt: { gte: start, lte: end } } }),
        this.prisma.postComment.count({ where: { createdAt: { gte: start, lte: end }, deletedAt: null } }),
        this.prisma.postSave.count({ where: { createdAt: { gte: start, lte: end } } }),
        this.prisma.postHide.count({ where: { createdAt: { gte: start, lte: end } } }),
        this.prisma.userEvent.findMany({
          where: { createdAt: { gte: start, lte: end } },
          distinct: ['userId'],
          select: { userId: true },
        }),
        this.prisma.userEvent.aggregate({
          where: {
            createdAt: { gte: start, lte: end },
            watchPct: { not: null },
          },
          _avg: { watchPct: true },
        }),
        this.prisma.dailyRecommendationMetric.findMany({
          where: { date: { gte: start, lte: end } },
          orderBy: { date: 'asc' },
          take: 90,
        }),
      ]);

    const byType = new Map<string, number>();
    for (const row of events) {
      byType.set(row.type, row._count._all);
    }

    // 7-day retention estimate: active users in window who also had activity 7+ days earlier
    const prevStart = new Date(start.getTime() - 7 * 24 * 60 * 60 * 1000);
    const activeIds = activeUsers.map((u) => u.userId);
    let retained = 0;
    if (activeIds.length > 0) {
      const priorUsers = await this.prisma.userEvent.findMany({
        where: {
          userId: { in: activeIds },
          createdAt: { gte: prevStart, lt: start },
        },
        distinct: ['userId'],
        select: { userId: true },
      });
      retained = priorUsers.length;
    }

    const retention7dPct =
      activeIds.length > 0 ? Number(((retained / activeIds.length) * 100).toFixed(1)) : 0;

    // Latency percentiles from recent FeedTrace records (Phase 4 speed targets)
    let p50Ms = 0;
    let p95Ms = 0;
    try {
      const traceDurations = this.prisma.feedTrace
        ? await this.prisma.feedTrace.findMany({
            where: { createdAt: { gte: start, lte: end } },
            select: { durationMs: true },
            orderBy: { durationMs: 'asc' },
            take: 1000,
          })
        : [];
      if (traceDurations.length > 0) {
        p50Ms = traceDurations[Math.floor(traceDurations.length * 0.5)]?.durationMs ?? 0;
        p95Ms = traceDurations[Math.min(traceDurations.length - 1, Math.floor(traceDurations.length * 0.95))]?.durationMs ?? 0;
      }
    } catch {
      // Non-fatal
    }

    return {
      range: { from: start.toISOString(), to: end.toISOString() },
      dau: activeIds.length,
      views: (byType.get('IMPRESSION') ?? 0) + (byType.get('COMPLETION') ?? 0),
      likes: likesCount,
      comments: commentsCount,
      saves: savesCount,
      shares: byType.get('SHARE') ?? 0,
      hides: hidesCount,
      avgWatchPct: Number((watchAgg._avg.watchPct ?? 0).toFixed(1)),
      retention7dPct,
      latency: { p50Ms, p95Ms, targetP95Ms: 500 },
      dailySeries: dailyRows.map((d) => ({
        date: d.date.toISOString().slice(0, 10),
        dau: d.dau,
        views: d.views,
        likes: d.likes,
        comments: d.comments,
        saves: d.saves,
        shares: d.shares,
        hides: d.hides,
        avgWatchPct: d.avgWatchPct,
      })),
    };
  }

  async getFeedComparison(from?: string, to?: string) {
    const { start, end } = parseDateRange(from, to);
    const events = await this.prisma.userEvent.findMany({
      where: {
        createdAt: { gte: start, lte: end },
        sourceTab: { in: ['for-you', 'following'] },
      },
      select: { sourceTab: true, type: true, watchPct: true },
      take: 10000,
    });

    const summarize = (tab: 'for-you' | 'following') => {
      const subset = events.filter((e) => e.sourceTab === tab);
      const impressions = subset.filter((e) => e.type === 'IMPRESSION').length;
      const engaged = subset.filter((e) =>
        ['LIKE', 'COMMENT', 'SAVE', 'SHARE', 'COMPLETION', 'REPLAY'].includes(e.type),
      ).length;
      const watchSamples = subset
        .map((e) => e.watchPct)
        .filter((v): v is number => typeof v === 'number');
      const avgWatchPct =
        watchSamples.length > 0
          ? watchSamples.reduce((a, b) => a + b, 0) / watchSamples.length
          : 0;
      return {
        tab,
        totalEvents: subset.length,
        impressions,
        engaged,
        engagementRate: impressions > 0 ? Number(((engaged / impressions) * 100).toFixed(1)) : 0,
        avgWatchPct: Number(avgWatchPct.toFixed(1)),
      };
    };

    return {
      forYou: summarize('for-you'),
      following: summarize('following'),
    };
  }

  async getContentStats(page = 1, limit = 12) {
    const safePage = Math.max(1, Math.floor(page) || 1);
    const safeLimit = Math.min(50, Math.max(1, Math.floor(limit) || 12));
    const skip = (safePage - 1) * safeLimit;
    const untaggedWhere = {
      deletedAt: null,
      OR: [
        { postTopics: { none: {} } },
        { postTopics: { some: { topic: { slug: UNCATEGORIZED_TOPIC_SLUG } } } },
      ],
    };

    const [topics, topPosts, topCreators, untaggedPosts, untaggedPostsTotal] = await Promise.all([
      this.prisma.topic.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          slug: true,
          name: true,
          isSystem: true,
          _count: { select: { posts: true } },
        },
      }),
      this.prisma.post.findMany({
        where: { deletedAt: null, processingStatus: 'READY' },
        orderBy: [{ likeCount: 'desc' }, { viewCount: 'desc' }],
        take: 10,
        select: {
          id: true,
          type: true,
          caption: true,
          likeCount: true,
          commentCount: true,
          shareCount: true,
          viewCount: true,
          author: { select: { id: true, username: true, displayUsername: true } },
          postTopics: { select: { topic: { select: { id: true, name: true, slug: true } } } },
        },
      }),
      this.prisma.user.findMany({
        where: { postCount: { gt: 0 } },
        orderBy: [{ followerCount: 'desc' }, { postCount: 'desc' }],
        take: 10,
        select: {
          id: true,
          username: true,
          displayUsername: true,
          followerCount: true,
          postCount: true,
          isVerified: true,
        },
      }),
      this.prisma.post.findMany({
        where: untaggedWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: safeLimit,
        select: {
          id: true,
          type: true,
          caption: true,
          tags: true,
          durationMs: true,
          background: true,
          textOverlays: true,
          createdAt: true,
          author: {
            select: {
              id: true,
              username: true,
              displayUsername: true,
              image: true,
              // Intentionally NO email, phone, location, or legalName
            },
          },
          media: {
            orderBy: { order: 'asc' },
            select: {
              id: true,
              type: true,
              url: true,
              thumbnailUrl: true,
              durationMs: true,
              mimeType: true,
              width: true,
              height: true,
              order: true,
            },
          },
          poll: {
            select: {
              id: true,
              question: true,
              isClosed: true,
              totalVotes: true,
              options: {
                orderBy: { order: 'asc' },
                select: { id: true, text: true, voteCount: true, order: true },
              },
            },
          },
          liveSession: {
            select: {
              id: true,
              title: true,
              status: true,
              thumbnailUrl: true,
              recordingUrl: true,
            },
          },
          postHashtags: {
            select: {
              hashtag: { select: { tag: true } },
            },
          },
          postTopics: { select: { topic: { select: { id: true, name: true, slug: true } } } },
        },
      }),
      this.prisma.post.count({ where: untaggedWhere }),
    ]);

    return {
      topTopics: topics
        .filter((t) => !t.isSystem)
        .map((t) => ({ id: t.id, slug: t.slug, name: t.name, postCount: t._count.posts }))
        .sort((a, b) => b.postCount - a.postCount),
      allSelectableTopics: topics
        .filter((t) => !t.isSystem)
        .map((t) => ({ id: t.id, slug: t.slug, name: t.name })),
      topPosts: topPosts.map((p) => ({
        id: p.id,
        type: p.type,
        caption: p.caption ? p.caption.slice(0, 120) : '',
        likeCount: p.likeCount,
        commentCount: p.commentCount,
        shareCount: p.shareCount,
        viewCount: p.viewCount,
        authorUsername: p.author.username || p.author.id,
        topics: p.postTopics.map((pt) => pt.topic),
      })),
      topCreators: topCreators.map((c) => ({
        id: c.id,
        username: c.username || c.id,
        displayName: c.displayUsername || c.username || 'User',
        followerCount: c.followerCount,
        postCount: c.postCount,
        isVerified: c.isVerified,
      })),
      untaggedPosts: untaggedPosts.map((p) => {
        const hashtagSet = new Set<string>();
        if (Array.isArray(p.postHashtags)) {
          for (const ph of p.postHashtags) {
            if (ph?.hashtag?.tag) hashtagSet.add(ph.hashtag.tag.replace(/^#+/, ''));
          }
        }
        if (Array.isArray(p.tags)) {
          for (const t of p.tags) {
            if (typeof t === 'string' && t.trim()) hashtagSet.add(t.trim().replace(/^#+/, ''));
          }
        }
        return {
          id: p.id,
          type: p.type,
          caption: p.caption ?? '',
          hashtags: Array.from(hashtagSet),
          durationMs: p.durationMs ?? null,
          background: (p.background as any) ?? null,
          textOverlays: (p.textOverlays as any) ?? null,
          poll: p.poll
            ? {
                id: p.poll.id,
                question: p.poll.question,
                isClosed: p.poll.isClosed,
                totalVotes: p.poll.totalVotes,
                options: (p.poll.options || []).map((o) => ({
                  id: o.id,
                  text: o.text,
                  voteCount: o.voteCount,
                  order: o.order,
                })),
              }
            : null,
          liveSession: p.liveSession
            ? {
                id: p.liveSession.id,
                title: p.liveSession.title ?? null,
                status: p.liveSession.status,
                thumbnailUrl: p.liveSession.thumbnailUrl ?? null,
                recordingUrl: p.liveSession.recordingUrl ?? null,
              }
            : null,
          createdAt: p.createdAt.toISOString(),
          authorUsername: p.author.username || p.author.id,
          authorDisplayName: p.author.displayUsername || p.author.username || 'User',
          authorAvatarUrl: p.author.image ?? null,
          author: {
            id: p.author.id,
            username: p.author.username || p.author.id,
            displayName: p.author.displayUsername || p.author.username || 'User',
            avatarUrl: p.author.image ?? null,
          },
          media: (p.media || []).map((m) => ({
            id: m.id,
            type: m.type,
            url: m.url,
            thumbnailUrl: m.thumbnailUrl ?? null,
            durationMs: m.durationMs ?? null,
            mimeType: m.mimeType ?? null,
            width: m.width ?? null,
            height: m.height ?? null,
            order: m.order ?? 0,
          })),
          topics: p.postTopics.map((pt) => pt.topic),
        };
      }),
      untaggedPostsTotal,
      untaggedPostsPagination: {
        page: safePage,
        limit: safeLimit,
        total: untaggedPostsTotal,
        hasMore: skip + untaggedPosts.length < untaggedPostsTotal,
      },
    };
  }

  async updatePostTopics(adminId: string, postId: string, topicIds: string[]) {
    const clean = Array.from(new Set(topicIds.map((t) => t.trim()).filter(Boolean)));
    if (clean.length === 0 || clean.length > MAX_POST_TOPICS) {
      throw new BadRequestException(`Select between 1 and ${MAX_POST_TOPICS} topics`);
    }

    const post = await this.prisma.post.findUnique({ where: { id: postId }, select: { id: true } });
    if (!post) throw new NotFoundException('Post not found');

    const topics = await this.prisma.topic.findMany({
      where: {
        isActive: true,
        isSystem: false,
        OR: [{ id: { in: clean } }, { slug: { in: clean.map((s) => s.toLowerCase()) } }],
      },
      select: { id: true, slug: true, name: true },
    });

    if (topics.length === 0) {
      throw new BadRequestException('No valid selectable topics provided');
    }

    await this.prisma.$transaction([
      this.prisma.postTopic.deleteMany({ where: { postId } }),
      this.prisma.postTopic.createMany({
        data: topics.map((t) => ({ postId, topicId: t.id })),
        skipDuplicates: true,
      }),
      this.prisma.adminAuditLog.create({
        data: {
          adminId,
          action: 'UPDATE_POST_TOPICS',
          targetId: postId,
          metadata: { topicSlugs: topics.map((t) => t.slug) },
        },
      }),
    ]);

    return { postId, topics };
  }

  async getFunnel(from?: string, to?: string) {
    const { start, end } = parseDateRange(from, to);

    const [readyPosts, traces, recommendedCount, displayedCount, watchedCount, completedCount, skippedCount] =
      await Promise.all([
        this.prisma.post.count({ where: { deletedAt: null, processingStatus: 'READY' } }),
        this.prisma.feedTrace
          ? this.prisma.feedTrace.findMany({
              where: { createdAt: { gte: start, lte: end } },
              select: { counts: true },
              take: 500,
            })
          : Promise.resolve([]),
        this.prisma.feedImpression
          ? this.prisma.feedImpression.count({ where: { recommendedAt: { gte: start, lte: end } } })
          : Promise.resolve(0),
        this.prisma.feedImpression
          ? this.prisma.feedImpression.count({ where: { displayedAt: { gte: start, lte: end } } })
          : Promise.resolve(0),
        this.prisma.feedImpression
          ? this.prisma.feedImpression.count({
              where: {
                recommendedAt: { gte: start, lte: end },
                outcome: { in: ['WATCHED', 'COMPLETED', 'SKIPPED'] },
              },
            })
          : Promise.resolve(0),
        this.prisma.feedImpression
          ? this.prisma.feedImpression.count({
              where: { recommendedAt: { gte: start, lte: end }, outcome: 'COMPLETED' },
            })
          : Promise.resolve(0),
        this.prisma.feedImpression
          ? this.prisma.feedImpression.count({
              where: { recommendedAt: { gte: start, lte: end }, outcome: 'SKIPPED' },
            })
          : Promise.resolve(0),
      ]);

    let traceCandidates = 0;
    let traceFiltered = 0;
    let traceScored = 0;
    for (const t of traces) {
      const c = t.counts as any;
      if (c && typeof c.candidates === 'number') traceCandidates += c.candidates;
      if (c && typeof c.filtered === 'number') traceFiltered += c.filtered;
      if (c && typeof c.scored === 'number') traceScored += c.scored;
    }

    const [fallbackImpressions, fallbackEngaged] = await Promise.all([
      this.prisma.userEvent.count({
        where: { createdAt: { gte: start, lte: end }, type: 'IMPRESSION' },
      }),
      this.prisma.userEvent.count({
        where: {
          createdAt: { gte: start, lte: end },
          type: { in: ['LIKE', 'COMMENT', 'SAVE', 'SHARE', 'COMPLETION', 'REPLAY'] },
        },
      }),
    ]);

    return {
      stages: [
        { key: 'candidates', label: 'Candidates', count: traces.length > 0 ? traceCandidates : readyPosts },
        { key: 'filtered', label: 'Filtered (safe/visible)', count: traces.length > 0 ? traceFiltered : 0 },
        { key: 'scored', label: 'Scored & diversified', count: traces.length > 0 ? traceScored : 0 },
        { key: 'recommended', label: 'Recommended', count: recommendedCount },
        { key: 'shown', label: 'Displayed', count: displayedCount > 0 ? displayedCount : fallbackImpressions },
        { key: 'watched', label: 'Watched', count: watchedCount },
        { key: 'completed', label: 'Completed', count: completedCount },
        { key: 'skipped', label: 'Skipped', count: skippedCount },
        { key: 'engaged', label: 'Engaged', count: fallbackEngaged },
      ],
    };
  }

  /**
   * Explores a single user's recent events, interest scores, and recommendation breakdowns.
   * Records admin access in AdminAuditLog and returns NO emails or unnecessary PII.
   */
  async exploreUser(adminId: string, identifier: string) {
    const trimmed = identifier.trim().replace(/^@+/, '');
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ id: trimmed }, { username: trimmed.toLowerCase() }],
      },
      select: {
        id: true,
        username: true,
        displayUsername: true,
        isVerified: true,
        followerCount: true,
        followingCount: true,
        // Intentionally NO email, phone, location, or legalName
      },
    });
    if (!user) throw new NotFoundException('User not found');

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'VIEW_USER_EXPLORER',
        targetId: user.id,
        metadata: { viewedAt: new Date().toISOString() },
      },
    });

    const [interests, affinities, recentEvents, follows, blocks, mutes, hides] = await Promise.all([
      this.prisma.userInterest.findMany({
        where: { userId: user.id },
        orderBy: { score: 'desc' },
        take: 15,
        include: { topic: { select: { id: true, slug: true, name: true } } },
      }),
      this.prisma.userAuthorAffinity.findMany({
        where: { userId: user.id },
        orderBy: { score: 'desc' },
        take: 10,
        include: { author: { select: { id: true, username: true, displayUsername: true } } },
      }),
      this.prisma.userEvent.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: {
          id: true,
          postId: true,
          type: true,
          watchPct: true,
          sourceTab: true,
          createdAt: true,
        },
      }),
      this.prisma.follow.findMany({
        where: { followerId: user.id },
        select: { followingId: true },
      }),
      this.prisma.block
        ? this.prisma.block.findMany({
            where: { OR: [{ blockerId: user.id }, { blockedId: user.id }] },
            select: { blockerId: true, blockedId: true },
          })
        : Promise.resolve([]),
      this.prisma.mute
        ? this.prisma.mute.findMany({
            where: { muterId: user.id },
            select: { mutedId: true },
          })
        : Promise.resolve([]),
      this.prisma.postHide
        ? this.prisma.postHide.findMany({
            where: { userId: user.id },
            select: { postId: true },
          })
        : Promise.resolve([]),
    ]);

    const excludedAuthorIds = new Set<string>([
      ...blocks.map((b: any) => (b.blockerId === user.id ? b.blockedId : b.blockerId)),
      ...mutes.map((m: any) => m.mutedId),
    ]);
    excludedAuthorIds.delete(user.id);
    const hiddenPostIds = new Set<string>(hides.map((h: any) => h.postId));

    let recommendations: Array<{
      postId: string;
      score: number;
      breakdown: any;
    }> = [];

    if (this.recommendationService) {
      const pipeline = await this.recommendationService.runRankingPipeline({
        userId: user.id,
        type: 'ALL',
        excludedAuthorIds,
        hiddenPostIds,
        allowedFollowingIds: follows.map((f) => f.followingId).filter((id) => !excludedAuthorIds.has(id)),
        pageSize: 15,
      });
      recommendations = pipeline.topRanked.slice(0, 10).map((r) => ({
        postId: r.postId,
        score: r.score,
        breakdown: r.breakdown,
      }));
    }

    return {
      user: {
        id: user.id,
        username: user.username || user.id,
        displayName: user.displayUsername || user.username || 'User',
        isVerified: user.isVerified,
        followerCount: user.followerCount,
        followingCount: user.followingCount,
      },
      interests: interests.map((i) => ({
        topicId: i.topicId,
        topicName: i.topic.name,
        slug: i.topic.slug,
        score: Number(i.score.toFixed(3)),
      })),
      affinities: affinities.map((a) => ({
        authorId: a.authorId,
        username: a.author.username || a.author.id,
        score: Number(a.score.toFixed(3)),
      })),
      recentEvents: recentEvents.map((e) => ({
        id: e.id,
        postId: e.postId,
        type: e.type,
        watchPct: e.watchPct,
        sourceTab: e.sourceTab,
        createdAt: e.createdAt.toISOString(),
      })),
      recommendations,
    };
  }

  async getConfigWithHistory(configId: RecommendationConfigId = 'home') {
    const safeId: RecommendationConfigId =
      configId === 'reels' ? 'reels' : configId === 'default' ? 'default' : 'home';
    const fallback =
      safeId === 'reels'
        ? cloneReelsDefaultConfig()
        : safeId === 'home'
          ? cloneHomeDefaultConfig()
          : cloneDefaultConfig();

    const [current, history] = await Promise.all([
      this.prisma.recommendationConfig.findUnique({ where: { id: safeId } }),
      this.prisma.recommendationConfigHistory.findMany({
        where: { configId: safeId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    const config: RecommendationWeightsConfigDto = current?.config
      ? (current.config as any)
      : fallback;

    return {
      id: safeId,
      version: current?.version ?? 1,
      config,
      updatedBy: current?.updatedBy ?? null,
      updatedAt: current?.updatedAt?.toISOString() ?? null,
      history: history.map((h) => ({
        id: h.id,
        version: h.version ?? 1,
        changedBy: h.changedBy,
        reason: h.reason,
        previousConfig: h.previousConfig,
        newConfig: h.newConfig,
        createdAt: h.createdAt.toISOString(),
      })),
    };
  }

  async updateConfig(
    adminId: string,
    body: unknown,
    reason?: string,
    configId: RecommendationConfigId = 'home',
  ) {
    const safeId: RecommendationConfigId =
      configId === 'reels' ? 'reels' : configId === 'default' ? 'default' : 'home';
    const parsed = recommendationWeightsConfigSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.errors.map((e) => `${e.path.join('.') || 'config'}: ${e.message}`),
        error: 'Validation failed',
      });
    }

    const fallback =
      safeId === 'reels'
        ? cloneReelsDefaultConfig()
        : safeId === 'home'
          ? cloneHomeDefaultConfig()
          : cloneDefaultConfig();

    const existing = await this.prisma.recommendationConfig.findUnique({
      where: { id: safeId },
    });
    const previousConfig = existing?.config ?? fallback;
    const nextVersion = (existing?.version ?? 0) + 1;

    const updated = await this.prisma.$transaction(async (tx) => {
      const cfg = await tx.recommendationConfig.upsert({
        where: { id: safeId },
        update: {
          version: nextVersion,
          config: parsed.data as any,
          updatedBy: adminId,
        },
        create: {
          id: safeId,
          version: nextVersion,
          config: parsed.data as any,
          updatedBy: adminId,
        },
      });

      await tx.recommendationConfigHistory.create({
        data: {
          configId: safeId,
          version: nextVersion,
          previousConfig: previousConfig as any,
          newConfig: parsed.data as any,
          changedBy: adminId,
          reason: reason?.trim() || null,
        },
      });

      return cfg;
    });

    await this.recommendationService?.invalidateConfigCache(safeId);
    if (this.redisClient && typeof (this.redisClient as any).publish === 'function') {
      void this.redisClient
        .publish(
          REC_LIVE_CHANNEL,
          JSON.stringify({
            kind: 'config_updated',
            configId: safeId,
            version: updated.version,
            updatedBy: adminId,
            ts: updated.updatedAt.toISOString(),
          }),
        )
        .catch(() => {});
    }

    return {
      id: safeId,
      version: updated.version,
      config: updated.config,
      updatedBy: updated.updatedBy,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  // ==========================================
  // PHASE 2 & 3: BEHAVIOUR, INTERESTS, TRACES,
  // COMPARE USERS & CONFIG PREVIEW
  // ==========================================

  private async resolveSafeUser(identifier: string) {
    const trimmed = identifier.trim().replace(/^@+/, '');
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ id: trimmed }, { username: trimmed.toLowerCase() }] },
      select: {
        id: true,
        username: true,
        displayUsername: true,
        isVerified: true,
        followerCount: true,
        followingCount: true,
      },
    });
    if (!user) throw new NotFoundException(`User "${identifier}" not found`);
    return user;
  }

  async getBehaviour(adminId: string, identifier?: string, limit = 50) {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    let userFilter: { userId: string } | undefined;
    let selectedUser: { id: string; username: string } | null = null;

    if (identifier?.trim()) {
      const u = await this.resolveSafeUser(identifier);
      userFilter = { userId: u.id };
      selectedUser = { id: u.id, username: u.username || u.id };
      await this.prisma.adminAuditLog.create({
        data: {
          adminId,
          action: 'VIEW_USER_BEHAVIOUR',
          targetId: u.id,
          metadata: { viewedAt: new Date().toISOString() },
        },
      });
    }

    const [byType, stream] = await Promise.all([
      this.prisma.userEvent.groupBy({
        by: ['type'],
        where: userFilter,
        _count: { _all: true },
      }),
      this.prisma.userEvent.findMany({
        where: userFilter,
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
        select: {
          id: true,
          eventId: true,
          userId: true,
          postId: true,
          type: true,
          watchPct: true,
          sourceTab: true,
          createdAt: true,
          user: { select: { username: true } },
        },
      }),
    ]);

    return {
      user: selectedUser,
      byType: byType.map((g) => ({ type: g.type, count: g._count._all })),
      stream: stream.map((e) => ({
        id: e.id,
        userId: e.userId,
        username: e.user?.username || e.userId,
        postId: e.postId,
        type: e.type,
        watchPct: e.watchPct,
        sourceTab: e.sourceTab,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  async getUserInterestsHistory(adminId: string, identifier: string) {
    const user = await this.resolveSafeUser(identifier);
    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'VIEW_USER_INTERESTS',
        targetId: user.id,
        metadata: { viewedAt: new Date().toISOString() },
      },
    });

    const [current, snapshots, events] = await Promise.all([
      this.prisma.userInterest.findMany({
        where: { userId: user.id },
        orderBy: { score: 'desc' },
        include: { topic: { select: { id: true, slug: true, name: true } } },
      }),
      this.prisma.interestSnapshot.findMany({
        where: { userId: user.id },
        orderBy: { date: 'desc' },
        take: 60,
        include: { topic: { select: { name: true, slug: true } } },
      }),
      this.prisma.userEvent.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          postId: true,
          type: true,
          watchPct: true,
          createdAt: true,
          post: {
            select: {
              postTopics: { select: { topic: { select: { name: true, slug: true } } } },
            },
          },
        },
      }),
    ]);

    return {
      user: { id: user.id, username: user.username || user.id, displayName: user.displayUsername || user.username || 'User' },
      current: current.map((i) => ({
        topicId: i.topicId,
        topicName: i.topic.name,
        slug: i.topic.slug,
        score: Number(i.score.toFixed(3)),
        updatedAt: i.updatedAt.toISOString(),
      })),
      snapshots: snapshots.map((s) => ({
        date: s.date.toISOString().slice(0, 10),
        topicName: s.topic.name,
        slug: s.topic.slug,
        score: Number(s.score.toFixed(3)),
        eventIds: s.eventIds,
      })),
      drivingEvents: events.map((e) => ({
        id: e.id,
        postId: e.postId,
        type: e.type,
        watchPct: e.watchPct,
        topics: e.post?.postTopics?.map((pt) => pt.topic.name) ?? [],
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  async listTraces(identifier?: string, limit = 25) {
    let where: any = {};
    if (identifier?.trim()) {
      const u = await this.resolveSafeUser(identifier);
      where = { userId: u.id };
    }
    const traces = await this.prisma.feedTrace.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
      select: {
        id: true,
        userId: true,
        sourceTab: true,
        feedType: true,
        configVersion: true,
        durationMs: true,
        cacheHit: true,
        counts: true,
        createdAt: true,
        user: { select: { username: true } },
      },
    });

    return traces.map((t) => ({
      id: t.id,
      userId: t.userId,
      username: t.user?.username || t.userId,
      sourceTab: t.sourceTab,
      feedType: t.feedType,
      configVersion: t.configVersion,
      durationMs: t.durationMs,
      cacheHit: t.cacheHit,
      counts: t.counts,
      createdAt: t.createdAt.toISOString(),
    }));
  }

  async getTraceById(adminId: string, traceId: string) {
    const trace = await this.prisma.feedTrace.findUnique({
      where: { id: traceId },
      include: { user: { select: { id: true, username: true } } },
    });
    if (!trace) throw new NotFoundException('Trace not found');

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'VIEW_FEED_TRACE',
        targetId: trace.userId,
        metadata: { traceId: trace.id },
      },
    });

    const snapshot = (trace as any).configSnapshot;
    const configRow = !snapshot
      ? await this.prisma.recommendationConfig.findUnique({
          where: { id: (trace as any).configId || 'home' },
        })
      : null;
    const activeWeights =
      snapshot?.rankingWeights ??
      (configRow?.config as any)?.rankingWeights ??
      cloneHomeDefaultConfig().rankingWeights;

    return {
      id: trace.id,
      userId: trace.userId,
      username: trace.user?.username || trace.userId,
      sourceTab: trace.sourceTab,
      feedType: trace.feedType,
      feedSurface: (trace as any).feedSurface ?? 'HOME',
      configId: (trace as any).configId ?? 'default',
      configVersion: trace.configVersion,
      configSnapshot: snapshot ?? configRow?.config ?? null,
      triggerReason: (trace as any).triggerReason ?? 'INITIAL',
      drivingEventIds: (trace as any).drivingEventIds ?? [],
      exhaustionStatus: (trace as any).exhaustionStatus ?? null,
      durationMs: trace.durationMs,
      cacheHit: trace.cacheHit,
      counts: trace.counts,
      activeWeights,
      candidates: trace.candidates,
      createdAt: trace.createdAt.toISOString(),
    };
  }

  // ==========================================
  // LIVE SUMMARY, COVERAGE, INSPECTION & TIMELINE
  // ==========================================

  async getLiveSummary() {
    const now = Date.now();
    const activeCutoff = now - 90_000;
    const dayStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));

    // Live active sessions from Redis ZSET + meta hashes
    let activeSessionIds: string[] = [];
    const activeUsers = new Set<string>();
    let watchingVideos = 0;
    let scrollingHome = 0;
    let scrollingReels = 0;

    try {
      if (this.redisClient && typeof (this.redisClient as any).zrangebyscore === 'function') {
        activeSessionIds = await this.redisClient.zrangebyscore(
          ACTIVE_SESSIONS_ZSET,
          activeCutoff,
          '+inf',
        );
        const metas = await Promise.all(
          activeSessionIds.slice(0, 200).map((sid) =>
            this.redisClient!.hgetall(`rec:session:meta:${sid}`).catch(() => ({})),
          ),
        );
        for (const m of metas) {
          if (!m || typeof m !== 'object') continue;
          const uid = (m as any).userId;
          const surf = (m as any).surface;
          const postId = (m as any).postId;
          if (uid) activeUsers.add(uid);
          if (postId) watchingVideos++;
          if (surf === 'REELS') scrollingReels++;
          else if (surf === 'HOME') scrollingHome++;
        }
      }
    } catch {
      // Non-fatal Redis error
    }

    const [
      recommendedToday,
      displayedToday,
      watchedToday,
      completedToday,
      skippedToday,
      eventCounts,
      watchAgg,
      sessionAgg,
      likesToday,
      commentsToday,
      savesToday,
    ] = await Promise.all([
      this.prisma.feedImpression.count({ where: { recommendedAt: { gte: dayStart } } }),
      this.prisma.feedImpression.count({ where: { displayedAt: { gte: dayStart } } }),
      this.prisma.feedImpression.count({
        where: { recommendedAt: { gte: dayStart }, outcome: { in: ['WATCHED', 'COMPLETED', 'SKIPPED'] } },
      }),
      this.prisma.userEvent.count({ where: { createdAt: { gte: dayStart }, type: 'COMPLETION' } }),
      this.prisma.userEvent.count({ where: { createdAt: { gte: dayStart }, type: 'QUICK_SKIP' } }),
      this.prisma.userEvent.groupBy({
        by: ['type'],
        where: { createdAt: { gte: dayStart } },
        _count: { _all: true },
      }),
      this.prisma.videoWatchSession.aggregate({
        where: { startedAt: { gte: dayStart } },
        _avg: { activeWatchMs: true, completionPct: true },
      }),
      this.prisma.userSession.aggregate({
        where: { startedAt: { gte: dayStart } },
        _avg: { activeDurationMs: true },
      }),
      this.prisma.postLike.count({ where: { createdAt: { gte: dayStart } } }),
      this.prisma.postComment.count({ where: { createdAt: { gte: dayStart }, deletedAt: null } }),
      this.prisma.postSave.count({ where: { createdAt: { gte: dayStart } } }),
    ]);

    const [byType, exhaustionAlertsResult] = [
      new Map<string, number>(),
      await this.getExhaustionAlertsFiltered({ surface: 'ALL', page: 1, limit: 20 }),
    ];
    for (const g of eventCounts) byType.set(g.type, g._count._all);

    return {
      activeUsers: activeUsers.size,
      activeSessions: activeSessionIds.length,
      watchingVideos,
      scrollingHome,
      scrollingReels,
      recentExhaustionAlerts: exhaustionAlertsResult.items,
      exhaustionSummary: exhaustionAlertsResult.summary,
      today: {
        recommended: recommendedToday,
        displayed: displayedToday,
        watched: watchedToday,
        impressions: byType.get('IMPRESSION') ?? 0,
        completed: completedToday,
        skipped: skippedToday,
        replays: byType.get('REPLAY') ?? 0,
        likes: likesToday,
        comments: commentsToday,
        shares: byType.get('SHARE') ?? 0,
        saves: savesToday,
        avgWatchDurationMs: Math.round(watchAgg._avg.activeWatchMs ?? 0),
        avgCompletionPct: Number((watchAgg._avg.completionPct ?? 0).toFixed(1)),
        avgActiveSessionMs: Math.round(sessionAgg._avg.activeDurationMs ?? 0),
      },
      generatedAt: new Date().toISOString(),
    };
  }

  private inferLegacyExhaustionType(batch: {
    exhaustionType?: string | null;
    poolExhaustionLevel?: string | null;
    feedSurface?: string | null;
    configSnapshot?: any;
  }): ExhaustionType {
    if (
      batch.exhaustionType === 'RELATED_CONTENT_FINISHED' ||
      batch.exhaustionType === 'RELATED_REELS_FINISHED' ||
      batch.exhaustionType === 'CANDIDATE_POOL_EXHAUSTED' ||
      batch.exhaustionType === 'ALL_CONTENT_FINISHED'
    ) {
      return batch.exhaustionType;
    }
    const ex = batch.configSnapshot?._exhaustionDetails;
    if (ex?.type && ex.type !== 'NONE') return ex.type as ExhaustionType;
    if (batch.poolExhaustionLevel === 'GLOBAL_EXHAUSTED') return 'ALL_CONTENT_FINISHED';
    if (ex?.relatedExhausted) {
      return batch.feedSurface === 'REELS' ? 'RELATED_REELS_FINISHED' : 'RELATED_CONTENT_FINISHED';
    }
    if (
      batch.poolExhaustionLevel === 'CANDIDATE_POOL_LOW' ||
      batch.poolExhaustionLevel === 'BUFFER_LOW'
    ) {
      return 'CANDIDATE_POOL_EXHAUSTED';
    }
    return 'NONE';
  }

  private mapBatchToExhaustionAlert(b: any): ExhaustionAlertRecordDto {
    const ex = b.configSnapshot?._exhaustionDetails ?? {};
    const exhaustionType = this.inferLegacyExhaustionType(b);
    const exhaustedTopics = Array.isArray(ex.exhaustedTopics) ? ex.exhaustedTopics : [];
    const lowTopics = Array.isArray(ex.lowTopics) ? ex.lowTopics : [];
    const exhaustedHashtags = Array.isArray(ex.exhaustedHashtags) ? ex.exhaustedHashtags : [];
    const category =
      b.exhaustedCategory ||
      ex.exhaustedCategory ||
      exhaustedTopics[0]?.name ||
      (exhaustedHashtags[0] ? `#${String(exhaustedHashtags[0]).replace(/^#+/, '')}` : null);
    const message =
      b.exhaustionMessage ||
      ex.message ||
      (exhaustionType === 'RELATED_REELS_FINISHED'
        ? `No more Reels matching your current interests.`
        : exhaustionType === 'RELATED_CONTENT_FINISHED'
          ? `No more posts matching your current interests.`
          : exhaustionType === 'ALL_CONTENT_FINISHED'
            ? `You've finished all available ${b.feedSurface === 'REELS' ? 'Reels' : 'posts'} for now.`
            : `No more eligible content in the current recommendation pool.`);

    return {
      id: b.id,
      batchId: b.id,
      userId: b.userId,
      username: b.user?.username || b.userId,
      surface: b.feedSurface,
      feedType: b.feedType,
      exhaustionLevel: b.poolExhaustionLevel,
      exhaustionType,
      exhaustionMessage: message,
      exhaustedCategory: category,
      relatedExhausted: Boolean(
        ex.relatedExhausted ||
          exhaustionType === 'RELATED_CONTENT_FINISHED' ||
          exhaustionType === 'RELATED_REELS_FINISHED',
      ),
      exhaustedTopics,
      lowTopics,
      exhaustedHashtags,
      remainingCount: typeof ex.unseenCount === 'number' ? ex.unseenCount : b.recommendedCount ?? 0,
      remainingEligibleCount:
        typeof ex.remainingEligibleCount === 'number' ? ex.remainingEligibleCount : 0,
      expandedCount: typeof ex.expandedCount === 'number' ? ex.expandedCount : 0,
      continuedAt: b.continuedAt ? new Date(b.continuedAt).toISOString() : null,
      continuedStatus: (b.continuedStatus as ExhaustionContinueStatus) ?? null,
      loadedAfterContinueCount:
        typeof b.loadedAfterContinueCount === 'number' ? b.loadedAfterContinueCount : null,
      continuedByBatchId: b.continuedByBatchId ?? null,
      ts: b.createdAt ? new Date(b.createdAt).toISOString() : new Date().toISOString(),
    };
  }

  /**
   * Filtered, paginated exhaustion events and summary statistics sourced from RecommendationBatch
   * (no PII / email returned).
   */
  async getExhaustionAlertsFiltered(
    filters: Partial<AdminExhaustionAlertsQueryInput> = {},
  ): Promise<ExhaustionAlertsResponseDto> {
    const safePage = Math.max(1, Math.floor(filters.page ?? 1));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(filters.limit ?? 20)));
    const skip = (safePage - 1) * safeLimit;

    const emptySummary: ExhaustionSummaryStatsDto = {
      totalEvents: 0,
      bySurface: { HOME: 0, REELS: 0 },
      byType: {
        NONE: 0,
        RELATED_CONTENT_FINISHED: 0,
        RELATED_REELS_FINISHED: 0,
        CANDIDATE_POOL_EXHAUSTED: 0,
        ALL_CONTENT_FINISHED: 0,
      },
      topCategories: [],
      continuedCount: 0,
      continueRatePct: 0,
      loadedSuccessCount: 0,
      loadedSuccessRatePct: 0,
      emptyAfterContinueCount: 0,
      failedAfterContinueCount: 0,
    };

    if (!this.prisma.recommendationBatch) {
      return {
        items: [],
        pagination: { page: safePage, limit: safeLimit, total: 0, hasMore: false },
        summary: emptySummary,
      };
    }

    const andWhere: any[] = [
      {
        OR: [
          { exhaustionType: { not: null } },
          { poolExhaustionLevel: { in: ['BUFFER_LOW', 'CANDIDATE_POOL_LOW', 'GLOBAL_EXHAUSTED'] } },
        ],
      },
    ];

    if (filters.surface && filters.surface !== 'ALL') {
      andWhere.push({ feedSurface: filters.surface });
    }

    if (filters.exhaustionType && filters.exhaustionType !== 'NONE') {
      andWhere.push({ exhaustionType: filters.exhaustionType });
    }

    if (filters.category?.trim()) {
      const cat = filters.category.trim();
      andWhere.push({
        OR: [
          { exhaustedCategory: { contains: cat, mode: 'insensitive' } },
          { exhaustionMessage: { contains: cat, mode: 'insensitive' } },
        ],
      });
    }

    if (filters.user?.trim()) {
      const handle = filters.user.trim().replace(/^@+/, '');
      andWhere.push({
        OR: [
          { userId: handle },
          { user: { username: { contains: handle.toLowerCase(), mode: 'insensitive' } } },
        ],
      });
    }

    if (filters.from) {
      const fromDt = new Date(filters.from);
      if (!Number.isNaN(fromDt.getTime())) {
        andWhere.push({ createdAt: { gte: fromDt } });
      }
    }

    if (filters.to) {
      const toRaw = filters.to.includes('T') ? filters.to : `${filters.to}T23:59:59.999Z`;
      const toDt = new Date(toRaw);
      if (!Number.isNaN(toDt.getTime())) {
        andWhere.push({ createdAt: { lte: toDt } });
      }
    }

    const where = { AND: andWhere };

    const [total, rows, summaryRows] = await Promise.all([
      typeof this.prisma.recommendationBatch.count === 'function'
        ? this.prisma.recommendationBatch.count({ where })
        : Promise.resolve(0),
      this.prisma.recommendationBatch.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: safeLimit,
        include: { user: { select: { id: true, username: true } } },
      }),
      this.prisma.recommendationBatch.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 500,
        select: {
          feedSurface: true,
          poolExhaustionLevel: true,
          exhaustionType: true,
          exhaustedCategory: true,
          continuedAt: true,
          continuedStatus: true,
          configSnapshot: true,
        },
      }),
    ]);

    const items = rows.map((r) => this.mapBatchToExhaustionAlert(r));

    const summary: ExhaustionSummaryStatsDto = {
      ...emptySummary,
      byType: { ...emptySummary.byType },
      bySurface: { HOME: 0, REELS: 0 },
    };

    const catCounts = new Map<string, number>();
    for (const s of summaryRows) {
      summary.totalEvents++;
      if (s.feedSurface === 'REELS') summary.bySurface.REELS++;
      else summary.bySurface.HOME++;

      const exType = this.inferLegacyExhaustionType(s);
      summary.byType[exType] = (summary.byType[exType] ?? 0) + 1;

      const cat =
        s.exhaustedCategory ||
        (s.configSnapshot as any)?._exhaustionDetails?.exhaustedCategory ||
        (s.configSnapshot as any)?._exhaustionDetails?.exhaustedTopics?.[0]?.name;
      if (cat && typeof cat === 'string') {
        catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
      }

      if (s.continuedAt) {
        summary.continuedCount++;
        if (s.continuedStatus === 'LOADED') summary.loadedSuccessCount++;
        else if (s.continuedStatus === 'EMPTY') summary.emptyAfterContinueCount++;
        else if (s.continuedStatus === 'FAILED') summary.failedAfterContinueCount++;
      }
    }

    summary.continueRatePct =
      summary.totalEvents > 0
        ? Number(((summary.continuedCount / summary.totalEvents) * 100).toFixed(1))
        : 0;
    summary.loadedSuccessRatePct =
      summary.continuedCount > 0
        ? Number(((summary.loadedSuccessCount / summary.continuedCount) * 100).toFixed(1))
        : 0;
    summary.topCategories = Array.from(catCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([category, count]) => ({ category, count }));

    return {
      items,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total: total || items.length,
        hasMore: skip + items.length < (total || items.length),
      },
      summary,
    };
  }

  /**
   * Backward-compatible helper returning flat array of recent exhaustion alerts.
   */
  async getExhaustionAlerts(limit = 30, surface?: FeedSurface) {
    const res = await this.getExhaustionAlertsFiltered({
      surface: surface === 'HOME' || surface === 'REELS' ? surface : 'ALL',
      page: 1,
      limit,
    });
    return res.items;
  }

  async getCoverage(adminId: string, identifier?: string, surface: FeedSurface = 'REELS') {
    let userId: string | null = null;
    if (identifier?.trim()) {
      const user = await this.resolveSafeUser(identifier);
      userId = user.id;
      await this.prisma.adminAuditLog.create({
        data: {
          adminId,
          action: 'VIEW_CONTENT_COVERAGE',
          targetId: user.id,
          metadata: { surface },
        },
      });
    }
    if (!this.coverageService) {
      return { surface, userId, totalAvailable: 0, totalRemaining: 0, overallExhaustionLevel: 'NONE', topics: [] };
    }
    return this.coverageService.getCoverageReport({ userId, surface });
  }

  async inspectUser(adminId: string, identifier: string, surface?: FeedSurface, limit = 40) {
    const user = await this.resolveSafeUser(identifier);
    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'INSPECT_USER_RECOMMENDATIONS',
        targetId: user.id,
        metadata: { surface: surface ?? 'ALL' },
      },
    });

    const impWhere: any = { userId: user.id, ...(surface ? { feedSurface: surface } : {}) };
    const [activeSession, impressions, watchSessions, interests, hashtags, affinities, recentBatches] =
      await Promise.all([
        this.prisma.userSession.findFirst({
          where: { userId: user.id },
          orderBy: { lastHeartbeatAt: 'desc' },
        }),
        this.prisma.feedImpression.findMany({
          where: impWhere,
          orderBy: { recommendedAt: 'desc' },
          take: Math.min(Math.max(limit, 1), 100),
          include: {
            batch: {
              select: {
                id: true,
                configId: true,
                configVersion: true,
                configSnapshot: true,
                triggerReason: true,
                poolExhaustionLevel: true,
              },
            },
            post: {
              select: {
                id: true,
                type: true,
                caption: true,
                author: { select: { id: true, username: true, displayUsername: true } },
                postTopics: { select: { topic: { select: { id: true, name: true, slug: true } } } },
                postHashtags: { select: { hashtag: { select: { id: true, tag: true } } } },
              },
            },
          },
        }),
        this.prisma.videoWatchSession.findMany({
          where: { userId: user.id, ...(surface ? { feedSurface: surface } : {}) },
          orderBy: { startedAt: 'desc' },
          take: 100,
        }),
        this.prisma.userInterest.findMany({
          where: { userId: user.id },
          orderBy: { score: 'desc' },
          take: 20,
          include: { topic: { select: { id: true, slug: true, name: true } } },
        }),
        this.prisma.userHashtagInterest.findMany({
          where: { userId: user.id },
          orderBy: { score: 'desc' },
          take: 20,
          include: { hashtag: { select: { id: true, tag: true } } },
        }),
        this.prisma.userAuthorAffinity.findMany({
          where: { userId: user.id },
          orderBy: { score: 'desc' },
          take: 15,
          include: { author: { select: { id: true, username: true, displayUsername: true } } },
        }),
        this.prisma.recommendationBatch.findMany({
          where: { userId: user.id, ...(surface ? { feedSurface: surface } : {}) },
          orderBy: { createdAt: 'desc' },
          take: 15,
        }),
      ]);

    const watchByPost = new Map<string, (typeof watchSessions)[number]>();
    for (const ws of watchSessions) {
      if (!watchByPost.has(ws.postId)) watchByPost.set(ws.postId, ws);
    }

    // Fetch matching FeedTrace snapshots to attach exact scoreParts per batch/post
    const batchIds = Array.from(new Set(impressions.map((i) => i.batchId).filter((id): id is string => Boolean(id))));
    const traces = batchIds.length > 0
      ? await this.prisma.feedTrace.findMany({
          where: { batchId: { in: batchIds } },
          select: { batchId: true, configSnapshot: true, drivingEventIds: true, candidates: true },
        })
      : [];
    const traceByBatch = new Map(traces.map((t) => [t.batchId, t]));

    return {
      user: {
        id: user.id,
        username: user.username || user.id,
        displayName: user.displayUsername || user.username || 'User',
        isVerified: user.isVerified,
      },
      activeSession: activeSession
        ? {
            id: activeSession.id,
            clientSessionId: activeSession.clientSessionId,
            currentSurface: activeSession.currentSurface,
            currentPostId: activeSession.currentPostId,
            isActive: activeSession.endedAt === null && Date.now() - activeSession.lastHeartbeatAt.getTime() < 90_000,
            totalDurationMs: activeSession.totalDurationMs,
            activeDurationMs: activeSession.activeDurationMs,
            homeFeedMs: activeSession.homeFeedMs,
            reelsFeedMs: activeSession.reelsFeedMs,
            videoWatchMs: activeSession.videoWatchMs,
            videosDisplayed: activeSession.videosDisplayed,
            videosWatched: activeSession.videosWatched,
            videosSkipped: activeSession.videosSkipped,
            interactionsCount: activeSession.interactionsCount,
            startedAt: activeSession.startedAt.toISOString(),
            lastHeartbeatAt: activeSession.lastHeartbeatAt.toISOString(),
          }
        : null,
      items: impressions.map((imp) => {
        const ws = watchByPost.get(imp.postId);
        const trace = imp.batchId ? traceByBatch.get(imp.batchId) : undefined;
        const candList = Array.isArray(trace?.candidates) ? (trace!.candidates as any[]) : [];
        const candTrace = candList.find((c) => c.postId === imp.postId);
        return {
          impressionId: imp.id,
          batchId: imp.batchId,
          postId: imp.postId,
          postType: imp.post?.type ?? 'POST',
          caption: (imp.post?.caption ?? '').slice(0, 120),
          creator: imp.post?.author
            ? { id: imp.post.author.id, username: imp.post.author.username || imp.post.author.id }
            : null,
          topics: imp.post?.postTopics?.map((pt) => pt.topic.name) ?? [],
          hashtags: imp.post?.postHashtags?.map((ph) => ph.hashtag.tag) ?? [],
          feedSurface: imp.feedSurface,
          rankPosition: imp.rankPosition,
          score: imp.score,
          isExploration: imp.isExploration,
          candidateSource: imp.candidateSource,
          outcome: imp.outcome,
          recommendedAt: imp.recommendedAt.toISOString(),
          displayedAt: imp.displayedAt?.toISOString() ?? null,
          playbackStartedAt: imp.playbackStartedAt?.toISOString() ?? null,
          watchDurationMs: ws?.activeWatchMs ?? 0,
          completionPct: ws?.completionPct ?? 0,
          replayCount: ws?.replayCount ?? 0,
          completed: ws?.completed ?? false,
          skipped: ws?.skipped ?? false,
          configId: imp.batch?.configId ?? 'home',
          configVersion: imp.batch?.configVersion ?? 1,
          configSnapshot: trace?.configSnapshot ?? imp.batch?.configSnapshot ?? null,
          scoreBreakdown: candTrace?.scoreParts ?? null,
          moveReason: candTrace?.moveReason ?? null,
          drivingEventIds: trace?.drivingEventIds ?? [],
        };
      }),
      profile: {
        topics: interests.map((i) => ({
          id: i.topicId,
          name: i.topic.name,
          slug: i.topic.slug,
          score: Number(i.score.toFixed(3)),
          shortTermScore: Number(i.shortTermScore.toFixed(3)),
          longTermScore: Number(i.longTermScore.toFixed(3)),
          negativeScore: Number(i.negativeScore.toFixed(3)),
          confidence: Number(i.confidence.toFixed(2)),
          eventCount: i.eventCount,
          updatedAt: i.updatedAt.toISOString(),
        })),
        hashtags: hashtags.map((h) => ({
          id: h.hashtagId,
          tag: h.hashtag.tag,
          score: Number(h.score.toFixed(3)),
          shortTermScore: Number(h.shortTermScore.toFixed(3)),
          longTermScore: Number(h.longTermScore.toFixed(3)),
          negativeScore: Number(h.negativeScore.toFixed(3)),
          confidence: Number(h.confidence.toFixed(2)),
          eventCount: h.eventCount,
        })),
        authors: affinities.map((a) => ({
          id: a.authorId,
          username: a.author.username || a.author.id,
          score: Number(a.score.toFixed(3)),
          shortTermScore: Number(a.shortTermScore.toFixed(3)),
          longTermScore: Number(a.longTermScore.toFixed(3)),
          negativeScore: Number(a.negativeScore.toFixed(3)),
          watchCount: a.watchCount,
          skipCount: a.skipCount,
          completionCount: a.completionCount,
          confidence: Number(a.confidence.toFixed(2)),
        })),
      },
      batches: recentBatches.map((b) => ({
        id: b.id,
        feedSurface: b.feedSurface,
        batchIndex: b.batchIndex,
        configId: b.configId,
        configVersion: b.configVersion,
        triggerReason: b.triggerReason,
        poolExhaustionLevel: b.poolExhaustionLevel,
        recommendedCount: b.recommendedCount,
        createdAt: b.createdAt.toISOString(),
      })),
    };
  }

  async getUserTimeline(
    adminId: string,
    identifier: string,
    surface?: FeedSurface,
    type?: string,
    limit = 60,
  ) {
    const user = await this.resolveSafeUser(identifier);
    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'VIEW_USER_TIMELINE',
        targetId: user.id,
        metadata: { surface: surface ?? 'ALL', type: type ?? 'ALL' },
      },
    });

    const events = await this.prisma.userEvent.findMany({
      where: {
        userId: user.id,
        ...(surface ? { feedSurface: surface } : {}),
        ...(type ? { type: type as any } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
      include: {
        post: {
          select: {
            id: true,
            type: true,
            caption: true,
            postTopics: { select: { topic: { select: { name: true } } } },
            postHashtags: { select: { hashtag: { select: { tag: true } } } },
          },
        },
      },
    });

    return {
      user: { id: user.id, username: user.username || user.id },
      events: events.map((e) => ({
        id: e.id,
        eventId: e.eventId,
        type: e.type,
        postId: e.postId,
        postType: e.post?.type ?? null,
        topics: e.post?.postTopics?.map((pt) => pt.topic.name) ?? [],
        hashtags: e.post?.postHashtags?.map((ph) => ph.hashtag.tag) ?? [],
        feedSurface: e.feedSurface,
        watchPct: e.watchPct,
        watchDurationMs: e.watchDurationMs,
        activeDurationMs: e.activeDurationMs,
        replayCount: e.replayCount,
        targetEntityId: e.targetEntityId,
        sourceTab: e.sourceTab,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  async compareUsers(adminId: string, a: string, b: string) {
    const [userA, userB] = await Promise.all([
      this.exploreUser(adminId, a),
      this.exploreUser(adminId, b),
    ]);
    return { userA, userB };
  }

  async previewConfig(body: { config?: unknown; identifier?: string }) {
    const parsed = recommendationWeightsConfigSchema.safeParse(body?.config ?? body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.errors.map((e) => `${e.path.join('.') || 'config'}: ${e.message}`),
        error: 'Validation failed',
      });
    }

    const user = await this.resolveSafeUser(body?.identifier || 'sports_tester');
    if (!this.recommendationService) {
      return { user: user.username, before: [], after: [] };
    }

    const follows = await this.prisma.follow.findMany({
      where: { followerId: user.id },
      select: { followingId: true },
    });
    const followIds = follows.map((f) => f.followingId);

    const [beforePipe, afterPipe] = await Promise.all([
      this.recommendationService.runRankingPipeline({
        userId: user.id,
        type: 'ALL',
        excludedAuthorIds: new Set(),
        hiddenPostIds: new Set(),
        allowedFollowingIds: followIds,
        pageSize: 10,
      }),
      this.recommendationService.runRankingPipeline({
        userId: user.id,
        type: 'ALL',
        excludedAuthorIds: new Set(),
        hiddenPostIds: new Set(),
        allowedFollowingIds: followIds,
        pageSize: 10,
        overrideConfig: parsed.data as RecommendationWeightsConfigDto,
      }),
    ]);

    const beforePos = new Map<string, number>();
    beforePipe.topRanked.forEach((p, idx) => beforePos.set(p.postId, idx + 1));

    return {
      username: user.username || user.id,
      before: beforePipe.topRanked.slice(0, 10).map((p, i) => ({
        rank: i + 1,
        postId: p.postId,
        score: p.score,
      })),
      after: afterPipe.topRanked.slice(0, 10).map((p, i) => ({
        rank: i + 1,
        postId: p.postId,
        score: p.score,
        delta: (beforePos.get(p.postId) ?? i + 1) - (i + 1),
      })),
    };
  }
}
