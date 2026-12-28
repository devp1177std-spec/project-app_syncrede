import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PostsService } from './posts.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { SocketEvents } from '@social/types';
import {
  MAINTENANCE_JOBS,
  MAINTENANCE_QUEUE_TOKEN,
  NOTIFICATION_JOBS,
  NOTIFICATIONS_QUEUE_TOKEN,
  VIDEO_PROCESSING_JOBS,
  VIDEO_PROCESSING_QUEUE_TOKEN,
} from '../bullmq/bullmq.constants';

describe('PostsService', () => {
  let service: PostsService;
  let mockPrisma: any;
  let mockStorage: any;
  let mockRedis: any;
  let mockVideoQueue: any;
  let mockMaintenanceQueue: any;
  let mockNotificationsQueue: any;
  let mockRealtimeGateway: any;

  const baseAuthor = {
    id: 'author_1',
    username: 'olivia',
    displayUsername: 'Olivia',
    name: 'Olivia M',
    image: null,
    isVerified: true,
    location: 'SF',
    isPrivate: false,
  };

  function makePostRecord(overrides: Record<string, any> = {}) {
    const now = new Date('2026-12-10T10:00:00.000Z');
    return {
      id: 'post_1',
      authorId: 'author_1',
      type: 'IMAGE',
      visibility: 'PUBLIC',
      caption: 'Hello',
      location: 'SF',
      tags: ['test'],
      textOverlays: null,
      audio: null,
      background: null,
      durationMs: null,
      processingStatus: 'READY',
      processingError: null,
      deletedAt: null,
      likeCount: 0,
      commentCount: 0,
      shareCount: 0,
      viewCount: 0,
      author: baseAuthor,
      media: [
        {
          id: 'media_1',
          postId: 'post_1',
          url: 'http://localhost:4000/api/storage/files/users/author_1/posts/images/pic.jpg',
          path: 'users/author_1/posts/images/pic.jpg',
          thumbnailUrl: null,
          thumbnailPath: null,
          type: 'IMAGE',
          mimeType: 'image/jpeg',
          size: 1024,
          width: null,
          height: null,
          durationMs: null,
          processingStatus: 'READY',
          order: 0,
        },
      ],
      poll: null,
      likes: [],
      saves: [],
      createdAt: now,
      updatedAt: now,
      ...overrides,
    };
  }

  beforeEach(async () => {
    mockPrisma = {
      user: {
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      post: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      postMedia: {
        updateMany: jest.fn(),
      },
      postLike: {
        findUnique: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
      postSave: {
        findUnique: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
      postComment: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        updateMany: jest.fn(),
      },
      postPoll: {
        update: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
      postPollOption: {
        update: jest.fn(),
      },
      postPollVote: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      block: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      follow: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn(async (cb: any) => cb(mockPrisma)),
    };

    mockStorage = {
      verifyOwnedMediaFile: jest.fn().mockResolvedValue({
        valid: true,
        fileKey: 'users/author_1/posts/images/pic.jpg',
      }),
      extractOwnedStorageKey: jest.fn((url: string) =>
        url.includes('users/author_1/') ? 'users/author_1/posts/images/pic.jpg' : null,
      ),
    };

    mockRedis = {
      del: jest.fn().mockResolvedValue(1),
    };

    mockVideoQueue = {
      add: jest.fn().mockResolvedValue({ id: 'vid_job_1' }),
    };

    mockMaintenanceQueue = {
      add: jest.fn().mockResolvedValue({ id: 'purge_job_1' }),
    };

    mockNotificationsQueue = {
      add: jest.fn().mockResolvedValue({ id: 'notif_job_1' }),
    };

    mockRealtimeGateway = {
      emitGlobal: jest.fn(),
      emitToRoom: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PostsService,
        { provide: PrismaService, useValue: { client: mockPrisma } },
        { provide: StorageService, useValue: mockStorage },
        { provide: REDIS_CLIENT, useValue: mockRedis },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              if (key === 'SOFT_DELETE_MEDIA_GRACE_DAYS') return 7;
              if (key === 'MAX_REEL_DURATION_SEC') return 30;
              return undefined;
            }),
          },
        },
        { provide: VIDEO_PROCESSING_QUEUE_TOKEN, useValue: mockVideoQueue },
        { provide: MAINTENANCE_QUEUE_TOKEN, useValue: mockMaintenanceQueue },
        { provide: NOTIFICATIONS_QUEUE_TOKEN, useValue: mockNotificationsQueue },
        { provide: RealtimeGateway, useValue: mockRealtimeGateway },
      ],
    }).compile();

    service = module.get<PostsService>(PostsService);
  });

  describe('createPost & transitionPostToReady', () => {
    it('creates POLL, IMAGE, and ALBUM posts as READY and increments User.postCount exactly once each', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'author_1' });

      mockPrisma.post.create.mockResolvedValueOnce(
        makePostRecord({ type: 'POLL', media: [], caption: null }),
      );
      await service.createPost('author_1', {
        type: 'POLL',
        visibility: 'PUBLIC',
        poll: { question: 'Pick one', options: ['A', 'B'] },
      });

      mockPrisma.post.create.mockResolvedValueOnce(
        makePostRecord({ type: 'IMAGE' }),
      );
      await service.createPost('author_1', {
        type: 'IMAGE',
        visibility: 'PUBLIC',
        media: [
          {
            url: 'http://localhost:4000/api/storage/files/users/author_1/posts/images/pic.jpg',
            type: 'IMAGE',
          },
        ],
      });

      mockPrisma.post.create.mockResolvedValueOnce(
        makePostRecord({ type: 'ALBUM' }),
      );
      await service.createPost('author_1', {
        type: 'ALBUM',
        visibility: 'PUBLIC',
        media: [
          {
            url: 'http://localhost:4000/api/storage/files/users/author_1/posts/images/pic.jpg',
            type: 'IMAGE',
          },
          {
            url: 'http://localhost:4000/api/storage/files/users/author_1/posts/images/pic2.jpg',
            type: 'IMAGE',
          },
        ],
      });

      expect(mockPrisma.user.update).toHaveBeenCalledTimes(3);
      for (const call of mockPrisma.user.update.mock.calls) {
        expect(call[0]).toEqual({
          where: { id: 'author_1' },
          data: { postCount: { increment: 1 } },
        });
      }
    });

    it('creates TEXT post as READY and increments User.postCount immediately', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'author_1' });
      mockPrisma.post.create.mockResolvedValue(
        makePostRecord({ type: 'TEXT', media: [], caption: 'Thought of the day' }),
      );

      const res = await service.createPost('author_1', {
        type: 'TEXT',
        caption: 'Thought of the day',
        visibility: 'PUBLIC',
      });

      expect(res.type).toBe('TEXT');
      expect(res.processingStatus).toBe('READY');
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'author_1' },
        data: { postCount: { increment: 1 } },
      });
      expect(mockRedis.del).toHaveBeenCalledWith('user:author_1:popular_posts');
      expect(mockVideoQueue.add).not.toHaveBeenCalled();
    });

    it('creates REEL as PROCESSING without incrementing User.postCount and enqueues video:process', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'author_1' });
      mockStorage.verifyOwnedMediaFile.mockResolvedValue({
        valid: true,
        fileKey: 'users/author_1/reels/videos/clip.mp4',
      });
      mockPrisma.post.create.mockResolvedValue(
        makePostRecord({
          id: 'reel_1',
          type: 'REEL',
          processingStatus: 'PROCESSING',
          media: [
            {
              id: 'm_reel_1',
              url: 'http://localhost:4000/api/storage/files/users/author_1/reels/videos/clip.mp4',
              path: 'users/author_1/reels/videos/clip.mp4',
              type: 'VIDEO',
              processingStatus: 'PROCESSING',
              order: 0,
            },
          ],
        }),
      );

      const res = await service.createPost('author_1', {
        type: 'REEL',
        visibility: 'PUBLIC',
        media: [
          {
            url: 'http://localhost:4000/api/storage/files/users/author_1/reels/videos/clip.mp4',
            type: 'VIDEO',
          },
        ],
      });

      expect(res.processingStatus).toBe('PROCESSING');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
      expect(mockVideoQueue.add).toHaveBeenCalledWith(
        VIDEO_PROCESSING_JOBS.PROCESS_VIDEO,
        expect.objectContaining({
          postId: 'reel_1',
          mediaId: 'm_reel_1',
          type: 'REEL',
          maxDurationSec: 30,
        }),
        expect.objectContaining({
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 200 },
        }),
      );
    });

    it('rejects 4th concurrent PROCESSING video/reel upload with 429', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'author_1' });
      mockPrisma.post.count.mockResolvedValueOnce(3);

      await expect(
        service.createPost('author_1', {
          type: 'REEL',
          visibility: 'PUBLIC',
          media: [
            {
              url: 'http://localhost:4000/api/storage/files/users/author_1/reels/videos/clip.mp4',
              type: 'VIDEO',
            },
          ],
        }),
      ).rejects.toThrow(HttpException);
    });

    it('schedules repeatable stuck-processing and orphan-cleanup maintenance jobs on init', async () => {
      await service.onModuleInit();

      expect(mockMaintenanceQueue.add).toHaveBeenCalledWith(
        MAINTENANCE_JOBS.FAIL_STUCK_PROCESSING,
        {},
        expect.objectContaining({ jobId: 'post-fail-stuck-processing-repeatable' }),
      );
      expect(mockMaintenanceQueue.add).toHaveBeenCalledWith(
        MAINTENANCE_JOBS.CLEANUP_ORPHANS,
        {},
        expect.objectContaining({ jobId: 'storage-cleanup-orphans-repeatable' }),
      );
    });

    it('rejects post creation when media ownership validation fails', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'author_1' });
      mockStorage.verifyOwnedMediaFile.mockResolvedValue({
        valid: false,
        fileKey: null,
        reason: 'Not owned',
      });

      await expect(
        service.createPost('author_1', {
          type: 'IMAGE',
          visibility: 'PUBLIC',
          media: [{ url: 'http://localhost:4000/api/storage/files/users/other/a.jpg', type: 'IMAGE' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('transitions PROCESSING -> READY idempotently and increments postCount only once', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'reel_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'PROCESSING',
      });
      mockPrisma.post.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });

      const first = await service.transitionPostToReady({ postId: 'reel_1', durationMs: 12000 });
      const second = await service.transitionPostToReady({ postId: 'reel_1', durationMs: 12000 });

      expect(first).toEqual({ transitioned: true, authorId: 'author_1' });
      expect(second).toEqual({ transitioned: false, authorId: 'author_1' });
      expect(mockPrisma.user.update).toHaveBeenCalledTimes(1);
      expect(mockRedis.del).toHaveBeenCalledTimes(1);
    });

    it('skips markPostReady when post has deletedAt set (no postCount change or resurrection)', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'reel_deleted',
        authorId: 'author_1',
        deletedAt: new Date(),
        processingStatus: 'PROCESSING',
      });

      const res = await service.transitionPostToReady({ postId: 'reel_deleted', durationMs: 10000 });
      expect(res).toEqual({ transitioned: false });
      expect(mockPrisma.post.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('getPostById & privacy/block enforcement', () => {
    it('throws NotFoundException for soft-deleted posts', async () => {
      mockPrisma.post.findUnique.mockResolvedValue(
        makePostRecord({ deletedAt: new Date() }),
      );

      await expect(service.getPostById('post_1', 'viewer_1')).rejects.toThrow(NotFoundException);
    });

    it('hides PROCESSING post from non-owners but allows the owner to view it', async () => {
      mockPrisma.post.findUnique.mockResolvedValue(
        makePostRecord({ processingStatus: 'PROCESSING' }),
      );

      await expect(service.getPostById('post_1', 'stranger_1')).rejects.toThrow(NotFoundException);

      const ownerView = await service.getPostById('post_1', 'author_1');
      expect(ownerView.id).toBe('post_1');
      expect(ownerView.processingStatus).toBe('PROCESSING');
    });

    it('throws ForbiddenException when blocked either way or non-follower views private/FOLLOWERS post', async () => {
      mockPrisma.post.findUnique.mockResolvedValue(makePostRecord());
      mockPrisma.block.findFirst.mockResolvedValueOnce({ id: 'blk_1' });

      await expect(service.getPostById('post_1', 'blocked_user')).rejects.toThrow(
        ForbiddenException,
      );

      mockPrisma.block.findFirst.mockResolvedValue(null);
      mockPrisma.post.findUnique.mockResolvedValue(
        makePostRecord({ visibility: 'FOLLOWERS' }),
      );
      mockPrisma.follow.findUnique.mockResolvedValueOnce(null);

      await expect(service.getPostById('post_1', 'non_follower')).rejects.toThrow(
        ForbiddenException,
      );

      mockPrisma.follow.findUnique.mockResolvedValueOnce({ id: 'fol_1' });
      const followerView = await service.getPostById('post_1', 'follower_1');
      expect(followerView.author.isFollowing).toBe(true);
    });
  });

  describe('deletePost', () => {
    it('soft-deletes READY post, decrements postCount, invalidates cache, and schedules delayed purge', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        media: [
          {
            path: 'users/author_1/posts/images/pic.jpg',
            url: 'http://localhost:4000/api/storage/files/users/author_1/posts/images/pic.jpg',
            thumbnailPath: null,
            thumbnailUrl: null,
          },
        ],
      });
      mockPrisma.post.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.deletePost('post_1', 'author_1');
      expect(res).toEqual({ success: true, deletedPostId: 'post_1' });
      expect(mockPrisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'author_1', postCount: { gt: 0 } },
        data: { postCount: { decrement: 1 } },
      });
      expect(mockRedis.del).toHaveBeenCalledWith('user:author_1:popular_posts');
      expect(mockMaintenanceQueue.add).toHaveBeenCalledWith(
        MAINTENANCE_JOBS.POST_PURGE_MEDIA,
        { postId: 'post_1', fileKeys: ['users/author_1/posts/images/pic.jpg'] },
        expect.objectContaining({
          jobId: 'post-purge-media-post_1',
          delay: 7 * 24 * 60 * 60 * 1000,
        }),
      );
    });

    it('does not decrement postCount when deleting a PROCESSING post', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'reel_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'PROCESSING',
        media: [],
      });
      mockPrisma.post.updateMany.mockResolvedValue({ count: 1 });

      await service.deletePost('reel_1', 'author_1');
      expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
    });

    it('rejects deletion by non-owner non-admin', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        media: [],
      });

      await expect(service.deletePost('post_1', 'stranger_1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('likes & saves (idempotent + privacy)', () => {
    it('likePost is idempotent on existing record and P2002 race', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        likeCount: 5,
        commentCount: 0,
        author: { isPrivate: false },
      });

      mockPrisma.postLike.findUnique.mockResolvedValueOnce(null);
      mockPrisma.post.update.mockResolvedValueOnce({ likeCount: 6 });
      const first = await service.likePost('post_1', 'viewer_1');
      expect(first).toEqual({ liked: true, likeCount: 6 });

      // Repeat call finds existing like and does not increment
      mockPrisma.postLike.findUnique.mockResolvedValueOnce({ id: 'like_1' });
      mockPrisma.post.findUnique.mockResolvedValueOnce({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        likeCount: 6,
        commentCount: 0,
        author: { isPrivate: false },
      }).mockResolvedValueOnce({ likeCount: 6 });
      const second = await service.likePost('post_1', 'viewer_1');
      expect(second).toEqual({ liked: true, likeCount: 6 });
      expect(mockPrisma.post.update).toHaveBeenCalledTimes(1);

      // P2002 race condition
      mockPrisma.postLike.findUnique.mockResolvedValueOnce(null);
      mockPrisma.postLike.create.mockRejectedValueOnce({ code: 'P2002' });
      mockPrisma.post.findUnique
        .mockResolvedValueOnce({
          id: 'post_1',
          authorId: 'author_1',
          deletedAt: null,
          processingStatus: 'READY',
          visibility: 'PUBLIC',
          likeCount: 6,
          commentCount: 0,
          author: { isPrivate: false },
        })
        .mockResolvedValueOnce({ likeCount: 6 });
      const raceRes = await service.likePost('post_1', 'viewer_1');
      expect(raceRes).toEqual({ liked: true, likeCount: 6 });
    });

    it('unlikePost decrements only when a like existed', async () => {
      mockPrisma.post.findUnique
        .mockResolvedValueOnce({
          id: 'post_1',
          authorId: 'author_1',
          deletedAt: null,
          processingStatus: 'READY',
          visibility: 'PUBLIC',
          likeCount: 1,
          commentCount: 0,
          author: { isPrivate: false },
        })
        .mockResolvedValueOnce({ likeCount: 0 });
      mockPrisma.postLike.deleteMany.mockResolvedValueOnce({ count: 1 });

      const res = await service.unlikePost('post_1', 'viewer_1');
      expect(res).toEqual({ liked: false, likeCount: 0 });
      expect(mockPrisma.post.updateMany).toHaveBeenCalled();

      mockPrisma.post.findUnique
        .mockResolvedValueOnce({
          id: 'post_1',
          authorId: 'author_1',
          deletedAt: null,
          processingStatus: 'READY',
          visibility: 'PUBLIC',
          likeCount: 0,
          commentCount: 0,
          author: { isPrivate: false },
        })
        .mockResolvedValueOnce({ likeCount: 0 });
      mockPrisma.postLike.deleteMany.mockResolvedValueOnce({ count: 0 });

      const repeat = await service.unlikePost('post_1', 'viewer_1');
      expect(repeat).toEqual({ liked: false, likeCount: 0 });
      expect(mockPrisma.post.updateMany).toHaveBeenCalledTimes(1);
    });

    it('savePost & unsavePost enforce privacy and handle P2002 idempotently', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        likeCount: 0,
        commentCount: 0,
        author: { isPrivate: false },
      });
      mockPrisma.postSave.findUnique.mockResolvedValueOnce(null);
      mockPrisma.postSave.create.mockRejectedValueOnce({ code: 'P2002' });
      mockPrisma.postSave.deleteMany.mockResolvedValueOnce({ count: 1 });

      await expect(service.savePost('post_1', 'viewer_1')).resolves.toEqual({ saved: true });
      await expect(service.unsavePost('post_1', 'viewer_1')).resolves.toEqual({ saved: false });
    });
  });

  describe('comments & replies', () => {
    it('creates comment & reply, enforces parent post match, and excludes blocked commenters', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        likeCount: 0,
        commentCount: 0,
        author: { isPrivate: false },
      });

      mockPrisma.postComment.findUnique.mockResolvedValueOnce({
        id: 'c_other',
        postId: 'different_post',
        deletedAt: null,
      });

      await expect(
        service.createComment('post_1', 'viewer_1', { text: 'Reply', parentId: 'c_other' }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.postComment.create.mockResolvedValueOnce({
        id: 'c_1',
        postId: 'post_1',
        userId: 'viewer_1',
        parentId: null,
        text: 'Awesome!',
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: 'viewer_1', username: 'viewer', name: 'Viewer', image: null, isVerified: false },
        _count: { replies: 0 },
      });

      const created = await service.createComment('post_1', 'viewer_1', { text: 'Awesome!' });
      expect(created.text).toBe('Awesome!');
      expect(mockPrisma.post.update).toHaveBeenCalledWith({
        where: { id: 'post_1' },
        data: { commentCount: { increment: 1 } },
        select: { commentCount: true },
      });

      mockPrisma.block.findMany.mockResolvedValueOnce([
        { blockerId: 'viewer_1', blockedId: 'troll_1' },
      ]);
      mockPrisma.postComment.findMany.mockResolvedValueOnce([]);
      await service.getComments('post_1', { limit: 20 }, 'viewer_1');
      expect(mockPrisma.postComment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: { notIn: ['troll_1'] },
          }),
        }),
      );
    });

    it('supports newest-first order (desc) with matching lt cursor direction', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        likeCount: 0,
        commentCount: 5,
        author: { isPrivate: false },
      });
      mockPrisma.block.findMany.mockResolvedValueOnce([]);
      const cursor = Buffer.from(
        JSON.stringify({ id: 'c_5', createdAt: '2026-10-10T10:00:00.000Z' }),
      ).toString('base64');
      mockPrisma.postComment.findMany.mockResolvedValueOnce([]);

      await service.getComments('post_1', { limit: 10, order: 'desc', cursor }, 'viewer_1');
      expect(mockPrisma.postComment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          where: expect.objectContaining({
            OR: [
              { createdAt: { lt: new Date('2026-10-10T10:00:00.000Z') } },
              { createdAt: new Date('2026-10-10T10:00:00.000Z'), id: { lt: 'c_5' } },
            ],
          }),
        }),
      );
    });

    it('deleteComment allows comment author or post owner and decrements commentCount atomically', async () => {
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        likeCount: 0,
        commentCount: 1,
        author: { isPrivate: false },
      });
      mockPrisma.postComment.findUnique.mockResolvedValue({
        id: 'c_1',
        postId: 'post_1',
        userId: 'commenter_1',
        deletedAt: null,
      });

      await expect(
        service.deleteComment('post_1', 'c_1', 'stranger_1'),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.postComment.updateMany.mockResolvedValueOnce({ count: 1 });
      const res = await service.deleteComment('post_1', 'c_1', 'author_1');
      expect(res).toEqual({ success: true, deletedCommentId: 'c_1' });
      expect(mockPrisma.post.updateMany).toHaveBeenCalledWith({
        where: { id: 'post_1', commentCount: { gt: 0 } },
        data: { commentCount: { decrement: 1 } },
      });
    });
  });

  describe('votePoll (supports changing vote while open)', () => {
    const pollPost = {
      id: 'post_poll_1',
      authorId: 'author_1',
      deletedAt: null,
      processingStatus: 'READY',
      visibility: 'PUBLIC',
      author: { isPrivate: false },
      poll: {
        id: 'poll_1',
        postId: 'post_poll_1',
        question: 'Best?',
        expiresAt: null,
        isClosed: false,
        totalVotes: 0,
        options: [
          { id: 'opt_1', text: 'A', order: 0, voteCount: 0 },
          { id: 'opt_2', text: 'B', order: 1, voteCount: 0 },
        ],
      },
    };

    it('casts first vote and allows changing vote to another option', async () => {
      mockPrisma.post.findUnique.mockResolvedValue(pollPost);
      mockPrisma.postPollVote.findUnique.mockResolvedValueOnce(null);
      mockPrisma.postPoll.update.mockResolvedValueOnce({
        ...pollPost.poll,
        totalVotes: 1,
        options: [
          { id: 'opt_1', text: 'A', order: 0, voteCount: 1 },
          { id: 'opt_2', text: 'B', order: 1, voteCount: 0 },
        ],
      });

      const voted = await service.votePoll('post_poll_1', 'viewer_1', 'opt_1');
      expect(voted.totalVotes).toBe(1);
      expect(voted.userVotedOptionId).toBe('opt_1');

      // Change vote from opt_1 to opt_2
      mockPrisma.postPollVote.findUnique.mockResolvedValueOnce({
        id: 'vote_1',
        optionId: 'opt_1',
      });
      mockPrisma.postPoll.findUniqueOrThrow.mockResolvedValueOnce({
        ...pollPost.poll,
        totalVotes: 1,
        options: [
          { id: 'opt_1', text: 'A', order: 0, voteCount: 0 },
          { id: 'opt_2', text: 'B', order: 1, voteCount: 1 },
        ],
      });

      const changed = await service.votePoll('post_poll_1', 'viewer_1', 'opt_2');
      expect(mockPrisma.postPollVote.update).toHaveBeenCalledWith({
        where: { id: 'vote_1' },
        data: { optionId: 'opt_2' },
      });
      expect(mockPrisma.postPollOption.update).toHaveBeenCalledWith({
        where: { id: 'opt_1' },
        data: { voteCount: { decrement: 1 } },
      });
      expect(mockPrisma.postPollOption.update).toHaveBeenCalledWith({
        where: { id: 'opt_2' },
        data: { voteCount: { increment: 1 } },
      });
      expect(changed.totalVotes).toBe(1);
      expect(changed.userVotedOptionId).toBe('opt_2');
    });

    it('rejects votes on expired, closed, or invalid options', async () => {
      mockPrisma.post.findUnique.mockResolvedValueOnce({
        ...pollPost,
        poll: { ...pollPost.poll, expiresAt: new Date(Date.now() - 1000) },
      });
      await expect(service.votePoll('post_poll_1', 'viewer_1', 'opt_1')).rejects.toThrow(
        BadRequestException,
      );

      mockPrisma.post.findUnique.mockResolvedValueOnce({
        ...pollPost,
        poll: { ...pollPost.poll, isClosed: true },
      });
      await expect(service.votePoll('post_poll_1', 'viewer_1', 'opt_1')).rejects.toThrow(
        BadRequestException,
      );

      mockPrisma.post.findUnique.mockResolvedValueOnce(pollPost);
      await expect(service.votePoll('post_poll_1', 'viewer_1', 'nonexistent')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('notification events', () => {
    it('enqueues post_liked only for new likes by other users and post_commented for comments by other users', async () => {
      mockPrisma.post.findUnique.mockResolvedValue(makePostRecord());
      mockPrisma.block.findFirst.mockResolvedValue(null);

      // New like by viewer_1 -> enqueues notification
      mockPrisma.postLike.findUnique.mockResolvedValueOnce(null);
      mockPrisma.post.update.mockResolvedValueOnce({ likeCount: 1 });
      await service.likePost('post_1', 'viewer_1');
      expect(mockNotificationsQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOBS.POST_LIKED,
        expect.objectContaining({ postId: 'post_1', authorId: 'author_1', actorId: 'viewer_1' }),
        expect.any(Object),
      );

      // Repeat idempotent like -> no extra notification
      mockNotificationsQueue.add.mockClear();
      mockPrisma.postLike.findUnique.mockResolvedValueOnce({ id: 'like_1' });
      await service.likePost('post_1', 'viewer_1');
      expect(mockNotificationsQueue.add).not.toHaveBeenCalled();

      // Self-like -> no notification
      mockPrisma.postLike.findUnique.mockResolvedValueOnce(null);
      mockPrisma.post.update.mockResolvedValueOnce({ likeCount: 2 });
      await service.likePost('post_1', 'author_1');
      expect(mockNotificationsQueue.add).not.toHaveBeenCalled();

      // Comment by viewer_1 -> enqueues notification
      mockPrisma.postComment.create.mockResolvedValueOnce({
        id: 'c_new',
        postId: 'post_1',
        userId: 'viewer_1',
        parentId: null,
        text: 'Nice!',
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: 'viewer_1', username: 'viewer', displayUsername: 'Viewer', name: 'Viewer', image: null, isVerified: false },
        _count: { replies: 0 },
      });
      await service.createComment('post_1', 'viewer_1', { text: 'Nice!' });
      expect(mockNotificationsQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOBS.POST_COMMENTED,
        expect.objectContaining({ postId: 'post_1', commentId: 'c_new', authorId: 'author_1', actorId: 'viewer_1' }),
        expect.any(Object),
      );
    });
  });

  describe('recordView', () => {
    it('increments viewCount for a non-owner and deduplicates repeat views via Redis', async () => {
      mockRedis.set = jest.fn().mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        likeCount: 0,
        commentCount: 0,
        viewCount: 10,
        author: { isPrivate: false },
      });
      mockPrisma.post.update.mockResolvedValueOnce({ viewCount: 11 });

      const first = await service.recordView('post_1', 'viewer_1');
      expect(first).toEqual({ postId: 'post_1', viewCount: 11, counted: true });
      expect(mockPrisma.post.update).toHaveBeenCalledWith({
        where: { id: 'post_1' },
        data: { viewCount: { increment: 1 } },
        select: { viewCount: true },
      });
      expect(mockRealtimeGateway.emitGlobal).toHaveBeenCalledWith(
        SocketEvents.POST_ENGAGEMENT_UPDATED,
        expect.objectContaining({
          postId: 'post_1',
          authorId: 'author_1',
          viewCount: 11,
        }),
      );

      const second = await service.recordView('post_1', 'viewer_1');
      expect(second).toEqual({ postId: 'post_1', viewCount: 10, counted: false });
      expect(mockPrisma.post.update).toHaveBeenCalledTimes(1);
      expect(mockRealtimeGateway.emitGlobal).toHaveBeenCalledTimes(1);
    });

    it('skips incrementing viewCount for self-views by the post author', async () => {
      mockRedis.set = jest.fn();
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        likeCount: 0,
        commentCount: 0,
        viewCount: 42,
        author: { isPrivate: false },
      });

      const res = await service.recordView('post_1', 'author_1');
      expect(res).toEqual({ postId: 'post_1', viewCount: 42, counted: false });
      expect(mockPrisma.post.update).not.toHaveBeenCalled();
      expect(mockRedis.set).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when post does not exist or is soft-deleted', async () => {
      mockPrisma.post.findUnique.mockResolvedValue(null);
      await expect(service.recordView('missing', 'viewer_1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('realtime engagement emissions', () => {
    it('emits POST_ENGAGEMENT_UPDATED with authoritative counts on like, unlike, createComment, and deleteComment', async () => {
      // Like (new)
      mockPrisma.post.findUnique.mockResolvedValue({
        id: 'post_1',
        authorId: 'author_1',
        deletedAt: null,
        processingStatus: 'READY',
        visibility: 'PUBLIC',
        likeCount: 2,
        commentCount: 1,
        viewCount: 10,
        author: { isPrivate: false },
      });
      mockPrisma.postLike.findUnique.mockResolvedValueOnce(null);
      mockPrisma.post.update.mockResolvedValueOnce({ likeCount: 3 });

      await service.likePost('post_1', 'viewer_1');
      expect(mockRealtimeGateway.emitGlobal).toHaveBeenCalledWith(
        SocketEvents.POST_ENGAGEMENT_UPDATED,
        expect.objectContaining({ postId: 'post_1', authorId: 'author_1', likeCount: 3 }),
      );

      // Duplicate like should NOT emit again
      mockRealtimeGateway.emitGlobal.mockClear();
      mockPrisma.postLike.findUnique.mockResolvedValueOnce({ id: 'like_1' });
      await service.likePost('post_1', 'viewer_1');
      expect(mockRealtimeGateway.emitGlobal).not.toHaveBeenCalled();

      // Unlike (removed)
      mockPrisma.postLike.deleteMany.mockResolvedValueOnce({ count: 1 });
      await service.unlikePost('post_1', 'viewer_1');
      expect(mockRealtimeGateway.emitGlobal).toHaveBeenCalledWith(
        SocketEvents.POST_ENGAGEMENT_UPDATED,
        expect.objectContaining({ postId: 'post_1', authorId: 'author_1', likeCount: 2 }),
      );

      // Create comment
      mockRealtimeGateway.emitGlobal.mockClear();
      mockPrisma.postComment.create.mockResolvedValueOnce({
        id: 'c_rt_1',
        postId: 'post_1',
        userId: 'viewer_1',
        parentId: null,
        text: 'Hello!',
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: 'viewer_1', username: 'viewer', displayUsername: 'Viewer', name: 'Viewer', image: null, isVerified: false },
        _count: { replies: 0 },
      });
      mockPrisma.post.update.mockResolvedValueOnce({ commentCount: 2 });
      await service.createComment('post_1', 'viewer_1', { text: 'Hello!' });
      expect(mockRealtimeGateway.emitGlobal).toHaveBeenCalledWith(
        SocketEvents.POST_ENGAGEMENT_UPDATED,
        expect.objectContaining({ postId: 'post_1', authorId: 'author_1', commentCount: 2 }),
      );

      // Delete comment
      mockRealtimeGateway.emitGlobal.mockClear();
      mockPrisma.postComment.findUnique.mockResolvedValueOnce({
        id: 'c_rt_1',
        postId: 'post_1',
        userId: 'viewer_1',
        deletedAt: null,
      });
      mockPrisma.postComment.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.post.findUnique
        .mockResolvedValueOnce({
          id: 'post_1',
          authorId: 'author_1',
          deletedAt: null,
          processingStatus: 'READY',
          visibility: 'PUBLIC',
          likeCount: 2,
          commentCount: 2,
          viewCount: 10,
          author: { isPrivate: false },
        })
        .mockResolvedValueOnce({ commentCount: 1 });
      await service.deleteComment('post_1', 'c_rt_1', 'viewer_1');
      expect(mockRealtimeGateway.emitGlobal).toHaveBeenCalledWith(
        SocketEvents.POST_ENGAGEMENT_UPDATED,
        expect.objectContaining({ postId: 'post_1', authorId: 'author_1', commentCount: 1 }),
      );
    });
  });
});

