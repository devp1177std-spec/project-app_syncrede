import { PrismaClient } from '@prisma/client';

const DEFAULT_HOME_CONFIG = {
  eventWeights: {
    watchOver50: 1,
    completion: 3,
    replay: 3.5,
    like: 3,
    unlike: -1.5,
    comment: 5,
    save: 6,
    unsave: -2.5,
    share: 6,
    followFromPost: 3,
    unfollow: -4,
    profileView: 0.8,
    hashtagClick: 2.5,
    topicClick: 2.5,
    searchClick: 2,
    quickSkip: -1,
    notInterested: -8,
    reportContent: -10,
  },
  rankingWeights: {
    interestMatch: 0.25,
    hashtagMatch: 0.08,
    authorAffinity: 0.22,
    recency: 0.20,
    engagementRate: 0.15,
    isFollowing: 0.10,
    negativePenalty: 0.35,
  },
  halfLifeDays: 14,
  recencyHalfLifeHours: 72,
  shortTermWeight: 0.35,
  shortTermHalfLifeMinutes: 90,
  maxPerAuthorPerPage: 2,
  explorationRatio: 0.12,
  candidatePoolSize: 500,
  rerankThreshold: 3,
  rerankDebounceMs: 4000,
};

const DEFAULT_REELS_CONFIG = {
  eventWeights: {
    watchOver50: 1.5,
    completion: 4,
    replay: 5,
    like: 3,
    unlike: -1.5,
    comment: 5,
    save: 6,
    unsave: -2.5,
    share: 6,
    followFromPost: 3,
    unfollow: -4,
    profileView: 0.8,
    hashtagClick: 2.5,
    topicClick: 2.5,
    searchClick: 2,
    quickSkip: -1.8,
    notInterested: -8,
    reportContent: -10,
  },
  rankingWeights: {
    interestMatch: 0.30,
    hashtagMatch: 0.12,
    authorAffinity: 0.18,
    recency: 0.12,
    engagementRate: 0.20,
    isFollowing: 0.08,
    negativePenalty: 0.45,
  },
  halfLifeDays: 7,
  recencyHalfLifeHours: 36,
  shortTermWeight: 0.55,
  shortTermHalfLifeMinutes: 45,
  maxPerAuthorPerPage: 2,
  explorationRatio: 0.18,
  candidatePoolSize: 500,
  rerankThreshold: 2.5,
  rerankDebounceMs: 4000,
};

/**
 * Seeds independent `home` and `reels` RecommendationConfig rows (preserving any
 * existing admin-edited values on re-run) and backfills initial `Post.score` values
 * using time-decayed engagement velocity so trending pools are immediately usable.
 */
async function main() {
  const prisma = new PrismaClient();
  try {
    // 1. Seed `home` config (preferring merged existing `default` weights if present)
    const existingHome = await prisma.recommendationConfig.findUnique({ where: { id: 'home' } });
    if (!existingHome) {
      const existingDefault = await prisma.recommendationConfig.findUnique({ where: { id: 'default' } });
      const mergedHome =
        existingDefault && existingDefault.config && typeof existingDefault.config === 'object'
          ? {
              ...DEFAULT_HOME_CONFIG,
              ...existingDefault.config,
              eventWeights: {
                ...DEFAULT_HOME_CONFIG.eventWeights,
                ...(existingDefault.config.eventWeights || {}),
              },
              rankingWeights: {
                ...DEFAULT_HOME_CONFIG.rankingWeights,
                ...(existingDefault.config.rankingWeights || {}),
              },
            }
          : DEFAULT_HOME_CONFIG;

      await prisma.recommendationConfig.create({
        data: {
          id: 'home',
          version: existingDefault?.version ?? 1,
          config: mergedHome,
          updatedBy: 'system-seed',
        },
      });
      console.log('Seeded recommendation config: id="home"');
    } else {
      console.log(`Preserved existing recommendation config: id="home" (v${existingHome.version})`);
    }

    // 2. Seed `reels` config independently
    const existingReels = await prisma.recommendationConfig.findUnique({ where: { id: 'reels' } });
    if (!existingReels) {
      await prisma.recommendationConfig.create({
        data: {
          id: 'reels',
          version: 1,
          config: DEFAULT_REELS_CONFIG,
          updatedBy: 'system-seed',
        },
      });
      console.log('Seeded recommendation config: id="reels"');
    } else {
      console.log(`Preserved existing recommendation config: id="reels" (v${existingReels.version})`);
    }

    // 3. Backfill initial Post.score (time-decayed engagement score)
    const posts = await prisma.post.findMany({
      where: { deletedAt: null, processingStatus: 'READY' },
      select: {
        id: true,
        type: true,
        likeCount: true,
        commentCount: true,
        shareCount: true,
        viewCount: true,
        createdAt: true,
      },
    });

    const now = Date.now();
    let updatedPosts = 0;

    for (const post of posts) {
      const ageHours = Math.max(0, (now - post.createdAt.getTime()) / (1000 * 60 * 60));
      const halfLifeHours = post.type === 'REEL' ? 36 : 72;
      const decay = Math.pow(0.5, ageHours / halfLifeHours);
      const rawEngagement =
        post.likeCount * 1 +
        post.commentCount * 2 +
        post.shareCount * 3 +
        Math.log1p(Math.max(0, post.viewCount)) * 0.5;
      const score = Number(((rawEngagement + 0.5) * decay).toFixed(4));

      await prisma.post.update({
        where: { id: post.id },
        data: { score },
      });
      updatedPosts++;
    }

    // 4. Report current state summary
    const [configs, userEventsCount, dailyMetricsCount] = await Promise.all([
      prisma.recommendationConfig.findMany({ select: { id: true, version: true } }),
      prisma.userEvent.count(),
      prisma.dailyRecommendationMetric.count(),
    ]);

    console.log(
      JSON.stringify(
        {
          configs,
          postsScored: updatedPosts,
          userEventsCount,
          dailyMetricsCount,
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Failed to seed recommendation configs:', err);
  process.exit(1);
});
