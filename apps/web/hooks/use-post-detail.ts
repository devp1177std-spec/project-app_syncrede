'use client';

import { useQuery } from '@tanstack/react-query';
import { FeedPostDto } from '@social/types';
import { apiClient } from '@/lib/api-client';

interface UsePostDetailOptions {
  postId?: string | null;
}

export function usePostDetail({ postId }: UsePostDetailOptions) {
  return useQuery<FeedPostDto>({
    queryKey: ['post-detail', postId],
    queryFn: async () => {
      if (!postId) {
        throw new Error('Post ID is required');
      }

      const res = await apiClient.posts.getById(postId);
      if (res.success && res.data) {
        return res.data;
      }

      throw new Error(res.error?.message || 'Failed to load post details');
    },
    enabled: Boolean(postId),
    staleTime: 1000 * 30, // 30 seconds so engagement counts stay fresh
  });
}
