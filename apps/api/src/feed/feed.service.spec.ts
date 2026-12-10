import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { FeedService } from './feed.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';

function makeRawPost(overrides: Record<string, any> = {}) {
  const createdAt = overrides.createdAt ?? new Date('2026-12-10T10:00:00.000Z');
  return {
    id: 'p1',
    authorId: 'author-1',
    type: 'IMAGE',
    visibility: 'PUBLIC',
    caption: 'Hello world',
    location: 'NYC',
    tags: ['#hello'],
    textOverlays: null,
    audio: null,
    background: null,
    durationMs: null,
    processingStatus: 'READY',
    processingError: null,
    deletedAt: null,
    likeCount: 3,
    commentCount: 1,
    shareCount: 0,
    viewCount: 10,
    createdAt,
    updatedAt: createdAt,
    author: {
      id: 'author-1',
      username: 'alice',
      displayUsername: 'Alice',
      name: 'Alice',
      image: '/avatar.png',
      isVerified: true,
      location: 'NYC',
      isPrivate: false,
    },
    media: [
      {
        id: 'm1',
        url: '/uploads/users/author-1/posts/images/pic.jpg',
        path: 'users/author-1/posts/images/pic.jpg',
        thumbnailUrl: null,
        thumbnailPath: null,
        type: 'IMAGE',
        mimeType: 'image/jpeg',
        size: 1024,
        width: 800,
        height: 600,
        durationMs: null,
        processingStatus: 'READY',
        order: 0,
      },
    ],
    poll: null,
    likes: [],
    saves: [],
    comments: [],
    ...overrides,
  };
}

describe('FeedService', () => {
  let service: FeedService;

  const prismaMock = {
    follow: { findMany: jest.fn() },
    block: { findMany: jest.fn() },
    mute: { findMany: jest.fn() },
    post: { findMany: jest.fn() },
  };

  const redisMock = {
    get: jest.fn(),
    set: jest.fn(),
    smembers: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    redisMock.get.mockResolvedValue(null);
    redisMock.set.mockResolvedValue('OK');
    redisMock.smembers.mockResolvedValue([]);
    prismaMock.follow.findMany.mockResolvedValue([]);
    prismaMock.block.findMany.mockResolvedValue([]);
    prismaMock.mute.findMany.mockResolvedValue([]);
    prismaMock.post.findMany.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FeedService,
        { provide: PrismaService, useValue: { client: prismaMock } },
        { provide: REDIS_CLIENT, useValue: redisMock },
      ],
    }).compile();

    service = module.get<FeedService>(FeedService);
  });

  it('rejects tab=following with 401 Unauthorized when unauthenticated', async () => {
    await expect(service.getFeed({ tab: 'following', type: 'ALL', limit: 15 })).rejects.toThrow(
      UnauthorizedException,
    );
    expect(prismaMock.post.findMany).not.toHaveBeenCalled();
  });

  it('returns cached public for-you feed on anonymous page-1 hit and populates cache on miss', async () => {
    const cachedPayload = {
      items: [{ id: 'cached-p1' }],
      hasMore: false,
    };
    redisMock.get
      .mockResolvedValueOnce('3')
      .mockResolvedValueOnce(JSON.stringify(cachedPayload));

    const hitRes = await service.getFeed({ tab: 'for-you', type: 'ALL', limit: 15 });
    expect(hitRes).toEqual(cachedPayload);
    expect(prismaMock.post.findMany).not.toHaveBeenCalled();

    redisMock.get.mockResolvedValueOnce('3').mockResolvedValueOnce(null);
    prismaMock.post.findMany.mockResolvedValueOnce([makeRawPost()]);

    const missRes = await service.getFeed({ tab: 'for-you', type: 'ALL', limit: 15 });
    expect(missRes.items).toHaveLength(1);
    expect(missRes.items[0].id).toBe('p1');
    expect(prismaMock.post.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          deletedAt: null,
          AND: [
            {
              processingStatus: 'READY',
              visibility: 'PUBLIC',
              author: { isPrivate: false },
            },
          ],
        },
      }),
    );
    expect(redisMock.set).toHaveBeenCalledWith(
      'feed:public:v3:for-you:ALL:15',
      expect.any(String),
      'EX',
      20,
    );
  });

  it('excludes blocked/muted users (Redis + DB), respects private accounts, and shows owner PROCESSING posts', async () => {
    prismaMock.follow.findMany.mockResolvedValueOnce([
      { followingId: 'friend-1' },
      { followingId: 'blocked-friend' },
    ]);
    prismaMock.block.findMany.mockResolvedValueOnce([
      { blockerId: 'blocked-by-other', blockedId: 'viewer-1' },
    ]);
    prismaMock.mute.findMany.mockResolvedValueOnce([{ mutedId: 'muted-1' }]);
    redisMock.smembers.mockImplementation((key: string) => {
      if (key === 'user:viewer-1:blocks') return Promise.resolve(['blocked-friend']);
      if (key === 'user:viewer-1:mutes') return Promise.resolve(['redis-muted']);
      return Promise.resolve([]);
    });

    prismaMock.post.findMany.mockResolvedValueOnce([
      makeRawPost({
        id: 'p-own-proc',
        authorId: 'viewer-1',
        type: 'REEL',
        processingStatus: 'PROCESSING',
      }),
      makeRawPost({
        id: 'p-friend-private',
        authorId: 'friend-1',
        visibility: 'FOLLOWERS',
        likes: [{ id: 'like-1' }],
        saves: [{ id: 'save-1' }],
        poll: {
          id: 'poll-1',
          postId: 'p-friend-private',
          question: 'Cats or Dogs?',
          expiresAt: null,
          isClosed: false,
          totalVotes: 4,
          options: [
            { id: 'opt-1', text: 'Cats', order: 0, voteCount: 3 },
            { id: 'opt-2', text: 'Dogs', order: 1, voteCount: 1 },
          ],
          votes: [{ optionId: 'opt-1' }],
        },
      }),
    ]);

    const res = await service.getFeed({ tab: 'for-you', type: 'ALL', limit: 15 }, 'viewer-1');

    const callArg = prismaMock.post.findMany.mock.calls[0][0];
    expect(callArg.where.AND).toEqual(
      expect.arrayContaining([
        {
          authorId: {
            notIn: expect.arrayContaining([
              'blocked-by-other',
              'muted-1',
              'blocked-friend',
              'redis-muted',
            ]),
          },
        },
        {
          OR: [
            {
              authorId: 'viewer-1',
              processingStatus: { in: ['READY', 'PROCESSING', 'FAILED'] },
            },
            {
              visibility: 'PUBLIC',
              author: { isPrivate: false },
              processingStatus: 'READY',
            },
            {
              authorId: { in: ['friend-1'] },
              processingStatus: 'READY',
            },
          ],
        },
      ]),
    );

    expect(res.items[0].processingStatus).toBe('PROCESSING');
    expect(res.items[1].author.isFollowing).toBe(true);
    expect(res.items[1].likedByMe).toBe(true);
    expect(res.items[1].savedByMe).toBe(true);
    expect(res.items[1].poll?.userVotedOptionId).toBe('opt-1');
  });

  it('handles following tab empty when following nobody (or all followed are blocked/muted)', async () => {
    prismaMock.follow.findMany.mockResolvedValueOnce([{ followingId: 'muted-1' }]);
    prismaMock.mute.findMany.mockResolvedValueOnce([{ mutedId: 'muted-1' }]);

    const res = await service.getFeed({ tab: 'following', type: 'ALL', limit: 15 }, 'viewer-1');
    expect(res).toEqual({ items: [], nextCursor: undefined, hasMore: false });
    expect(prismaMock.post.findMany).not.toHaveBeenCalled();
  });

  it('applies type filters (MEDIA, REEL, TEXT, POLL) and keyset cursor pagination', async () => {
    const p1 = makeRawPost({
      id: 'p-1',
      createdAt: new Date('2026-12-10T12:00:00.000Z'),
      type: 'TEXT',
      media: [],
    });
    const p2 = makeRawPost({
      id: 'p-2',
      createdAt: new Date('2026-12-10T11:00:00.000Z'),
      type: 'TEXT',
      media: [],
    });
    prismaMock.post.findMany.mockResolvedValueOnce([p1, p2]);

    const page1 = await service.getFeed({ tab: 'for-you', type: 'TEXT', limit: 1 }, 'viewer-1');
    expect(page1.hasMore).toBe(true);
    expect(page1.items).toHaveLength(1);
    expect(page1.nextCursor).toBeTruthy();

    prismaMock.post.findMany.mockResolvedValueOnce([]);
    await service.getFeed(
      { tab: 'for-you', type: 'MEDIA', cursor: page1.nextCursor, limit: 10 },
      'viewer-1',
    );
    const secondQueryWhere = prismaMock.post.findMany.mock.calls[1][0].where;
    expect(secondQueryWhere.AND).toEqual(
      expect.arrayContaining([
        { type: { in: ['IMAGE', 'VIDEO', 'ALBUM'] } },
        {
          OR: [
            { createdAt: { lt: new Date('2026-12-10T12:00:00.000Z') } },
            { createdAt: new Date('2026-12-10T12:00:00.000Z'), id: { lt: 'p-1' } },
          ],
        },
      ]),
    );

    prismaMock.post.findMany.mockResolvedValueOnce([]);
    await service.getFeed({ tab: 'for-you', type: 'POLL', limit: 10 }, 'viewer-1');
    expect(prismaMock.post.findMany.mock.calls[2][0].where.AND).toEqual(
      expect.arrayContaining([{ OR: [{ type: 'POLL' }, { poll: { isNot: null } }] }]),
    );
  });
});
