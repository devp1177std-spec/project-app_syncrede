'use client';

import { InfiniteData, QueryClient } from '@tanstack/react-query';
import type {
  FeedPostDto,
  PostEngagementUpdatedPayload,
  UserGridPostsResponse,
} from '@social/types';

export interface PostEngagementPatch {
  postId: string;
  likeCount?: number;
  commentCount?: number;
  viewCount?: number;
  likedByMe?: boolean;
}

/**
 * Patch authoritative (or optimistic) post engagement counts across all
 * Profile grid (`['user-posts']`) and Post Insights (`['post-detail', postId]`)
 * React Query caches.
 *
 * Uses absolute counts rather than deltas so repeated or replayed Socket.IO
 * events never cause duplicate increments.
 */
export function applyPostEngagementUpdate(
  queryClient: QueryClient,
  payload: PostEngagementPatch | PostEngagementUpdatedPayload,
): void {
  if (!payload?.postId) return;

  const hasLike = typeof payload.likeCount === 'number';
  const hasComment = typeof payload.commentCount === 'number';
  const hasView = typeof payload.viewCount === 'number';
  const hasLikedByMe =
    'likedByMe' in payload && typeof payload.likedByMe === 'boolean';

  if (!hasLike && !hasComment && !hasView && !hasLikedByMe) return;

  const safeLike = hasLike ? Math.max(0, payload.likeCount!) : undefined;
  const safeComment = hasComment ? Math.max(0, payload.commentCount!) : undefined;
  const safeView = hasView ? Math.max(0, payload.viewCount!) : undefined;

  // 1. Update every cached user profile posts grid page (all usernames / sort orders)
  queryClient.setQueriesData<InfiniteData<UserGridPostsResponse, string | undefined>>(
    { queryKey: ['user-posts'] },
    (old) => {
      if (!old) return old;
      let changed = false;
      const nextPages = old.pages.map((page) => {
        let pageChanged = false;
        const nextItems = page.items.map((item) => {
          if (item.id !== payload.postId) return item;
          const nextItem = {
            ...item,
            ...(safeLike !== undefined ? { likeCount: safeLike } : {}),
            ...(safeComment !== undefined ? { commentCount: safeComment } : {}),
            ...(safeView !== undefined ? { viewCount: safeView } : {}),
          };
          if (
            nextItem.likeCount === item.likeCount &&
            nextItem.commentCount === item.commentCount &&
            nextItem.viewCount === item.viewCount
          ) {
            return item;
          }
          pageChanged = true;
          changed = true;
          return nextItem;
        });
        return pageChanged ? { ...page, items: nextItems } : page;
      });
      return changed ? { ...old, pages: nextPages } : old;
    },
  );

  // 2. Update cached post detail / insights modal query if present
  queryClient.setQueryData<FeedPostDto>(
    ['post-detail', payload.postId],
    (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        ...(safeLike !== undefined ? { likeCount: safeLike } : {}),
        ...(safeComment !== undefined ? { commentCount: safeComment } : {}),
        ...(safeView !== undefined ? { viewCount: safeView } : {}),
        ...(hasLikedByMe ? { likedByMe: payload.likedByMe } : {}),
      };
    },
  );
}
