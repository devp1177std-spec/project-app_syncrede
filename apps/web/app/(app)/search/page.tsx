'use client';

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  Compass,
  Globe,
  Layers,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { GroupDto, UserSearchItem } from '@social/types';
import { useDebounce } from '@/hooks/use-debounce';
import { useFollowMutation } from '@/hooks/use-follow-mutation';
import { useInfiniteCursorQuery } from '@/hooks/use-infinite-cursor-query';
import { useAuth } from '@/providers/auth-provider';
import { useNavigation } from '@/providers/navigation-provider';
import { useMessageRequests } from '@/providers/message-request-provider';
import { apiClient } from '@/lib/api-client';
import {
  getGroupMembershipStatus,
  invalidateDiscoverGroups,
  patchDiscoverGroupCache,
} from '@/lib/group-sync';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { UserAvatar } from '@/components/ui/user-avatar';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { ToastBanner } from '@/components/ui/toast-banner';
import {
  DiscoverCategory,
  addRecentSearch,
  formatFollowersCount,
  searchRealGroups,
  searchRegisteredUsers,
} from '@/lib/search-service';

type SearchTab = Exclude<DiscoverCategory, 'communities'>;

const CATEGORY_TABS: {
  id: SearchTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'all', label: 'All', icon: Compass },
  { id: 'people', label: 'People', icon: Users },
  { id: 'groups', label: 'Groups', icon: Layers },
];

const PEOPLE_PAGE_LIMIT = 15;
const GROUPS_PAGE_LIMIT = 15;

function parseCategory(raw: string | null): SearchTab {
  if (raw === 'people' || raw === 'groups') {
    return raw;
  }
  return 'all';
}

function DiscoverSearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const { startNavigation } = useNavigation();
  const { upsertGroupConversation, removeGroupConversation } = useMessageRequests();

  const initialQuery = searchParams.get('q') || '';
  const initialTab = parseCategory(searchParams.get('tab'));

  const [query, setQuery] = useState(initialQuery);
  const [activeTab, setActiveTab] = useState<SearchTab>(initialTab);

  const [selectedGroup, setSelectedGroup] = useState<GroupDto | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'error'>('success');
  const [pendingFollowUsernames, setPendingFollowUsernames] = useState<Record<string, boolean>>({});
  const [pendingGroupIds, setPendingGroupIds] = useState<Record<string, boolean>>({});

  const inputRef = useRef<HTMLInputElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const loadMoreGroupsRef = useRef<HTMLDivElement>(null);
  const prevSearchParamsRef = useRef(searchParams.toString());
  const debouncedQuery = useDebounce(query, 250);

  // Sync only when URL searchParams actually change externally (e.g. Home SearchBar or browser back/forward)
  useEffect(() => {
    const serialized = searchParams.toString();
    if (serialized === prevSearchParamsRef.current) return;
    prevSearchParamsRef.current = serialized;
    setQuery(searchParams.get('q') || '');
    setActiveTab(parseCategory(searchParams.get('tab')));
  }, [searchParams]);

  const trimmedQuery = debouncedQuery.trim();

  const peopleQueryKey = useMemo(
    () => ['discover', 'people', trimmedQuery, currentUser?.id ?? 'anon'] as const,
    [trimmedQuery, currentUser?.id]
  );

  const groupsQueryKey = useMemo(
    () => ['discover', 'groups', trimmedQuery, currentUser?.id ?? 'anon'] as const,
    [trimmedQuery, currentUser?.id]
  );

  const {
    data: peopleData,
    isLoading: isPeopleLoading,
    isFetching: isPeopleFetching,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    isError: isPeopleError,
    error: peopleError,
    refetch: refetchPeople,
  } = useInfiniteCursorQuery<UserSearchItem>({
    queryKey: peopleQueryKey,
    fetcher: (cursor, limit, signal) =>
      searchRegisteredUsers(
        {
          q: trimmedQuery || undefined,
          cursor,
          limit,
        },
        signal
      ),
    limit: PEOPLE_PAGE_LIMIT,
    staleTime: 30_000,
    retry: 1,
  });

  const {
    data: groupsData,
    isLoading: isGroupsLoading,
    isFetching: isGroupsFetching,
    isFetchingNextPage: isFetchingNextGroupsPage,
    hasNextPage: hasNextGroupsPage,
    fetchNextPage: fetchNextGroupsPage,
    isError: isGroupsError,
    error: groupsError,
    refetch: refetchGroups,
  } = useInfiniteCursorQuery<GroupDto>({
    queryKey: groupsQueryKey,
    fetcher: (cursor, limit, signal) =>
      searchRealGroups(
        {
          q: trimmedQuery || undefined,
          cursor,
          limit,
        },
        signal
      ),
    limit: GROUPS_PAGE_LIMIT,
    staleTime: 30_000,
    retry: 1,
  });

  // Flatten paginated registered users and defensively exclude the logged-in user
  const people: UserSearchItem[] = useMemo(() => {
    const pages = peopleData?.pages ?? [];
    const seen = new Set<string>();
    const list: UserSearchItem[] = [];
    for (const page of pages) {
      for (const item of page.items) {
        if (currentUser?.id && item.id === currentUser.id) continue;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        list.push(item);
      }
    }
    return list;
  }, [peopleData, currentUser?.id]);

  // Flatten paginated real database groups
  const groups: GroupDto[] = useMemo(() => {
    const pages = groupsData?.pages ?? [];
    const seen = new Set<string>();
    const list: GroupDto[] = [];
    for (const page of pages) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        list.push(item);
      }
    }
    return list;
  }, [groupsData]);

  // Keep open group dialog in sync with latest cached group data
  const activeModalGroup = useMemo(() => {
    if (!selectedGroup) return null;
    return groups.find((g) => g.id === selectedGroup.id) ?? selectedGroup;
  }, [groups, selectedGroup]);

  // Infinite scroll observer for People pagination
  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !hasNextPage || isFetchingNextPage) return;
    if (activeTab !== 'people' && activeTab !== 'all') return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage();
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, activeTab]);

  // Infinite scroll observer for Groups pagination
  useEffect(() => {
    const sentinel = loadMoreGroupsRef.current;
    if (!sentinel || !hasNextGroupsPage || isFetchingNextGroupsPage) return;
    if (activeTab !== 'groups') return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextGroupsPage && !isFetchingNextGroupsPage) {
          fetchNextGroupsPage();
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextGroupsPage, isFetchingNextGroupsPage, fetchNextGroupsPage, activeTab]);

  const showToast = (msg: string, tone: 'success' | 'error' = 'success') => {
    setToastTone(tone);
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 2800);
  };

  const followMutation = useFollowMutation({
    onSuccess: (result, targetUsername) => {
      if (result.status === 'FOLLOWING') {
        showToast(`Following @${targetUsername}`);
      } else if (result.status === 'REQUESTED') {
        showToast(`Follow request sent to @${targetUsername}`);
      } else {
        showToast(`Unfollowed @${targetUsername}`);
      }
    },
    onError: (err) => {
      showToast(err.message || 'Failed to update follow status', 'error');
    },
  });

  const syncUrlParams = (nextQuery: string, nextTab: SearchTab) => {
    const params = new URLSearchParams();
    if (nextQuery.trim()) params.set('q', nextQuery.trim());
    if (nextTab !== 'all') params.set('tab', nextTab);
    const qs = params.toString();
    prevSearchParamsRef.current = qs;
    router.replace(qs ? `/search?${qs}` : '/search', { scroll: false });
  };

  const handleTabChange = (tab: SearchTab) => {
    setActiveTab(tab);
    syncUrlParams(query, tab);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      addRecentSearch({ type: 'query', query: trimmed });
    }
    syncUrlParams(query, activeTab);
    inputRef.current?.blur();
  };

  const handleClearQuery = () => {
    setQuery('');
    syncUrlParams('', activeTab);
    inputRef.current?.focus();
  };

  const handleToggleFollow = (person: UserSearchItem) => {
    if (!currentUser) {
      showToast('Please sign in to follow users', 'error');
      return;
    }
    const targetHandle = person.username || person.id;
    if (pendingFollowUsernames[targetHandle]) return;
    setPendingFollowUsernames((prev) => ({ ...prev, [targetHandle]: true }));
    followMutation.mutate(
      {
        username: targetHandle,
        userId: person.id,
        isFollowing: person.relationship.isFollowing,
        isRequested: person.relationship.requested,
        isPrivate: person.isPrivate,
      },
      {
        onSettled: () => {
          setPendingFollowUsernames((prev) => {
            const next = { ...prev };
            delete next[targetHandle];
            return next;
          });
        },
      }
    );
  };

  const setGroupPending = (groupId: string, pending: boolean) => {
    setPendingGroupIds((prev) => {
      if (pending) return { ...prev, [groupId]: true };
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
  };

  const handleJoinGroup = async (group: GroupDto) => {
    if (!currentUser) {
      showToast('Please sign in to join groups', 'error');
      return;
    }
    if (pendingGroupIds[group.id]) return;

    setGroupPending(group.id, true);
    try {
      const res = await apiClient.groups.join(group.id);
      if (!res.success || !res.data) {
        showToast(res.error?.message || `Failed to join ${group.name}`, 'error');
        return;
      }

      const updated = res.data;
      patchDiscoverGroupCache(queryClient, group.id, (existing) => ({
        ...existing,
        ...updated,
        isMember: true,
        membershipStatus: 'JOINED',
      }));
      setSelectedGroup((prev) => (prev?.id === group.id ? { ...prev, ...updated, isMember: true, membershipStatus: 'JOINED' } : prev));
      upsertGroupConversation(updated);
      invalidateDiscoverGroups(queryClient);
      showToast(`Joined ${group.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : `Failed to join ${group.name}`, 'error');
    } finally {
      setGroupPending(group.id, false);
    }
  };

  const handleRequestJoinGroup = async (group: GroupDto) => {
    if (!currentUser) {
      showToast('Please sign in to request to join groups', 'error');
      return;
    }
    if (pendingGroupIds[group.id]) return;

    setGroupPending(group.id, true);
    try {
      const res = await apiClient.groups.requestJoin(group.id);
      if (!res.success) {
        showToast(res.error?.message || `Failed to request access to ${group.name}`, 'error');
        return;
      }

      patchDiscoverGroupCache(queryClient, group.id, (existing) => ({
        ...existing,
        isMember: false,
        membershipStatus: 'REQUEST_PENDING',
      }));
      setSelectedGroup((prev) =>
        prev?.id === group.id ? { ...prev, isMember: false, membershipStatus: 'REQUEST_PENDING' } : prev
      );
      invalidateDiscoverGroups(queryClient);
      showToast(`Request sent to join ${group.name}`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : `Failed to request access to ${group.name}`,
        'error'
      );
    } finally {
      setGroupPending(group.id, false);
    }
  };

  const handleCancelJoinRequest = async (group: GroupDto) => {
    if (!currentUser || pendingGroupIds[group.id]) return;

    setGroupPending(group.id, true);
    try {
      const res = await apiClient.groups.cancelJoinRequest(group.id);
      if (!res.success) {
        showToast(res.error?.message || 'Failed to cancel join request', 'error');
        return;
      }

      patchDiscoverGroupCache(queryClient, group.id, (existing) => ({
        ...existing,
        isMember: false,
        membershipStatus: 'NOT_JOINED',
      }));
      setSelectedGroup((prev) =>
        prev?.id === group.id ? { ...prev, isMember: false, membershipStatus: 'NOT_JOINED' } : prev
      );
      invalidateDiscoverGroups(queryClient);
      showToast(`Cancelled join request for ${group.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to cancel join request', 'error');
    } finally {
      setGroupPending(group.id, false);
    }
  };

  const handleLeaveGroup = async (group: GroupDto) => {
    if (!currentUser || pendingGroupIds[group.id]) return;

    setGroupPending(group.id, true);
    try {
      const res = await apiClient.groups.leave(group.id);
      if (!res.success || !res.data) {
        showToast(res.error?.message || `Failed to leave ${group.name}`, 'error');
        return;
      }

      const updated = res.data;
      patchDiscoverGroupCache(queryClient, group.id, (existing) => ({
        ...existing,
        ...updated,
        isMember: false,
        membershipStatus: 'NOT_JOINED',
      }));
      setSelectedGroup((prev) =>
        prev?.id === group.id ? { ...prev, ...updated, isMember: false, membershipStatus: 'NOT_JOINED' } : prev
      );
      removeGroupConversation(group.id);
      invalidateDiscoverGroups(queryClient);
      showToast(`Left ${group.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : `Failed to leave ${group.name}`, 'error');
    } finally {
      setGroupPending(group.id, false);
    }
  };

  const handleGroupAction = (group: GroupDto) => {
    const status = getGroupMembershipStatus(group);
    if (status === 'JOINED') {
      setSelectedGroup(group);
      return;
    }
    if (status === 'REQUEST_PENDING') {
      handleCancelJoinRequest(group);
      return;
    }
    if (group.isPrivate) {
      handleRequestJoinGroup(group);
    } else {
      handleJoinGroup(group);
    }
  };

  const counts = useMemo(
    () => ({
      all: people.length + groups.length,
      people: people.length,
      groups: groups.length,
    }),
    [people.length, groups.length]
  );

  const hasQuery = Boolean(trimmedQuery);
  const showPeople = activeTab === 'all' || activeTab === 'people';
  const showGroups = activeTab === 'all' || activeTab === 'groups';

  const visiblePeople = people;
  const visibleGroups = activeTab === 'all' ? groups.slice(0, 4) : groups;

  const isFetching = (showPeople && isPeopleFetching) || (showGroups && isGroupsFetching);
  const isInitialLoading =
    (activeTab === 'people' && isPeopleLoading) ||
    (activeTab === 'groups' && isGroupsLoading) ||
    (activeTab === 'all' && isPeopleLoading && isGroupsLoading);

  const isEmptyForActiveTab =
    !isInitialLoading &&
    ((activeTab === 'all' &&
      !isPeopleError &&
      !isGroupsError &&
      counts.all === 0) ||
      (activeTab === 'people' && !isPeopleError && people.length === 0) ||
      (activeTab === 'groups' && !isGroupsError && groups.length === 0));

  return (
    <div className="flex-1 flex flex-col bg-white pb-20 md:pb-8 relative">
      {toastMessage && (
        <ToastBanner
          message={toastMessage}
          icon={
            toastTone === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 text-rose-400 stroke-[2.5] shrink-0" />
            ) : (
              <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[2.5] shrink-0" />
            )
          }
        />
      )}

      {/* Top Sticky Header */}
      <header className="w-full h-12 md:h-14 px-3 xs:px-4 md:px-6 flex items-center gap-3 border-b border-slate-100 bg-white/95 backdrop-blur-md sticky top-0 z-30">
        <button
          type="button"
          onClick={() => {
            startNavigation('/');
            router.push('/');
          }}
          className="p-1.5 -ml-1 text-slate-700 hover:bg-slate-100 rounded-full transition md:hidden"
          aria-label="Back to home"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Compass className="w-5 h-5 text-blue-600 shrink-0 hidden md:block" />
          <h1 className="text-base md:text-lg font-bold text-slate-900 tracking-tight truncate">
            Discover
          </h1>
        </div>

        {isFetching && !isInitialLoading && (
          <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" aria-label="Refreshing" />
        )}

        {hasQuery && (
          <span className="text-[11px] font-medium text-slate-400 hidden sm:inline shrink-0">
            {counts[activeTab]} result{counts[activeTab] === 1 ? '' : 's'}
          </span>
        )}
      </header>

      <div className="w-full max-w-4xl mx-auto flex-1 flex flex-col px-3 xs:px-4 md:px-6 pt-3 md:pt-5 space-y-4">
        {/* Search Bar + Category Filter Tabs */}
        <div className="space-y-3">
          <form onSubmit={handleFormSubmit} role="search" aria-label="Discover search">
            <div className="w-full h-11 px-3.5 bg-[#F4EFEA] rounded-2xl flex items-center gap-2.5 border border-transparent focus-within:border-blue-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/15 transition-all">
              <Search className="w-4 h-4 text-stone-400 stroke-[2] shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search people and groups..."
                aria-label="Search people and groups"
                className="w-full h-full bg-transparent text-xs sm:text-sm text-slate-800 placeholder-stone-400 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={handleClearQuery}
                  className="w-7 h-7 -mr-1 rounded-full flex items-center justify-center text-stone-400 hover:text-stone-600 hover:bg-black/5 active:scale-95 transition shrink-0"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>

          {/* Category Filter Tabs */}
          <div
            role="tablist"
            aria-label="Discover categories"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
          >
            {CATEGORY_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleTabChange(tab.id)}
                  className={`h-9 px-3.5 rounded-full flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-all shrink-0 ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs shadow-blue-500/20'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                      isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-500'
                    }`}
                  >
                    {counts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading State */}
        {isInitialLoading && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1" aria-busy="true">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/50 flex items-center gap-3 animate-pulse"
              >
                <div className="w-11 h-11 rounded-full bg-slate-200 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="w-28 h-3 bg-slate-200 rounded" />
                  <div className="w-40 h-2.5 bg-slate-100 rounded" />
                </div>
                <div className="w-16 h-7 bg-slate-200 rounded-xl" />
              </div>
            ))}
          </div>
        )}

        {/* People API Error Banner */}
        {showPeople && isPeopleError && !isPeopleLoading && (
          <div
            role="alert"
            className="p-4 rounded-2xl border border-rose-200 bg-rose-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-rose-900">Unable to load registered users</p>
                <p className="text-[11px] text-rose-700 mt-0.5">
                  {peopleError?.message || 'Please check your connection and try again.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => refetchPeople()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100/60 transition self-start sm:self-auto shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Groups API Error Banner */}
        {showGroups && isGroupsError && !isGroupsLoading && (
          <div
            role="alert"
            className="p-4 rounded-2xl border border-rose-200 bg-rose-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-rose-900">Unable to load groups</p>
                <p className="text-[11px] text-rose-700 mt-0.5">
                  {groupsError?.message || 'Please check your connection and try again.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => refetchGroups()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100/60 transition self-start sm:self-auto shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Empty State */}
        {isEmptyForActiveTab && (
          <div className="py-14 px-4 text-center flex flex-col items-center justify-center space-y-3 border border-dashed border-slate-200 rounded-3xl bg-slate-50/40">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Search className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">
                {hasQuery
                  ? `No ${activeTab === 'all' ? 'results' : activeTab} found for "${trimmedQuery}"`
                  : activeTab === 'groups'
                    ? 'No groups available yet'
                    : `No ${activeTab === 'all' ? 'results' : activeTab} available yet`}
              </h2>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                {hasQuery
                  ? activeTab === 'groups'
                    ? 'Try a different group name or description.'
                    : 'Try another username, full name, or group keyword.'
                  : activeTab === 'groups'
                    ? 'Create a group to start collaborating with others.'
                    : 'New registered users and groups will appear here once created.'}
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              {hasQuery && (
                <button
                  type="button"
                  onClick={handleClearQuery}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
                >
                  Clear search
                </button>
              )}
              {activeTab === 'groups' && !hasQuery && (
                <Link
                  href="/groups/new"
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
                >
                  Create Group
                </Link>
              )}
              {activeTab !== 'all' && (
                <button
                  type="button"
                  onClick={() => handleTabChange('all')}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
                >
                  Search all
                </button>
              )}
            </div>
          </div>
        )}

        {/* Results / Discovery Sections */}
        {!isInitialLoading && !isEmptyForActiveTab && (
          <div className="space-y-6">
            {/* 1. PEOPLE SECTION (Real Registered Users) */}
            {showPeople && !isPeopleError && visiblePeople.length > 0 && (
              <section aria-labelledby="discover-people-heading" className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h2
                      id="discover-people-heading"
                      className="text-xs font-bold text-slate-900 uppercase tracking-wider"
                    >
                      {hasQuery ? 'People' : 'Suggested People'}
                    </h2>
                    <span className="text-[11px] font-medium text-slate-400">
                      ({people.length}
                      {hasNextPage ? '+' : ''})
                    </span>
                  </div>
                  {activeTab === 'all' && hasNextPage && (
                    <button
                      type="button"
                      onClick={() => handleTabChange('people')}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700"
                    >
                      View People tab
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3">
                  {visiblePeople.map((person) => {
                    const isFollowing = person.relationship.isFollowing;
                    const isRequested = person.relationship.requested;
                    const profileHandle = person.username || person.id;
                    const isPending = Boolean(pendingFollowUsernames[profileHandle]);
                    const displayLabel = person.displayName || person.username || 'User';

                    return (
                      <div
                        key={person.id}
                        className="p-3 md:p-3.5 rounded-2xl border border-slate-100 bg-white hover:border-slate-200 shadow-[0_1px_4px_rgba(0,0,0,0.02)] flex items-center justify-between gap-3 transition-colors"
                      >
                        <Link
                          href={`/profile/${profileHandle}`}
                          onNavigate={() => startNavigation(`/profile/${profileHandle}`)}
                          className="flex items-center gap-3 min-w-0 flex-1 group"
                        >
                          <div className="w-11 h-11 rounded-full ring-2 ring-blue-500 overflow-hidden shrink-0 bg-slate-100 flex items-center justify-center group-hover:scale-105 transition-transform">
                            <UserAvatar
                              src={person.avatar}
                              name={displayLabel}
                              alt={displayLabel}
                              size={44}
                              fallbackClassName="text-sm text-blue-600"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <span className="font-bold text-xs sm:text-[13px] text-slate-900 group-hover:text-blue-600 transition truncate">
                                {person.username ? `@${person.username}` : displayLabel}
                              </span>
                              {person.verified && <VerifiedBadge />}
                            </div>
                            {person.username && (
                              <p className="text-[11px] text-slate-600 truncate">
                                {displayLabel}
                              </p>
                            )}
                            {person.bio && (
                              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                {person.bio}
                              </p>
                            )}
                            <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                              {formatFollowersCount(person.followerCount)} followers
                            </p>
                          </div>
                        </Link>

                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleToggleFollow(person)}
                          aria-pressed={isFollowing || isRequested}
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl transition shrink-0 disabled:opacity-60 ${
                            isFollowing
                              ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                              : isRequested
                                ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                                : 'bg-blue-600 text-white hover:bg-blue-700 shadow-xs'
                          }`}
                        >
                          {isFollowing ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                              <span>Following</span>
                            </>
                          ) : isRequested ? (
                            <>
                              <Clock className="w-3.5 h-3.5" />
                              <span>Requested</span>
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Follow</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Pagination / Infinite Scroll Controls */}
                {hasNextPage && (
                  <div ref={loadMoreRef} className="pt-2 flex justify-center">
                    <button
                      type="button"
                      disabled={isFetchingNextPage}
                      onClick={() => fetchNextPage()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition disabled:opacity-60"
                    >
                      {isFetchingNextPage && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isFetchingNextPage ? 'Loading more...' : 'Load more people'}</span>
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* 2. GROUPS SECTION (Real Database Groups) */}
            {showGroups && !isGroupsError && visibleGroups.length > 0 && (
              <section aria-labelledby="discover-groups-heading" className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h2
                      id="discover-groups-heading"
                      className="text-xs font-bold text-slate-900 uppercase tracking-wider"
                    >
                      {hasQuery ? 'Groups' : 'Discover Groups'}
                    </h2>
                    <span className="text-[11px] font-medium text-slate-400">
                      ({groups.length}
                      {hasNextGroupsPage ? '+' : ''})
                    </span>
                  </div>
                  {activeTab === 'all' && (groups.length > visibleGroups.length || hasNextGroupsPage) && (
                    <button
                      type="button"
                      onClick={() => handleTabChange('groups')}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700"
                    >
                      See all
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3">
                  {visibleGroups.map((group) => {
                    const status = getGroupMembershipStatus(group);
                    const isJoined = status === 'JOINED';
                    const isRequestPending = status === 'REQUEST_PENDING';
                    const isPending = Boolean(pendingGroupIds[group.id]);

                    return (
                      <div
                        key={group.id}
                        onClick={() => setSelectedGroup(group)}
                        className="p-3.5 rounded-2xl border border-slate-100 bg-white hover:border-slate-200 shadow-[0_1px_4px_rgba(0,0,0,0.02)] flex flex-col justify-between gap-3 cursor-pointer transition-colors"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-12 h-12 rounded-2xl overflow-hidden shrink-0 border border-slate-100 shadow-xs">
                            <UserAvatar
                              src={group.imageUrl}
                              name={group.name}
                              alt={group.name}
                              size={48}
                              fallbackClassName="bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-sm"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                {group.name}
                              </h3>
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">
                                {group.isPrivate ? (
                                  <Lock className="w-2.5 h-2.5" />
                                ) : (
                                  <Globe className="w-2.5 h-2.5" />
                                )}
                                {group.isPrivate ? 'Private' : 'Public'}
                              </span>
                            </div>
                            {group.description ? (
                              <p className="text-[11px] text-slate-500 line-clamp-2 mt-1">
                                {group.description}
                              </p>
                            ) : (
                              <p className="text-[11px] text-slate-400 italic mt-1">
                                No description provided
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-50">
                          <span className="text-[11px] font-medium text-slate-400">
                            {formatFollowersCount(group.memberCount)}{' '}
                            {group.memberCount === 1 ? 'member' : 'members'}
                          </span>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleGroupAction(group);
                            }}
                            aria-pressed={isJoined || isRequestPending}
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl transition shrink-0 disabled:opacity-60 ${
                              isJoined
                                ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                : isRequestPending
                                  ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                                  : 'bg-blue-600 text-white hover:bg-blue-700 shadow-xs'
                            }`}
                          >
                            {isPending && <Loader2 className="w-3 h-3 animate-spin" />}
                            {isJoined ? (
                              <>
                                {!isPending && <Check className="w-3 h-3 text-emerald-600" />}
                                <span>Joined</span>
                              </>
                            ) : isRequestPending ? (
                              <>
                                {!isPending && <Clock className="w-3 h-3" />}
                                <span>Request Pending</span>
                              </>
                            ) : group.isPrivate ? (
                              <span>Request to Join</span>
                            ) : (
                              <span>Join</span>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Pagination / Infinite Scroll Controls for Groups */}
                {activeTab === 'groups' && hasNextGroupsPage && (
                  <div ref={loadMoreGroupsRef} className="pt-2 flex justify-center">
                    <button
                      type="button"
                      disabled={isFetchingNextGroupsPage}
                      onClick={() => fetchNextGroupsPage()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition disabled:opacity-60"
                    >
                      {isFetchingNextGroupsPage && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {isFetchingNextGroupsPage ? 'Loading more...' : 'Load more groups'}
                      </span>
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>

      {/* Group Detail Modal */}
      <ResponsiveDialog
        isOpen={Boolean(activeModalGroup)}
        onClose={() => setSelectedGroup(null)}
        ariaLabel={activeModalGroup?.name || 'Group details'}
        className="p-4 sm:p-6"
      >
        {activeModalGroup && (() => {
          const modalStatus = getGroupMembershipStatus(activeModalGroup);
          const isModalJoined = modalStatus === 'JOINED';
          const isModalPendingRequest = modalStatus === 'REQUEST_PENDING';
          const isModalBusy = Boolean(pendingGroupIds[activeModalGroup.id]);

          return (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-2xl overflow-hidden shrink-0 border border-slate-100">
                    <UserAvatar
                      src={activeModalGroup.imageUrl}
                      name={activeModalGroup.name}
                      alt={activeModalGroup.name}
                      size={48}
                      fallbackClassName="bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-sm"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900 truncate">
                      {activeModalGroup.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {activeModalGroup.isPrivate ? 'Private' : 'Public'} •{' '}
                      {formatFollowersCount(activeModalGroup.memberCount)}{' '}
                      {activeModalGroup.memberCount === 1 ? 'member' : 'members'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGroup(null)}
                  className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
                  aria-label="Close group dialog"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {activeModalGroup.description || 'No description provided for this group.'}
              </p>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                <span>Membership status</span>
                <strong
                  className={
                    isModalJoined
                      ? 'text-emerald-700'
                      : isModalPendingRequest
                        ? 'text-amber-700'
                        : 'text-slate-900'
                  }
                >
                  {isModalJoined
                    ? 'Joined'
                    : isModalPendingRequest
                      ? 'Request Pending'
                      : 'Not Joined'}
                </strong>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedGroup(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
                >
                  Close
                </button>
                {isModalJoined ? (
                  <>
                    <button
                      type="button"
                      disabled={isModalBusy}
                      onClick={() => handleLeaveGroup(activeModalGroup)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition disabled:opacity-60"
                    >
                      {isModalBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <LogOut className="w-3.5 h-3.5" />
                      )}
                      <span>Leave Group</span>
                    </button>
                    <Link
                      href={`/chat/group/${encodeURIComponent(activeModalGroup.id)}`}
                      onClick={() => setSelectedGroup(null)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Open Group</span>
                    </Link>
                  </>
                ) : isModalPendingRequest ? (
                  <button
                    type="button"
                    disabled={isModalBusy}
                    onClick={() => handleCancelJoinRequest(activeModalGroup)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-amber-50 text-amber-700 hover:bg-amber-100 transition disabled:opacity-60"
                  >
                    {isModalBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Cancel Request</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isModalBusy}
                    onClick={() =>
                      activeModalGroup.isPrivate
                        ? handleRequestJoinGroup(activeModalGroup)
                        : handleJoinGroup(activeModalGroup)
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition disabled:opacity-60"
                  >
                    {isModalBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {activeModalGroup.isPrivate ? 'Request to Join' : 'Join Group'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </ResponsiveDialog>
    </div>
  );
}

export default function SearchResultsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-400">
          Loading Discover...
        </div>
      }
    >
      <DiscoverSearchContent />
    </Suspense>
  );
}
