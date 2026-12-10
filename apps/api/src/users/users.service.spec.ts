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
  // POSTS GRID & POPULAR RANKING TESTS
  // ==========================================
  describe('getUserPosts', () => {
    const mockUser = {
      id: 'user_1',
      username: 'creator',
      isPrivate: false,
    };

    const mockPosts = [
      {
        id: 'post_1',
        authorId: 'user_1',
        type: 'IMAGE',
        likeCount: 50,
        commentCount: 5,
        shareCount: 2,
        createdAt: new Date('2026-10-06T10:00:00Z'),
        media: [
          { url: 'https://cdn.example.com/img1.jpg', thumbnailUrl: 'https://cdn.example.com/thumb1.jpg' },
        ],
      },
    ];

    it('should return latest posts with grid thumbnail and media count', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockPrisma.post.findMany.mockResolvedValue(mockPosts);

      const res = await service.getUserPosts('creator', { sort: 'latest', limit: 18 });

      expect(res.items).toHaveLength(1);
      expect(res.items[0]).toEqual({
        id: 'post_1',
        thumbUrl: 'https://cdn.example.com/thumb1.jpg',
        type: 'IMAGE',
        mediaCount: 1,
        likeCount: 50,
        commentCount: 5,
        createdAt: '2026-10-06T10:00:00.000Z',
      });
      expect(res.hasMore).toBe(false);
    });

    it('should throw ForbiddenException if account is private and viewer is not following', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'private_1',
        username: 'secret',
        isPrivate: true,
      });
      mockPrisma.follow.findUnique.mockResolvedValue(null);

      await expect(
        service.getUserPosts('secret', { sort: 'latest' }, 'stranger_1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should compute popular posts ranking on Redis cache miss and populate Redis ZSET', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockRedis.exists.mockResolvedValue(0); // Cache miss
      mockPrisma.post.findMany
        .mockResolvedValueOnce([
          {
            id: 'post_1',
            likeCount: 100,
            commentCount: 20,
            shareCount: 10,
            createdAt: new Date(Date.now() - 3600 * 1000), // 1 hour ago
          },
        ])
        .mockResolvedValueOnce(mockPosts);

      mockRedis.zrevrange.mockResolvedValue(['post_1']);

      const res = await service.getUserPosts('creator', { sort: 'popular', limit: 18 });

      expect(mockRedis.pipeline).toHaveBeenCalled();
      expect(res.items).toHaveLength(1);
      expect(res.items[0].id).toBe('post_1');
    });

    it('should return popular posts from Redis ZSET on cache hit', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(mockUser);
      mockRedis.exists.mockResolvedValue(1); // Cache hit
      mockRedis.zrevrange.mockResolvedValue(['post_1']);
      mockPrisma.post.findMany.mockResolvedValue(mockPosts);

      const res = await service.getUserPosts('creator', { sort: 'popular', limit: 18 });

      expect(mockRedis.zrevrange).toHaveBeenCalledWith(
        'user:user_1:popular_posts',
        0,
        18,
      );
      expect(res.items).toHaveLength(1);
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
      });
      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.follow.findUnique.mockResolvedValue(null); // Not currently following

      const result = await service.followUser('public_star', 'actor_1');

      expect(result).toEqual({
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
      });
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOBS.NEW_FOLLOWER,
        expect.objectContaining({ targetUserId: 'target_pub', followerId: 'actor_1' }),
      );
    });

    it('should create follow request with PENDING status for private target', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'target_priv',
        username: 'private_star',
        isPrivate: true,
      });
      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.follow.findUnique.mockResolvedValue(null);

      const result = await service.followUser('private_star', 'actor_1');

      expect(result).toEqual({
        status: 'REQUESTED',
        relationship: { isFollowing: false, requested: true },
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
      });
      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.follow.findUnique.mockResolvedValue({ id: 'f123' }); // Already following

      const result = await service.followUser('public_star', 'actor_1');

      expect(result).toEqual({
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
      });
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('should unfollow and decrement counters atomically', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'target_pub',
        username: 'public_star',
      });
      mockPrisma.follow.findUnique.mockResolvedValue({ id: 'f123' });

      const result = await service.unfollowUser('public_star', 'actor_1');

      expect(result).toEqual({
        status: 'NONE',
        relationship: { isFollowing: false, requested: false },
      });
      expect(mockPrisma.$transaction).toHaveBeenCalled();
    });

    it('should accept incoming follow request and create follow', async () => {
      mockPrisma.followRequest.findUnique.mockResolvedValue({
        id: 'req_1',
        senderId: 'actor_1',
        receiverId: 'target_user',
        status: FollowRequestStatus.PENDING,
      });

      const result = await service.acceptFollowRequest('req_1', 'target_user');

      expect(result).toEqual({
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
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
});
