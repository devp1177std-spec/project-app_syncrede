import { Test, TestingModule } from '@nestjs/testing';
import { UsersService, getOnboardingStatus } from './users.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { NOTIFICATIONS_QUEUE_TOKEN, NOTIFICATION_JOBS } from '../bullmq/bullmq.constants';
import { StorageService } from '../storage/storage.service';
import {
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { FollowRequestStatus, VerificationStatus } from '@prisma/client';

describe('UsersService', () => {
  let service: UsersService;
  let mockRedis: any;
  let mockQueue: any;
  let mockPrisma: any;

  beforeEach(async () => {
    mockRedis = {
      get: jest.fn(),
      set: jest.fn(),
      exists: jest.fn(),
      zrevrange: jest.fn(),
      pipeline: jest.fn().mockReturnValue({
        zadd: jest.fn(),
        expire: jest.fn(),
        exec: jest.fn().mockResolvedValue([]),
      }),
      sadd: jest.fn().mockResolvedValue(1),
      srem: jest.fn().mockResolvedValue(1),
      incr: jest.fn().mockResolvedValue(1),
    };

    mockQueue = {
      add: jest.fn().mockResolvedValue({ id: 'job_123' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: REDIS_CLIENT, useValue: mockRedis },
        { provide: NOTIFICATIONS_QUEUE_TOKEN, useValue: mockQueue },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);

    // Mock internal prisma client
    mockPrisma = {
      user: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      follow: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
        upsert: jest.fn(),
      },
      followRequest: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        upsert: jest.fn(),
        deleteMany: jest.fn(),
      },
      block: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        upsert: jest.fn(),
        deleteMany: jest.fn(),
      },
      mute: {
        findUnique: jest.fn(),
        upsert: jest.fn(),
        deleteMany: jest.fn(),
      },
      post: {
        findMany: jest.fn(),
      },
      verificationRequest: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn().mockImplementation((ops) => {
        if (Array.isArray(ops)) {
          return Promise.all(ops);
        }
        return ops(mockPrisma);
      }),
    };

    (service as any).prisma = mockPrisma;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ==========================================
  // PROFILE TESTS
  // ==========================================
  describe('getProfileByUsername', () => {
    const mockTargetUser = {
      id: 'target_1',
      name: 'Jane Doe',
      username: 'janedoe',
      bio: 'Developer & Creator',
      image: 'https://cdn.example.com/avatar.jpg',
      coverImage: 'https://cdn.example.com/cover.jpg',
      location: 'San Francisco, CA',
      website: 'https://janedoe.dev',
      isVerified: true,
      isPrivate: false,
      followerCount: 150,
      followingCount: 75,
      postCount: 12,
    };

    it('should return complete user profile with isOnline from Redis for unauthenticated viewer', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockTargetUser);
      mockRedis.get.mockResolvedValue('1728230000'); // Online

      const profile = await service.getProfileByUsername('janedoe');

      expect(profile).toEqual({
        id: 'target_1',
        displayName: 'Jane Doe',
        username: 'janedoe',
        bio: 'Developer & Creator',
        avatar: 'https://cdn.example.com/avatar.jpg',
        cover: 'https://cdn.example.com/cover.jpg',
        location: 'San Francisco, CA',
        website: 'https://janedoe.dev',
        verified: true,
        isOnline: true,
        isPrivate: false,
        followerCount: 150,
        followingCount: 75,
        postCount: 12,
        relationship: {
          isFollowing: false,
          isFollowedBy: false,
          isBlocked: false,
          isBlocking: false,
          isMuted: false,
          requested: false,
        },
      });
      expect(mockRedis.get).toHaveBeenCalledWith('user:presence:target_1');
    });

    it('should return computed relationship flags for authenticated viewer', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockTargetUser);
      mockRedis.get.mockResolvedValue(null); // Offline
      mockPrisma.follow.findUnique
        .mockResolvedValueOnce({ id: 'f1' }) // viewer follows target
        .mockResolvedValueOnce(null); // target does not follow viewer
      mockPrisma.block.findUnique.mockResolvedValue(null);
      mockPrisma.mute.findUnique.mockResolvedValue(null);
      mockPrisma.followRequest.findFirst.mockResolvedValue(null);

      const profile = await service.getProfileByUsername('janedoe', 'viewer_123');

      expect(profile.isOnline).toBe(false);
      expect(profile.relationship).toEqual({
        isFollowing: true,
        isFollowedBy: false,
        isBlocked: false,
        isBlocking: false,
        isMuted: false,
        requested: false,
      });
    });

    it('should throw NotFoundException when user does not exist', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(null);

      await expect(service.getProfileByUsername('nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ==========================================
  // POSTS GRID, CATEGORIES, SORTING & PRIVACY TESTS
  // ==========================================
  describe('getUserPosts', () => {
    const mockUser = {
      id: 'user_1',
      username: 'creator',
      name: 'Creator Name',
      image: 'https://cdn.example.com/avatar.jpg',
      isVerified: true,
      isPrivate: false,
    };

    const mockPosts = [
      {
        id: 'post_1',
        authorId: 'user_1',
        author: mockUser,
        caption: 'Architectural glass study',
        type: 'IMAGE',
        visibility: 'PUBLIC',
        processingStatus: 'READY',
        likeCount: 50,
        commentCount: 5,
        shareCount: 2,
        viewCount: 120,
        score: 14.5,
        durationMs: null,
        background: null,
        createdAt: new Date('2026-10-06T10:00:00Z'),
        media: [
          {
            id: 'm1',
            url: 'https://cdn.example.com/img1.jpg',
            thumbnailUrl: 'https://cdn.example.com/thumb1.jpg',
            type: 'IMAGE',
            width: 1080,
            height: 1080,
            durationMs: null,
            order: 0,
          },
        ],
        poll: null,
        liveSession: null,
      },
    ];

    it('should return latest posts with enriched preview metadata', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.post.findMany.mockResolvedValue(mockPosts);

      const res = await service.getUserPosts('creator', { type: 'ALL', sort: 'latest', limit: 18 });

      expect(res.items).toHaveLength(1);
      expect(res.items[0]).toEqual({
        id: 'post_1',
        thumbUrl: 'https://cdn.example.com/thumb1.jpg',
        type: 'IMAGE',
        mediaCount: 1,
        likeCount: 50,
        commentCount: 5,
        shareCount: 2,
        viewCount: 120,
        createdAt: '2026-10-06T10:00:00.000Z',
        author: {
          id: 'user_1',
          username: 'creator',
          displayName: 'Creator Name',
          avatarUrl: 'https://cdn.example.com/avatar.jpg',
          isVerified: true,
        },
        caption: 'Architectural glass study',
        media: [
          {
            id: 'm1',
            url: 'https://cdn.example.com/img1.jpg',
            thumbnailUrl: 'https://cdn.example.com/thumb1.jpg',
            type: 'IMAGE',
            width: 1080,
            height: 1080,
            durationMs: null,
            order: 0,
          },
        ],
        durationMs: null,
        background: null,
        processingStatus: 'READY',
        poll: null,
        liveSession: null,
      });
      expect(res.hasMore).toBe(false);
    });

    it('should map content category filters to the correct Prisma PostType values', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.post.findMany.mockResolvedValue([]);

      const cases: Array<[any, string | undefined]> = [
        ['ALL', undefined],
        ['VIDEO', 'VIDEO'],
        ['REEL', 'REEL'],
        ['POLL', 'POLL'],
        ['TEXT_POST', 'TEXT'],
        ['LIVE', 'LIVE'],
      ];

      for (const [category, expectedPrismaType] of cases) {
        await service.getUserPosts('creator', { type: category, sort: 'latest', limit: 10 });
        const call = mockPrisma.post.findMany.mock.calls[mockPrisma.post.findMany.mock.calls.length - 1][0];
        if (expectedPrismaType) {
          expect(call.where.type).toBe(expectedPrismaType);
        } else {
          expect(call.where.type).toBeUndefined();
        }
      }
    });

    it('should sort by oldest ascending for both oldest and legacy old values', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.post.findMany.mockResolvedValue(mockPosts);

      await service.getUserPosts('creator', { sort: 'oldest', limit: 18 });
      expect(mockPrisma.post.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      );

      await service.getUserPosts('creator', { sort: 'old', limit: 18 });
      expect(mockPrisma.post.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      );
    });

    it('should sort popular posts deterministically by score and engagement within a category', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.post.findMany.mockResolvedValue([
        {
          ...mockPosts[0],
          id: 'vid_1',
          type: 'VIDEO',
          score: 42.5,
          durationMs: 18000,
        },
        {
          ...mockPosts[0],
          id: 'vid_2',
          type: 'VIDEO',
          score: 21.0,
          durationMs: 9000,
        },
      ]);

      const res = await service.getUserPosts('creator', {
        type: 'VIDEO',
        sort: 'popular',
        limit: 1,
      });

      expect(mockPrisma.post.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            type: 'VIDEO',
            deletedAt: null,
          }),
          orderBy: [
            { score: 'desc' },
            { likeCount: 'desc' },
            { commentCount: 'desc' },
            { shareCount: 'desc' },
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
          take: 2,
        }),
      );
      expect(res.items).toHaveLength(1);
      expect(res.items[0].id).toBe('vid_1');
      expect(res.items[0].durationMs).toBe(18000);
      expect(res.hasMore).toBe(true);
      expect(res.nextCursor).toBeDefined();

      // Next page decodes popular keyset cursor cleanly
      mockPrisma.post.findMany.mockResolvedValue([
        {
          ...mockPosts[0],
          id: 'vid_2',
          type: 'VIDEO',
          score: 21.0,
        },
      ]);
      const page2 = await service.getUserPosts('creator', {
        type: 'VIDEO',
        sort: 'popular',
        cursor: res.nextCursor,
        limit: 1,
      });
      expect(page2.items[0].id).toBe('vid_2');
      expect(page2.hasMore).toBe(false);
    });

    it('should include poll options, voting totals, and live session metadata', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.post.findMany.mockResolvedValue([
        {
          ...mockPosts[0],
          id: 'poll_1',
          type: 'POLL',
          media: [],
          poll: {
            id: 'p_id_1',
            postId: 'poll_1',
            question: 'Favorite material?',
            expiresAt: null,
            isClosed: false,
            totalVotes: 10,
            options: [
              { id: 'opt_1', text: 'Glass', order: 0, voteCount: 7 },
              { id: 'opt_2', text: 'Concrete', order: 1, voteCount: 3 },
            ],
            votes: [{ optionId: 'opt_1' }],
          },
          liveSession: null,
        },
        {
          ...mockPosts[0],
          id: 'live_1',
          type: 'LIVE',
          media: [],
          poll: null,
          liveSession: {
            id: 'ls_1',
            hostId: 'user_1',
            title: 'Studio Tour',
            status: 'ENDED',
            roomName: 'live_room_1',
            provider: 'livekit',
            thumbnailUrl: 'https://cdn.example.com/live-thumb.jpg',
            playbackUrl: null,
            recordingUrl: 'https://cdn.example.com/replay.mp4',
            viewerCount: 0,
            peakViewerCount: 84,
            startedAt: new Date('2026-10-05T10:00:00Z'),
            endedAt: new Date('2026-10-05T11:00:00Z'),
          },
        },
      ]);

      const res = await service.getUserPosts('creator', { type: 'ALL', sort: 'latest', limit: 18 });

      expect(res.items[0].poll).toEqual({
        id: 'p_id_1',
        postId: 'poll_1',
        question: 'Favorite material?',
        expiresAt: null,
        isClosed: false,
        totalVotes: 10,
        options: [
          { id: 'opt_1', text: 'Glass', order: 0, voteCount: 7 },
          { id: 'opt_2', text: 'Concrete', order: 1, voteCount: 3 },
        ],
        userVotedOptionId: 'opt_1',
      });
      expect(res.items[1].thumbUrl).toBe('https://cdn.example.com/live-thumb.jpg');
      expect(res.items[1].liveSession).toMatchObject({
        id: 'ls_1',
        status: 'ENDED',
        recordingUrl: 'https://cdn.example.com/replay.mp4',
        endedAt: '2026-10-05T11:00:00.000Z',
      });
    });

    it('should throw ForbiddenException if account is private and viewer is not following', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'private_1',
        username: 'secret',
        isPrivate: true,
      });
      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.follow.findUnique.mockResolvedValue(null);

      await expect(
        service.getUserPosts('secret', { sort: 'latest' }, 'stranger_1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException when viewer and target have a block relationship', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.block.findFirst.mockResolvedValue({ id: 'blk_1' });
      mockPrisma.follow.findUnique.mockResolvedValue(null);

      await expect(
        service.getUserPosts('creator', { sort: 'latest' }, 'blocked_viewer'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should filter out FOLLOWERS-only posts for non-followers on public accounts', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.follow.findUnique.mockResolvedValue(null);
      mockPrisma.post.findMany.mockResolvedValue([]);

      await service.getUserPosts('creator', { sort: 'latest' }, 'non_follower');

      expect(mockPrisma.post.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            visibility: 'PUBLIC',
            processingStatus: 'READY',
          }),
        }),
      );
    });

    it('should allow owner to see PROCESSING and FOLLOWERS-only posts', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.post.findMany.mockResolvedValue([]);

      await service.getUserPosts('creator', { sort: 'latest' }, 'user_1');

      const lastCall = mockPrisma.post.findMany.mock.calls[mockPrisma.post.findMany.mock.calls.length - 1][0];
      expect(lastCall.where.visibility).toBeUndefined();
      expect(lastCall.where.processingStatus).toEqual({ in: ['READY', 'PROCESSING'] });
    });

    it('should paginate REEL category across multiple pages without duplicates and include media-less reels', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.post.findMany
        .mockResolvedValueOnce([
          {
            ...mockPosts[0],
            id: 'reel_3',
            type: 'REEL',
            media: [],
            caption: 'how your reels going ?',
            background: { type: 'gradient', value: 'linear-gradient(135deg,#6366f1,#ec4899)' },
            createdAt: new Date('2026-10-08T10:00:00Z'),
          },
          {
            ...mockPosts[0],
            id: 'reel_2',
            type: 'REEL',
            createdAt: new Date('2026-10-07T10:00:00Z'),
          },
        ])
        .mockResolvedValueOnce([
          {
            ...mockPosts[0],
            id: 'reel_2',
            type: 'REEL',
            createdAt: new Date('2026-10-07T10:00:00Z'),
          },
        ]);

      const page1 = await service.getUserPosts(
        'creator',
        { type: 'REEL', sort: 'latest', limit: 1 },
        'user_1',
      );
      expect(page1.items.map((i) => i.id)).toEqual(['reel_3']);
      expect(page1.items[0].caption).toBe('how your reels going ?');
      expect(page1.hasMore).toBe(true);
      expect(page1.nextCursor).toBeDefined();

      const page2 = await service.getUserPosts(
        'creator',
        { type: 'REEL', sort: 'latest', cursor: page1.nextCursor, limit: 1 },
        'user_1',
      );
      expect(page2.items.map((i) => i.id)).toEqual(['reel_2']);
      expect(page2.hasMore).toBe(false);
    });
  });

  // ==========================================
  // FOLLOW / UNFOLLOW TESTS
  // ==========================================
  describe('followUser & unfollowUser', () => {
    it('should create follow and increment counters for public target', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'target_pub',
        username: 'public_star',
        isPrivate: false,
        followerCount: 10,
      });
      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.follow.findUnique.mockResolvedValue(null); // Not currently following
      mockPrisma.follow.create.mockResolvedValue({ id: 'f_new' });
      mockPrisma.user.update
        .mockResolvedValueOnce({ followerCount: 11 })
        .mockResolvedValueOnce({ followingCount: 5 });

      const result = await service.followUser('public_star', 'actor_1');

      expect(result).toEqual({
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
        followerCount: 11,
        followingCount: 5,
      });
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOBS.NEW_FOLLOWER,
        expect.objectContaining({ targetUserId: 'target_pub', followerId: 'actor_1' }),
      );
    });

    it('should handle concurrent duplicate follow (P2002) idempotently without incrementing twice', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'target_pub',
        username: 'public_star',
        isPrivate: false,
        followerCount: 10,
      });
      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.follow.findUnique.mockResolvedValue(null);
      mockPrisma.follow.create.mockRejectedValue({ code: 'P2002' });
      mockPrisma.user.findUnique.mockResolvedValue({ followerCount: 11 });

      const result = await service.followUser('public_star', 'actor_1');

      expect(result).toEqual({
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
        followerCount: 11,
      });
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('should create follow request with PENDING status for private target', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'target_priv',
        username: 'private_star',
        isPrivate: true,
        followerCount: 20,
      });
      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.follow.findUnique.mockResolvedValue(null);

      const result = await service.followUser('private_star', 'actor_1');

      expect(result).toEqual({
        status: 'REQUESTED',
        relationship: { isFollowing: false, requested: true },
        followerCount: 20,
      });
      expect(mockPrisma.followRequest.upsert).toHaveBeenCalled();
      expect(mockQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOBS.FOLLOW_REQUEST,
        expect.objectContaining({ receiverId: 'target_priv', senderId: 'actor_1' }),
      );
    });

    it('should be idempotent if already following', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'target_pub',
        username: 'public_star',
        isPrivate: false,
        followerCount: 11,
      });
      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.follow.findUnique.mockResolvedValue({ id: 'f123' }); // Already following

      const result = await service.followUser('public_star', 'actor_1');

      expect(result).toEqual({
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
        followerCount: 11,
      });
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('should unfollow and decrement counters atomically', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'target_pub',
        username: 'public_star',
        followerCount: 11,
      });
      mockPrisma.follow.deleteMany = jest.fn().mockResolvedValue({ count: 1 });
      mockPrisma.user.update
        .mockResolvedValueOnce({ followerCount: 10 })
        .mockResolvedValueOnce({ followingCount: 4 });

      const result = await service.unfollowUser('public_star', 'actor_1');

      expect(result).toEqual({
        status: 'NONE',
        relationship: { isFollowing: false, requested: false },
        followerCount: 10,
        followingCount: 4,
      });
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockPrisma.follow.deleteMany).toHaveBeenCalledWith({
        where: { followerId: 'actor_1', followingId: 'target_pub' },
      });
    });

    it('should not decrement counters on duplicate concurrent unfollow (deleted count = 0)', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'target_pub',
        username: 'public_star',
        followerCount: 10,
      });
      mockPrisma.follow.deleteMany = jest.fn().mockResolvedValue({ count: 0 });

      const result = await service.unfollowUser('public_star', 'actor_1');

      expect(result).toEqual({
        status: 'NONE',
        relationship: { isFollowing: false, requested: false },
        followerCount: 10,
      });
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('should clamp followerCount to 0 if decrement goes negative', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'target_pub',
        username: 'public_star',
        followerCount: 0,
      });
      mockPrisma.follow.deleteMany = jest.fn().mockResolvedValue({ count: 1 });
      mockPrisma.user.update
        .mockResolvedValueOnce({ followerCount: -1 })
        .mockResolvedValueOnce({ followingCount: 0 })
        .mockResolvedValueOnce({ followerCount: 0 });

      const result = await service.unfollowUser('public_star', 'actor_1');

      expect(result.followerCount).toBe(0);
    });

    it('should accept incoming follow request and create follow', async () => {
      mockPrisma.followRequest.findUnique.mockResolvedValue({
        id: 'req_1',
        senderId: 'actor_1',
        receiverId: 'target_user',
        status: FollowRequestStatus.PENDING,
      });
      mockPrisma.follow.findUnique.mockResolvedValue(null);
      mockPrisma.follow.create.mockResolvedValue({ id: 'f_accepted' });
      mockPrisma.user.update
        .mockResolvedValueOnce({ username: 'target_user', followerCount: 15 })
        .mockResolvedValueOnce({ followingCount: 3 });

      const result = await service.acceptFollowRequest('req_1', 'target_user');

      expect(result).toEqual({
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
        followerCount: 15,
      });
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOBS.FOLLOW_ACCEPTED,
        expect.objectContaining({ recipientId: 'actor_1', actorId: 'target_user' }),
      );
    });
  });

  // ==========================================
  // BLOCK & MUTE TESTS
  // ==========================================
  describe('blockUser & muteUser', () => {
    it('should block user and sever mutual follow graph', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'bad_user',
        username: 'spammer',
      });
      mockPrisma.follow.findUnique
        .mockResolvedValueOnce({ id: 'f_actor' })
        .mockResolvedValueOnce({ id: 'f_target' });

      const result = await service.blockUser('spammer', 'actor_1');

      expect(result).toEqual({ isBlocked: true });
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockRedis.sadd).toHaveBeenCalledWith('user:actor_1:blocks', 'bad_user');
    });

    it('should mute user and add to Redis set without breaking follow relations', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'annoying_user',
        username: 'loud',
      });

      const result = await service.muteUser('loud', 'actor_1');

      expect(result).toEqual({ isMuted: true });
      expect(mockPrisma.mute.upsert).toHaveBeenCalled();
      expect(mockRedis.sadd).toHaveBeenCalledWith('user:actor_1:mutes', 'annoying_user');
    });
  });

  // ==========================================
  // VERIFICATION TESTS
  // ==========================================
  describe('verification system', () => {
    it('should submit verification request if user is not verified and has no pending request', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'user_1', isVerified: false });
      mockPrisma.verificationRequest.findFirst.mockResolvedValue(null);
      mockPrisma.verificationRequest.create.mockResolvedValue({
        id: 'vr_1',
        userId: 'user_1',
        category: 'CREATOR',
        legalName: 'Jane Doe',
        documentType: 'PASSPORT',
        documentUrl: 'https://cdn.example.com/pass.jpg',
        status: VerificationStatus.PENDING,
        createdAt: new Date(),
      });

      const res = await service.submitVerificationRequest('user_1', {
        category: 'CREATOR',
        legalName: 'Jane Doe',
        documentType: 'PASSPORT',
        documentUrl: 'https://cdn.example.com/pass.jpg',
      });

      expect(res.status).toBe('PENDING');
      expect(res.legalName).toBe('Jane Doe');
    });

    it('should throw BadRequestException if pending request already exists', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'user_1', isVerified: false });
      mockPrisma.verificationRequest.findFirst.mockResolvedValue({ id: 'vr_existing' });

      await expect(
        service.submitVerificationRequest('user_1', {
          category: 'CREATOR',
          legalName: 'Jane Doe',
          documentType: 'PASSPORT',
          documentUrl: 'https://cdn.example.com/pass.jpg',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should approve verification, set isVerified=true, and dispatch notification', async () => {
      mockPrisma.verificationRequest.findUnique.mockResolvedValue({
        id: 'vr_1',
        userId: 'user_1',
      });
      mockPrisma.verificationRequest.update.mockResolvedValue({
        id: 'vr_1',
        userId: 'user_1',
        category: 'CREATOR',
        legalName: 'Jane Doe',
        documentType: 'PASSPORT',
        documentUrl: 'https://cdn.example.com/pass.jpg',
        status: VerificationStatus.APPROVED,
        reviewedAt: new Date(),
        createdAt: new Date(),
      });

      const res = await service.adminApproveVerification('vr_1', 'admin_999');

      expect(res.status).toBe('APPROVED');
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOBS.VERIFICATION_APPROVED,
        expect.objectContaining({ userId: 'user_1' }),
      );
    });
  });

  // ==========================================
  // ONBOARDING STATUS & PROFILE UPDATE TESTS
  // ==========================================
  describe('Onboarding Status & updateProfile transitions', () => {
    it('getOnboardingStatus correctly identifies COMPLETED, SKIPPED, and NOT_COMPLETED', () => {
      expect(getOnboardingStatus({ onboardingCompletedAt: new Date(), onboardingSkipped: false })).toBe('COMPLETED');
      expect(getOnboardingStatus({ onboardingCompletedAt: null, onboardingSkipped: true })).toBe('SKIPPED');
      expect(getOnboardingStatus({ onboardingCompletedAt: null, onboardingSkipped: false })).toBe('NOT_COMPLETED');
      expect(getOnboardingStatus({})).toBe('NOT_COMPLETED');
    });

    it('updateProfile with skip=true sets onboardingSkipped=true and onboardingCompletedAt=null', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ id: 'u1', name: 'Alice', username: 'alice' });
      mockPrisma.user.update.mockImplementation(({ data }: any) => Promise.resolve({ id: 'u1', ...data }));

      const res = await service.updateProfile('u1', { skip: true });
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: expect.objectContaining({
          onboardingSkipped: true,
          onboardingCompletedAt: null,
        }),
      });
    });

    it('updateProfile with completeOnboarding=true sets onboardingCompletedAt and resets onboardingSkipped to false', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ id: 'u1', name: 'Alice', username: 'alice' });
      mockPrisma.user.update.mockImplementation(({ data }: any) => Promise.resolve({ id: 'u1', ...data }));

      const res = await service.updateProfile('u1', {
        bio: 'Updated bio from Edit Profile',
        completeOnboarding: true,
        skip: false,
      });

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: expect.objectContaining({
          bio: 'Updated bio from Edit Profile',
          onboardingCompletedAt: expect.any(Date),
          onboardingSkipped: false,
        }),
      });
    });

    it('updateProfile with completeOnboarding=false leaves onboardingCompletedAt and onboardingSkipped untouched', async () => {
      mockPrisma.user.update.mockImplementation(({ data }: any) => Promise.resolve({ id: 'u1', ...data }));
      mockPrisma.user.findFirst.mockResolvedValue(null);

      const res = await service.updateProfile('u1', {
        username: 'brand_new_user',
        completeOnboarding: false,
        skip: false,
      });

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: expect.not.objectContaining({
          onboardingCompletedAt: expect.anything(),
          onboardingSkipped: expect.anything(),
        }),
      });
    });

    it('getProfileByUsername returns onboarding fields and status when present', async () => {
      const completionDate = new Date();
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'u1',
        name: 'Alex',
        username: 'alex',
        bio: 'Bio',
        image: null,
        coverImage: null,
        location: null,
        website: null,
        isVerified: true,
        isPrivate: false,
        followerCount: 0,
        followingCount: 0,
        postCount: 0,
        onboardingCompletedAt: completionDate,
        onboardingSkipped: false,
      });

      const profile = await service.getProfileByUsername('alex');
      expect(profile.onboardingStatus).toBe('COMPLETED');
      expect(profile.onboardingCompletedAt).toBe(completionDate);
      expect(profile.onboardingSkipped).toBe(false);
    });
  });

  // ==========================================
  // 4-STEP ONBOARDING, LINKS, BUSINESS & SECURITY TESTS
  // ==========================================
  describe('4-step onboarding & profile extensions', () => {
    it('maps Prisma P2002 race on username to 409 USERNAME_TAKEN with suggestions', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        username: 'oldname',
        onboardingStep: 1,
      });
      mockPrisma.user.findFirst.mockResolvedValue(null);
      mockPrisma.user.findMany = jest.fn().mockResolvedValue([]);
      mockPrisma.user.update.mockRejectedValue({
        code: 'P2002',
        meta: { target: ['username'] },
      });

      await expect(
        service.updateProfile('u1', {
          username: 'Olivia',
          onboardingStep: 2,
          completeOnboarding: false,
          skip: false,
        }),
      ).rejects.toThrow(ConflictException);

      try {
        await service.updateProfile('u1', {
          username: 'Olivia',
          onboardingStep: 2,
          completeOnboarding: false,
          skip: false,
        });
      } catch (err: any) {
        expect(err.getStatus()).toBe(409);
        const response = err.getResponse();
        expect(response.code).toBe('USERNAME_TAKEN');
        expect(Array.isArray(response.details?.suggestions)).toBe(true);
        expect(response.details.suggestions.length).toBeGreaterThan(0);
      }
    });

    it('keeps onboardingStep monotonic (never decreases)', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        username: 'olivia',
        onboardingStep: 3,
      });
      mockPrisma.user.update.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: 'u1', ...data }),
      );

      await service.updateProfile('u1', {
        bio: 'Updated bio',
        onboardingStep: 1,
        completeOnboarding: false,
        skip: false,
      });

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: expect.objectContaining({
          onboardingStep: 3,
        }),
      });
    });

    it('checkUsername treats caller own username as available and rejects reserved words', async () => {
      mockRedis.get.mockResolvedValue(null);
      mockPrisma.user.findMany = jest.fn().mockResolvedValue([]);

      const reserved = await service.checkUsername('admin');
      expect(reserved.available).toBe(false);
      expect(reserved.reason).toBe('RESERVED');
      expect(reserved.suggestions?.length).toBeGreaterThan(0);

      mockPrisma.user.findFirst.mockResolvedValue({ id: 'user_self' });
      const selfRes = await service.checkUsername('Olivia', 'user_self');
      expect(selfRes.available).toBe(true);

      mockRedis.get.mockResolvedValue(
        JSON.stringify({ available: false, ownerId: 'user_self', suggestions: ['olivia_m'] }),
      );
      const otherRes = await service.checkUsername('Olivia', 'other_user');
      expect(otherRes.available).toBe(false);
      expect(otherRes.suggestions).toEqual(['olivia_m']);
    });

    it('verifies image URL ownership and deletes old owned file when replaced', async () => {
      const mockStorage = {
        verifyOwnedImageFile: jest.fn(),
        deleteOwnedFileByUrl: jest.fn().mockResolvedValue(true),
      };
      const moduleWithStorage: TestingModule = await Test.createTestingModule({
        providers: [
          UsersService,
          { provide: REDIS_CLIENT, useValue: mockRedis },
          { provide: NOTIFICATIONS_QUEUE_TOKEN, useValue: mockQueue },
          { provide: StorageService, useValue: mockStorage },
        ],
      }).compile();

      const svcWithStorage = moduleWithStorage.get<UsersService>(UsersService);
      (svcWithStorage as any).prisma = mockPrisma;

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        image: 'http://localhost:4000/api/storage/files/users/u1/avatars/old.jpg',
        coverImage: null,
        onboardingStep: 2,
      });

      // Reject unowned/external URL
      mockStorage.verifyOwnedImageFile.mockResolvedValueOnce({
        valid: false,
        fileKey: null,
        reason: 'Image URL must belong to a file you uploaded to our storage',
      });

      await expect(
        svcWithStorage.updateProfile('u1', {
          avatarUrl: 'https://evil.example.com/avatar.jpg',
          onboardingStep: 2,
          completeOnboarding: false,
          skip: false,
        }),
      ).rejects.toThrow(BadRequestException);

      // Accept owned URL and delete previous owned file
      mockStorage.verifyOwnedImageFile.mockResolvedValueOnce({
        valid: true,
        fileKey: 'users/u1/avatars/new.jpg',
      });
      mockPrisma.user.update.mockResolvedValue({
        id: 'u1',
        image: 'http://localhost:4000/api/storage/files/users/u1/avatars/new.jpg',
      });

      await svcWithStorage.updateProfile('u1', {
        avatarUrl: 'http://localhost:4000/api/storage/files/users/u1/avatars/new.jpg',
        onboardingStep: 2,
        completeOnboarding: false,
        skip: false,
      });

      expect(mockStorage.deleteOwnedFileByUrl).toHaveBeenCalledWith(
        'http://localhost:4000/api/storage/files/users/u1/avatars/old.jpg',
        'u1',
      );
    });

    it('replaces links and computes completeness for PERSONAL vs BUSINESS accounts', async () => {
      mockPrisma.profileLink = {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      };
      mockPrisma.user.update.mockResolvedValue({
        id: 'u1',
        accountType: 'PERSONAL',
        image: 'http://localhost:4000/api/storage/files/users/u1/avatars/a.jpg',
        coverImage: null,
        bio: 'Architect',
        location: 'SF',
        website: 'https://olivia.design',
        links: [{ id: 'l1', url: 'https://olivia.design', position: 0 }],
        businessDetails: null,
      });

      const personalRes = await service.replaceLinks('u1', {
        links: [{ url: 'https://olivia.design' }],
      });
      // PERSONAL earned: avatar(20) + bio(20) + links(15) + location(10) = 65/80 -> 81%
      expect(personalRes.completeness.percentage).toBe(81);

      mockPrisma.businessDetails = {
        upsert: jest.fn().mockResolvedValue({
          category: 'Architecture Studio',
          phone: '+14155551234',
        }),
      };
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        accountType: 'BUSINESS',
        image: 'http://localhost:4000/api/storage/files/users/u1/avatars/a.jpg',
        coverImage: 'http://localhost:4000/api/storage/files/users/u1/covers/c.jpg',
        bio: 'Architect',
        location: 'SF',
        website: 'https://olivia.design',
        links: [{ id: 'l1', url: 'https://olivia.design', position: 0 }],
        businessDetails: {
          category: 'Architecture Studio',
          phone: '+14155551234',
          contactEmail: 'hi@olivia.design',
          hours: { mon: { open: '09:00', close: '18:00' } },
          timezone: 'America/Los_Angeles',
        },
      });

      const bizRes = await service.upsertBusinessDetails('u1', {
        category: 'Architecture Studio',
        phone: '+14155551234',
      });
      expect(bizRes.completeness.percentage).toBe(100);
    });

    it('completeOnboarding validates required fields and skipOnboarding sets SKIPPED', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'u1',
        name: 'A',
        username: null,
        links: [],
        businessDetails: null,
      });

      await expect(service.completeOnboarding('u1')).rejects.toThrow(BadRequestException);

      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'u1',
        name: 'Olivia Martinez',
        username: 'olivia',
        links: [],
        businessDetails: null,
      });
      mockPrisma.user.update.mockResolvedValueOnce({ id: 'u1' });
      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: 'u1',
        name: 'Olivia Martinez',
        username: 'olivia',
        bio: null,
        image: null,
        coverImage: null,
        location: null,
        website: null,
        isVerified: false,
        isPrivate: false,
        followerCount: 0,
        followingCount: 0,
        postCount: 0,
        accountType: 'PERSONAL',
        onboardingStep: 4,
        onboardingCompletedAt: new Date(),
        onboardingSkipped: false,
        links: [],
        businessDetails: null,
        lat: 37.7749,
        lng: -122.4194,
      });

      const completed = await service.completeOnboarding('u1');
      expect(completed.onboardingStatus).toBe('COMPLETED');
      expect(completed.completeness).toBeDefined();
      expect((completed as any).lat).toBeUndefined();
      expect((completed as any).lng).toBeUndefined();

      mockPrisma.user.findUnique.mockResolvedValueOnce({ id: 'u1', username: 'olivia' });
      mockPrisma.user.update.mockResolvedValueOnce({ id: 'u1', onboardingSkipped: true });
      const skipped = await service.skipOnboarding('u1');
      expect(skipped).toEqual({ status: 'SKIPPED' });
    });

    it('never exposes lat or lng in public getProfileByUsername and builds Google Maps directions from business address', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'biz_1',
        name: 'Studio North',
        username: 'studio_north',
        bio: 'Design studio',
        image: null,
        coverImage: null,
        location: 'San Francisco, CA',
        website: 'https://studionorth.example',
        isVerified: true,
        isPrivate: false,
        followerCount: 10,
        followingCount: 5,
        postCount: 2,
        accountType: 'BUSINESS',
        lat: 37.7749,
        lng: -122.4194,
        links: [],
        businessDetails: {
          category: 'Architecture',
          address: '123 Market St, San Francisco, CA 94105',
        },
      });
      mockRedis.get.mockResolvedValue(null);

      const publicProfile = await service.getProfileByUsername('studio_north', 'viewer_99');
      expect((publicProfile as any).lat).toBeUndefined();
      expect((publicProfile as any).lng).toBeUndefined();
      expect(publicProfile.completeness).toBeUndefined();
      expect(publicProfile.location).toBe('San Francisco, CA');
      expect(publicProfile.businessDetails?.address).toBe(
        '123 Market St, San Francisco, CA 94105',
      );
      expect(publicProfile.directionsUrl).toBe(
        'https://www.google.com/maps/search/?api=1&query=123%20Market%20St%2C%20San%20Francisco%2C%20CA%2094105',
      );
    });
  });

  describe('getUserPosts visibility filtering', () => {
    it('excludes deleted and non-READY posts for other viewers, while allowing owners to see PROCESSING posts', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'user_1',
        username: 'creator',
        isPrivate: false,
      });
      mockPrisma.post.findMany.mockResolvedValue([]);

      await service.getUserPosts('creator', { sort: 'latest', limit: 18 }, 'other_viewer');
      expect(mockPrisma.post.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            authorId: 'user_1',
            deletedAt: null,
            processingStatus: 'READY',
          }),
        }),
      );

      await service.getUserPosts('creator', { sort: 'latest', limit: 18 }, 'user_1');
      expect(mockPrisma.post.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            authorId: 'user_1',
            deletedAt: null,
            processingStatus: { in: ['READY', 'PROCESSING'] },
          }),
        }),
      );
    });
  });

  describe('searchUsers', () => {
    it('excludes current viewer and blocked users, filters by query, and resolves relationships + cursor pagination', async () => {
      mockPrisma.block.findMany.mockResolvedValue([
        { blockerId: 'viewer_1', blockedId: 'blocked_user' },
      ]);
      mockPrisma.user.findMany.mockResolvedValue([
        {
          id: 'u_2',
          username: 'alexmorgan',
          name: 'Alex Morgan',
          image: 'https://cdn.example.com/alex.jpg',
          bio: 'Photographer',
          isVerified: true,
          isPrivate: false,
          followerCount: 1200,
        },
        {
          id: 'u_3',
          username: 'alex_dev',
          name: 'Alex Rivera',
          image: null,
          bio: null,
          isVerified: false,
          isPrivate: true,
          followerCount: 400,
        },
      ]);
      mockPrisma.follow.findMany
        .mockResolvedValueOnce([{ followingId: 'u_2' }])
        .mockResolvedValueOnce([]);
      mockPrisma.followRequest.findMany.mockResolvedValue([
        { receiverId: 'u_3' },
      ]);

      const result = await service.searchUsers({ q: 'alex', limit: 1 }, 'viewer_1');

      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              { id: { notIn: ['viewer_1', 'blocked_user'] } },
              {
                OR: [
                  { username: { contains: 'alex', mode: 'insensitive' } },
                  { displayUsername: { contains: 'alex', mode: 'insensitive' } },
                  { name: { contains: 'alex', mode: 'insensitive' } },
                ],
              },
            ],
          },
          take: 2,
        }),
      );
      expect(result.hasMore).toBe(true);
      expect(result.nextCursor).toBe(
        Buffer.from(JSON.stringify({ followerCount: 1200, id: 'u_2' }), 'utf8').toString('base64'),
      );
      expect(result.items).toEqual([
        {
          id: 'u_2',
          username: 'alexmorgan',
          displayName: 'Alex Morgan',
          avatar: 'https://cdn.example.com/alex.jpg',
          bio: 'Photographer',
          verified: true,
          isPrivate: false,
          followerCount: 1200,
          relationship: {
            isFollowing: true,
            isFollowedBy: false,
            requested: false,
          },
        },
      ]);
    });

    it('falls back to full user ID (not empty string or fabricated handle) when username is null in search results', async () => {
      mockPrisma.block.findMany.mockResolvedValue([]);
      mockPrisma.user.findMany.mockResolvedValue([
        {
          id: 'LzjeozFullId123456',
          username: null,
          name: 'Alex No Handle',
          image: null,
          bio: null,
          isVerified: false,
          isPrivate: false,
          followerCount: 10,
        },
      ]);
      mockPrisma.follow.findMany.mockResolvedValue([]);
      mockPrisma.followRequest.findMany.mockResolvedValue([]);

      const result = await service.searchUsers({ q: 'alex', limit: 10 }, 'viewer_1');
      expect(result.items[0].username).toBe('LzjeozFullId123456');
      expect(result.items[0].displayName).toBe('Alex No Handle');
    });
  });

  describe('Compulsory username onboarding & profile lookup by ID', () => {
    it('loads a user profile by full ID when username is null and returns NOT_COMPLETED onboardingStatus', async () => {
      const fullId = 'LzjeozFullId123456';
      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: fullId,
        name: 'No Username',
        username: null,
        bio: null,
        image: null,
        coverImage: null,
        location: null,
        website: null,
        isVerified: false,
        isPrivate: false,
        followerCount: 0,
        followingCount: 0,
        postCount: 0,
        onboardingCompletedAt: null,
        onboardingSkipped: true,
        links: [],
        businessDetails: null,
      });

      const profile = await service.getProfileByUsername(fullId, fullId);
      expect(profile.id).toBe(fullId);
      expect(profile.username).toBe(fullId);
      expect(profile.onboardingStatus).toBe('NOT_COMPLETED');
    });

    it('throws NotFoundException for genuinely missing users', async () => {
      mockPrisma.user.findFirst.mockResolvedValueOnce(null);
      await expect(service.getProfileByUsername('user_Lzjeoz')).rejects.toThrow(NotFoundException);
    });

    it('rejects completeOnboarding and updateProfile completion when username is missing or invalid', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u_missing_handle',
        name: 'Alice',
        username: null,
        links: [],
        businessDetails: null,
      });

      await expect(service.completeOnboarding('u_missing_handle')).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        service.updateProfile('u_missing_handle', {
          name: 'Alice',
          completeOnboarding: true,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.updateProfile('u_missing_handle', {
          skip: true,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(service.skipOnboarding('u_missing_handle')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('allows intermediate onboarding step saves without requiring completion', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u_step2',
        name: 'Alice',
        username: null,
        onboardingStep: 1,
      });
      mockPrisma.$transaction.mockImplementationOnce(async (fn: any) =>
        fn({
          user: {
            update: jest.fn().mockResolvedValue({
              id: 'u_step2',
              name: 'Alice',
              username: null,
              bio: 'Hello world',
              onboardingStep: 3,
            }),
          },
        }),
      );

      const updated = await service.updateProfile('u_step2', {
        bio: 'Hello world',
        onboardingStep: 3,
        completeOnboarding: false,
      });
      expect(updated.bio).toBe('Hello world');
    });

    it('allows completing onboarding once a valid username is saved', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u_valid',
        name: 'Alice',
        username: 'alice_ok',
        links: [],
        businessDetails: null,
      });
      mockPrisma.user.update = jest.fn().mockResolvedValue({
        id: 'u_valid',
        name: 'Alice',
        username: 'alice_ok',
      });
      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: 'u_valid',
        name: 'Alice',
        username: 'alice_ok',
        bio: null,
        image: null,
        coverImage: null,
        location: null,
        website: null,
        isVerified: false,
        isPrivate: false,
        followerCount: 0,
        followingCount: 0,
        postCount: 0,
        onboardingCompletedAt: new Date(),
        onboardingSkipped: false,
        links: [],
        businessDetails: null,
      });

      const profile = await service.completeOnboarding('u_valid');
      expect(profile.username).toBe('alice_ok');
      expect(profile.onboardingStatus).toBe('COMPLETED');
    });
  });
});
