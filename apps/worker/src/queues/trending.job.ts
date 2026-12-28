import type { PrismaClient } from '@prisma/client';
import type Redis from 'ioredis';

const TRENDING_TTL_SEC = 15 * 60; // 15 minutes

/**
 * Computes time-decayed trending & engagement velocity scores for all READY posts
 * and populates Redis ZSETs (`rec:trending:HOME`, `rec:trending:REELS`, and per-topic ZSETs).
 */
export async function recomputeTrendingScores(
  prisma: PrismaClient,
  redis: Redis | null,
): Promise<{ postsUpdated: number; homePoolSize: number; reelsPoolSize: number }> {
  const now = Date.now();
  const window24h = new Date(now - 24 * 60 * 60 * 1000);

  const [posts, recentEvents] = await Promise.all([
    prisma.post.findMany({
      where: { deletedAt: null, processingStatus: 'READY' },
      select: {
        id: true,
        type: true,
        visibility: true,
        likeCount: true,
        commentCount: true,
        shareCount: true,
        viewCount: true,
        createdAt: true,
        author: { select: { isPrivate: true } },
        postTopics: { select: { topicId: true } },
      },
      take: 3000,
    }),
    prisma.userEvent.groupBy({
      by: ['postId', 'type'],
      where: {
        createdAt: { gte: window24h },
        postId: { not: null },
        type: { in: ['COMPLETION', 'REPLAY', 'SHARE', 'SAVE', 'LIKE', 'QUICK_SKIP', 'NOT_INTERESTED'] },
      },
      _count: { _all: true },
    }),
  ]);

  const velocityByPost = new Map<string, number>();
  for (const row of recentEvents) {
    if (!row.postId) continue;
    const c = row._count._all;
    const cur = velocityByPost.get(row.postId) ?? 0;
    let delta = 0;
    switch (row.type) {
      case 'COMPLETION':
        delta = c * 2.5;
        break;
      case 'REPLAY':
        delta = c * 4.0;
        break;
      case 'SHARE':
        delta = c * 4.0;
        break;
      case 'SAVE':
        delta = c * 3.5;
        break;
      case 'LIKE':
        delta = c * 1.5;
        break;
      case 'QUICK_SKIP':
        delta = c * -1.0;
        break;
      case 'NOT_INTERESTED':
        delta = c * -5.0;
        break;
    }
    velocityByPost.set(row.postId, cur + delta);
  }

  const homeMembers: Array<{ score: number; id: string }> = [];
  const reelsMembers: Array<{ score: number; id: string }> = [];
  const topicPools = new Map<string, Array<{ score: number; id: string }>>();

  const updates: Array<{ id: string; score: number }> = [];

  for (const post of posts) {
    const isReel = post.type === 'REEL';
    const ageHours = Math.max(0, (now - post.createdAt.getTime()) / 3_600_000);
    const halfLifeHours = isReel ? 36 : 72;
    const decay = Math.pow(0.5, ageHours / halfLifeHours);

    const baseEng =
      post.likeCount * 1 +
      post.commentCount * 2 +
      post.shareCount * 3 +
      Math.log1p(Math.max(0, post.viewCount)) * 0.5;
    const velocity = velocityByPost.get(post.id) ?? 0;
    const score = Number(Math.max(0, (baseEng + velocity + 0.5) * decay).toFixed(4));

    updates.push({ id: post.id, score });

    if (post.visibility === 'PUBLIC' && !post.author?.isPrivate) {
      if (isReel) {
        reelsMembers.push({ score, id: post.id });
      } else {
        homeMembers.push({ score, id: post.id });
      }
      const surf = isReel ? 'REELS' : 'HOME';
      for (const pt of post.postTopics) {
        const key = `${pt.topicId}:${surf}`;
        const list = topicPools.get(key) ?? [];
        list.push({ score, id: post.id });
        topicPools.set(key, list);
      }
    }
  }

  // Batch DB updates in chunks of 50 to avoid long transactions
  for (let i = 0; i < updates.length; i += 50) {
    const chunk = updates.slice(i, i + 50);
    await prisma.$transaction(
      chunk.map((u) =>
        prisma.post.update({
          where: { id: u.id },
          data: { score: u.score },
        }),
      ),
    );
  }

  if (redis) {
    const writeZset = async (key: string, items: Array<{ score: number; id: string }>) => {
      if (items.length === 0) return;
      const tmpKey = `${key}:tmp`;
      const args: Array<string | number> = [];
      for (const item of items) {
        args.push(item.score, item.id);
      }
      await redis.del(tmpKey).catch(() => {});
      await redis.zadd(tmpKey, ...args);
      await redis.rename(tmpKey, key);
      await redis.expire(key, TRENDING_TTL_SEC);
    };

    await writeZset('rec:trending:HOME', homeMembers).catch(() => {});
    await writeZset('rec:trending:REELS', reelsMembers).catch(() => {});
    for (const [topicSurf, list] of topicPools.entries()) {
      await writeZset(`rec:trending:topic:${topicSurf}`, list).catch(() => {});
    }
  }

  return {
    postsUpdated: updates.length,
    homePoolSize: homeMembers.length,
    reelsPoolSize: reelsMembers.length,
  };
}
