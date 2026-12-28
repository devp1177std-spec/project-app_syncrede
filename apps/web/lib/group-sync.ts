import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { GroupDto, GroupListResponseDto, GroupMembershipStatus } from '@social/types';

export const DISCOVER_GROUPS_QUERY_KEY = ['discover', 'groups'] as const;

export function getGroupMembershipStatus(group: GroupDto): GroupMembershipStatus {
  if (group.membershipStatus) return group.membershipStatus;
  return group.isMember ? 'JOINED' : 'NOT_JOINED';
}

export function patchDiscoverGroupCache(
  queryClient: QueryClient,
  groupId: string,
  updater: (group: GroupDto) => GroupDto,
): void {
  queryClient.setQueriesData<InfiniteData<GroupListResponseDto>>(
    { queryKey: DISCOVER_GROUPS_QUERY_KEY },
    (oldData) => {
      if (!oldData?.pages) return oldData;
      return {
        ...oldData,
        pages: oldData.pages.map((page) => ({
          ...page,
          items: page.items.map((item) => (item.id === groupId ? updater(item) : item)),
        })),
      };
    },
  );
}

export function invalidateDiscoverGroups(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: DISCOVER_GROUPS_QUERY_KEY });
}
