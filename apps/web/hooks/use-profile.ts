'use client';

import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { UserProfileResponse } from '@social/types';

interface UseProfileOptions {
  username?: string;
  isOwnProfile?: boolean;
  enabled?: boolean;
}

function isValidProfileResponse(data: unknown): data is UserProfileResponse {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.trim().length > 0 &&
    typeof candidate.username === 'string' &&
    candidate.username.trim().length > 0 &&
    Boolean(candidate.relationship) &&
    typeof candidate.relationship === 'object'
  );
}

export function useProfile({
  username,
  isOwnProfile = false,
  enabled = true,
}: UseProfileOptions) {
  return useQuery<UserProfileResponse>({
    queryKey: ['profile', isOwnProfile ? 'me' : username],
    queryFn: async () => {
      if (isOwnProfile) {
        const res = await apiClient.users.getMe();
        if (!res.success) {
          throw new Error(res.error?.message || 'Failed to load profile');
        }
        if (!isValidProfileResponse(res.data)) {
          throw new Error('Incomplete profile data received from server');
        }
        return res.data;
      }

      if (username) {
        const res = await apiClient.users.getProfile(username);
        if (!res.success) {
          throw new Error(res.error?.message || `Failed to load @${username}'s profile`);
        }
        if (!isValidProfileResponse(res.data)) {
          throw new Error('Incomplete profile data received from server');
        }
        return res.data;
      }

      throw new Error('No username or session available');
    },
    enabled: enabled && (isOwnProfile || Boolean(username)),
    staleTime: 1000 * 30, // 30 seconds cache so returning to profile stays fresh
    retry: false,
  });
}
