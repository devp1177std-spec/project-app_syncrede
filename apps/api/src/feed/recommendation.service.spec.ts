import { RecommendationService } from './recommendation.service';

function makePostRow(
  id: string,
  authorId: string,
  topicIds: string[],
  hashtagIds: string[] = [],
  score = 1,
) {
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
    postHashtags: hashtagIds.map((hashtagId) => ({ hashtagId })),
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

function makePrismaMock() {
  return {
    recommendationConfig: { findUnique: jest.fn().mockResolvedValue(null) },
    userInterest: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn().mockResolvedValue({}) },
    userHashtagInterest: { findMany: jest.fn().mockResolvedValue([]) },
    userAuthorAffinity: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn().mockResolvedValue({}) },
    userEvent: { findMany: jest.fn().mockResolvedValue([]) },
    user: { findUnique: jest.fn().mockResolvedValue({ username: 'afto' }) },
    topic: { findMany: jest.fn().mockResolvedValue([]) },
    hashtag: { findMany: jest.fn().mockResolvedValue([]) },
    post: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    postHashtag: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    feedImpression: {
      findMany: jest.fn().mockResolvedValue([]),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    recommendationBatch: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'batch_1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    feedTrace: { create: jest.fn().mockResolvedValue({ id: 'trace_1' }) },
    $transaction: jest.fn(async (cb: any) => (typeof cb === 'function' ? cb({
      userInterest: { upsert: jest.fn().mockResolvedValue({}) },
      userAuthorAffinity: { upsert: jest.fn().mockResolvedValue({}) },
    }) : Promise.all(cb))),
  };
}

describe('RecommendationService hardening', () => {
  it('excludes self-authored posts across all candidate sources, fallbacks, and eligible counts', async () => {
    const prisma = makePrismaMock();
    const redis = makeRedisMock();

    prisma.userInterest.findMany.mockResolvedValue([
      { topicId: 't_sports', score: 12, shortTermScore: 5, longTermScore: 15, negativeScore: 0 },
    ]);
    // Simulate DB unexpectedly returning a self post even alongside another user's post
    prisma.post.findMany
      .mockResolvedValueOnce([makePostRow('p_follow_self', 'u_me', ['t_sports'])]) // followRows
      .mockResolvedValueOnce([makePostRow('p_interest_self', 'u_me', ['t_sports'])]) // interestRows
      .mockResolvedValueOnce([
        makePostRow('p_explore_self', 'u_me', ['t_sports']),
        makePostRow('p_explore_other', 'u_other', ['t_sports']),
      ]) // exploreRows
      .mockResolvedValueOnce([makePostRow('p_expanded_self', 'u_me', ['t_sports'])]); // expandedRows

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.runRankingPipeline({
      userId: 'u_me',
      type: 'ALL',
      surface: 'HOME',
      excludedAuthorIds: new Set(['u_blocked']),
      hiddenPostIds: new Set(),
      allowedFollowingIds: ['u_me', 'u_friend'],
      pageSize: 3,
      includeRemaining: true,
    });

    // Every query must exclude u_me in authorId.notIn
    for (const call of prisma.post.findMany.mock.calls) {
      expect(call[0].where.authorId.notIn).toEqual(expect.arrayContaining(['u_me', 'u_blocked']));
    }
    // Follow query must not request u_me
    expect(prisma.post.findMany.mock.calls[0][0].where.authorId.in).toEqual(['u_friend']);
    // countEligibleDb must exclude u_me
    for (const call of prisma.post.count.mock.calls) {
      expect(call[0].where.authorId.notIn).toEqual(expect.arrayContaining(['u_me', 'u_blocked']));
    }
    // Even if DB returned self posts, defensive filter drops them
    expect(res.topRanked.map((c) => c.postId)).toEqual(['p_explore_other']);
  });

  it('rebuildUserProfile ignores self-authored posts for topic and author totals', async () => {
    const prisma = makePrismaMock();
    const redis = makeRedisMock();
    const tx = {
      userInterest: { upsert: jest.fn().mockResolvedValue({}) },
      userAuthorAffinity: { upsert: jest.fn().mockResolvedValue({}) },
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));
    prisma.userEvent.findMany.mockResolvedValue([
      {
        type: 'QUICK_SKIP',
        watchPct: 3,
        createdAt: new Date(),
        post: { authorId: 'u_me', postTopics: [{ topicId: 't_travel' }] },
      },
      {
        type: 'COMPLETION',
        watchPct: 100,
        createdAt: new Date(),
        post: { authorId: 'u_other', postTopics: [{ topicId: 't_sports' }] },
      },
    ]);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.rebuildUserProfile('u_me');
    expect(res).toEqual({ topicsUpdated: 1, authorsUpdated: 1 });
    expect(tx.userInterest.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_topicId: { userId: 'u_me', topicId: 't_sports' } },
      }),
    );
    expect(tx.userAuthorAffinity.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_authorId: { userId: 'u_me', authorId: 'u_other' } },
      }),
    );
  });

  it('recovers seen post IDs from DB userEvent + feedImpression when Redis seen set expires', async () => {
    const prisma = makePrismaMock();
    const redis = makeRedisMock();
    // Simulate Redis TTL expired
    redis.smembers.mockResolvedValue([]);
    // recentEvents (take 50) contains only newer PLAYBACK_START events (no IMPRESSION)
    prisma.userEvent.findMany
      .mockResolvedValueOnce(
        Array.from({ length: 50 }, (_, i) => ({
          id: `ev_${i}`,
          postId: `p_new_${i}`,
          type: 'PLAYBACK_START',
        })),
      )
      // seenEventRows (dedicated seen-history query) recovers consumed posts
      .mockResolvedValueOnce([{ postId: 'p_seen_via_skip' }]);
    prisma.feedImpression.findMany.mockResolvedValueOnce([
      { postId: 'p_seen_via_impression' },
    ]);
    prisma.post.findMany.mockResolvedValueOnce([
      makePostRow('p_seen_via_skip', 'u_a', ['t_tech']),
      makePostRow('p_seen_via_impression', 'u_b', ['t_tech']),
      makePostRow('p_fresh', 'u_c', ['t_tech']),
    ]);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.runRankingPipeline({
      userId: 'u_me',
      type: 'ALL',
      surface: 'HOME',
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      pageSize: 5,
    });

    expect(res.topRanked.map((c) => c.postId)).toEqual(['p_fresh']);
  });

  it('prevents negative-net topics with positive shortTermScore or stale longTermScore from entering positiveTopicIds', async () => {
    const prisma = makePrismaMock();
    const redis = makeRedisMock();
    // Comedy has net -9.76 despite positive longTermScore (14.06) and tiny positive shortTermScore (0.1451)
    prisma.userInterest.findMany.mockResolvedValue([
      { topicId: 't_sports', score: 44.35, shortTermScore: 28.59, longTermScore: 58.2, negativeScore: 6.96 },
      { topicId: 't_comedy', score: -9.76, shortTermScore: 0.1451, longTermScore: 14.06, negativeScore: 37.9 },
      { topicId: 't_travel', score: -22.22, shortTermScore: -1.32, longTermScore: 17.19, negativeScore: 65.87 },
    ]);
    prisma.post.findMany
      .mockResolvedValueOnce([makePostRow('p_sports', 'u_a', ['t_sports'])]) // interestRows
      .mockResolvedValueOnce([makePostRow('p_comedy', 'u_b', ['t_comedy'])]); // exploreRows

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.runRankingPipeline({
      userId: 'u_me',
      type: 'ALL',
      surface: 'HOME',
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      pageSize: 5,
    });

    const interestWhere = prisma.post.findMany.mock.calls[0][0].where;
    const topicFilter = interestWhere.OR[0].postTopics.some.topicId.in;
    expect(topicFilter).toEqual(['t_sports']);
    expect(topicFilter).not.toContain('t_comedy');
    expect(topicFilter).not.toContain('t_travel');
    // Unrelated/negative comedy post is filtered out of related-mode results
    expect(res.topRanked.map((c) => c.postId)).toEqual(['p_sports']);
  });

  it('filters Reels-only hashtags like #reels out of HOME while keeping cross-surface hashtags and REELS intact', async () => {
    const prisma = makePrismaMock();
    const redis = makeRedisMock();
    prisma.userHashtagInterest.findMany.mockResolvedValue([
      { hashtagId: 'h_reels', score: 47.88, shortTermScore: 36.17, longTermScore: 61.86, negativeScore: 9.98 },
      { hashtagId: 'h_basketball', score: 12.85, shortTermScore: 8.26, longTermScore: 16.85, negativeScore: 1.99 },
      { hashtagId: 'h_reel_only_tag', score: 8.0, shortTermScore: 4.0, longTermScore: 10.0, negativeScore: 0 },
    ]);
    prisma.hashtag.findMany.mockResolvedValue([
      { id: 'h_reels', tag: 'reels' },
      { id: 'h_basketball', tag: 'basketball' },
      { id: 'h_reel_only_tag', tag: 'verticaldance' },
    ]);
    prisma.postHashtag.findMany.mockResolvedValue([{ hashtagId: 'h_basketball' }]);
    prisma.post.findMany.mockResolvedValueOnce([
      makePostRow('p_bball', 'u_other', ['t_sports'], ['h_basketball']),
    ]);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const homeRes = await svc.runRankingPipeline({
      userId: 'u_me',
      type: 'ALL',
      surface: 'HOME',
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      pageSize: 3,
    });

    const homeHashFilter =
      prisma.post.findMany.mock.calls[0][0].where.OR[0].postHashtags.some.hashtagId.in;
    expect(homeHashFilter).toEqual(['h_basketball']);
    expect(homeHashFilter).not.toContain('h_reels');
    expect(homeHashFilter).not.toContain('h_reel_only_tag');
    expect(homeRes.topRanked.map((c) => c.postId)).toEqual(['p_bball']);

    // On REELS, #reels remains eligible
    prisma.post.findMany.mockReset().mockResolvedValue([]);
    prisma.post.findMany.mockResolvedValueOnce([
      makePostRow('r_1', 'u_other', ['t_sports'], ['h_reels']),
    ]);
    await svc.runRankingPipeline({
      userId: 'u_me',
      type: 'REEL',
      surface: 'REELS',
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      pageSize: 8,
    });
    const reelsHashFilter =
      prisma.post.findMany.mock.calls[0][0].where.OR[0].postHashtags.some.hashtagId.in;
    expect(reelsHashFilter).toEqual(
      expect.arrayContaining(['h_reels', 'h_basketball', 'h_reel_only_tag']),
    );
  });

  it('excludes negative topics from exhaustion, verifies >8 topics in DB, and orders exhaustedCategory by strongest affinity', async () => {
    const prisma = makePrismaMock();
    const redis = makeRedisMock();
    const positiveTopics = Array.from({ length: 9 }, (_, i) => ({
      topicId: `t_pos_${i}`,
      score: i === 8 ? 50 : 10 - i * 0.5,
      shortTermScore: i === 8 ? 30 : 2,
      longTermScore: i === 8 ? 50 : 10,
      negativeScore: 0,
    }));
    const negativeTopic = {
      topicId: 't_hated',
      score: -22.22,
      shortTermScore: -1.32,
      longTermScore: 17.19,
      negativeScore: 65.87,
    };
    prisma.userInterest.findMany.mockResolvedValue([...positiveTopics, negativeTopic]);
    prisma.topic.findMany.mockResolvedValue(
      positiveTopics.map((t, i) => ({
        id: t.topicId,
        slug: `topic-${i}`,
        name: i === 8 ? 'StrongestTopic' : `Topic ${i}`,
      })),
    );
    // Remaining mode pool returns a post tagged with t_hated — it must NOT pollute exhaustedTopics
    prisma.post.findMany
      .mockResolvedValueOnce([]) // interestRows
      .mockResolvedValueOnce([makePostRow('p_hated_1', 'u_other', ['t_hated'])]) // exploreRows
      .mockResolvedValueOnce([]); // expandedRows

    // countEligibleDb() calls:
    // 1. total eligible = 1 (the final post being returned)
    // 2. related eligible = 0
    // 3..11. ALL 9 positive topics checked (none skipped by slice(0, 8))
    prisma.post.count.mockResolvedValue(0);
    prisma.post.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.runRankingPipeline({
      userId: 'u_me',
      type: 'ALL',
      surface: 'HOME',
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      pageSize: 3,
      includeRemaining: false,
    });

    // 2 base counts + all 9 positive topics verified = 11 calls
    expect(prisma.post.count).toHaveBeenCalledTimes(11);
    const exTopics = res.exhaustionDetails.exhaustedTopics.map((t) => t.name);
    expect(exTopics).not.toContain('t_hated');
    // Strongest affinity topic (score 50) must be exhaustedCategory, not arbitrary DB order
    expect(res.exhaustionDetails.exhaustedCategory).toBe('StrongestTopic');
    expect(exTopics[0]).toBe('StrongestTopic');

    // In remaining mode ALL_CONTENT_FINISHED, exhaustedCategory should be "All posts"
    prisma.post.count.mockReset().mockResolvedValue(0);
    prisma.post.findMany.mockReset().mockResolvedValue([]);
    const remRes = await svc.runRankingPipeline({
      userId: 'u_me',
      type: 'ALL',
      surface: 'HOME',
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      pageSize: 3,
      includeRemaining: true,
    });
    expect(remRes.exhaustionDetails.type).toBe('ALL_CONTENT_FINISHED');
    expect(remRes.exhaustionDetails.exhaustedCategory).toBe('All posts');
  });

  it('includeSeen allows re-browsing previously seen non-self posts while excluding self posts and current excludePostIds', async () => {
    const prisma = makePrismaMock();
    const redis = makeRedisMock();
    redis.smembers.mockResolvedValue(['p_seen_other_1', 'p_seen_other_2', 'p_seen_self']);
    prisma.userEvent.findMany
      .mockResolvedValueOnce([]) // recentEvents
      .mockResolvedValueOnce([{ postId: 'p_seen_other_1' }]); // seenEventRows
    prisma.feedImpression.findMany.mockResolvedValueOnce([{ postId: 'p_seen_other_2' }]);
    prisma.post.findMany.mockResolvedValueOnce([
      makePostRow('p_seen_other_1', 'u_a', ['t_sports']),
      makePostRow('p_seen_other_2', 'u_b', ['t_sports']),
      makePostRow('p_already_shown_now', 'u_c', ['t_sports']),
      makePostRow('p_seen_self', 'u_me', ['t_sports']),
    ]);
    prisma.post.count.mockResolvedValue(2);

    const svc = new RecommendationService({ client: prisma } as any, redis as any);
    const res = await svc.runRankingPipeline({
      userId: 'u_me',
      type: 'ALL',
      surface: 'HOME',
      excludePostIds: new Set(['p_already_shown_now']),
      excludedAuthorIds: new Set(),
      hiddenPostIds: new Set(),
      allowedFollowingIds: [],
      pageSize: 3,
      includeSeen: true,
    });

    expect(res.topRanked.map((c) => c.postId)).toEqual(
      expect.arrayContaining(['p_seen_other_1', 'p_seen_other_2']),
    );
    expect(res.topRanked.map((c) => c.postId)).not.toContain('p_seen_self');
    expect(res.topRanked.map((c) => c.postId)).not.toContain('p_already_shown_now');
  });
});
