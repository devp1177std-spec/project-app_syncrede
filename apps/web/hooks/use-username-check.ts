'use client';

import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { useDebounce } from '@/hooks/use-debounce';
import { normalizeUsername, USERNAME_REGEX } from '@/lib/onboarding';
import { UsernameCheckReason } from '@social/types';

export type UsernameCheckUiStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'taken'
  | 'invalid';

export function useUsernameCheck(username: string, currentUsername?: string | null) {
  const normalizedImmediate = normalizeUsername(username);
  const debouncedUsername = useDebounce(normalizedImmediate, 400);
  const normalizedCurrent = currentUsername ? normalizeUsername(currentUsername) : null;

  const isEmpty = normalizedImmediate.length === 0;
  const isImmediateValid =
    normalizedImmediate.length >= 3 &&
    normalizedImmediate.length <= 30 &&
    USERNAME_REGEX.test(normalizedImmediate);

  const isValidFormat =
    debouncedUsername.length >= 3 &&
    debouncedUsername.length <= 30 &&
    USERNAME_REGEX.test(debouncedUsername);

  const isUnchanged = Boolean(normalizedCurrent && debouncedUsername === normalizedCurrent);

  const query = useQuery({
    queryKey: ['username-check', debouncedUsername],
    queryFn: ({ signal }) => apiClient.users.checkUsername(debouncedUsername, signal),
    enabled: isValidFormat && !isUnchanged,
    staleTime: 1000 * 60 * 2,
    gcTime: 1000 * 60 * 5,
    retry: false,
  });

  const isPendingDebounce =
    !isEmpty && isImmediateValid && normalizedImmediate !== debouncedUsername;

  let status: UsernameCheckUiStatus = 'idle';
  if (isEmpty) {
    status = 'idle';
  } else if (!isImmediateValid) {
    status = 'invalid';
  } else if (isPendingDebounce || query.isLoading || query.isFetching) {
    status = 'checking';
  } else if (isUnchanged) {
    status = 'available';
  } else if (query.data?.available === true) {
    status = 'available';
  } else if (query.data?.available === false) {
    status = query.data.reason === 'INVALID' ? 'invalid' : 'taken';
  }

  const isChecking = status === 'checking';
  const isAvailable =
    status === 'available' ? true : status === 'taken' || status === 'invalid' ? false : null;
  const suggestions = query.data?.suggestions ?? [];
  const reason: UsernameCheckReason | undefined = query.data?.reason;

  return {
    debouncedUsername,
    normalizedUsername: normalizedImmediate,
    isValidFormat: isImmediateValid,
    isChecking,
    isAvailable,
    suggestions,
    reason,
    status,
    error: query.error,
  };
}
