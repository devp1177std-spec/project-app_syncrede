import {
  cloneHomeDefaultConfig,
  cloneReelsDefaultConfig,
  rankAndDiversifyCandidates,
  type RankablePostCandidate,
  type UserRankingProfile,
} from './ranking.engine';

describe('5-Persona Real-Time Personalization Matrix', () => {
  const now = new Date('2026-12-26T12:00:00Z');
  const reelsCfg = cloneReelsDefaultConfig();
  const homeCfg = cloneHomeDefaultConfig();

  const makePost = (id: string, topicId: string, authorId: string, hashtagId: string): RankablePostCandidate => ({
    id,
    authorId,
    topicIds: [topicId],
    hashtagIds: [hashtagId],
    createdAt: new Date(now.getTime() - 2 * 3600 * 1000),
    likeCount: 15,
    commentCount: 3,
    shareCount: 2,
    viewCount: 100,
    trendingScore: 2.5,
  });

  const catalog: RankablePostCandidate[] = [
    makePost('tech_1', 't_tech', 'a_tech1', 'h_ai'),
    makePost('tech_2', 't_tech', 'a_tech2', 'h_code'),
    makePost('comedy_1', 't_comedy', 'a_com1', 'h_funny'),
    makePost('comedy_2', 't_comedy', 'a_com2', 'h_memes'),
    makePost('fitness_1', 't_fitness', 'a_fit1', 'h_gym'),
    makePost('fitness_2', 't_fitness', 'a_fit2', 'h_cardio'),
  ];

  it('Account 1 (Tech), Account 2 (Comedy), Account 3 (Fitness) receive distinct top recommendations', () => {
    const techProfile: UserRankingProfile = {
      topicScores: new Map([['t_tech', 20]]),
      hashtagScores: new Map([['h_ai', 10]]),
      authorScores: new Map([['a_tech1', 8]]),
      followingIds: new Set(['a_tech1']),
      seenPostIds: new Set(),
    };
    const comedyProfile: UserRankingProfile = {
      topicScores: new Map([['t_comedy', 20]]),
      hashtagScores: new Map([['h_funny', 10]]),
      authorScores: new Map([['a_com1', 8]]),
      followingIds: new Set(['a_com1']),
      seenPostIds: new Set(),
    };
    const fitnessProfile: UserRankingProfile = {
      topicScores: new Map([['t_fitness', 20]]),
      hashtagScores: new Map([['h_gym', 10]]),
      authorScores: new Map([['a_fit1', 8]]),
      followingIds: new Set(['a_fit1']),
      seenPostIds: new Set(),
    };

    const techTop = rankAndDiversifyCandidates(catalog, techProfile, reelsCfg, 4, now)[0];
    const comedyTop = rankAndDiversifyCandidates(catalog, comedyProfile, reelsCfg, 4, now)[0];
    const fitnessTop = rankAndDiversifyCandidates(catalog, fitnessProfile, reelsCfg, 4, now)[0];

    expect(techTop.postId.startsWith('tech_')).toBe(true);
    expect(comedyTop.postId.startsWith('comedy_')).toBe(true);
    expect(fitnessTop.postId.startsWith('fitness_')).toBe(true);
  });

  it('Account 4 (Mixed Tech -> Comedy pivot) dynamically shifts upcoming recommendations without repeating displayed items', () => {
    const initialProfile: UserRankingProfile = {
      topicScores: new Map([['t_tech', 12]]),
      shortTermTopicScores: new Map([['t_tech', 10]]),
      authorScores: new Map(),
      followingIds: new Set(),
      seenPostIds: new Set(),
    };
    const batch1 = rankAndDiversifyCandidates(catalog, initialProfile, reelsCfg, 2, now).slice(0, 2);
    expect(batch1[0].postId.startsWith('tech_')).toBe(true);

    // User pivots mid-session and completes/replays comedy videos
    const pivotedProfile: UserRankingProfile = {
      topicScores: new Map([['t_tech', 10], ['t_comedy', 4]]),
      shortTermTopicScores: new Map([['t_comedy', 30], ['t_tech', 0]]),
      authorScores: new Map(),
      followingIds: new Set(),
      seenPostIds: new Set(batch1.map((b) => b.postId)),
    };
    const batch2 = rankAndDiversifyCandidates(catalog, pivotedProfile, reelsCfg, 2, now).slice(0, 2);

    // No repeats from batch 1
    for (const item of batch2) {
      expect(batch1.some((b) => b.postId === item.postId)).toBe(false);
    }
    expect(batch2[0].postId.startsWith('comedy_')).toBe(true);
  });

  it('Account 5 (Quick skipper) receives lower scores for skipped topics and respects independent Home vs Reels configs', () => {
    const skipperProfile: UserRankingProfile = {
      topicScores: new Map(),
      negativeTopicScores: new Map([['t_tech', 25]]),
      authorScores: new Map(),
      followingIds: new Set(),
      seenPostIds: new Set(),
    };
    const ranked = rankAndDiversifyCandidates(catalog, skipperProfile, reelsCfg, 6, now);
    const topIds = ranked.slice(0, 2).map((r) => r.postId);
    expect(topIds.every((id) => !id.startsWith('tech_'))).toBe(true);

    // Verify independent defaults between Home and Reels
    expect(reelsCfg.rankingWeights.interestMatch).not.toEqual(homeCfg.rankingWeights.interestMatch);
    expect(reelsCfg.explorationRatio).not.toEqual(homeCfg.explorationRatio);
    expect(reelsCfg.halfLifeDays).not.toEqual(homeCfg.halfLifeDays);
  });
});
