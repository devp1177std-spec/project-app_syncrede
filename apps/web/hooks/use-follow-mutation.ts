'use client';

import { useRef } from 'react';
import { InfiniteData, QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import {
  FollowActionResult,
  FollowerCountUpdatedPayload,
  UserProfileResponse,
  UserSearchResponse,
} from '@social/types';

export interface FollowOptimisticPatch {
  targetUsername: string;
  targetUserId?: string;
  isFollowing: boolean;
  isRequested: boolean;
  followerDelta: number;
}

interface UseFollowMutationProps {
  username?: string;
  onOptimisticUpdate?: (patch: FollowOptimisticPatch) => void;
  onRollback?: (patch: FollowOptimisticPatch) => void;
  onSuccess?: (result: FollowActionResult, username: string) => void;
  onError?: (error: Error, username: string) => void;
}

interface FollowMutationVariables {
  username?: string;
  userId?: string;
  isFollowing: boolean;
  isRequested?: boolean;
  isPrivate?: boolean;
}

function matchesTarget(
  candidate: { id?: string; username?: string | null },
  targetUsername: string,
  targetUserId?: string,
): boolean {
  if (targetUserId && candidate.id && candidate.id === targetUserId) {
    return true;
  }
  const normalizedTarget = targetUsername.toLowerCase();
  if (candidate.id && candidate.id === targetUsername) {
    return true;
  }
  return Boolean(candidate.username && candidate.username.toLowerCase() === normalizedTarget);
}

/**
 * Patch authoritative follower counts across Discover and Profile React Query caches
 * (used by both follow mutations and real-time Socket.IO events).
 */
export function applyFollowerCountUpdate(
  queryClient: QueryClient,
  payload: FollowerCountUpdatedPayload,
): void {
  const safeCount = Math.max(0, payload.followerCount);

  queryClient.setQueriesData<InfiniteData<UserSearchResponse, string | undefined>>(
    { queryKey: ['discover', 'people'] },
    (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          items: page.items.map((item) =>
            matchesTarget(item, payload.username, payload.userId)
              ? { ...item, followerCount: safeCount }
              : item,
          ),
        })),
      };
    },
  );

  const profileEntries = queryClient.getQueriesData<UserProfileResponse>({
    queryKey: ['profile'],
  });

  for (const [key, data] of profileEntries) {
    if (!data) continue;
    if (matchesTarget(data, payload.username, payload.userId)) {
      queryClient.setQueryData<UserProfileResponse>(key, {
        ...data,
        followerCount: safeCount,
      });
    }
  }
}

export function useFollowMutation(props: UseFollowMutationProps = {}) {
  const queryClient = useQueryClient();
  const inFlightKeysRef = useRef<Set<string>>(new Set());

  const mutation = useMutation({
    mutationFn: async ({
      username: varUsername,
      isFollowing,
      isRequested = false,
    }: FollowMutationVariables): Promise<FollowActionResult> => {
      const targetUsername = varUsername ?? props.username;
      if (!targetUsername) {
        throw new Error('Username is required to update follow status');
      }

      const res =
        isFollowing || isRequested
          ? await apiClient.users.unfollow(targetUsername)
          : await apiClient.users.follow(targetUsername);

      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Unable to update follow status');
      }
      return res.data;
    },
    onMutate: async ({
      username: varUsername,
      userId: targetUserId,
      isFollowing,
      isRequested = false,
      isPrivate = false,
    }) => {
      const targetUsername = varUsername ?? props.username;
      if (!targetUsername) return {};

      const profileKey = ['profile', targetUsername] as const;
      const myProfileKey = ['profile', 'me'] as const;

      await Promise.all([
        queryClient.cancelQueries({ queryKey: ['profile'] }),
        queryClient.cancelQueries({ queryKey: ['discover', 'people'] }),
      ]);

      const previousProfiles = queryClient.getQueriesData<UserProfileResponse>({
        queryKey: ['profile'],
      });
      const previousDiscover = queryClient.getQueriesData<
        InfiniteData<UserSearchResponse, string | undefined>
      >({ queryKey: ['discover', 'people'] });

      const nextFollowing = !isFollowing && !isRequested && !isPrivate;
      const nextRequested = !isFollowing && !isRequested && isPrivate;
      const followerDelta =
        nextFollowing && !isFollowing ? 1 : !nextFollowing && isFollowing ? -1 : 0;

      // Update matching profile caches (including ['profile', username] and case variants)
      for (const [key, data] of previousProfiles) {
        if (!data) continue;
        if (key[1] === 'me') {
          if (followerDelta !== 0) {
            queryClient.setQueryData<UserProfileResponse>(key, {
              ...data,
              followingCount: Math.max(0, data.followingCount + followerDelta),
            });
          }
          continue;
        }
        if (matchesTarget(data, targetUsername, targetUserId)) {
          queryClient.setQueryData<UserProfileResponse>(key, {
            ...data,
            followerCount: Math.max(0, data.followerCount + followerDelta),
            relationship: {
              ...data.relationship,
              isFollowing: nextFollowing,
              requested: nextRequested,
            },
          });
        }
      }

      // Update all Discover / People search pages
      queryClient.setQueriesData<InfiniteData<UserSearchResponse, string | undefined>>(
        { queryKey: ['discover', 'people'] },
        (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.map((item) =>
                matchesTarget(item, targetUsername, targetUserId)
                  ? {
                      ...item,
                      followerCount: Math.max(0, item.followerCount + followerDelta),
                      relationship: {
                        ...item.relationship,
                        isFollowing: nextFollowing,
                        requested: nextRequested,
                      },
                    }
                  : item,
              ),
            })),
          };
        },
      );

      const optimisticPatch: FollowOptimisticPatch = {
        targetUsername,
        targetUserId,
        isFollowing: nextFollowing,
        isRequested: nextRequested,
        followerDelta,
      };
      props.onOptimisticUpdate?.(optimisticPatch);

      return {
        previousProfiles,
        previousDiscover,
        profileKey,
        myProfileKey,
        targetUsername,
        targetUserId,
        optimisticPatch,
        wasFollowing: isFollowing,
        wasRequested: isRequested,
      };
    },
    onSuccess: (result, variables, context) => {
      const targetUsername = context?.targetUsername ?? variables.username ?? props.username;
      const targetUserId = context?.targetUserId ?? variables.userId;
      if (!targetUsername) return;

      const serverFollowerCount =
        typeof result.followerCount === 'number'
          ? Math.max(0, result.followerCount)
          : undefined;

      // Reconcile Discover caches with authoritative server state
      queryClient.setQueriesData<InfiniteData<UserSearchResponse, string | undefined>>(
        { queryKey: ['discover', 'people'] },
        (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.map((item) =>
                matchesTarget(item, targetUsername, targetUserId)
                  ? {
                      ...item,
                      ...(serverFollowerCount !== undefined && {
                        followerCount: serverFollowerCount,
                      }),
                      relationship: {
                        ...item.relationship,
                        isFollowing: result.relationship.isFollowing,
                        requested: result.relationship.requested,
                      },
                    }
                  : item,
              ),
            })),
          };
        },
      );

      // Reconcile Profile caches with authoritative server state
      const profileEntries = queryClient.getQueriesData<UserProfileResponse>({
        queryKey: ['profile'],
      });
      for (const [key, data] of profileEntries) {
        if (!data) continue;
        if (key[1] === 'me') {
          if (typeof result.followingCount === 'number') {
            queryClient.setQueryData<UserProfileResponse>(key, {
              ...data,
              followingCount: Math.max(0, result.followingCount),
            });
          }
          continue;
        }
        if (matchesTarget(data, targetUsername, targetUserId)) {
          queryClient.setQueryData<UserProfileResponse>(key, {
            ...data,
            ...(serverFollowerCount !== undefined && {
              followerCount: serverFollowerCount,
            }),
            relationship: {
              ...data.relationship,
              isFollowing: result.relationship.isFollowing,
              requested: result.relationship.requested,
            },
          });
        }
      }

      props.onSuccess?.(result, targetUsername);
    },
    onError: (err, variables, context) => {
      if (context?.previousProfiles) {
        for (const [key, data] of context.previousProfiles) {
          queryClient.setQueryData(key, data);
        }
      }
      if (context?.previousDiscover) {
        for (const [key, data] of context.previousDiscover) {
          queryClient.setQueryData(key, data);
        }
      }
      const targetUsername = context?.targetUsername ?? variables.username ?? props.username ?? '';
      if (context?.optimisticPatch) {
        props.onRollback?.({
          ...context.optimisticPatch,
          isFollowing: context.wasFollowing ?? false,
          isRequested: context.wasRequested ?? false,
        });
      }
      props.onError?.(
        err instanceof Error ? err : new Error('Unable to update follow status'),
        targetUsername,
      );
    },
    onSettled: (_data, _error, variables, context) => {
      const targetUsername = context?.targetUsername ?? variables.username ?? props.username;
      if (targetUsername) {
        inFlightKeysRef.current.delete(targetUsername.toLowerCase());
      }
      if (context?.profileKey) {
        queryClient.invalidateQueries({ queryKey: context.profileKey });
      }
      if (context?.myProfileKey) {
        queryClient.invalidateQueries({ queryKey: context.myProfileKey });
      }
    },
  });

  const guardedMutate: typeof mutation.mutate = (variables, options) => {
    const key = (variables.username ?? props.username ?? '').toLowerCase();
    if (key && inFlightKeysRef.current.has(key)) {
      return;
    }
    if (key) {
      inFlightKeysRef.current.add(key);
    }
    mutation.mutate(variables, options);
  };

  return {
    ...mutation,
    mutate: guardedMutate,
  };
}
