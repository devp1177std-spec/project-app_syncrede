import { Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { FeedSurface, PoolExhaustionLevel } from '@social/types';
import { PrismaService } from '../prisma/prisma.service';

export interface TopicCoverageRow {
  topicId: string;
  slug: string;
  name: string;
  available: number;
  recommended: number;
  displayed: number;
  watched: number;
  completed: number;
  remaining: number;
  uniqueCreatorsShown: number;
  uniqueVideosShown: number;
  exhaustionLevel: PoolExhaustionLevel;
}

export interface CoverageReport {
  surface: FeedSurface;
  userId: string | null;
  totalAvailable: number;
  totalRecommended: number;
  totalDisplayed: number;
  totalWatched: number;
  totalCompleted: number;
  totalRemaining: number;
  overallExhaustionLevel: PoolExhaustionLevel;
  topics: TopicCoverageRow[];
}

function classifyExhaustion(available: number, remaining: number, threshold = 8): PoolExhaustionLevel {
  if (available === 0 || remaining === 0) return 'GLOBAL_EXHAUSTED';
  if (remaining < threshold) return 'CANDIDATE_POOL_LOW';
  if (remaining < threshold * 2) return 'BUFFER_LOW';
  return 'NONE';
}

@Injectable()
export class CoverageService {
  constructor(private readonly prismaService: PrismaService) {}

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  /**
   * Computes per-topic content inventory and exhaustion status globally or for a single user.
   */
  async getCoverageReport(params: {
    userId?: string | null;
    surface?: FeedSurface;
  }): Promise<CoverageReport> {
    const surface: FeedSurface = params.surface === 'REELS' ? 'REELS' : 'HOME';
    const postTypeWhere = surface === 'REELS' ? { type: 'REEL' as any } : { type: { not: 'REEL' as any } };

    // Exclude blocks, mutes, hidden posts when evaluating a specific user
    let excludedAuthorIds: string[] = [];
    let hiddenPostIds: string[] = [];
    if (params.userId) {
      const [blocks, mutes, hides] = await Promise.all([
        this.prisma.block.findMany({
          where: { OR: [{ blockerId: params.userId }, { blockedId: params.userId }] },
          select: { blockerId: true, blockedId: true },
        }),
        this.prisma.mute.findMany({
          where: { muterId: params.userId },
          select: { mutedId: true },
        }),
        this.prisma.postHide.findMany({
          where: { userId: params.userId },
          select: { postId: true },
        }),
      ]);
      const exSet = new Set<string>([
        ...blocks.map((b) => (b.blockerId === params.userId ? b.blockedId : b.blockerId)),
        ...mutes.map((m) => m.mutedId),
      ]);
      exSet.delete(params.userId);
      excludedAuthorIds = Array.from(exSet);
      hiddenPostIds = hides.map((h) => h.postId);
    }

    const topics = await this.prisma.topic.findMany({
      where: { isActive: true, isSystem: false },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, slug: true, name: true },
    });

    const eligiblePosts = await this.prisma.post.findMany({
      where: {
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        author: { isPrivate: false },
        ...postTypeWhere,
        ...(excludedAuthorIds.length > 0 ? { authorId: { notIn: excludedAuthorIds } } : {}),
        ...(hiddenPostIds.length > 0 ? { id: { notIn: hiddenPostIds } } : {}),
      },
      select: {
        id: true,
        authorId: true,
        postTopics: { select: { topicId: true } },
      },
    });

    const eligibleByTopic = new Map<string, Set<string>>();
    const authorByPost = new Map<string, string>();
    for (const post of eligiblePosts) {
      authorByPost.set(post.id, post.authorId);
      for (const pt of post.postTopics) {
        let set = eligibleByTopic.get(pt.topicId);
        if (!set) {
          set = new Set();
          eligibleByTopic.set(pt.topicId, set);
        }
        set.add(post.id);
      }
    }

    const impressionWhere: any = {
      feedSurface: surface,
      ...(params.userId ? { userId: params.userId } : {}),
    };
    const impressions = this.prisma.feedImpression
      ? await this.prisma.feedImpression.findMany({
          where: impressionWhere,
          select: {
            postId: true,
            outcome: true,
            displayedAt: true,
            post: { select: { authorId: true, postTopics: { select: { topicId: true } } } },
          },
          take: 10000,
        })
      : [];

    const recByTopic = new Map<string, Set<string>>();
    const dispByTopic = new Map<string, Set<string>>();
    const watchByTopic = new Map<string, Set<string>>();
    const compByTopic = new Map<string, Set<string>>();
    const creatorsByTopic = new Map<string, Set<string>>();

    const allRec = new Set<string>();
    const allDisp = new Set<string>();
    const allWatch = new Set<string>();
    const allComp = new Set<string>();

    const add = (map: Map<string, Set<string>>, topicId: string, val: string) => {
      let set = map.get(topicId);
      if (!set) {
        set = new Set();
        map.set(topicId, set);
      }
      set.add(val);
    };

    for (const imp of impressions) {
      allRec.add(imp.postId);
      const isDisp = Boolean(imp.displayedAt) || imp.outcome !== 'RECOMMENDED';
      const isWatch = imp.outcome === 'WATCHED' || imp.outcome === 'COMPLETED' || imp.outcome === 'SKIPPED';
      const isComp = imp.outcome === 'COMPLETED';
      if (isDisp) allDisp.add(imp.postId);
      if (isWatch) allWatch.add(imp.postId);
      if (isComp) allComp.add(imp.postId);

      for (const pt of imp.post?.postTopics ?? []) {
        add(recByTopic, pt.topicId, imp.postId);
        if (isDisp) {
          add(dispByTopic, pt.topicId, imp.postId);
          if (imp.post?.authorId) add(creatorsByTopic, pt.topicId, imp.post.authorId);
        }
        if (isWatch) add(watchByTopic, pt.topicId, imp.postId);
        if (isComp) add(compByTopic, pt.topicId, imp.postId);
      }
    }

    const topicRows: TopicCoverageRow[] = topics.map((t) => {
      const availSet = eligibleByTopic.get(t.id) ?? new Set<string>();
      const recSet = recByTopic.get(t.id) ?? new Set<string>();
      const dispSet = dispByTopic.get(t.id) ?? new Set<string>();
      const watchSet = watchByTopic.get(t.id) ?? new Set<string>();
      const compSet = compByTopic.get(t.id) ?? new Set<string>();
      const creatorSet = creatorsByTopic.get(t.id) ?? new Set<string>();

      let remaining = 0;
      for (const pid of availSet) {
        if (!dispSet.has(pid)) remaining++;
      }

      return {
        topicId: t.id,
        slug: t.slug,
        name: t.name,
        available: availSet.size,
        recommended: recSet.size,
        displayed: dispSet.size,
        watched: watchSet.size,
        completed: compSet.size,
        remaining,
        uniqueCreatorsShown: creatorSet.size,
        uniqueVideosShown: dispSet.size,
        exhaustionLevel: classifyExhaustion(availSet.size, remaining),
      };
    });

    const eligibleSet = new Set(eligiblePosts.map((p) => p.id));
    let totalRemaining = 0;
    for (const pid of eligibleSet) {
      if (!allDisp.has(pid)) totalRemaining++;
    }

    return {
      surface,
      userId: params.userId ?? null,
      totalAvailable: eligibleSet.size,
      totalRecommended: allRec.size,
      totalDisplayed: allDisp.size,
      totalWatched: allWatch.size,
      totalCompleted: allComp.size,
      totalRemaining,
      overallExhaustionLevel: classifyExhaustion(eligibleSet.size, totalRemaining, 10),
      topics: topicRows.sort((a, b) => b.available - a.available),
    };
  }
}
