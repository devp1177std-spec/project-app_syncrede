import {
  cloneDefaultConfig,
  cloneHomeDefaultConfig,
  cloneReelsDefaultConfig,
  computeEffectiveInterestScore,
  computeEventWeight,
  computeTimeDecay,
  rankAndDiversifyCandidates,
  scoreCandidatePost,
  type RankablePostCandidate,
  type UserRankingProfile,
} from './ranking.engine';

describe('Ranking Engine (Phase 4)', () => {
  const config = cloneDefaultConfig();
  const now = new Date('2026-12-25T12:00:00Z');

  it('halves activity weight every 14 days', () => {
    expect(computeTimeDecay(0, 14)).toBeCloseTo(1, 5);
    expect(computeTimeDecay(14, 14)).toBeCloseTo(0.5, 5);
    expect(computeTimeDecay(28, 14)).toBeCloseTo(0.25, 5);
  });

  it('computes starting event weights accurately', () => {
    expect(computeEventWeight('WATCH_PROGRESS', 60, config)).toBe(1);
    expect(computeEventWeight('WATCH_PROGRESS', 20, config)).toBe(0);
    expect(computeEventWeight('COMPLETION', 100, config)).toBe(3);
    expect(computeEventWeight('LIKE', null, config)).toBe(3);
    expect(computeEventWeight('COMMENT', null, config)).toBe(5);
    expect(computeEventWeight('SAVE', null, config)).toBe(6);
    expect(computeEventWeight('SHARE', null, config)).toBe(6);
    expect(computeEventWeight('QUICK_SKIP', null, config)).toBe(-1);
    expect(computeEventWeight('NOT_INTERESTED', null, config)).toBe(-8);
  });

  it('ranks sports posts higher for a sports-interested user and food posts higher for a food user', () => {
    const sportsPost: RankablePostCandidate = {
      id: 'post_sports',
      authorId: 'a_sports',
      topicIds: ['t_sports'],
      createdAt: new Date(now.getTime() - 2 * 3600 * 1000),
      likeCount: 10,
      commentCount: 2,
      shareCount: 1,
      viewCount: 100,
    };
    const foodPost: RankablePostCandidate = {
      id: 'post_food',
      authorId: 'a_food',
      topicIds: ['t_food'],
      createdAt: new Date(now.getTime() - 2 * 3600 * 1000),
      likeCount: 10,
      commentCount: 2,
      shareCount: 1,
      viewCount: 100,
    };

    const sportsProfile: UserRankingProfile = {
      topicScores: new Map([['t_sports', 25], ['t_food', -5]]),
      authorScores: new Map(),
      followingIds: new Set(),
      seenPostIds: new Set(),
    };
    const foodProfile: UserRankingProfile = {
      topicScores: new Map([['t_food', 25], ['t_sports', -5]]),
      authorScores: new Map(),
      followingIds: new Set(),
      seenPostIds: new Set(),
    };

    const sportsScore = scoreCandidatePost(sportsPost, sportsProfile, config, now);
    const foodForSportsUser = scoreCandidatePost(foodPost, sportsProfile, config, now);
    expect(sportsScore.score).toBeGreaterThan(foodForSportsUser.score);

    const foodScore = scoreCandidatePost(foodPost, foodProfile, config, now);
    const sportsForFoodUser = scoreCandidatePost(sportsPost, foodProfile, config, now);
    expect(foodScore.score).toBeGreaterThan(sportsForFoodUser.score);
  });

  it('limits each author to at most 2 posts per page and avoids seen posts', () => {
    const candidates: RankablePostCandidate[] = [
      // 4 posts from same author (should cap at 2 on page 1)
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `same_author_${i}`,
        authorId: 'author_spam',
        topicIds: ['t_sports'],
        createdAt: new Date(now.getTime() - i * 1000),
        likeCount: 50,
        commentCount: 10,
        shareCount: 5,
        viewCount: 100,
      })),
      // Seen post should be excluded when unseen posts exist
      {
        id: 'seen_post',
        authorId: 'author_seen',
        topicIds: ['t_sports'],
        createdAt: now,
        likeCount: 100,
        commentCount: 20,
        shareCount: 10,
        viewCount: 100,
      },
      // Fresh other authors
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `other_${i}`,
        authorId: `author_${i}`,
        topicIds: ['t_sports'],
        createdAt: new Date(now.getTime() - (i + 1) * 60000),
        likeCount: 5,
        commentCount: 1,
        shareCount: 0,
        viewCount: 5,
      })),
    ];

    const profile: UserRankingProfile = {
      topicScores: new Map([['t_sports', 10]]),
      authorScores: new Map(),
      followingIds: new Set(),
      seenPostIds: new Set(['seen_post']),
    };

    const ranked = rankAndDiversifyCandidates(candidates, profile, config, 10, now);
    const firstPage = ranked.slice(0, 10);

    expect(firstPage.some((p) => p.postId === 'seen_post')).toBe(false);
    const spamAuthorCount = firstPage.filter((p) => p.authorId === 'author_spam').length;
    expect(spamAuthorCount).toBeLessThanOrEqual(2);
  });

  it('adapts rankings when short-term interest shifts from tech to comedy (Reels vs Home weights)', () => {
    const reelsCfg = cloneReelsDefaultConfig();
    const homeCfg = cloneHomeDefaultConfig();
    expect(reelsCfg.shortTermWeight).toBeGreaterThan(homeCfg.shortTermWeight!);
    expect(reelsCfg.recencyHalfLifeHours).toBeLessThan(homeCfg.recencyHalfLifeHours!);

    const techPost: RankablePostCandidate = {
      id: 'p_tech',
      authorId: 'a1',
      topicIds: ['t_tech'],
      hashtagIds: ['h_ai'],
      createdAt: new Date(now.getTime() - 3 * 3600 * 1000),
      likeCount: 10,
      commentCount: 2,
      shareCount: 1,
      viewCount: 100,
    };
    const comedyPost: RankablePostCandidate = {
      id: 'p_comedy',
      authorId: 'a2',
      topicIds: ['t_comedy'],
      hashtagIds: ['h_funny'],
      createdAt: new Date(now.getTime() - 3 * 3600 * 1000),
      likeCount: 10,
      commentCount: 2,
      shareCount: 1,
      viewCount: 100,
    };

    const pivotingProfile: UserRankingProfile = {
      topicScores: new Map([['t_tech', 8], ['t_comedy', 1]]),
      shortTermTopicScores: new Map([['t_comedy', 25], ['t_tech', 0]]),
      hashtagScores: new Map([['h_funny', 10]]),
      authorScores: new Map(),
      followingIds: new Set(),
      seenPostIds: new Set(),
    };

    const comedyReels = scoreCandidatePost(comedyPost, pivotingProfile, reelsCfg, now);
    const techReels = scoreCandidatePost(techPost, pivotingProfile, reelsCfg, now);
    expect(comedyReels.score).toBeGreaterThan(techReels.score);
  });

  it('applies subtractive negative penalties for repeatedly skipped/hidden topics', () => {
    const reelsCfg = cloneReelsDefaultConfig();
    const skippedTopicPost: RankablePostCandidate = {
      id: 'p_skip',
      authorId: 'a1',
      topicIds: ['t_fitness'],
      createdAt: now,
      likeCount: 10,
      commentCount: 1,
      shareCount: 1,
      viewCount: 50,
    };

    const cleanScore = scoreCandidatePost(
      skippedTopicPost,
      { topicScores: new Map(), authorScores: new Map(), followingIds: new Set(), seenPostIds: new Set() },
      reelsCfg,
      now,
    );
    const penalizedScore = scoreCandidatePost(
      skippedTopicPost,
      {
        topicScores: new Map(),
        negativeTopicScores: new Map([['t_fitness', 15]]),
        authorScores: new Map(),
        followingIds: new Set(),
        seenPostIds: new Set(),
      },
      reelsCfg,
      now,
    );

    expect(penalizedScore.score).toBeLessThan(cleanScore.score);
    expect(penalizedScore.breakdown.negativePenalty).toBeGreaterThan(0);
  });

  it('adds periodic exploration on small batches (size 3) without altering default weights', () => {
    const homeCfg = cloneHomeDefaultConfig();
    const highViewPopular = Array.from({ length: 4 }, (_, i) => ({
      id: `pop_${i}`,
      authorId: `a_pop_${i}`,
      topicIds: ['t_tech'],
      createdAt: new Date(now.getTime() - i * 3600 * 1000),
      likeCount: 50,
      commentCount: 10,
      shareCount: 5,
      viewCount: 500,
    }));
    const freshExploration: RankablePostCandidate = {
      id: 'exp_new_creator',
      authorId: 'a_new',
      topicIds: ['t_art'],
      createdAt: new Date(now.getTime() - 1000),
      likeCount: 0,
      commentCount: 0,
      shareCount: 0,
      viewCount: 5,
    };
    const candidates = [...highViewPopular, freshExploration];

    const baseProfile = {
      topicScores: new Map([['t_tech', 20]]),
      authorScores: new Map(),
      followingIds: new Set<string>(),
      seenPostIds: new Set<string>(),
    };

    const batch0 = rankAndDiversifyCandidates(
      candidates,
      { ...baseProfile, batchIndex: 0 },
      homeCfg,
      3,
      now,
    ).slice(0, 3);
    const batch2 = rankAndDiversifyCandidates(
      candidates,
      { ...baseProfile, batchIndex: 2 },
      homeCfg,
      3,
      now,
    ).slice(0, 3);

    expect(batch0.some((c) => c.postId === 'exp_new_creator')).toBe(false);
    expect(batch2.some((c) => c.postId === 'exp_new_creator')).toBe(true);
    expect(batch2).toHaveLength(3);
  });

  it('rotates authors across small batches using recentAuthorCounts while preserving full batch size', () => {
    const homeCfg = cloneHomeDefaultConfig();
    const candidates: RankablePostCandidate[] = [
      { id: 'a1', authorId: 'author_recent', topicIds: ['t_tech'], createdAt: now, likeCount: 80, commentCount: 10, shareCount: 5, viewCount: 100 },
      { id: 'a2', authorId: 'author_recent', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 1000), likeCount: 75, commentCount: 9, shareCount: 4, viewCount: 100 },
      { id: 'b1', authorId: 'author_b', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 2000), likeCount: 20, commentCount: 2, shareCount: 1, viewCount: 100 },
      { id: 'c1', authorId: 'author_c', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 3000), likeCount: 15, commentCount: 1, shareCount: 0, viewCount: 100 },
    ];

    const ranked = rankAndDiversifyCandidates(
      candidates,
      {
        topicScores: new Map([['t_tech', 10]]),
        authorScores: new Map(),
        followingIds: new Set(),
        seenPostIds: new Set(),
        recentAuthorCounts: new Map([['author_recent', 2]]),
        batchIndex: 1,
      },
      homeCfg,
      3,
      now,
    ).slice(0, 3);

    expect(ranked.map((r) => r.authorId)).toEqual(['author_b', 'author_c', 'author_recent']);
  });

  it('keeps distinct authors when draining multiple deferred recent-author candidates and prefers fresh authors in exploration', () => {
    const homeCfg = cloneHomeDefaultConfig();
    const candidates: RankablePostCandidate[] = [
      { id: 'a1', authorId: 'author_a', topicIds: ['t_tech'], createdAt: now, likeCount: 90, commentCount: 10, shareCount: 5, viewCount: 200 },
      { id: 'a2', authorId: 'author_a', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 1000), likeCount: 85, commentCount: 9, shareCount: 4, viewCount: 200 },
      { id: 'b1', authorId: 'author_b', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 2000), likeCount: 70, commentCount: 5, shareCount: 2, viewCount: 200 },
      { id: 'c1', authorId: 'author_c', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 3000), likeCount: 20, commentCount: 1, shareCount: 0, viewCount: 200 },
    ];

    const drained = rankAndDiversifyCandidates(
      candidates,
      {
        topicScores: new Map([['t_tech', 10]]),
        authorScores: new Map(),
        followingIds: new Set(),
        seenPostIds: new Set(),
        recentAuthorCounts: new Map([['author_a', 1], ['author_b', 1]]),
        batchIndex: 1,
      },
      homeCfg,
      3,
      now,
    ).slice(0, 3);

    expect(drained.map((r) => r.authorId)).toEqual(['author_c', 'author_a', 'author_b']);

    // Exploration slot on batchIndex=2 prefers fresh creator over recently-shown low-view creator
    const expCandidates: RankablePostCandidate[] = [
      { id: 'pop_1', authorId: 'p1', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 10000), likeCount: 50, commentCount: 10, shareCount: 5, viewCount: 500 },
      { id: 'pop_2', authorId: 'p2', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 11000), likeCount: 45, commentCount: 9, shareCount: 4, viewCount: 500 },
      { id: 'recent_low', authorId: 'author_recent', topicIds: ['t_tech'], createdAt: now, likeCount: 0, commentCount: 0, shareCount: 0, viewCount: 5 },
      { id: 'fresh_low', authorId: 'author_fresh', topicIds: ['t_art'], createdAt: new Date(now.getTime() - 2000), likeCount: 0, commentCount: 0, shareCount: 0, viewCount: 5 },
    ];

    const expBatch = rankAndDiversifyCandidates(
      expCandidates,
      {
        topicScores: new Map([['t_tech', 20]]),
        authorScores: new Map(),
        followingIds: new Set(),
        seenPostIds: new Set(),
        recentAuthorCounts: new Map([['author_recent', 1]]),
        batchIndex: 2,
      },
      homeCfg,
      3,
      now,
    ).slice(0, 3);

    expect(expBatch.some((c) => c.postId === 'fresh_low')).toBe(true);
    expect(expBatch.some((c) => c.postId === 'recent_low')).toBe(false);
  });

  it('computes net interest scores consistently so stale longTermScore cannot override negativeScore', () => {
    const netTravel = computeEffectiveInterestScore(
      { score: -22.2236, shortTermScore: -1.3194, longTermScore: 17.1857, negativeScore: 65.8651 },
      0.35,
    );
    const netComedy = computeEffectiveInterestScore(
      { score: -9.7592, shortTermScore: 0.1451, longTermScore: 14.0597, negativeScore: 37.8976 },
      0.35,
    );
    const netSports = computeEffectiveInterestScore(
      { score: 44.3549, shortTermScore: 28.5897, longTermScore: 58.1963, negativeScore: 6.9581 },
      0.35,
    );

    expect(netTravel).toBeLessThan(0);
    expect(netTravel).toBeCloseTo(-22.22, 1);
    expect(netComedy).toBeLessThan(0);
    expect(netComedy).toBeCloseTo(-9.76, 1);
    expect(netSports).toBeGreaterThan(0);
    expect(netSports).toBeCloseTo(44.35, 1);

    const homeCfg = cloneHomeDefaultConfig();
    const travelPost: RankablePostCandidate = {
      id: 'p_travel',
      authorId: 'a_travel',
      topicIds: ['t_travel'],
      createdAt: now,
      likeCount: 10,
      commentCount: 1,
      shareCount: 0,
      viewCount: 50,
    };
    const neutralPost: RankablePostCandidate = {
      id: 'p_neutral',
      authorId: 'a_neutral',
      topicIds: ['t_science'],
      createdAt: now,
      likeCount: 10,
      commentCount: 1,
      shareCount: 0,
      viewCount: 50,
    };
    const profile: UserRankingProfile = {
      topicScores: new Map([['t_travel', netTravel]]),
      negativeTopicScores: new Map([['t_travel', 65.8651]]),
      authorScores: new Map(),
      followingIds: new Set(),
      seenPostIds: new Set(),
    };
    expect(scoreCandidatePost(travelPost, profile, homeCfg, now).score).toBeLessThan(
      scoreCandidatePost(neutralPost, profile, homeCfg, now).score,
    );
  });

  it('strictly enforces maxPerAuthorPerPage even when returning fewer posts than pageSize', () => {
    const homeCfg = cloneHomeDefaultConfig(); // maxPerAuthorPerPage: 2
    const onlyOneAuthor: RankablePostCandidate[] = Array.from({ length: 5 }, (_, i) => ({
      id: `solo_${i}`,
      authorId: 'author_solo',
      topicIds: ['t_tech'],
      createdAt: new Date(now.getTime() - i * 1000),
      likeCount: 10,
      commentCount: 1,
      shareCount: 0,
      viewCount: 100,
    }));

    const batch = rankAndDiversifyCandidates(
      onlyOneAuthor,
      {
        topicScores: new Map([['t_tech', 10]]),
        authorScores: new Map(),
        followingIds: new Set(),
        seenPostIds: new Set(),
      },
      homeCfg,
      3,
      now,
    );

    expect(batch).toHaveLength(2);
    expect(batch.every((b) => b.authorId === 'author_solo')).toBe(true);
  });

  it('interleaves authors to avoid consecutive duplicates when multiple authors exist', () => {
    const homeCfg = cloneHomeDefaultConfig(); // maxPerAuthorPerPage: 2
    const candidates: RankablePostCandidate[] = [
      { id: 'a1', authorId: 'author_a', topicIds: ['t_tech'], createdAt: now, likeCount: 90, commentCount: 10, shareCount: 5, viewCount: 200 },
      { id: 'a2', authorId: 'author_a', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 1000), likeCount: 85, commentCount: 9, shareCount: 4, viewCount: 200 },
      { id: 'b1', authorId: 'author_b', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 2000), likeCount: 40, commentCount: 2, shareCount: 0, viewCount: 200 },
    ];

    const batch = rankAndDiversifyCandidates(
      candidates,
      {
        topicScores: new Map([['t_tech', 10]]),
        authorScores: new Map(),
        followingIds: new Set(),
        seenPostIds: new Set(),
        recentAuthorCounts: new Map([['author_a', 1]]),
        batchIndex: 0,
      },
      homeCfg,
      3,
      now,
    );

    expect(batch.map((c) => c.authorId)).toEqual(['author_b', 'author_a', 'author_a']);
    // Now verify with NO recentAuthorCounts: should still pick distinct author_b before doubling author_a
    const freshBatch = rankAndDiversifyCandidates(
      candidates,
      {
        topicScores: new Map([['t_tech', 10]]),
        authorScores: new Map(),
        followingIds: new Set(),
        seenPostIds: new Set(),
      },
      homeCfg,
      3,
      now,
    );
    expect(freshBatch.slice(0, 3).map((c) => c.authorId)).toEqual([
      'author_a',
      'author_b',
      'author_a',
    ]);
  });

  it('diversifies content types (VIDEO/IMAGE/TEXT/POLL) and rotates recently recommended posts on refresh', () => {
    const homeCfg = cloneHomeDefaultConfig();
    const candidates: RankablePostCandidate[] = [
      { id: 'v1', authorId: 'a1', postType: 'VIDEO', topicIds: ['t_tech'], createdAt: now, likeCount: 100, commentCount: 10, shareCount: 5, viewCount: 200 },
      { id: 'v2', authorId: 'a2', postType: 'VIDEO', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 1000), likeCount: 95, commentCount: 9, shareCount: 4, viewCount: 200 },
      { id: 'img1', authorId: 'a3', postType: 'IMAGE', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 2000), likeCount: 30, commentCount: 2, shareCount: 0, viewCount: 100 },
      { id: 'txt1', authorId: 'a4', postType: 'TEXT', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 3000), likeCount: 20, commentCount: 1, shareCount: 0, viewCount: 100 },
      { id: 'poll1', authorId: 'a5', postType: 'POLL', topicIds: ['t_tech'], createdAt: new Date(now.getTime() - 4000), likeCount: 15, commentCount: 1, shareCount: 0, viewCount: 100 },
    ];

    const firstLoad = rankAndDiversifyCandidates(
      candidates,
      {
        topicScores: new Map([['t_tech', 10]]),
        authorScores: new Map(),
        followingIds: new Set(),
        seenPostIds: new Set(),
        batchIndex: 0,
      },
      homeCfg,
      3,
      now,
    ).slice(0, 3);

    // Must mix 3 distinct content types instead of returning [VIDEO, VIDEO, ...]
    expect(new Set(firstLoad.map((c) => c.postType)).size).toBe(3);

    // Refresh immediately after: rotate recently recommended unconsumed posts behind fresher posts
    const refreshedLoad = rankAndDiversifyCandidates(
      candidates,
      {
        topicScores: new Map([['t_tech', 10]]),
        authorScores: new Map(),
        followingIds: new Set(),
        seenPostIds: new Set(),
        recentPostTypes: new Map([['VIDEO', 2]]),
        recentlyRecommendedPostIds: new Set(firstLoad.map((c) => c.postId)),
        batchIndex: 0,
      },
      homeCfg,
      3,
      now,
    ).slice(0, 3);

    // Should surface different posts first on refresh (not repeating all 3 from firstLoad)
    const overlap = refreshedLoad.filter((c) => firstLoad.some((f) => f.postId === c.postId));
    expect(overlap.length).toBeLessThan(firstLoad.length);
    // Should prefer non-VIDEO first since VIDEO was overrepresented in recentPostTypes
    expect(refreshedLoad[0].postType).not.toBe('VIDEO');
  });
});
