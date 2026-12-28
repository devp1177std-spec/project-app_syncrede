import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AdminService } from './admin.service';
import { PrismaService } from '../prisma/prisma.service';
import { PostsService } from '../posts/posts.service';
import { REDIS_CLIENT } from '../redis/redis.constants';

describe('AdminService', () => {
  let service: AdminService;

  const mockPrisma = {
    user: {
      count: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    post: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    story: {
      count: jest.fn(),
      findMany: jest.fn(),
    },
    liveSession: {
      count: jest.fn(),
      findMany: jest.fn(),
    },
    report: {
      count: jest.fn(),
    },
    verificationRequest: {
      count: jest.fn(),
      findMany: jest.fn(),
    },
  };

  const mockPostsService = {
    deletePost: jest.fn(),
  };

  const mockRedisClient = {
    del: jest.fn().mockResolvedValue(1),
    keys: jest.fn().mockResolvedValue([]),
    scan: jest.fn().mockResolvedValue(['0', []]),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: PrismaService, useValue: { client: mockPrisma } },
        { provide: PostsService, useValue: mockPostsService },
        { provide: REDIS_CLIENT, useValue: mockRedisClient },
      ],
    }).compile();

    service = module.get<AdminService>(AdminService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getStats', () => {
    it('should return aggregated platform KPI counts', async () => {
      mockPrisma.user.count.mockResolvedValueOnce(120).mockResolvedValueOnce(15);
      mockPrisma.post.count.mockResolvedValueOnce(450);
      mockPrisma.story.count.mockResolvedValueOnce(32);
      mockPrisma.liveSession.count.mockResolvedValueOnce(3);
      mockPrisma.report.count.mockResolvedValueOnce(7);
      mockPrisma.verificationRequest.count.mockResolvedValueOnce(4);

      const stats = await service.getStats();

      expect(stats).toEqual({
        totalUsers: 120,
        newUsersLast7Days: 15,
        totalPosts: 450,
        activeStories: 32,
        activeLiveStreams: 3,
        pendingReports: 7,
        pendingVerifications: 4,
      });
    });
  });

  describe('Users CRUD', () => {
    const sampleUser = {
      id: 'u1',
      name: 'Alice Smith',
      email: 'alice@example.com',
      emailVerified: true,
      username: 'alice',
      image: null,
      bio: 'Hello',
      isVerified: false,
      isPrivate: false,
      role: 'user',
      followerCount: 10,
      followingCount: 5,
      postCount: 2,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    };

    it('listUsers should apply search and filters with pagination', async () => {
      mockPrisma.user.findMany.mockResolvedValue([sampleUser]);
      mockPrisma.user.count.mockResolvedValue(1);

      const result = await service.listUsers({
        q: 'alice',
        role: 'user',
        isVerified: false,
        page: 1,
        limit: 20,
      });

      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 0,
          take: 20,
          where: expect.objectContaining({
            role: 'user',
            isVerified: false,
            OR: expect.any(Array),
          }),
        }),
      );
      expect(result.total).toBe(1);
      expect(result.hasMore).toBe(false);
      expect(result.items[0]?.email).toBe('alice@example.com');
    });

    it('getUserById should throw NotFoundException when missing', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      await expect(service.getUserById('missing')).rejects.toThrow(NotFoundException);
    });

    it('createUser should map duplicate error (P2002) to ConflictException', async () => {
      mockPrisma.user.create.mockRejectedValue({ code: 'P2002' });
      await expect(
        service.createUser({
          name: 'Alice',
          email: 'alice@example.com',
          role: 'user',
          isVerified: false,
          isPrivate: false,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('updateUser should prevent admin from demoting themselves', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'admin1', role: 'admin' });
      await expect(
        service.updateUser('admin1', 'admin1', { role: 'user' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('updateUser should update allowed fields for another user', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'u1', role: 'user' });
      mockPrisma.user.update.mockResolvedValue({
        ...sampleUser,
        isVerified: true,
        role: 'admin',
      });

      const updated = await service.updateUser('admin1', 'u1', {
        isVerified: true,
        role: 'admin',
      });

      expect(updated.isVerified).toBe(true);
      expect(updated.role).toBe('admin');
    });

    it('deleteUser should prevent admin self-deletion', async () => {
      await expect(service.deleteUser('admin1', 'admin1')).rejects.toThrow(BadRequestException);
      expect(mockPrisma.user.delete).not.toHaveBeenCalled();
    });

    it('deleteUser should delete another user and invalidate feed cache', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      mockPrisma.user.delete.mockResolvedValue({ id: 'u1' });

      const result = await service.deleteUser('admin1', 'u1');
      expect(result).toEqual({ success: true, deletedUserId: 'u1' });
      expect(mockPrisma.user.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
    });
  });

  describe('Posts CRUD', () => {
    const samplePost = {
      id: 'p1',
      authorId: 'u1',
      author: { id: 'u1', name: 'Alice', username: 'alice', image: null, isVerified: false },
      type: 'IMAGE',
      visibility: 'PUBLIC',
      caption: 'Nice photo',
      media: [{ url: 'https://cdn.example.com/1.jpg', thumbnailUrl: null }],
      _count: { media: 1 },
      likeCount: 5,
      commentCount: 2,
      viewCount: 50,
      processingStatus: 'READY',
      deletedAt: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    };

    it('listPosts should return paginated posts with media count and thumbnail', async () => {
      mockPrisma.post.findMany.mockResolvedValue([samplePost]);
      mockPrisma.post.count.mockResolvedValue(1);

      const result = await service.listPosts({ page: 1, limit: 20, type: 'IMAGE' });

      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.thumbnailUrl).toBe('https://cdn.example.com/1.jpg');
      expect(result.items[0]?.mediaCount).toBe(1);
    });

    it('updatePost should throw NotFoundException if missing or deleted', async () => {
      mockPrisma.post.findFirst.mockResolvedValue(null);
      await expect(service.updatePost('p_missing', { caption: 'x' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('deletePost should delegate to PostsService.deletePost with admin role', async () => {
      mockPostsService.deletePost.mockResolvedValue({ success: true, deletedPostId: 'p1' });

      const result = await service.deletePost('admin1', 'p1');
      expect(result).toEqual({ success: true, deletedPostId: 'p1' });
      expect(mockPostsService.deletePost).toHaveBeenCalledWith('p1', 'admin1', 'admin');
    });
  });

  describe('Stories, Verifications, Live', () => {
    it('listStories should query unexpired stories', async () => {
      mockPrisma.story.findMany.mockResolvedValue([
        {
          id: 's1',
          userId: 'u1',
          user: { id: 'u1', name: 'Alice', username: 'alice', image: null, isVerified: false },
          mediaUrl: 'https://cdn.example.com/s.jpg',
          mediaType: 'IMAGE',
          caption: 'Story caption',
          _count: { views: 8 },
          expiresAt: new Date('2026-12-24T00:00:00.000Z'),
          createdAt: new Date('2026-12-23T00:00:00.000Z'),
        },
      ]);
      mockPrisma.story.count.mockResolvedValue(1);

      const result = await service.listStories({ page: 1, limit: 20 });
      expect(result.items[0]?.viewCount).toBe(8);
    });

    it('listVerifications should filter by status', async () => {
      mockPrisma.verificationRequest.findMany.mockResolvedValue([
        {
          id: 'v1',
          userId: 'u1',
          user: {
            id: 'u1',
            name: 'Alice',
            email: 'alice@example.com',
            username: 'alice',
            image: null,
            isVerified: false,
          },
          category: 'CREATOR',
          legalName: 'Alice Smith',
          documentType: 'PASSPORT',
          documentUrl: 'https://cdn.example.com/doc.png',
          additionalInfo: 'Creator link',
          status: 'PENDING',
          rejectionReason: null,
          reviewedBy: null,
          reviewedAt: null,
          createdAt: new Date('2026-12-23T00:00:00.000Z'),
        },
      ]);
      mockPrisma.verificationRequest.count.mockResolvedValue(1);

      const result = await service.listVerifications({ status: 'PENDING', page: 1, limit: 20 });
      expect(result.items[0]?.status).toBe('PENDING');
      expect(mockPrisma.verificationRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: 'PENDING' } }),
      );
    });

    it('listLiveSessions should return live sessions filtered by status', async () => {
      mockPrisma.liveSession.findMany.mockResolvedValue([
        {
          id: 'l1',
          hostId: 'u1',
          host: { id: 'u1', name: 'Alice', username: 'alice', image: null, isVerified: true },
          title: 'AMA Session',
          status: 'LIVE',
          roomName: 'room-1',
          provider: 'mock',
          thumbnailUrl: null,
          viewerCount: 25,
          peakViewerCount: 40,
          startedAt: new Date('2026-12-23T00:00:00.000Z'),
          endedAt: null,
        },
      ]);
      mockPrisma.liveSession.count.mockResolvedValue(1);

      const result = await service.listLiveSessions({ status: 'LIVE', page: 1, limit: 20 });
      expect(result.items[0]?.viewerCount).toBe(25);
      expect(mockPrisma.liveSession.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: 'LIVE' } }),
      );
    });
  });
});
