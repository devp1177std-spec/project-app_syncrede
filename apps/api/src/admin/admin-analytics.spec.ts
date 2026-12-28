import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { AdminAnalyticsController } from './admin-analytics.controller';
import { AdminAnalyticsService } from './admin-analytics.service';
import { cloneDefaultConfig } from '../feed/ranking.engine';

describe('AdminAnalytics (Phase 5)', () => {
  it('protects every endpoint under /api/admin/analytics with @Roles("admin")', () => {
    const roles = Reflect.getMetadata(ROLES_KEY, AdminAnalyticsController);
    expect(roles).toEqual(['admin']);
  });

  it('audits user explorer access and returns no email or unnecessary PII', async () => {
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'u_test',
          username: 'sports_tester',
          displayUsername: 'Sports Tester',
          isVerified: false,
          followerCount: 10,
          followingCount: 5,
        }),
      },
      adminAuditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
      userInterest: { findMany: jest.fn().mockResolvedValue([]) },
      userAuthorAffinity: { findMany: jest.fn().mockResolvedValue([]) },
      userEvent: { findMany: jest.fn().mockResolvedValue([]) },
      follow: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const service = new AdminAnalyticsService({ client: prisma } as any);
    const res = await service.exploreUser('admin_1', 'sports_tester');

    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          adminId: 'admin_1',
          action: 'VIEW_USER_EXPLORER',
          targetId: 'u_test',
        }),
      }),
    );
    expect((res.user as any).email).toBeUndefined();
    expect(res.user.username).toBe('sports_tester');
  });

  it('updates ranking config and appends change history', async () => {
    const cfg = cloneDefaultConfig();
    const tx = {
      recommendationConfig: {
        upsert: jest.fn().mockResolvedValue({
          config: cfg,
          updatedBy: 'admin_1',
          updatedAt: new Date(),
        }),
      },
      recommendationConfigHistory: {
        create: jest.fn().mockResolvedValue({}),
      },
    };
    const prisma = {
      recommendationConfig: {
        findUnique: jest.fn().mockResolvedValue({ id: 'default', config: cfg }),
      },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };

    const service = new AdminAnalyticsService({ client: prisma } as any);
    const res = await service.updateConfig('admin_1', cfg, 'Initial tuning');

    expect(tx.recommendationConfig.upsert).toHaveBeenCalled();
    expect(tx.recommendationConfigHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          changedBy: 'admin_1',
          reason: 'Initial tuning',
        }),
      }),
    );
    expect(res.updatedBy).toBe('admin_1');
  });

  it('returns enriched untagged posts with ordered media, hashtags, avatar, pagination, and no PII', async () => {
    const createdAt = new Date('2026-12-20T10:30:00.000Z');
    const prisma = {
      topic: {
        findMany: jest.fn().mockResolvedValue([
          { id: 't_sports', slug: 'sports', name: 'Sports', isSystem: false, _count: { posts: 4 } },
          { id: 't_uncat', slug: 'uncategorized', name: 'Uncategorized', isSystem: true, _count: { posts: 1 } },
        ]),
      },
      post: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([]) // topPosts
          .mockResolvedValueOnce([
            {
              id: 'p_1',
              type: 'ALBUM',
              caption: 'A very long caption describing the entire album in full detail.',
              tags: ['summer', '#travel'],
              durationMs: null,
              createdAt,
              author: {
                id: 'u_1',
                username: 'alice',
                displayUsername: 'Alice',
                image: '/api/storage/files/users/u_1/avatars/a.jpg',
              },
              media: [
                {
                  id: 'm_1',
                  type: 'IMAGE',
                  url: '/api/storage/files/users/u_1/posts/images/1.jpg',
                  thumbnailUrl: '/api/storage/files/users/u_1/posts/images/1_thumb.jpg',
                  durationMs: null,
                  mimeType: 'image/jpeg',
                  width: 1080,
                  height: 1080,
                  order: 0,
                },
                {
                  id: 'm_2',
                  type: 'VIDEO',
                  url: '/api/storage/files/users/u_1/posts/videos/2.mp4',
                  thumbnailUrl: '/api/storage/files/users/u_1/posts/videos/2_thumb.jpg',
                  durationMs: 12500,
                  mimeType: 'video/mp4',
                  width: 720,
                  height: 1280,
                  order: 1,
                },
              ],
              postHashtags: [{ hashtag: { tag: 'adventure' } }, { hashtag: { tag: 'travel' } }],
              postTopics: [],
            },
          ]),
        count: jest.fn().mockResolvedValue(25),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const service = new AdminAnalyticsService({ client: prisma } as any);
    const res = await service.getContentStats(2, 10);

    const untaggedCall = prisma.post.findMany.mock.calls[1][0];
    expect(untaggedCall.skip).toBe(10);
    expect(untaggedCall.take).toBe(10);
    expect(untaggedCall.select.media.orderBy).toEqual({ order: 'asc' });
    expect(untaggedCall.select.author.select.email).toBeUndefined();

    expect(res.untaggedPosts).toHaveLength(1);
    const post = res.untaggedPosts[0];
    expect(post.caption).toBe('A very long caption describing the entire album in full detail.');
    expect(post.hashtags).toEqual(['adventure', 'travel', 'summer']);
    expect(post.author.avatarUrl).toBe('/api/storage/files/users/u_1/avatars/a.jpg');
    expect((post.author as any).email).toBeUndefined();
    expect(post.media).toHaveLength(2);
    expect(post.media[0].order).toBe(0);
    expect(post.media[1].durationMs).toBe(12500);
    expect(res.untaggedPostsPagination).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      hasMore: true,
    });
  });
});
