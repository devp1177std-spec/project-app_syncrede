'use client';

import { useInfiniteQuery } from '@tanstack/react-query';

interface PaginatedResponse<T> {
  items: T[];
  nextCursor?: string | null;
  hasMore?: boolean;
}

export function useInfiniteCursorQuery<T>({
  queryKey,
  fetcher,
  limit = 20,
  enabled = true,
  staleTime,
  retry,
}: {
  queryKey: readonly unknown[];
  fetcher: (
    cursor?: string,
    limit?: number,
    signal?: AbortSignal,
  ) => Promise<PaginatedResponse<T>>;
  limit?: number;
  enabled?: boolean;
  staleTime?: number;
  retry?: boolean | number;
}) {
  return useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => fetcher(pageParam, limit, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
    enabled,
    staleTime,
    retry,
  });
}
