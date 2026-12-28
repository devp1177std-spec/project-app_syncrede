import { EventsService } from './events.service';

describe('EventsService', () => {
  const createMocks = () => {
    const prisma = {
      post: {
        findMany: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      userEvent: {
        findMany: jest.fn().mockResolvedValue([]),
        createMany: jest.fn(),
        deleteMany: jest.fn(),
      },
      postHide: {
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      userInterest: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      userAuthorAffinity: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      userHashtagInterest: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      interestSnapshot: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      feedTrace: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      feedImpression: {
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      videoWatchSession: {
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      recommendationBatch: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const redis = {
      set: jest.fn().mockResolvedValue('OK'),
      sadd: jest.fn().mockResolvedValue(1),
      srem: jest.fn().mockResolvedValue(1),
      del: jest.fn().mockResolvedValue(1),
      incr: jest.fn().mockResolvedValue(1),
      incrbyfloat: jest.fn().mockResolvedValue('1.0'),
      hincrby: jest.fn().mockResolvedValue(1),
      expire: jest.fn().mockResolvedValue(1),
      publish: jest.fn().mockResolvedValue(1),
    };
    const queue = {
      add: jest.fn().mockResolvedValue({ id: 'job_1' }),
    };
    const service = new EventsService(
      { client: prisma } as any,
      redis as any,
      queue as any,
    );
    return { service, prisma, redis, queue };
  };

  it('deduplicates repeated eventIds inside a batch and in DB, and rejects unknown posts', async () => {
    const { service, prisma } = createMocks();
    prisma.post.findMany.mockResolvedValue([{ id: 'p1' }]);
    prisma.userEvent.createMany.mockResolvedValue({ count: 1 });

    const res = await service.ingestBatch('u1', {
      events: [
        { eventId: 'ev_1', postId: 'p1', type: 'IMPRESSION', sourceTab: 'for-you' },
        { eventId: 'ev_1', postId: 'p1', type: 'IMPRESSION', sourceTab: 'for-you' },
        { eventId: 'ev_2', postId: 'missing_post', type: 'QUICK_SKIP' },
      ],
    });

    expect(res).toMatchObject({ accepted: 1, deduplicated: 1, rejected: 1 });
    expect(prisma.userEvent.createMany).toHaveBeenCalledTimes(1);
  });

  it('does NOT double-increment shareCount for duplicate SHARE events already in DB', async () => {
    const { service, prisma } = createMocks();
    prisma.post.findMany.mockResolvedValue([{ id: 'p1' }]);
    // Simulate ev_share_dup already existing in DB while ev_new is brand new
    prisma.userEvent.findMany.mockResolvedValue([{ eventId: 'ev_share_dup' }]);
    prisma.userEvent.createMany.mockResolvedValue({ count: 1 });

    const res = await service.ingestBatch('u1', {
      events: [
        { eventId: 'ev_share_dup', postId: 'p1', type: 'SHARE' },
        { eventId: 'ev_new', postId: 'p1', type: 'IMPRESSION' },
      ],
    });

    expect(res).toMatchObject({ accepted: 1, deduplicated: 1, rejected: 0 });
    // Crucial regression guard: shareCount must NOT be incremented for ev_share_dup
    expect(prisma.post.updateMany).not.toHaveBeenCalled();
  });

  it('upserts watchSessions and enqueues async rec-events job', async () => {
    const { service, prisma, queue } = createMocks();
    prisma.post.findMany.mockResolvedValue([{ id: 'p1' }]);
    prisma.userEvent.createMany.mockResolvedValue({ count: 1 });

    const res = await service.ingestBatch('u1', {
      events: [{ eventId: 'ev_comp_1', postId: 'p1', type: 'COMPLETION', feedSurface: 'REELS' }],
      watchSessions: [
        {
          watchSessionId: 'ws_1',
          postId: 'p1',
          feedSurface: 'REELS',
          videoDurationMs: 15000,
          totalWatchMs: 15000,
          activeWatchMs: 14500,
          backgroundPlayMs: 500,
          maxPositionMs: 14900,
          completionPct: 99,
          completed: true,
          replayCount: 0,
          skipped: false,
          pauseCount: 0,
          resumeCount: 0,
          wasMuted: false,
          muteToggles: 1,
          wasVisible: true,
        },
      ],
    });

    expect(prisma.videoWatchSession.upsert).toHaveBeenCalledTimes(1);
    expect(res.watchSessionsUpserted).toBe(1);
    expect(queue.add).toHaveBeenCalled();
  });

  it('clears user activity history AND all derived profile/session/trace/hide records', async () => {
    const { service, prisma, redis } = createMocks();
    prisma.userEvent.deleteMany.mockResolvedValue({ count: 14 });

    const res = await service.clearActivityHistory('u1');

    expect(prisma.userEvent.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.userInterest.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.userAuthorAffinity.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.userHashtagInterest.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.interestSnapshot.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.feedTrace.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.feedImpression.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.videoWatchSession.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.recommendationBatch.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.postHide.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(redis.incr).toHaveBeenCalledWith('feed:foryou:u1:version');
    expect(redis.del).toHaveBeenCalledWith('user:u1:hidden_posts');
    expect(res.deletedEvents).toBe(14);
  });

  it('records NOT_INTERESTED side effects into post_hides, Redis, and signals immediate rerank', async () => {
    const { service, prisma, redis } = createMocks();
    prisma.post.findMany.mockResolvedValue([{ id: 'p2' }]);
    prisma.userEvent.createMany.mockResolvedValue({ count: 1 });

    const res = await service.ingestBatch('u1', {
      events: [{ eventId: 'ev_hide_1', postId: 'p2', type: 'NOT_INTERESTED' }],
    });

    expect(prisma.postHide.upsert).toHaveBeenCalled();
    expect(redis.sadd).toHaveBeenCalledWith('user:u1:hidden_posts', 'p2');
    expect(redis.incr).toHaveBeenCalledWith('feed:foryou:u1:version');
    expect(res.shouldRerank).toBe(true);
  });

  it('marks posts seen on QUICK_SKIP, COMPLETION, REPLAY, and qualifying WATCH_PROGRESS without inflating impression counters', async () => {
    const { service, prisma, redis } = createMocks();
    prisma.post.findMany.mockResolvedValue([
      { id: 'p_skip' },
      { id: 'p_comp' },
      { id: 'p_replay' },
      { id: 'p_wp_hi' },
      { id: 'p_wp_lo' },
      { id: 'p_start' },
    ]);
    prisma.userEvent.createMany.mockResolvedValue({ count: 6 });

    await service.ingestBatch('u1', {
      events: [
        { eventId: 'ev_s1', postId: 'p_skip', type: 'QUICK_SKIP', feedSurface: 'HOME' },
        { eventId: 'ev_c1', postId: 'p_comp', type: 'COMPLETION', feedSurface: 'HOME' },
        { eventId: 'ev_r1', postId: 'p_replay', type: 'REPLAY', feedSurface: 'HOME' },
        { eventId: 'ev_w1', postId: 'p_wp_hi', type: 'WATCH_PROGRESS', watchPct: 30, feedSurface: 'HOME' },
        { eventId: 'ev_w2', postId: 'p_wp_lo', type: 'WATCH_PROGRESS', watchPct: 10, activeDurationMs: 1000, feedSurface: 'HOME' },
        { eventId: 'ev_p1', postId: 'p_start', type: 'PLAYBACK_START', feedSurface: 'HOME' },
      ],
    });

    expect(redis.sadd).toHaveBeenCalledWith(
      'rec:seen:u1:HOME',
      'p_skip',
      'p_comp',
      'p_replay',
      'p_wp_hi',
    );
    expect(redis.hincrby).not.toHaveBeenCalledWith(
      expect.any(String),
      'impressions',
      expect.any(Number),
    );
  });
});
