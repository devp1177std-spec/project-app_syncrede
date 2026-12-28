// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, InfiniteData } from '@tanstack/react-query';
import { useFollowMutation, applyFollowerCountUpdate } from '@/hooks/use-follow-mutation';
import { apiClient } from '@/lib/api-client';
import type { UserProfileResponse, UserSearchResponse } from '@social/types';

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    users: {
      follow: vi.fn(),
      unfollow: vi.fn(),
    },
  },
}));

function makeWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function seedCaches(queryClient: QueryClient) {
  const discoverData: InfiniteData<UserSearchResponse, string | undefined> = {
    pageParams: [undefined],
    pages: [
      {
        items: [
          {
            id: 'u_alice',
            username: 'alice',
            displayName: 'Alice',
            avatar: null,
            bio: null,
            verified: false,
            isPrivate: false,
            followerCount: 10,
            relationship: { isFollowing: false, isFollowedBy: false, requested: false },
          },
        ],
        hasMore: false,
      },
    ],
  };

  const aliceProfile: UserProfileResponse = {
    id: 'u_alice',
    username: 'alice',
    displayName: 'Alice',
    bio: null,
    avatar: null,
    cover: null,
    verified: false,
    isOnline: false,
    isPrivate: false,
    followerCount: 10,
    followingCount: 4,
    postCount: 2,
    relationship: {
      isFollowing: false,
      isFollowedBy: false,
      isBlocked: false,
      requested: false,
    },
  };

  const myProfile: UserProfileResponse = {
    ...aliceProfile,
    id: 'u_me',
    username: 'me',
    displayName: 'Me',
    followerCount: 3,
    followingCount: 7,
  };

  queryClient.setQueryData(['discover', 'people', '', 'u_me'], discoverData);
  queryClient.setQueryData(['profile', 'alice'], aliceProfile);
  queryClient.setQueryData(['profile', 'me'], myProfile);
}

describe('useFollowMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('optimistically increments followerCount across Discover, Profile, and My Profile, then reconciles server count', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    seedCaches(queryClient);

    let resolveFollow!: (value: any) => void;
    vi.mocked(apiClient.users.follow).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFollow = resolve;
        }),
    );

    const onOptimisticUpdate = vi.fn();
    const { result } = renderHook(
      () => useFollowMutation({ onOptimisticUpdate }),
      { wrapper: makeWrapper(queryClient) },
    );

    act(() => {
      result.current.mutate({
        username: 'alice',
        userId: 'u_alice',
        isFollowing: false,
        isPrivate: false,
      });
    });

    await waitFor(() => {
      const discover = queryClient.getQueryData<InfiniteData<UserSearchResponse>>([
        'discover',
        'people',
        '',
        'u_me',
      ]);
      expect(discover?.pages[0].items[0].followerCount).toBe(11);
      expect(discover?.pages[0].items[0].relationship.isFollowing).toBe(true);
    });

    const profile = queryClient.getQueryData<UserProfileResponse>(['profile', 'alice']);
    expect(profile?.followerCount).toBe(11);
    expect(profile?.relationship.isFollowing).toBe(true);

    const me = queryClient.getQueryData<UserProfileResponse>(['profile', 'me']);
    expect(me?.followingCount).toBe(8);
    expect(onOptimisticUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ targetUsername: 'alice', followerDelta: 1, isFollowing: true }),
    );

    // Duplicate click while in flight is ignored
    act(() => {
      result.current.mutate({
        username: 'alice',
        userId: 'u_alice',
        isFollowing: false,
        isPrivate: false,
      });
    });
    expect(apiClient.users.follow).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFollow({
        success: true,
        data: {
          status: 'FOLLOWING',
          relationship: { isFollowing: true, requested: false },
          followerCount: 12,
          followingCount: 8,
        },
      });
    });

    await waitFor(() => {
      const discover = queryClient.getQueryData<InfiniteData<UserSearchResponse>>([
        'discover',
        'people',
        '',
        'u_me',
      ]);
      expect(discover?.pages[0].items[0].followerCount).toBe(12);
    });
    expect(
      queryClient.getQueryData<UserProfileResponse>(['profile', 'alice'])?.followerCount,
    ).toBe(12);
  });

  it('rolls back optimistic update across caches and calls onRollback when API fails', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    seedCaches(queryClient);

    vi.mocked(apiClient.users.follow).mockResolvedValue({
      success: false,
      error: { code: 'ERR', message: 'Network failure' },
    });

    const onRollback = vi.fn();
    const { result } = renderHook(
      () => useFollowMutation({ onRollback }),
      { wrapper: makeWrapper(queryClient) },
    );

    await act(async () => {
      result.current.mutate({
        username: 'alice',
        userId: 'u_alice',
        isFollowing: false,
      });
    });

    await waitFor(() => expect(result.current.isError).toBe(true));

    const discover = queryClient.getQueryData<InfiniteData<UserSearchResponse>>([
      'discover',
      'people',
      '',
      'u_me',
    ]);
    expect(discover?.pages[0].items[0].followerCount).toBe(10);
    expect(discover?.pages[0].items[0].relationship.isFollowing).toBe(false);
    expect(
      queryClient.getQueryData<UserProfileResponse>(['profile', 'alice'])?.followerCount,
    ).toBe(10);
    expect(onRollback).toHaveBeenCalledWith(
      expect.objectContaining({ targetUsername: 'alice', isFollowing: false }),
    );
  });

  it('decrements followerCount on unfollow', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    seedCaches(queryClient);
    queryClient.setQueryData<UserProfileResponse>(['profile', 'alice'], (old) =>
      old
        ? {
            ...old,
            followerCount: 10,
            relationship: { ...old.relationship, isFollowing: true },
          }
        : old,
    );

    vi.mocked(apiClient.users.unfollow).mockResolvedValue({
      success: true,
      data: {
        status: 'NONE',
        relationship: { isFollowing: false, requested: false },
        followerCount: 9,
        followingCount: 6,
      },
    });

    const { result } = renderHook(() => useFollowMutation(), {
      wrapper: makeWrapper(queryClient),
    });

    await act(async () => {
      result.current.mutate({
        username: 'alice',
        userId: 'u_alice',
        isFollowing: true,
      });
    });

    await waitFor(() => {
      const profile = queryClient.getQueryData<UserProfileResponse>(['profile', 'alice']);
      expect(profile?.followerCount).toBe(9);
      expect(profile?.relationship.isFollowing).toBe(false);
    });
  });

  it('applyFollowerCountUpdate syncs real-time socket updates across Discover and Profile', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    seedCaches(queryClient);

    applyFollowerCountUpdate(queryClient, {
      userId: 'u_alice',
      username: 'alice',
      followerCount: 42,
    });

    const discover = queryClient.getQueryData<InfiniteData<UserSearchResponse>>([
      'discover',
      'people',
      '',
      'u_me',
    ]);
    expect(discover?.pages[0].items[0].followerCount).toBe(42);
    expect(
      queryClient.getQueryData<UserProfileResponse>(['profile', 'alice'])?.followerCount,
    ).toBe(42);
  });
});
