import { processRecEventBatchJob, clearWorkerConfigCache } from './rec-events.job';
import { rebuildDirtyUsers } from './recommendation.job';
import { recomputeTrendingScores } from './trending.job';
import { closeStaleSessions } from './session-sweeper.job';
import { runRetentionCleanup } from './trace-cleanup.job';

describe('Recommendation Worker Jobs', () => {
  beforeEach(() => clearWorkerConfigCache());

  it('processRecEventBatchJob incrementally updates topic, hashtag, and author affinities', async () => {
    const prisma = {
      recommendationConfig: { findUnique: jest.fn().mockResolvedValue(null) },
      userEvent: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'e1',
            eventId: 'ev_1',
            type: 'COMPLETION',
            watchPct: 98,
            activeDurationMs: 14500,
            feedSurface: 'REELS',
            targetEntityId: null,
            createdAt: new Date(),
            post: {
              authorId: 'author_1',
              postTopics: [{ topicId: 'topic_tech' }],
              postHashtags: [{ hashtagId: 'tag_ai' }],
            },
          },
        ]),
      },
      userInterest: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      userHashtagInterest: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      userAuthorAffinity: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    const redis = {
      hset: jest.fn().mockResolvedValue(1),
      expire: jest.fn().mockResolvedValue(1),
      publish: jest.fn().mockResolvedValue(1),
    };

    const res = await processRecEventBatchJob(prisma as any, redis as any, {
      userId: 'u1',
      eventIds: ['ev_1'],
      surface: 'REELS',
    });

    expect(res).toEqual({
      eventsProcessed: 1,
      topicsUpdated: 1,
      hashtagsUpdated: 1,
      authorsUpdated: 1,
    });
    expect(prisma.userInterest.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.userHashtagInterest.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.userAuthorAffinity.upsert).toHaveBeenCalledTimes(1);
    expect(redis.hset).toHaveBeenCalledWith('rec:short:u1:REELS', 't:topic_tech', expect.any(String));
    expect(redis.publish).toHaveBeenCalledTimes(1);
  });

  it('recomputeTrendingScores updates Post.score and writes HOME/REELS ZSETs', async () => {
    const prisma = {
      post: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p_home',
            type: 'IMAGE',
            visibility: 'PUBLIC',
            likeCount: 10,
            commentCount: 2,
            shareCount: 1,
            viewCount: 100,
            createdAt: new Date(),
            author: { isPrivate: false },
            postTopics: [{ topicId: 't1' }],
          },
          {
            id: 'p_reel',
            type: 'REEL',
            visibility: 'PUBLIC',
            likeCount: 20,
            commentCount: 4,
            shareCount: 3,
            viewCount: 200,
            createdAt: new Date(),
            author: { isPrivate: false },
            postTopics: [{ topicId: 't1' }],
          },
        ]),
        update: jest.fn().mockResolvedValue({}),
      },
      userEvent: { groupBy: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    const redis = {
      del: jest.fn().mockResolvedValue(1),
      zadd: jest.fn().mockResolvedValue(1),
      rename: jest.fn().mockResolvedValue('OK'),
      expire: jest.fn().mockResolvedValue(1),
    };

    const res = await recomputeTrendingScores(prisma as any, redis as any);
    expect(res).toEqual({ postsUpdated: 2, homePoolSize: 1, reelsPoolSize: 1 });
    expect(prisma.post.update).toHaveBeenCalledTimes(2);
    expect(redis.rename).toHaveBeenCalledWith('rec:trending:HOME:tmp', 'rec:trending:HOME');
    expect(redis.rename).toHaveBeenCalledWith('rec:trending:REELS:tmp', 'rec:trending:REELS');
  });

  it('closeStaleSessions closes inactive sessions and cleans Redis active ZSET', async () => {
    const lastHb = new Date(Date.now() - 120_000);
    const prisma = {
      userSession: {
        findMany: jest.fn().mockResolvedValue([{ id: 's1', clientSessionId: 'cs1', lastHeartbeatAt: lastHb }]),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const redis = {
      zrem: jest.fn().mockResolvedValue(1),
      del: jest.fn().mockResolvedValue(1),
      zremrangebyscore: jest.fn().mockResolvedValue(1),
    };

    const res = await closeStaleSessions(prisma as any, redis as any);
    expect(res.closedCount).toBe(1);
    expect(prisma.userSession.update).toHaveBeenCalled();
    expect(redis.zrem).toHaveBeenCalledWith('rec:session:active', 'cs1');
  });

  it('runRetentionCleanup deletes aged rows using 14d/30d/90d windows', async () => {
    const prisma = {
      feedTrace: { deleteMany: jest.fn().mockResolvedValue({ count: 3 }) },
      feedImpression: { deleteMany: jest.fn().mockResolvedValue({ count: 4 }) },
      recommendationBatch: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
      userEvent: { deleteMany: jest.fn().mockResolvedValue({ count: 5 }) },
      videoWatchSession: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      userSession: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };

    const res = await runRetentionCleanup(prisma as any);
    expect(res).toEqual({
      feedTracesDeleted: 3,
      impressionsDeleted: 4,
      batchesDeleted: 2,
      eventsDeleted: 5,
      watchSessionsDeleted: 1,
      sessionsDeleted: 1,
    });
  });

  it('processRecEventBatchJob ignores self-authored posts for topic, hashtag, and author interests', async () => {
    const prisma = {
      recommendationConfig: { findUnique: jest.fn().mockResolvedValue(null) },
      userEvent: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'e_self',
            eventId: 'ev_self',
            type: 'QUICK_SKIP',
            watchPct: 4,
            activeDurationMs: 1200,
            feedSurface: 'HOME',
            targetEntityId: null,
            createdAt: new Date(),
            post: {
              authorId: 'u1',
              postTopics: [{ topicId: 'topic_travel' }],
              postHashtags: [{ hashtagId: 'tag_travel' }],
            },
          },
        ]),
      },
      userInterest: { findUnique: jest.fn(), upsert: jest.fn() },
      userHashtagInterest: { findUnique: jest.fn(), upsert: jest.fn() },
      userAuthorAffinity: { findUnique: jest.fn(), upsert: jest.fn() },
    };
    const redis = {
      hset: jest.fn().mockResolvedValue(1),
      expire: jest.fn().mockResolvedValue(1),
      publish: jest.fn().mockResolvedValue(1),
    };

    const res = await processRecEventBatchJob(prisma as any, redis as any, {
      userId: 'u1',
      eventIds: ['ev_self'],
      surface: 'HOME',
    });

    expect(res).toEqual({
      eventsProcessed: 1,
      topicsUpdated: 0,
      hashtagsUpdated: 0,
      authorsUpdated: 0,
    });
    expect(prisma.userInterest.upsert).not.toHaveBeenCalled();
    expect(prisma.userHashtagInterest.upsert).not.toHaveBeenCalled();
    expect(prisma.userAuthorAffinity.upsert).not.toHaveBeenCalled();
    expect(redis.hset).not.toHaveBeenCalled();
  });

  it('rebuildDirtyUsers ignores self-authored posts when recomputing topic, hashtag, and author profiles', async () => {
    const prisma = {
      recommendationConfig: { findUnique: jest.fn().mockResolvedValue(null) },
      userEvent: {
        findMany: jest.fn().mockResolvedValue([
          {
            type: 'QUICK_SKIP',
            watchPct: 3,
            activeDurationMs: 900,
            targetEntityId: null,
            createdAt: new Date(),
            post: {
              authorId: 'u1',
              postTopics: [{ topicId: 'topic_travel' }],
              postHashtags: [{ hashtagId: 'tag_travel' }],
            },
          },
          {
            type: 'COMPLETION',
            watchPct: 100,
            activeDurationMs: 12000,
            targetEntityId: null,
            createdAt: new Date(),
            post: {
              authorId: 'u2',
              postTopics: [{ topicId: 'topic_sports' }],
              postHashtags: [{ hashtagId: 'tag_sports' }],
            },
          },
        ]),
      },
      userInterest: { upsert: jest.fn().mockResolvedValue({}) },
      userHashtagInterest: { upsert: jest.fn().mockResolvedValue({}) },
      userAuthorAffinity: { upsert: jest.fn().mockResolvedValue({}) },
    };
    const redis = {
      spop: jest.fn().mockResolvedValueOnce('u1').mockResolvedValueOnce(null),
    };

    const res = await rebuildDirtyUsers(prisma as any, redis as any);
    expect(res).toEqual({
      usersProcessed: 1,
      interestRows: 1,
      hashtagRows: 1,
      affinityRows: 1,
    });
    expect(prisma.userInterest.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_topicId: { userId: 'u1', topicId: 'topic_sports' } },
      }),
    );
    expect(prisma.userHashtagInterest.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_hashtagId: { userId: 'u1', hashtagId: 'tag_sports' } },
      }),
    );
  });
});
