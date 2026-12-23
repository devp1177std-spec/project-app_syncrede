import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { StoriesService } from './stories.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { STORIES_QUEUE_TOKEN, STORY_JOBS } from '../bullmq/bullmq.constants';

describe('StoriesService', () => {
  let service: StoriesService;
  let mockPrisma: any;
  let mockStorage: any;
  let mockStoriesQueue: any;

  beforeEach(async () => {
    mockPrisma = {
      user: {
        findUnique: jest.fn(),
      },
      story: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };

    mockStorage = {
      verifyOwnedStoryMediaFile: jest.fn(),
      deleteFile: jest.fn().mockResolvedValue(true),
    };

    mockStoriesQueue = {
      add: jest.fn().mockResolvedValue({ id: 'repeat-job-1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StoriesService,
        { provide: PrismaService, useValue: { client: mockPrisma } },
        { provide: StorageService, useValue: mockStorage },
        { provide: STORIES_QUEUE_TOKEN, useValue: mockStoriesQueue },
      ],
    }).compile();

    service = module.get<StoriesService>(StoriesService);
  });

  it('schedules repeatable story:cleanup_expired job on module init', async () => {
    await service.onModuleInit();

    expect(mockStoriesQueue.add).toHaveBeenCalledWith(
      STORY_JOBS.CLEANUP_EXPIRED,
      {},
      expect.objectContaining({
        jobId: 'story-cleanup-expired-repeatable',
        repeat: { every: 15 * 60 * 1000 },
        removeOnComplete: true,
      }),
    );
  });

  it('does not throw if scheduling story:cleanup_expired fails on module init', async () => {
    mockStoriesQueue.add.mockRejectedValueOnce(new Error('Redis unavailable'));

    await expect(service.onModuleInit()).resolves.toBeUndefined();
  });

  it('allows creating photo and video stories stored under the user ID', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'user_1' });
    mockStorage.verifyOwnedStoryMediaFile.mockResolvedValue({
      valid: true,
      fileKey: 'users/user_1/stories/videos/clip.mp4',
    });
    const now = new Date();
    mockPrisma.story.create.mockResolvedValue({
      id: 'story_1',
      userId: 'user_1',
      mediaUrl: 'http://localhost:4000/api/storage/files/users/user_1/stories/videos/clip.mp4',
      mediaPath: 'users/user_1/stories/videos/clip.mp4',
      mediaSize: 2048,
      mediaMimeType: 'video/mp4',
      mediaType: 'VIDEO',
      duration: 15000,
      expiresAt: new Date(now.getTime() + 86400000),
      createdAt: now,
      poll: null,
      _count: { views: 0 },
    });

    const created = await service.createStory('user_1', {
      mediaUrl: 'http://localhost:4000/api/storage/files/users/user_1/stories/videos/clip.mp4',
      mediaPath: 'users/user_1/stories/videos/clip.mp4',
      mediaSize: 2048,
      mediaMimeType: 'video/mp4',
      mediaType: 'VIDEO',
    });

    expect(created.id).toBe('story_1');
    expect(mockStorage.verifyOwnedStoryMediaFile).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_1', mediaType: 'VIDEO' }),
    );
  });

  it('rejects story creation when media fails ownership, type, or size validation', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'user_1' });
    mockStorage.verifyOwnedStoryMediaFile.mockResolvedValue({
      valid: false,
      fileKey: null,
      reason: 'Story media URL must belong to a file uploaded by the authenticated user',
    });

    await expect(
      service.createStory('user_1', {
        mediaUrl: 'http://localhost:4000/api/storage/files/users/other_user/stories/images/a.jpg',
        mediaType: 'IMAGE',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows users to modify only their own stories', async () => {
    const future = new Date(Date.now() + 3600_000);
    mockPrisma.story.findUnique.mockResolvedValue({
      id: 'story_1',
      userId: 'owner_1',
      mediaPath: 'users/owner_1/stories/images/old.jpg',
      mediaType: 'IMAGE',
      expiresAt: future,
    });

    await expect(
      service.updateStory('story_1', 'other_user', { caption: 'Hijack' }),
    ).rejects.toThrow(ForbiddenException);

    mockPrisma.story.update.mockResolvedValue({
      id: 'story_1',
      userId: 'owner_1',
      caption: 'My updated caption',
      mediaType: 'IMAGE',
      duration: 5000,
      expiresAt: future,
      createdAt: new Date(),
      poll: null,
      _count: { views: 0 },
    });

    const updated = await service.updateStory('story_1', 'owner_1', {
      caption: 'My updated caption',
    });
    expect(updated.caption).toBe('My updated caption');
  });

  it('allows users to delete only their own stories', async () => {
    mockPrisma.story.findUnique.mockResolvedValue({
      id: 'story_1',
      userId: 'owner_1',
      mediaPath: 'users/owner_1/stories/images/old.jpg',
    });

    await expect(service.deleteStory('story_1', 'other_user')).rejects.toThrow(
      ForbiddenException,
    );

    mockPrisma.story.delete.mockResolvedValue({ id: 'story_1' });
    const res = await service.deleteStory('story_1', 'owner_1');
    expect(res).toEqual({ success: true, deletedStoryId: 'story_1' });
    expect(mockStorage.deleteFile).toHaveBeenCalledWith('users/owner_1/stories/images/old.jpg');
  });
});

