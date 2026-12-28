import { RecommendationService } from './recommendation.service';
import { AdminAnalyticsService } from '../admin/admin-analytics.service';

function makePostRow(id: string, authorId: string, topicIds: string[], score = 1) {
  return {
    id,
    authorId,
    createdAt: new Date('2026-12-20T10:00:00.000Z'),
    likeCount: 5,
    commentCount: 1,
    shareCount: 0,
    viewCount: 50,
    score,
    postTopics: topicIds.map((topicId) => ({ topicId })),
    postHashtags: [],
  };
}

function makeRedisMock() {
  return {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    incr: jest.fn().mockResolvedValue(1),
    hgetall: jest.fn().mockResolvedValue({}),
    smembers: jest.fn().mockResolvedValue([]),
    zrevrange: jest.fn().mockResolvedValue([]),
    publish: jest.fn().mockResolvedValue(1),
  };
}

function makeBasePrismaMock() {
  return {
    recommendationConfig: { findUnique: jest.fn().mockResolvedValue(null) },
    userInterest: { findMany: jest.fn().mockResolvedValue([]) },
    userHashtagInterest: { findMany: jest.fn().mockResolvedValue([]) },
    userAuthorAffinity: { findMany: jest.fn().mockResolvedValue([]) },
    userEvent: { findMany: jest.fn().mockResolvedValue([]) },
    user: { findUnique: jest.fn().mockResolvedValue({ username: 'alice' }) },
    topic: { findMany: jest.fn().mockResolvedValue([]) },
    hashtag: { findMany: jest.fn().mockResolvedValue([]) },
    post: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    recommendationBatch: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'batch_1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    feedImpression: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    feedTrace: { create: jest.fn().mockResolvedValue({ id: 'trace_1' }) },
  };
}

describe('Content Exhaustion Detection, Continuation & Admin Tracking', () => {
  it('1. Home: detects RELATED_CONTENT_FINISHED and stops instead of mixing unrelated posts', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    prisma.userInterest.findMany.mockResolvedValue([
      { topicId: 't_sports', score: 10, longTermScore: 10, negativeScore: 0 },
    ]);
    prisma.topic.findMany.mockResolvedValue([
      { id: 't_sports', slug: 'sports', name: 'Sports' },
    ]);

    // followRows = [], interestRows = [], exploreRows = [unrelated food post], extraRelatedRows = []
    prisma.post.findMany
      .mockResolvedValueOnce([]) // interestRows
      .mockResolvedValueOnce([makePostRow('p_food_1', 'a_chef', ['t_food'])]) // exploreRows
      .mockResolvedValueOnce([]); // extraRelatedRows DB check

    // countEligibleDb(): total eligible = 3, related = 0, topic check t_sports = 0
    prisma.post.count
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_1',
      type: 'ALL',
      surface: 'HOME',
      limit: 10,
      sessionId: 'sess_1',
      excludePostIds: ['p_sports_1'],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'PAGINATION',
      batchIndex: 1,
    });

    expect(res.postIds).toEqual([]);
    expect(res.hasMore).toBe(false);
    expect(res.exhaustion.type).toBe('RELATED_CONTENT_FINISHED');
    expect(res.exhaustion.canContinueWithRemaining).toBe(true);
    expect(res.exhaustion.remainingEligibleCount).toBe(3);
    expect(res.exhaustion.message).toContain('Sports');
    expect(prisma.recommendationBatch.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          exhaustionType: 'RELATED_CONTENT_FINISHED',
          exhaustedCategory: 'Sports',
          feedSurface: 'HOME',
        }),
      }),
    );
  });

  it('2. Reels: detects RELATED_REELS_FINISHED with Reels-specific message', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    prisma.userInterest.findMany.mockResolvedValue([
      { topicId: 't_comedy', score: 8, longTermScore: 8, negativeScore: 0 },
    ]);
    prisma.topic.findMany.mockResolvedValue([
      { id: 't_comedy', slug: 'comedy', name: 'Comedy' },
    ]);
    prisma.post.findMany
      .mockResolvedValueOnce([]) // interestRows
      .mockResolvedValueOnce([makePostRow('r_travel_1', 'a_travel', ['t_travel'])]) // exploreRows
      .mockResolvedValueOnce([]); // extraRelatedRows
    prisma.post.count
      .mockResolvedValueOnce(2) // total eligible Reels
      .mockResolvedValueOnce(0) // related Comedy Reels
      .mockResolvedValueOnce(0); // topic check

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_1',
      type: 'REEL',
      surface: 'REELS',
      limit: 8,
      sessionId: 'sess_r1',
      excludePostIds: ['r_comedy_1'],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'PAGINATION',
      batchIndex: 1,
    });

    expect(res.postIds).toEqual([]);
    expect(res.exhaustion.type).toBe('RELATED_REELS_FINISHED');
    expect(res.exhaustion.message).toContain('Reels');
    expect(res.exhaustion.message).toContain('Comedy');
    expect(res.exhaustion.canContinueWithRemaining).toBe(true);
  });

  it('3. Continue with remaining loads unseen posts and records continuation outcome', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    prisma.post.findMany
      .mockResolvedValueOnce([makePostRow('p_food_1', 'a_chef', ['t_food'])]) // exploreRows
      .mockResolvedValueOnce([makePostRow('p_music_1', 'a_dj', ['t_music'])]); // expandedRows
    prisma.post.count.mockResolvedValueOnce(2);
    prisma.recommendationBatch.create.mockResolvedValueOnce({ id: 'batch_expand_1' });
    prisma.recommendationBatch.findFirst.mockResolvedValueOnce({
      configSnapshot: { _exhaustionDetails: { type: 'RELATED_CONTENT_FINISHED' } },
      exhaustionType: 'RELATED_CONTENT_FINISHED',
      exhaustionMessage: "You've viewed all eligible posts related to Sports.",
      exhaustedCategory: 'Sports',
    });

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_1',
      type: 'ALL',
      surface: 'HOME',
      limit: 10,
      sessionId: 'sess_1',
      excludePostIds: ['p_sports_1'],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'EXHAUSTION_EXPAND',
      batchIndex: 2,
      includeRemaining: true,
      exhaustionBatchId: 'batch_exhaust_1',
    });

    expect(res.postIds).toEqual(expect.arrayContaining(['p_food_1', 'p_music_1']));
    expect(res.postIds).not.toContain('p_sports_1');
    // Both remaining eligible DB posts (2/2) are included in this final batch
    expect(res.exhaustion.type).toBe('ALL_CONTENT_FINISHED');
    expect(res.exhaustion.canContinueWithRemaining).toBe(false);
    expect(res.exhaustion.remainingEligibleCount).toBe(0);
    expect(prisma.recommendationBatch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'batch_exhaust_1', userId: 'u_1' },
        data: expect.objectContaining({
          continuedStatus: 'LOADED',
          loadedAfterContinueCount: 2,
          continuedByBatchId: 'batch_expand_1',
        }),
      }),
    );
  });

  it('4. Cold-start candidate pool exhausted while more DB content exists returns CANDIDATE_POOL_EXHAUSTED', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    prisma.post.findMany.mockResolvedValueOnce([]); // exploreRows empty
    prisma.post.count.mockResolvedValueOnce(5); // 5 eligible posts still exist in DB

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_cold',
      type: 'ALL',
      surface: 'HOME',
      limit: 10,
      sessionId: 'sess_cold',
      excludePostIds: [],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'PAGINATION',
      batchIndex: 1,
    });

    expect(res.exhaustion.type).toBe('CANDIDATE_POOL_EXHAUSTED');
    expect(res.exhaustion.canContinueWithRemaining).toBe(true);
    expect(res.exhaustion.remainingEligibleCount).toBe(5);
  });

  it('5. All eligible content exhausted returns ALL_CONTENT_FINISHED with canContinueWithRemaining=false', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    prisma.post.findMany.mockResolvedValueOnce([]); // exploreRows
    prisma.post.findMany.mockResolvedValueOnce([]); // expandedRows
    prisma.post.count.mockResolvedValueOnce(0);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_1',
      type: 'REEL',
      surface: 'REELS',
      limit: 8,
      sessionId: 'sess_done',
      excludePostIds: ['r1', 'r2'],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'EXHAUSTION_EXPAND',
      batchIndex: 3,
      includeRemaining: true,
      exhaustionBatchId: 'batch_prev',
    });

    expect(res.postIds).toEqual([]);
    expect(res.exhaustion.type).toBe('ALL_CONTENT_FINISHED');
    expect(res.exhaustion.canContinueWithRemaining).toBe(false);
    expect(prisma.recommendationBatch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'batch_prev', userId: 'u_1' },
        data: expect.objectContaining({
          continuedStatus: 'EMPTY',
          loadedAfterContinueCount: 0,
        }),
      }),
    );
  });

  it('5b. Never recycles already-seen posts from Redis/IMPRESSION when continuing with remaining', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    // Only 1 remaining Reel exists in pool, and it is ALREADY in redis rec:seen
    redis.smembers.mockResolvedValueOnce(['r_already_seen']).mockResolvedValueOnce([]);
    prisma.post.findMany
      .mockResolvedValueOnce([makePostRow('r_already_seen', 'a_other', ['t_other'])]) // exploreRows
      .mockResolvedValueOnce([]); // expandedRows
    prisma.post.count.mockResolvedValueOnce(0);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_1',
      type: 'REEL',
      surface: 'REELS',
      limit: 5,
      sessionId: 'sess_seen',
      excludePostIds: ['r_rel_1'],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'EXHAUSTION_EXPAND',
      batchIndex: 2,
      includeRemaining: true,
      exhaustionBatchId: 'batch_prev_seen',
    });

    expect(res.postIds).toEqual([]);
    expect(res.exhaustion.type).toBe('ALL_CONTENT_FINISHED');
    expect(res.exhaustion.canContinueWithRemaining).toBe(false);
    expect(prisma.recommendationBatch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'batch_prev_seen', userId: 'u_1' },
        data: expect.objectContaining({
          continuedStatus: 'EMPTY',
          loadedAfterContinueCount: 0,
        }),
      }),
    );
  });

  it('6. Does not falsely report exhaustion when another related topic still has unseen content', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    prisma.userInterest.findMany.mockResolvedValue([
      { topicId: 't_sports', score: 10, longTermScore: 10, negativeScore: 0 },
      { topicId: 't_tech', score: 9, longTermScore: 9, negativeScore: 0 },
    ]);
    prisma.post.findMany
      .mockResolvedValueOnce([makePostRow('p_tech_1', 'a_dev', ['t_tech'])]) // interestRows
      .mockResolvedValueOnce([]); // exploreRows
    // 4 eligible total, 2 related total (1 more related post remains beyond p_tech_1)
    prisma.post.count.mockResolvedValueOnce(4).mockResolvedValueOnce(2);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_1',
      type: 'ALL',
      surface: 'HOME',
      limit: 10,
      sessionId: 'sess_multi',
      excludePostIds: [],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'INITIAL',
      batchIndex: 0,
    });

    expect(res.postIds).toEqual(['p_tech_1']);
    expect(res.exhaustion.type).toBe('NONE');
  });

  it('6b. Final partial batch of related Home posts returns those posts AND attaches RELATED_CONTENT_FINISHED banner info', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    prisma.userInterest.findMany.mockResolvedValue([
      { topicId: 't_education', score: 10, longTermScore: 10, negativeScore: 0 },
    ]);
    prisma.topic.findMany.mockResolvedValue([
      { id: 't_education', slug: 'education', name: 'Education' },
    ]);
    prisma.post.findMany
      .mockResolvedValueOnce([makePostRow('p_edu_last', 'a_teacher', ['t_education'])]) // interestRows (only 1 related post left)
      .mockResolvedValueOnce([]); // exploreRows
    // countEligibleDb(): total eligible = 6 (1 related + 5 unrelated), related = 1, topic check excluding batch = 0
    prisma.post.count
      .mockResolvedValueOnce(6)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_afto',
      type: 'ALL',
      surface: 'HOME',
      limit: 15,
      sessionId: 'sess_final_batch',
      excludePostIds: [],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'INITIAL',
      batchIndex: 0,
    });

    expect(res.postIds).toEqual(['p_edu_last']);
    expect(res.hasMore).toBe(false);
    expect(res.exhaustion.type).toBe('RELATED_CONTENT_FINISHED');
    expect(res.exhaustion.canContinueWithRemaining).toBe(true);
    expect(res.exhaustion.remainingEligibleCount).toBe(5);
    expect(res.exhaustion.message).toContain('Education');
  });

  it('7. Reuses existing exhaustion batchId on refresh/revisit within the same session', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    prisma.post.findMany.mockResolvedValueOnce([]); // exploreRows
    prisma.post.count.mockResolvedValueOnce(0);
    prisma.recommendationBatch.findFirst.mockResolvedValueOnce({ id: 'batch_existing' });

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_1',
      type: 'ALL',
      surface: 'HOME',
      limit: 10,
      sessionId: 'sess_same',
      excludePostIds: [],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'INITIAL',
      batchIndex: 0,
    });

    expect(res.batchId).toBe('batch_existing');
    expect(prisma.recommendationBatch.create).not.toHaveBeenCalled();
  });

  it('8. Admin analytics filters exhaustion events and computes accurate continuation stats (no PII)', async () => {
    const rows = [
      {
        id: 'b_1',
        userId: 'u_1',
        user: { id: 'u_1', username: 'sports_tester' },
        feedSurface: 'HOME',
        feedType: 'ALL',
        poolExhaustionLevel: 'CANDIDATE_POOL_LOW',
        exhaustionType: 'RELATED_CONTENT_FINISHED',
        exhaustionMessage: "You've viewed all eligible posts related to Sports.",
        exhaustedCategory: 'Sports',
        continuedAt: new Date('2026-12-26T10:05:00.000Z'),
        continuedStatus: 'LOADED',
        loadedAfterContinueCount: 6,
        continuedByBatchId: 'b_2',
        recommendedCount: 0,
        configSnapshot: { _exhaustionDetails: { remainingEligibleCount: 12, exhaustedTopics: [{ id: 't1', slug: 'sports', name: 'Sports', available: 5, remaining: 0 }] } },
        createdAt: new Date('2026-12-26T10:00:00.000Z'),
      },
      {
        id: 'b_2',
        userId: 'u_2',
        user: { id: 'u_2', username: 'reels_fan' },
        feedSurface: 'REELS',
        feedType: 'REEL',
        poolExhaustionLevel: 'CANDIDATE_POOL_LOW',
        exhaustionType: 'RELATED_REELS_FINISHED',
        exhaustionMessage: "You've watched all eligible Reels related to Comedy.",
        exhaustedCategory: 'Comedy',
        continuedAt: null,
        continuedStatus: null,
        loadedAfterContinueCount: null,
        continuedByBatchId: null,
        recommendedCount: 0,
        configSnapshot: { _exhaustionDetails: { remainingEligibleCount: 4 } },
        createdAt: new Date('2026-12-26T10:02:00.000Z'),
      },
    ];

    const prisma = {
      recommendationBatch: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue(rows),
      },
    };

    const adminService = new AdminAnalyticsService({ client: prisma } as any);
    const result = await adminService.getExhaustionAlertsFiltered({
      surface: 'ALL',
      exhaustionType: 'RELATED_CONTENT_FINISHED',
      category: 'Sports',
      user: '@sports_tester',
      from: '2026-12-25',
      to: '2026-12-27',
      page: 1,
      limit: 20,
    });

    expect(result.items).toHaveLength(2);
    expect(result.items[0].exhaustionType).toBe('RELATED_CONTENT_FINISHED');
    expect(result.items[0].continuedStatus).toBe('LOADED');
    expect(result.items[0].loadedAfterContinueCount).toBe(6);
    expect((result.items[0] as any).email).toBeUndefined();
    expect(result.summary.totalEvents).toBe(2);
    expect(result.summary.bySurface).toEqual({ HOME: 1, REELS: 1 });
    expect(result.summary.continuedCount).toBe(1);
    expect(result.summary.continueRatePct).toBe(50);
    expect(result.summary.loadedSuccessCount).toBe(1);
    expect(result.summary.loadedSuccessRatePct).toBe(100);
    expect(prisma.recommendationBatch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: expect.arrayContaining([
            { exhaustionType: 'RELATED_CONTENT_FINISHED' },
          ]),
        }),
      }),
    );
  });

  it('9. Returns hasMore=true when current pool yields exact batch size (3) but DB still has more eligible posts', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    // Cold-start user: pool returns exactly 3 unseen posts, while DB has 10 eligible posts total
    prisma.post.findMany.mockResolvedValueOnce([
      makePostRow('p1', 'a1', ['t_tech']),
      makePostRow('p2', 'a2', ['t_art']),
      makePostRow('p3', 'a3', ['t_food']),
    ]);
    prisma.post.count.mockResolvedValueOnce(10);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_cold_exact',
      type: 'ALL',
      surface: 'HOME',
      limit: 3,
      sessionId: 'sess_exact_3',
      excludePostIds: [],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'INITIAL',
      batchIndex: 0,
    });

    expect(res.postIds).toHaveLength(3);
    expect(res.exhaustion.type).toBe('NONE');
    expect(res.hasMore).toBe(true);
  });

  it('10. Falls back to DB eligible posts when Redis trendingIds window is exhausted', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    redis.zrevrange.mockResolvedValueOnce(['p_old_trend']);
    redis.smembers.mockResolvedValueOnce(['p_old_trend']).mockResolvedValueOnce([]);
    // exploreRows from trendingIds returns empty; DB fallback returns 3 fresh unseen posts
    prisma.post.findMany
      .mockResolvedValueOnce([]) // exploreRows (trendingIds)
      .mockResolvedValueOnce([
        makePostRow('p_db_1', 'a1', ['t_tech']),
        makePostRow('p_db_2', 'a2', ['t_food']),
        makePostRow('p_db_3', 'a3', ['t_comedy']),
      ]); // fallbackRows
    prisma.post.count.mockResolvedValueOnce(6);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_cold_trend',
      type: 'ALL',
      surface: 'HOME',
      limit: 3,
      sessionId: 'sess_trend_fb',
      excludePostIds: [],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'PAGINATION',
      batchIndex: 1,
    });

    expect(res.postIds).toEqual(expect.arrayContaining(['p_db_1', 'p_db_2', 'p_db_3']));
    expect(res.hasMore).toBe(true);
    expect(res.exhaustion.type).toBe('NONE');
  });

  it('11. Falls back to Postgres shortTermScore when Redis short-term vector is empty', async () => {
    const prisma = makeBasePrismaMock();
    const redis = makeRedisMock();

    // Redis short-term hash is empty (evicted/cold)
    redis.hgetall.mockResolvedValueOnce({});
    prisma.userInterest.findMany.mockResolvedValueOnce([
      { topicId: 't_comedy', score: 2, shortTermScore: 18, longTermScore: 1, negativeScore: 0 },
      { topicId: 't_sports', score: 5, shortTermScore: 0, longTermScore: 5, negativeScore: 0 },
    ]);
    prisma.post.findMany
      .mockResolvedValueOnce([
        makePostRow('p_sports', 'a_s', ['t_sports']),
        makePostRow('p_comedy', 'a_c', ['t_comedy']),
      ])
      .mockResolvedValueOnce([]);
    prisma.post.count.mockResolvedValueOnce(2).mockResolvedValueOnce(2);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.getDynamicBatch({
      userId: 'u_pg_short',
      type: 'ALL',
      surface: 'HOME',
      limit: 3,
      sessionId: 'sess_pg_short',
      excludePostIds: [],
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      triggerReason: 'INTEREST_SHIFT',
      batchIndex: 1,
    });

    expect(res.postIds[0]).toBe('p_comedy');
  });
});
