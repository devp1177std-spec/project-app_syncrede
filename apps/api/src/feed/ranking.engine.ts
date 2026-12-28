import type {
  RecommendationWeightsConfigDto,
  ScoreBreakdownDto,
  UserEventType,
} from '@social/types';
import {
  DEFAULT_HOME_RECOMMENDATION_CONFIG,
  DEFAULT_RECOMMENDATION_CONFIG,
  DEFAULT_REELS_RECOMMENDATION_CONFIG,
} from '@social/validation';

export function cloneDefaultConfig(): RecommendationWeightsConfigDto {
  return {
    eventWeights: { ...DEFAULT_RECOMMENDATION_CONFIG.eventWeights },
    rankingWeights: { ...DEFAULT_RECOMMENDATION_CONFIG.rankingWeights },
    halfLifeDays: DEFAULT_RECOMMENDATION_CONFIG.halfLifeDays,
    maxPerAuthorPerPage: DEFAULT_RECOMMENDATION_CONFIG.maxPerAuthorPerPage,
    explorationRatio: DEFAULT_RECOMMENDATION_CONFIG.explorationRatio,
    candidatePoolSize: DEFAULT_RECOMMENDATION_CONFIG.candidatePoolSize,
  };
}

export function cloneHomeDefaultConfig(): RecommendationWeightsConfigDto {
  return {
    eventWeights: { ...DEFAULT_HOME_RECOMMENDATION_CONFIG.eventWeights },
    rankingWeights: { ...DEFAULT_HOME_RECOMMENDATION_CONFIG.rankingWeights },
    halfLifeDays: DEFAULT_HOME_RECOMMENDATION_CONFIG.halfLifeDays,
    recencyHalfLifeHours: DEFAULT_HOME_RECOMMENDATION_CONFIG.recencyHalfLifeHours,
    shortTermWeight: DEFAULT_HOME_RECOMMENDATION_CONFIG.shortTermWeight,
    shortTermHalfLifeMinutes: DEFAULT_HOME_RECOMMENDATION_CONFIG.shortTermHalfLifeMinutes,
    maxPerAuthorPerPage: DEFAULT_HOME_RECOMMENDATION_CONFIG.maxPerAuthorPerPage,
    explorationRatio: DEFAULT_HOME_RECOMMENDATION_CONFIG.explorationRatio,
    candidatePoolSize: DEFAULT_HOME_RECOMMENDATION_CONFIG.candidatePoolSize,
    rerankThreshold: DEFAULT_HOME_RECOMMENDATION_CONFIG.rerankThreshold,
    rerankDebounceMs: DEFAULT_HOME_RECOMMENDATION_CONFIG.rerankDebounceMs,
  };
}

export function cloneReelsDefaultConfig(): RecommendationWeightsConfigDto {
  return {
    eventWeights: { ...DEFAULT_REELS_RECOMMENDATION_CONFIG.eventWeights },
    rankingWeights: { ...DEFAULT_REELS_RECOMMENDATION_CONFIG.rankingWeights },
    halfLifeDays: DEFAULT_REELS_RECOMMENDATION_CONFIG.halfLifeDays,
    recencyHalfLifeHours: DEFAULT_REELS_RECOMMENDATION_CONFIG.recencyHalfLifeHours,
    shortTermWeight: DEFAULT_REELS_RECOMMENDATION_CONFIG.shortTermWeight,
    shortTermHalfLifeMinutes: DEFAULT_REELS_RECOMMENDATION_CONFIG.shortTermHalfLifeMinutes,
    maxPerAuthorPerPage: DEFAULT_REELS_RECOMMENDATION_CONFIG.maxPerAuthorPerPage,
    explorationRatio: DEFAULT_REELS_RECOMMENDATION_CONFIG.explorationRatio,
    candidatePoolSize: DEFAULT_REELS_RECOMMENDATION_CONFIG.candidatePoolSize,
    rerankThreshold: DEFAULT_REELS_RECOMMENDATION_CONFIG.rerankThreshold,
    rerankDebounceMs: DEFAULT_REELS_RECOMMENDATION_CONFIG.rerankDebounceMs,
  };
}

/**
 * Exponential half-life decay: weight halves every `halfLifeDays` days (default 14).
 */
export function computeTimeDecay(
  ageDays: number,
  halfLifeDays: number = DEFAULT_RECOMMENDATION_CONFIG.halfLifeDays,
): number {
  if (halfLifeDays <= 0) return 1;
  const clampedAge = Math.max(0, ageDays);
  return Math.pow(0.5, clampedAge / halfLifeDays);
}

/**
 * Base raw weight for a user behavioural event using DB config weights.
 */
export function computeEventWeight(
  type: UserEventType,
  watchPct: number | null | undefined,
  config: RecommendationWeightsConfigDto,
): number {
  const w = config.eventWeights;
  switch (type) {
    case 'WATCH_PROGRESS':
      return typeof watchPct === 'number' && watchPct >= 50 ? w.watchOver50 : 0;
    case 'COMPLETION':
      return w.completion;
    case 'REPLAY':
      return w.replay ?? w.completion;
    case 'LIKE':
      return w.like;
    case 'UNLIKE':
      return w.unlike ?? -Math.max(1, w.like * 0.5);
    case 'COMMENT':
      return w.comment;
    case 'COMMENT_DELETE':
      return -Math.max(1, w.comment * 0.5);
    case 'SAVE':
      return w.save;
    case 'UNSAVE':
      return w.unsave ?? -Math.max(1, w.save * 0.4);
    case 'SHARE':
      return w.share;
    case 'FOLLOW_FROM_POST':
      return w.followFromPost ?? w.like;
    case 'UNFOLLOW':
      return w.unfollow ?? -4;
    case 'PROFILE_VIEW':
      return w.profileView ?? 0.8;
    case 'HASHTAG_CLICK':
      return w.hashtagClick ?? 2.5;
    case 'TOPIC_CLICK':
      return w.topicClick ?? 2.5;
    case 'SEARCH_RESULT_CLICK':
      return w.searchClick ?? 2;
    case 'QUICK_SKIP':
      return w.quickSkip;
    case 'NOT_INTERESTED':
      return w.notInterested;
    case 'REPORT_CONTENT':
      return w.reportContent ?? -10;
    case 'IMPRESSION':
    case 'PLAYBACK_START':
    default:
      return 0;
  }
}

export interface RankablePostCandidate {
  id: string;
  authorId: string;
  postType?: string;
  topicIds: string[];
  hashtagIds?: string[];
  createdAt: Date;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  viewCount: number;
  trendingScore?: number;
}

export interface UserRankingProfile {
  topicScores: Map<string, number>;
  authorScores: Map<string, number>;
  hashtagScores?: Map<string, number>;
  shortTermTopicScores?: Map<string, number>;
  shortTermHashtagScores?: Map<string, number>;
  shortTermAuthorScores?: Map<string, number>;
  negativeTopicScores?: Map<string, number>;
  negativeHashtagScores?: Map<string, number>;
  negativeAuthorScores?: Map<string, number>;
  followingIds: Set<string>;
  seenPostIds: Set<string>;
  /** Optional cross-batch author counts from recent session batches (soft diversity cap). */
  recentAuthorCounts?: Map<string, number>;
  /** Optional recent post-type counts (e.g. VIDEO/IMAGE/TEXT/POLL) to rotate content types across refreshes & batches. */
  recentPostTypes?: Map<string, number>;
  /** Optional post IDs returned in a recent refresh batch (rotated behind fresher posts on INITIAL refresh, never hidden). */
  recentlyRecommendedPostIds?: Set<string>;
  /** Optional 0-based batch index for periodic exploration on small batches. */
  batchIndex?: number;
}

export interface ScoredCandidate {
  postId: string;
  authorId: string;
  postType?: string;
  viewCount: number;
  createdAt: Date;
  score: number;
  breakdown: ScoreBreakdownDto;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export interface InterestScoreInput {
  score?: number | null;
  shortTermScore?: number | null;
  longTermScore?: number | null;
  negativeScore?: number | null;
}

/**
 * Canonical net interest score matching the worker blend formula:
 * shortWeight * shortTerm + (1 - shortWeight) * longTerm - 0.5 * negative
 */
export function computeEffectiveInterestScore(
  entry: InterestScoreInput,
  shortWeight = 0.4,
): number {
  const hasComponents =
    typeof entry.shortTermScore === 'number' ||
    typeof entry.longTermScore === 'number' ||
    typeof entry.negativeScore === 'number';
  if (!hasComponents) {
    return typeof entry.score === 'number' && Number.isFinite(entry.score) ? entry.score : 0;
  }
  const short = typeof entry.shortTermScore === 'number' ? entry.shortTermScore : 0;
  const long =
    typeof entry.longTermScore === 'number'
      ? entry.longTermScore
      : typeof entry.score === 'number'
        ? entry.score
        : 0;
  const neg =
    typeof entry.negativeScore === 'number' && entry.negativeScore > 0
      ? entry.negativeScore
      : 0;
  return Number((shortWeight * short + (1 - shortWeight) * long - 0.5 * neg).toFixed(4));
}

export function normalizeAffinity(raw: number, scale = 10): number {
  if (!Number.isFinite(raw) || raw === 0) return 0.5;
  const s = Math.max(1, scale);
  return clamp01(0.5 + 0.5 * (raw / (Math.abs(raw) + s)));
}

function blendedEntityScore(
  id: string,
  longMap: Map<string, number> | undefined,
  shortMap: Map<string, number> | undefined,
  shortWeight: number,
): number | null {
  const hasLong = Boolean(longMap?.has(id));
  const hasShort = Boolean(shortMap?.has(id));
  if (!hasLong && !hasShort) return null;
  if (hasShort && !hasLong) return shortMap!.get(id) ?? 0;
  if (hasLong && !hasShort) return longMap!.get(id) ?? 0;
  return shortWeight * (shortMap!.get(id) ?? 0) + (1 - shortWeight) * (longMap!.get(id) ?? 0);
}

/**
 * Scores a single candidate post with every input scaled to [0, 1].
 * Supports independent Home/Reels weights, short-term + long-term blending,
 * hashtag interests, trending score velocity, and subtractive negative penalties.
 */
export function scoreCandidatePost(
  post: RankablePostCandidate,
  profile: UserRankingProfile,
  config: RecommendationWeightsConfigDto,
  now = new Date(),
): ScoredCandidate {
  const rw = config.rankingWeights;
  const shortWeight = typeof config.shortTermWeight === 'number' ? config.shortTermWeight : 0.4;
  const recencyHalfLifeHours =
    typeof config.recencyHalfLifeHours === 'number' && config.recencyHalfLifeHours > 0
      ? config.recencyHalfLifeHours
      : 72;

  // 1. Topic interest match (blended short-term + long-term)
  let rawTopicSum = 0;
  let matchedTopics = 0;
  let negTopicSum = 0;
  for (const tid of post.topicIds) {
    const val = blendedEntityScore(tid, profile.topicScores, profile.shortTermTopicScores, shortWeight);
    if (val !== null) {
      rawTopicSum += val;
      matchedTopics++;
    }
    if (profile.negativeTopicScores?.has(tid)) {
      negTopicSum += profile.negativeTopicScores.get(tid) ?? 0;
    }
  }
  const interestMatch =
    matchedTopics > 0 ? normalizeAffinity(rawTopicSum / matchedTopics, 8) : 0.25;

  // 2. Hashtag interest match (blended short-term + long-term)
  let rawHashSum = 0;
  let matchedHashes = 0;
  let negHashSum = 0;
  for (const hid of post.hashtagIds ?? []) {
    const val = blendedEntityScore(hid, profile.hashtagScores, profile.shortTermHashtagScores, shortWeight);
    if (val !== null) {
      rawHashSum += val;
      matchedHashes++;
    }
    if (profile.negativeHashtagScores?.has(hid)) {
      negHashSum += profile.negativeHashtagScores.get(hid) ?? 0;
    }
  }
  const hashtagMatch =
    matchedHashes > 0 ? normalizeAffinity(rawHashSum / matchedHashes, 6) : 0.25;

  // 3. Author affinity (blended short-term + long-term)
  const authorVal = blendedEntityScore(
    post.authorId,
    profile.authorScores,
    profile.shortTermAuthorScores,
    shortWeight,
  );
  const authorAffinity = authorVal !== null ? normalizeAffinity(authorVal, 8) : 0.35;
  const negAuthor = profile.negativeAuthorScores?.get(post.authorId) ?? 0;

  // 4. Recency using surface-specific half-life hours
  const ageHours = Math.max(0, (now.getTime() - post.createdAt.getTime()) / (1000 * 60 * 60));
  const recency = clamp01(Math.pow(0.5, ageHours / recencyHalfLifeHours));

  // 5. Engagement rate / trending velocity
  const weightedEngagements =
    post.likeCount * 1 + post.commentCount * 2 + post.shareCount * 3;
  const denom = Math.max(10, post.viewCount + 10);
  const rawRate = weightedEngagements / denom;
  const rateNorm = clamp01(rawRate / (rawRate + 0.25));
  const trendBonus =
    typeof post.trendingScore === 'number' && post.trendingScore > 0
      ? clamp01(post.trendingScore / (post.trendingScore + 5))
      : rateNorm;
  const engagementRate = clamp01(0.55 * rateNorm + 0.45 * trendBonus);

  // 6. Following relationship (0 or 1)
  const isFollowing = profile.followingIds.has(post.authorId) ? 1 : 0;

  // 7. Subtractive negative penalty (0..1)
  const rawNeg =
    (matchedTopics > 0 ? negTopicSum / matchedTopics : negTopicSum) * 0.5 +
    (matchedHashes > 0 ? negHashSum / matchedHashes : negHashSum) * 0.2 +
    negAuthor * 0.8;
  const negativePenalty = rawNeg > 0 ? clamp01(rawNeg / (rawNeg + 10)) : 0;

  const wHash = rw.hashtagMatch ?? 0;
  const wNeg = rw.negativePenalty ?? 0;

  const totalRaw =
    rw.interestMatch * interestMatch +
    wHash * hashtagMatch +
    rw.authorAffinity * authorAffinity +
    rw.recency * recency +
    rw.engagementRate * engagementRate +
    rw.isFollowing * isFollowing -
    wNeg * negativePenalty;

  const totalScore = Math.max(0, totalRaw);

  return {
    postId: post.id,
    authorId: post.authorId,
    ...(post.postType ? { postType: post.postType } : {}),
    viewCount: post.viewCount,
    createdAt: post.createdAt,
    score: Number(totalScore.toFixed(6)),
    breakdown: {
      interestMatch: Number(interestMatch.toFixed(4)),
      ...(wHash > 0 ? { hashtagMatch: Number(hashtagMatch.toFixed(4)) } : {}),
      authorAffinity: Number(authorAffinity.toFixed(4)),
      recency: Number(recency.toFixed(4)),
      engagementRate: Number(engagementRate.toFixed(4)),
      isFollowing,
      ...(wNeg > 0 ? { negativePenalty: Number(negativePenalty.toFixed(4)) } : {}),
      totalScore: Number(totalScore.toFixed(4)),
    },
  };
}

export function rankAndDiversifyCandidates(
  candidates: RankablePostCandidate[],
  profile: UserRankingProfile,
  config: RecommendationWeightsConfigDto,
  pageSize = 15,
  now = new Date(),
): ScoredCandidate[] {
  const unseen = candidates.filter((c) => !profile.seenPostIds.has(c.id));
  const pool = unseen.length > 0 ? unseen : candidates;

  const rawScored = pool
    .map((c) => scoreCandidatePost(c, profile, config, now))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });

  // On page refresh (INITIAL), softly rotate recently-recommended unconsumed posts behind fresher ones
  const recRecommended = profile.recentlyRecommendedPostIds;
  const scored =
    recRecommended && recRecommended.size > 0
      ? [
          ...rawScored.filter((c) => !recRecommended.has(c.postId)),
          ...rawScored.filter((c) => recRecommended.has(c.postId)),
        ]
      : rawScored;

  const hasMultiplePostTypes =
    new Set(scored.map((c) => c.postType).filter(Boolean)).size > 1;
  const recentPostTypes = profile.recentPostTypes;

  const exactExploration = pageSize * config.explorationRatio;
  const explorationSlotsPerPage =
    exactExploration >= 0.5
      ? Math.round(exactExploration)
      : exactExploration > 0 &&
          typeof profile.batchIndex === 'number' &&
          profile.batchIndex >= 0
        ? (() => {
            const interval = Math.max(1, Math.round(1 / exactExploration));
            return profile.batchIndex % interval === interval - 1 ? 1 : 0;
          })()
        : 0;
  const explorationQueue = scored
    .filter((c) => c.viewCount < 50)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const maxPerAuthor = Math.max(1, config.maxPerAuthorPerPage);
  const recentAuthorCounts = profile.recentAuthorCounts;
  const useSmallBatchCrossDiversity = Boolean(recentAuthorCounts && pageSize <= 5);
  const effectiveMaxPerAuthor = useSmallBatchCrossDiversity
    ? Math.min(maxPerAuthor, 1)
    : maxPerAuthor;
  const result: ScoredCandidate[] = [];
  const usedIds = new Set<string>();
  const deferred: ScoredCandidate[] = [];

  let mainIdx = 0;
  let expIdx = 0;

  while (result.length < scored.length) {
    const pageAuthorCounts = new Map<string, number>();
    const pageTypeCounts = new Map<string, number>();
    let addedOnPage = 0;
    let lastAuthorId: string | null = result.length > 0 ? result[result.length - 1].authorId : null;
    let lastPostType: string | null =
      result.length > 0 ? result[result.length - 1].postType ?? null : null;
    const regularTarget = Math.max(1, pageSize - explorationSlotsPerPage);

    const recordCandidate = (candidate: ScoredCandidate) => {
      result.push(candidate);
      usedIds.add(candidate.postId);
      pageAuthorCounts.set(candidate.authorId, (pageAuthorCounts.get(candidate.authorId) ?? 0) + 1);
      if (candidate.postType) {
        pageTypeCounts.set(candidate.postType, (pageTypeCounts.get(candidate.postType) ?? 0) + 1);
        lastPostType = candidate.postType;
      }
      lastAuthorId = candidate.authorId;
      addedOnPage++;
    };

    // Pass 1: regular high-scoring candidates respecting effective cap, avoiding consecutive same author,
    // and rotating content types (VIDEO/IMAGE/TEXT/POLL/ALBUM/LIVE) when multiple types exist
    while (addedOnPage < regularTarget && mainIdx < scored.length) {
      const candidate = scored[mainIdx++];
      if (usedIds.has(candidate.postId)) continue;
      const authorCount = pageAuthorCounts.get(candidate.authorId) ?? 0;
      const recentlyShown =
        useSmallBatchCrossDiversity &&
        (recentAuthorCounts?.get(candidate.authorId) ?? 0) > 0;
      const isConsecutive = Boolean(lastAuthorId && candidate.authorId === lastAuthorId);
      const isDuplicateTypeOnPage = Boolean(
        hasMultiplePostTypes &&
          candidate.postType &&
          (pageTypeCounts.get(candidate.postType) ?? 0) > 0,
      );
      const isRecentlyOverusedType = Boolean(
        hasMultiplePostTypes &&
          recentPostTypes &&
          candidate.postType &&
          (recentPostTypes.get(candidate.postType) ?? 0) >= 2 &&
          addedOnPage === 0,
      );
      if (
        authorCount >= effectiveMaxPerAuthor ||
        recentlyShown ||
        isConsecutive ||
        isDuplicateTypeOnPage ||
        isRecentlyOverusedType
      ) {
        deferred.push(candidate);
        continue;
      }
      recordCandidate(candidate);
    }

    // Pass 2: exploration slots respecting effective cap
    let expAdded = 0;
    const expDeferred: ScoredCandidate[] = [];
    while (expAdded < explorationSlotsPerPage && expIdx < explorationQueue.length) {
      const candidate = explorationQueue[expIdx++];
      if (usedIds.has(candidate.postId)) continue;
      const authorCount = pageAuthorCounts.get(candidate.authorId) ?? 0;
      if (authorCount >= effectiveMaxPerAuthor) continue;
      if (
        useSmallBatchCrossDiversity &&
        (recentAuthorCounts?.get(candidate.authorId) ?? 0) > 0
      ) {
        expDeferred.push(candidate);
        continue;
      }
      recordCandidate(candidate);
      expAdded++;
    }
    while (expAdded < explorationSlotsPerPage && expDeferred.length > 0) {
      const candidate = expDeferred.shift()!;
      if (usedIds.has(candidate.postId)) continue;
      const authorCount = pageAuthorCounts.get(candidate.authorId) ?? 0;
      if (authorCount >= effectiveMaxPerAuthor) continue;
      recordCandidate(candidate);
      expAdded++;
    }

    // Pass 3: fill remaining slots on this page from deferred/remaining candidates WITHOUT
    // ever exceeding the hard `maxPerAuthor` cap. Prefer distinct, non-consecutive authors
    // and underrepresented post types (IMAGE/TEXT/POLL/ALBUM/LIVE vs VIDEO).
    const pickBestDeferredIdx = (allowConsecutive: boolean): number => {
      let bestIdx = -1;
      let bestTuple: [number, number, number, number] | null = null;
      for (let i = 0; i < deferred.length; i++) {
        const cand = deferred[i];
        if (usedIds.has(cand.postId)) continue;
        const count = pageAuthorCounts.get(cand.authorId) ?? 0;
        if (count >= maxPerAuthor) continue;
        if (!allowConsecutive && lastAuthorId && cand.authorId === lastAuthorId) continue;
        const typeCountOnPage =
          hasMultiplePostTypes && cand.postType ? (pageTypeCounts.get(cand.postType) ?? 0) : 0;
        const sameAsLastType =
          hasMultiplePostTypes && lastPostType && cand.postType === lastPostType ? 1 : 0;
        const recentTypeCount =
          hasMultiplePostTypes && recentPostTypes && cand.postType
            ? (recentPostTypes.get(cand.postType) ?? 0)
            : 0;
        const tuple: [number, number, number, number] = [
          count > 0 ? 1 : 0,
          typeCountOnPage > 0 ? 1 : sameAsLastType,
          recentTypeCount,
          count,
        ];
        if (
          !bestTuple ||
          tuple[0] < bestTuple[0] ||
          (tuple[0] === bestTuple[0] && tuple[1] < bestTuple[1]) ||
          (tuple[0] === bestTuple[0] && tuple[1] === bestTuple[1] && tuple[2] < bestTuple[2]) ||
          (tuple[0] === bestTuple[0] &&
            tuple[1] === bestTuple[1] &&
            tuple[2] === bestTuple[2] &&
            tuple[3] < bestTuple[3])
        ) {
          bestTuple = tuple;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    while (addedOnPage < pageSize) {
      // Check unconsumed regular candidates that fit under the hard cap (non-consecutive first)
      let picked: ScoredCandidate | null = null;

      const distinctDeferredIdx = pickBestDeferredIdx(false);
      if (distinctDeferredIdx !== -1) {
        [picked] = deferred.splice(distinctDeferredIdx, 1);
      } else {
        // Pull remaining mainIdx candidates into deferred so pickBestDeferredIdx can pick
        // the best non-consecutive author AND distinct content type together.
        while (mainIdx < scored.length) {
          const next = scored[mainIdx++];
          if (!usedIds.has(next.postId)) deferred.push(next);
        }
      }

      if (!picked) {
        // Retry non-consecutive deferred (now that mainIdx was exhausted/pulled)
        const retryDistinctIdx = pickBestDeferredIdx(false);
        if (retryDistinctIdx !== -1) {
          [picked] = deferred.splice(retryDistinctIdx, 1);
        } else {
          // Allow consecutive author ONLY if still strictly within hard `maxPerAuthor`
          const consecutiveIdx = pickBestDeferredIdx(true);
          if (consecutiveIdx !== -1) {
            [picked] = deferred.splice(consecutiveIdx, 1);
          }
        }
      }

      if (!picked) break;
      recordCandidate(picked);
    }

    // Strict cap guarantee: if this page could not fill `pageSize` without violating
    // `maxPerAuthor`, stop here instead of appending another page's items immediately behind
    // it (which callers slicing `[0, pageSize]` would otherwise leak into the same batch).
    if (addedOnPage === 0 || addedOnPage < pageSize) {
      break;
    }
  }

  return result;
}

export type MoveReason =
  | 'unchanged'
  | 'author_cap_deferred'
  | 'exploration_boost'
  | 'seen_demoted'
  | 'negative_penalty'
  | 'exhaustion_expand'
  | 'rank_shifted';

export interface TracedCandidateResult extends ScoredCandidate {
  source: 'followed' | 'interests' | 'trending_or_new' | 'expanded';
  isExploration: boolean;
  preDiversityPos: number;
  postDiversityPos: number;
  moveReason: MoveReason;
}

export function rankAndDiversifyWithTrace(
  candidates: Array<
    RankablePostCandidate & { source?: 'followed' | 'interests' | 'trending_or_new' | 'expanded' }
  >,
  profile: UserRankingProfile,
  config: RecommendationWeightsConfigDto,
  pageSize = 15,
  now = new Date(),
): TracedCandidateResult[] {
  const sourceByPostId = new Map<string, 'followed' | 'interests' | 'trending_or_new' | 'expanded'>();
  for (const c of candidates) {
    sourceByPostId.set(c.id, c.source ?? 'trending_or_new');
  }

  const preScored = candidates
    .map((c) => scoreCandidatePost(c, profile, config, now))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });

  const prePosMap = new Map<string, number>();
  preScored.forEach((item, idx) => prePosMap.set(item.postId, idx + 1));

  const postRanked = rankAndDiversifyCandidates(candidates, profile, config, pageSize, now);

  const results: TracedCandidateResult[] = postRanked.map((item, idx) => {
    const prePos = prePosMap.get(item.postId) ?? idx + 1;
    const postPos = idx + 1;
    const source = sourceByPostId.get(item.postId) ?? 'trending_or_new';
    let isExploration = false;
    let moveReason: MoveReason = 'unchanged';

    if (source === 'expanded') {
      moveReason = 'exhaustion_expand';
      isExploration = true;
    } else if ((item.breakdown.negativePenalty ?? 0) >= 0.35 && postPos > prePos) {
      moveReason = 'negative_penalty';
    } else if (postPos !== prePos) {
      if (item.viewCount < 50 && postPos < prePos) {
        moveReason = 'exploration_boost';
        isExploration = true;
      } else if (postPos > prePos) {
        moveReason = 'author_cap_deferred';
      } else {
        moveReason = 'rank_shifted';
      }
    }

    return {
      ...item,
      source,
      isExploration,
      preDiversityPos: prePos,
      postDiversityPos: postPos,
      moveReason,
    };
  });

  const seenIncluded = new Set(postRanked.map((r) => r.postId));
  let tailPos = results.length + 1;
  for (const item of preScored) {
    if (!seenIncluded.has(item.postId) && profile.seenPostIds.has(item.postId)) {
      results.push({
        ...item,
        source: sourceByPostId.get(item.postId) ?? 'trending_or_new',
        isExploration: false,
        preDiversityPos: prePosMap.get(item.postId) ?? tailPos,
        postDiversityPos: tailPos++,
        moveReason: 'seen_demoted',
      });
    }
  }

  return results;
}
