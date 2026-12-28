import { describe, it, expect } from 'vitest';
import { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { FeedPostDto, UserGridPostsResponse } from '@social/types';
import { applyPostEngagementUpdate } from '@/lib/post-engagement-sync';

function seedGridCache(client: QueryClient) {
  const data: InfiniteData<UserGridPostsResponse, string | undefined> = {
    pageParams: [undefined],
    pages: [
      {
        hasMore: false,
        items: [
          {
            id: 'post_a',
            thumbUrl: 'https://example.com/a.jpg',
            type: 'IMAGE',
            mediaCount: 1,
            likeCount: 5,
            commentCount: 2,
            viewCount: 20,
            createdAt: '2026-12-20T00:00:00.000Z',
          },
          {
            id: 'post_b',
            thumbUrl: 'https://example.com/b.jpg',
            type: 'REEL',
            mediaCount: 1,
            likeCount: 100,
            commentCount: 12,
            viewCount: 500,
            createdAt: '2026-12-19T00:00:00.000Z',
          },
        ],
      },
    ],
  };

  client.setQueryData(['user-posts', 'olivia', 'latest'], data);
}

function seedDetailCache(client: QueryClient) {
  const post: FeedPostDto = {
    id: 'post_a',
    authorId: 'author_1',
    author: {
      id: 'author_1',
      username: 'olivia',
      displayName: 'Olivia',
      avatarUrl: null,
      isVerified: true,
      location: null,
      isFollowing: false,
      isPrivate: false,
    },
    type: 'IMAGE',
    visibility: 'PUBLIC',
    caption: 'Hello',
    tags: [],
    media: [],
    processingStatus: 'READY',
    likeCount: 5,
    commentCount: 2,
    shareCount: 0,
    viewCount: 20,
    likedByMe: false,
    savedByMe: false,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
  };

  client.setQueryData(['post-detail', 'post_a'], post);
}

describe('applyPostEngagementUpdate', () => {
  it('updates only the matching post across user-posts and post-detail caches', () => {
    const client = new QueryClient();
    seedGridCache(client);
    seedDetailCache(client);

    applyPostEngagementUpdate(client, {
      postId: 'post_a',
      authorId: 'author_1',
      likeCount: 6,
      commentCount: 3,
      viewCount: 25,
      updatedAt: '2026-12-23T12:00:00.000Z',
    });

    const grid = client.getQueryData<InfiniteData<UserGridPostsResponse>>([
      'user-posts',
      'olivia',
      'latest',
    ]);
    expect(grid?.pages[0].items[0]).toMatchObject({
      id: 'post_a',
      likeCount: 6,
      commentCount: 3,
      viewCount: 25,
    });
    // Untouched post remains identical
    expect(grid?.pages[0].items[1]).toMatchObject({
      id: 'post_b',
      likeCount: 100,
      commentCount: 12,
      viewCount: 500,
    });

    const detail = client.getQueryData<FeedPostDto>(['post-detail', 'post_a']);
    expect(detail?.likeCount).toBe(6);
    expect(detail?.commentCount).toBe(3);
    expect(detail?.viewCount).toBe(25);
  });

  it('is idempotent when receiving duplicate authoritative events', () => {
    const client = new QueryClient();
    seedGridCache(client);
    seedDetailCache(client);

    const payload = {
      postId: 'post_a',
      authorId: 'author_1',
      likeCount: 9,
      commentCount: 4,
      viewCount: 30,
      updatedAt: '2026-12-23T12:00:00.000Z',
    };

    applyPostEngagementUpdate(client, payload);
    applyPostEngagementUpdate(client, payload);
    applyPostEngagementUpdate(client, payload);

    const detail = client.getQueryData<FeedPostDto>(['post-detail', 'post_a']);
    expect(detail?.likeCount).toBe(9);
    expect(detail?.commentCount).toBe(4);
    expect(detail?.viewCount).toBe(30);
  });

  it('clamps negative counts to 0', () => {
    const client = new QueryClient();
    seedDetailCache(client);

    applyPostEngagementUpdate(client, {
      postId: 'post_a',
      likeCount: -3,
      commentCount: -1,
    });

    const detail = client.getQueryData<FeedPostDto>(['post-detail', 'post_a']);
    expect(detail?.likeCount).toBe(0);
    expect(detail?.commentCount).toBe(0);
  });
});
