'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import type { PostCommentsResponseDto } from '@social/types';
import { apiClient } from '@/lib/api-client';

interface UsePostCommentsOptions {
  postId?: string | null;
  limit?: number;
  order?: 'asc' | 'desc';
  enabled?: boolean;
}

export function usePostComments({
  postId,
  limit = 20,
  order,
  enabled = true,
}: UsePostCommentsOptions) {
  return useInfiniteQuery<PostCommentsResponseDto>({
    queryKey: order === 'desc' ? ['post-comments', postId, 'desc'] : ['post-comments', postId],
    queryFn: async ({ pageParam }) => {
      if (!postId) {
        return { items: [], hasMore: false };
      }

      const res = await apiClient.posts.getComments(postId, {
        cursor: pageParam as string | undefined,
        limit,
        ...(order ? { order } : {}),
      });

      if (res.success && res.data) {
        return res.data;
      }

      throw new Error(res.error?.message || 'Failed to load comments');
    },
    enabled: Boolean(postId) && enabled,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage?.hasMore && lastPage?.nextCursor ? lastPage.nextCursor : undefined,
    staleTime: 1000 * 15,
  });
}
