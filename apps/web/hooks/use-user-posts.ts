'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import type {
  ProfilePostCategory,
  ProfilePostSort,
  UserGridPostsResponse,
} from '@social/types';

interface UseUserPostsOptions {
  username?: string;
  type?: ProfilePostCategory;
  sort?: ProfilePostSort | 'old';
  limit?: number;
}

export function useUserPosts({
  username,
  type = 'ALL',
  sort = 'latest',
  limit = 18,
}: UseUserPostsOptions) {
  const normalizedSort: ProfilePostSort = sort === 'old' ? 'oldest' : sort;

  return useInfiniteQuery<UserGridPostsResponse>({
    queryKey: ['user-posts', username, type, normalizedSort],
    queryFn: async ({ pageParam }) => {
      if (!username) {
        return { items: [], hasMore: false };
      }

      const res = await apiClient.users.getUserPosts(username, {
        type,
        sort: normalizedSort,
        cursor: pageParam as string | undefined,
        limit,
      });

      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Failed to load posts');
      }

      return res.data;
    },
    enabled: Boolean(username),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage?.hasMore && lastPage?.nextCursor ? lastPage.nextCursor : undefined,
    staleTime: 1000 * 30, // 30 seconds so returning to profile grid stays fresh
    retry: 1,
  });
}
