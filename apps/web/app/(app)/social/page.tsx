'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Search,
  SlidersHorizontal,
  ChevronDown,
  Zap,
  Wand2,
  Languages,
  Code2,
  Palette,
  Film,
  Globe,
  Terminal,
  X,
  Users,
  Check,
  SendHorizontal,
  LogIn,
  Plus,
  Loader2,
  AlertCircle,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import type { GroupDto, FeedTab } from '@social/types';
import { useAuth } from '@/providers/auth-provider';
import { useMessageRequests } from '@/providers/message-request-provider';
import { useFollowMutation } from '@/hooks/use-follow-mutation';
import { useDebounce } from '@/hooks/use-debounce';
import { apiClient } from '@/lib/api-client';
import { PostCard } from '@/components/post-card';
import { ReportBottomSheet } from '@/components/report-bottom-sheet';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { ToastBanner } from '@/components/ui/toast-banner';
import { AppImage } from '@/components/ui/app-image';
import { UserAvatar } from '@/components/ui/user-avatar';
import { SectionLoader } from '@/components/ui/loader';
import {
  formatRelativeTime,
  mapCommentDtoToItem,
  mapFeedPostToUiPost,
  type Post,
} from '@/types/post';

interface UnifiedChatItem {
  key: string;
  kind: 'direct' | 'group';
  href: string;
  id: string;
  name: string;
  username?: string;
  avatar?: string | null;
  initials: string;
  unread: boolean;
  lastMessage: string;
  lastMessageAt: string | null;
  memberCount?: number;
}

interface BotItem {
  id: string;
  name: string;
  gradient: string;
  iconType: 'zap' | 'wand' | 'languages' | 'code';
  badgeColor: string;
  badgeDot: string;
  subtitle: string;
  subIconType: 'palette' | 'film' | 'globe' | 'terminal';
  description: string;
  samplePrompt: string;
}

const INITIAL_BOTS: BotItem[] = [
  {
    id: 'bot-ai-studio',
    name: 'AI Studio',
    gradient: 'from-[#10b981] to-[#047857]',
    iconType: 'zap',
    badgeColor: 'bg-blue-500',
    badgeDot: 'bg-white',
    subtitle: 'Prompt art',
    subIconType: 'palette',
    description: 'Generate high-fidelity photorealistic and architectural concept renders from prompts.',
    samplePrompt: 'Minimalist glass villa on cliffside with infinity pool at dusk',
  },
  {
    id: 'bot-promptgen',
    name: 'PromptGen',
    gradient: 'from-[#a855f7] to-[#6d28d9]',
    iconType: 'wand',
    badgeColor: 'bg-purple-400',
    badgeDot: 'bg-white',
    subtitle: 'Animation',
    subIconType: 'film',
    description: 'Transform still compositions into 60fps dynamic camera flythroughs and loops.',
    samplePrompt: 'Smooth orbital drone camera sweep over curved cantilever balcony',
  },
  {
    id: 'bot-translate',
    name: 'Translate',
    gradient: 'from-[#3b82f6] to-[#1d4ed8]',
    iconType: 'languages',
    badgeColor: 'bg-blue-400',
    badgeDot: 'bg-white',
    subtitle: '40+ langs',
    subIconType: 'globe',
    description: 'Instant multilingual localization for community posts and creative briefs.',
    samplePrompt: 'Translate caption into Japanese, French, and Spanish',
  },
  {
    id: 'bot-codepilot',
    name: 'CodePilot',
    gradient: 'from-[#0f172a] to-[#1e293b]',
    iconType: 'code',
    badgeColor: 'bg-cyan-400',
    badgeDot: 'bg-white',
    subtitle: 'Syntax',
    subIconType: 'terminal',
    description: 'Refactor and validate UI shaders, Tailwind layouts, and responsive components.',
    samplePrompt: 'Generate Tailwind spring animation classes for active bottom bar',
  },
];

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'U'
  );
}

export default function SocialPage() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const {
    acceptedChats,
    isLoadingConversations,
    conversationsError,
    refreshConversations,
    groupConversations,
    isLoadingGroups: isLoadingJoinedGroups,
    groupsError: joinedGroupsError,
    unreadGroupIds,
    refreshGroups,
    upsertGroupConversation,
    removeGroupConversation,
    getPeerForChat,
    markChatRead,
    markGroupRead,
    markAllChatsRead,
    isMarkingAllRead,
  } = useMessageRequests();
  const followMutation = useFollowMutation();

  const [searchQuery, setSearchQuery] = useState('');
  const debouncedQuery = useDebounce(searchQuery, 250);

  // Groups directory state (real backend data)
  const [groups, setGroups] = useState<GroupDto[]>([]);
  const [isLoadingGroups, setIsLoadingGroups] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState<GroupDto | null>(null);
  const [isUpdatingMembership, setIsUpdatingMembership] = useState(false);

  // Posts state (real backend data)
  const [posts, setPosts] = useState<Post[]>([]);
  const [isLoadingPosts, setIsLoadingPosts] = useState(false);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [feedFilter, setFeedFilter] = useState<'Following' | 'For You'>('Following');
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [animatingHeartPostId, setAnimatingHeartPostId] = useState<string | null>(null);

  // Comments modal state
  const [activeCommentPostId, setActiveCommentPostId] = useState<string | null>(null);
  const [isLoadingComments, setIsLoadingComments] = useState(false);
  const [commentInput, setCommentInput] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);

  // Bots modal (kept as-is)
  const [activeBot, setActiveBot] = useState<BotItem | null>(null);

  // Report & Toast state
  const [reportingPost, setReportingPost] = useState<Post | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 2400);
  };

  // Load real groups from backend
  const loadGroups = useCallback(async (query?: string) => {
    if (!user) {
      setGroups([]);
      setGroupsError(null);
      return;
    }
    setIsLoadingGroups(true);
    setGroupsError(null);
    try {
      const res = await apiClient.groups.list({ q: query?.trim() || undefined, limit: 30 });
      if (res.success && res.data && Array.isArray(res.data.items)) {
        setGroups(res.data.items);
      } else {
        setGroupsError(res.error?.message || 'Failed to load groups');
      }
    } catch (err) {
      setGroupsError(err instanceof Error ? err.message : 'Failed to load groups');
    } finally {
      setIsLoadingGroups(false);
    }
  }, [user]);

  useEffect(() => {
    loadGroups(debouncedQuery);
  }, [loadGroups, debouncedQuery]);

  // Keep group list synchronized when joined group conversations update in real time
  useEffect(() => {
    if (groupConversations.length === 0) return;
    setGroups((prev) => {
      if (prev.length === 0) return prev;
      const byId = new Map(groupConversations.map((g) => [g.id, g]));
      return prev.map((g) => {
        const updated = byId.get(g.id);
        return updated ? { ...g, ...updated, isMember: true } : g;
      });
    });
  }, [groupConversations]);

  // Load real posts from backend
  const loadPosts = useCallback(async (filter: 'Following' | 'For You') => {
    setIsLoadingPosts(true);
    setPostsError(null);
    try {
      const tab: FeedTab = filter === 'Following' && user ? 'following' : 'for-you';
      const res = await apiClient.feed.getFeed({ tab, limit: 15 });
      if (res.success && res.data && Array.isArray(res.data.items)) {
        setPosts(res.data.items.map((dto) => mapFeedPostToUiPost(dto, user?.id)));
      } else {
        setPostsError(res.error?.message || 'Failed to load posts');
      }
    } catch (err) {
      setPostsError(err instanceof Error ? err.message : 'Failed to load posts');
    } finally {
      setIsLoadingPosts(false);
    }
  }, [user]);

  useEffect(() => {
    if (isAuthLoading) return;
    loadPosts(feedFilter);
  }, [isAuthLoading, feedFilter, loadPosts]);

  // Build unified chat list from real accepted DMs and joined groups only
  const unifiedChats = useMemo<UnifiedChatItem[]>(() => {
    const directItems: UnifiedChatItem[] = acceptedChats.map((chat) => {
      const peer = getPeerForChat(chat);
      const displayName = peer.displayName || peer.username || 'User';
      const isUnread = Boolean(
        chat.hasUnread ||
          (chat.unreadCount ?? 0) > 0 ||
          (user?.id && chat.unreadBy.some((id) => id.toLowerCase() === user.id.toLowerCase())),
      );
      return {
        key: `dm:${chat.id}`,
        kind: 'direct',
        href: `/chat/${peer.id}`,
        id: chat.id,
        name: displayName,
        username: peer.username,
        avatar: peer.avatar || null,
        initials: getInitials(displayName),
        unread: isUnread,
        lastMessage: chat.lastMessage || 'Message request accepted',
        lastMessageAt: chat.lastMessageAt || chat.createdAt || null,
      };
    });

    const groupItems: UnifiedChatItem[] = groupConversations.map((group) => ({
      key: `group:${group.id}`,
      kind: 'group',
      href: `/chat/group/${group.id}`,
      id: group.id,
      name: group.name,
      avatar: group.imageUrl || null,
      initials: getInitials(group.name),
      unread: Boolean(
        group.hasUnread || (group.unreadCount ?? 0) > 0 || unreadGroupIds.includes(group.id),
      ),
      lastMessage:
        group.lastMessage || `${group.memberCount} ${group.memberCount === 1 ? 'member' : 'members'}`,
      lastMessageAt: group.lastMessageAt || group.updatedAt || group.createdAt || null,
      memberCount: group.memberCount,
    }));

    return [...directItems, ...groupItems].sort((a, b) => {
      const aTime = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
      const bTime = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
      return bTime - aTime;
    });
  }, [acceptedChats, groupConversations, unreadGroupIds, getPeerForChat, user?.id]);

  const unreadCount = useMemo(
    () => unifiedChats.filter((c) => c.unread).length,
    [unifiedChats],
  );

  const handleMarkAllRead = async () => {
    if (isMarkingAllRead) return;
    const res = await markAllChatsRead();
    if (res.success) {
      showToast('All chats marked as read');
    } else if (res.error && !/already marking/i.test(res.error)) {
      showToast(res.error);
    }
  };

  const handleToggleGroupMembership = async (group: GroupDto) => {
    if (isUpdatingMembership) return;
    setIsUpdatingMembership(true);
    try {
      const res = group.isMember
        ? await apiClient.groups.leave(group.id)
        : await apiClient.groups.join(group.id);

      if (res.success && res.data) {
        const updated = res.data;
        setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
        setActiveGroup(updated);
        if (updated.isMember) {
          upsertGroupConversation(updated);
          showToast(`Joined ${updated.name}`);
        } else {
          removeGroupConversation(updated.id);
          showToast(`Left ${updated.name}`);
        }
      } else {
        showToast(res.error?.message || 'Unable to update group membership');
      }
    } finally {
      setIsUpdatingMembership(false);
    }
  };

  const handleToggleLike = async (postId: string) => {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const nextLiked = !target.likedByMe;
    const nextCount = nextLiked ? target.likeCount + 1 : Math.max(0, target.likeCount - 1);

    setPosts((prev) =>
      prev.map((post) =>
        post.id === postId ? { ...post, likedByMe: nextLiked, likeCount: nextCount } : post,
      ),
    );

    const res = nextLiked ? await apiClient.posts.like(postId) : await apiClient.posts.unlike(postId);
    if (res.success && res.data) {
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? { ...post, likedByMe: res.data!.liked, likeCount: res.data!.likeCount }
            : post,
        ),
      );
    } else {
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? { ...post, likedByMe: target.likedByMe, likeCount: target.likeCount }
            : post,
        ),
      );
      showToast(res.error?.message || 'Could not update like');
    }
  };

  const handleDoubleTap = (postId: string) => {
    const target = posts.find((p) => p.id === postId);
    setAnimatingHeartPostId(postId);
    setTimeout(() => setAnimatingHeartPostId(null), 900);
    if (target && !target.likedByMe) {
      handleToggleLike(postId);
    }
  };

  const handleToggleSave = async (postId: string) => {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const nextSaved = !target.savedByMe;

    setPosts((prev) =>
      prev.map((post) => (post.id === postId ? { ...post, savedByMe: nextSaved } : post)),
    );

    const res = nextSaved ? await apiClient.posts.save(postId) : await apiClient.posts.unsave(postId);
    if (res.success) {
      showToast(nextSaved ? 'Saved to collection' : 'Removed from collection');
    } else {
      setPosts((prev) =>
        prev.map((post) => (post.id === postId ? { ...post, savedByMe: target.savedByMe } : post)),
      );
      showToast(res.error?.message || 'Could not update bookmark');
    }
  };

  const handleShare = async (post: Post) => {
    if (typeof window !== 'undefined' && navigator.clipboard) {
      try {
        const handle = post.author.username || post.author.id || '';
        await navigator.clipboard.writeText(
          `${window.location.origin}/profile/${encodeURIComponent(handle)}`,
        );
        showToast(
          post.author.username && post.author.username !== post.author.id
            ? `Link copied for @${post.author.username}'s post`
            : `Link copied for ${post.author.displayName || 'user'}'s post`,
        );
        return;
      } catch {
        // Fallback
      }
    }
    showToast('Link ready to share');
  };

  const handleOpenComments = async (post: Post) => {
    setActiveCommentPostId(post.id);
    setIsLoadingComments(true);
    try {
      const res = await apiClient.posts.getComments(post.id, { limit: 30 });
      if (res.success && res.data && Array.isArray(res.data.items)) {
        const mapped = res.data.items.map(mapCommentDtoToItem);
        setPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, comments: mapped } : p)),
        );
      }
    } finally {
      setIsLoadingComments(false);
    }
  };

  const activeCommentPost = useMemo(
    () => posts.find((p) => p.id === activeCommentPostId) || null,
    [posts, activeCommentPostId],
  );

  const handleAddComment = async () => {
    const trimmed = commentInput.trim();
    if (!trimmed || !activeCommentPost || isSubmittingComment) return;
    setIsSubmittingComment(true);
    try {
      const res = await apiClient.posts.addComment(activeCommentPost.id, { text: trimmed });
      if (res.success && res.data) {
        const newComment = mapCommentDtoToItem(res.data);
        setPosts((prev) =>
          prev.map((p) =>
            p.id === activeCommentPost.id
              ? {
                  ...p,
                  commentCount: p.commentCount + 1,
                  comments: [newComment, ...p.comments],
                }
              : p,
          ),
        );
        setCommentInput('');
        showToast('Comment published');
      } else {
        showToast(res.error?.message || 'Unable to post comment');
      }
    } finally {
      setIsSubmittingComment(false);
    }
  };

  // Filtered lists based on search
  const query = searchQuery.trim().toLowerCase();
  const filteredChats = unifiedChats.filter(
    (c) =>
      !query ||
      c.name.toLowerCase().includes(query) ||
      (c.username && c.username.toLowerCase().includes(query)),
  );
  const filteredGroups = groups.filter(
    (g) =>
      !query ||
      g.name.toLowerCase().includes(query) ||
      (g.description && g.description.toLowerCase().includes(query)),
  );
  const filteredBots = INITIAL_BOTS.filter(
    (b) => !query || b.name.toLowerCase().includes(query) || b.subtitle.toLowerCase().includes(query),
  );
  const filteredPosts = posts.filter((p) => {
    if (!query) return true;
    return (
      p.author.username.toLowerCase().includes(query) ||
      p.caption.toLowerCase().includes(query) ||
      (p.tags || []).some((t) => t.toLowerCase().includes(query))
    );
  });

  const chatsLoading =
    (isLoadingConversations || isLoadingJoinedGroups) && unifiedChats.length === 0;
  const chatsError = conversationsError || joinedGroupsError;

  return (
    <div className="flex-1 flex flex-col bg-white pb-6 select-none relative">
      {/* Toast Notification */}
      {toastMessage && (
        <ToastBanner
          message={toastMessage}
          icon={<Check className="w-3.5 h-3.5 text-emerald-400 stroke-[2.5] shrink-0" />}
        />
      )}

      {/* 1. Header Bar (Mobile only; desktop uses SideNav) */}
      <header className="md:hidden w-full h-12 px-3 xs:px-4 flex items-center justify-between shrink-0 bg-white sticky top-0 z-30 border-b border-slate-50">
        <div className="flex items-center justify-start min-w-[36px]">
          <div className="w-8 h-8 rounded-full overflow-hidden flex items-center justify-center shrink-0 border border-slate-100 shadow-xs">
            <AppImage
              src="/images/logo.png"
              alt="SocialFeed Logo"
              showSkeleton={false}
              objectFit="contain"
              className="w-full h-full object-contain"
            />
          </div>
        </div>

        <div className="flex items-center justify-center">
          <h1 className="font-bold text-[#2563eb] text-lg tracking-tight">SocialFeed</h1>
        </div>

        <div className="flex items-center justify-end min-w-[36px]">
          {isAuthLoading ? (
            <div className="w-8 h-8 rounded-full bg-slate-100 animate-pulse shrink-0" />
          ) : user ? (
            <Link
              href="/profile"
              className="w-8 h-8 rounded-full ring-2 ring-blue-500 overflow-hidden active:scale-95 transition-transform shrink-0 flex items-center justify-center bg-slate-100"
              aria-label="View your profile"
            >
              <UserAvatar
                src={user.avatarUrl}
                name={user.name || user.username || 'Profile'}
                alt={user.name || user.username || 'My Avatar'}
                size={32}
                fallbackClassName="text-xs text-blue-600 uppercase"
              />
            </Link>
          ) : (
            <Link
              href="/login"
              className="h-8 px-3 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-semibold rounded-full shadow-xs flex items-center justify-center gap-1.5 transition-all shrink-0"
              aria-label="Log in to view profile"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Log In</span>
            </Link>
          )}
        </div>
      </header>

      <div className="w-full max-w-4xl mx-auto flex-1 flex flex-col md:px-6 md:py-5">
        {/* 2. Search Bar */}
        <div className="px-3 xs:px-4 md:px-0 pt-2 md:pt-0 pb-1">
          <div className="w-full h-10 px-3.5 rounded-2xl bg-slate-100/90 border border-transparent focus-within:border-blue-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/15 flex items-center gap-2.5 transition-all">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats, groups, bots..."
              className="flex-1 min-w-0 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 font-normal outline-none"
            />
            {searchQuery ? (
              <button
                onClick={() => setSearchQuery('')}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 transition shrink-0"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => showToast('Filters: All channels active')}
                className="p-1 text-slate-400 hover:text-slate-600 transition shrink-0"
                aria-label="Search filters"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* 3. Section: Chats (Accepted message requests + joined groups only) */}
        <section className="pt-3 pb-1" aria-label="Chats">
          <div className="px-3 xs:px-4 md:px-0 flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-[15px] md:text-base font-bold text-slate-900 tracking-tight truncate">
                Chats
              </h2>
              {unreadCount > 0 && (
                <span className="bg-[#eaf2ff] text-blue-600 text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unifiedChats.length > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={isMarkingAllRead}
                className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 transition shrink-0 inline-flex items-center gap-1"
              >
                {isMarkingAllRead && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>Mark all read</span>
              </button>
            )}
          </div>

          {chatsLoading ? (
            <div className="flex gap-2.5 px-3 xs:px-4 md:px-0 pb-1">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="w-[150px] h-[72px] rounded-2xl bg-slate-100 animate-pulse shrink-0"
                />
              ))}
            </div>
          ) : chatsError && unifiedChats.length === 0 ? (
            <div className="mx-3 xs:mx-4 md:mx-0 rounded-2xl border border-red-100 bg-red-50/70 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-red-700 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="truncate">{chatsError}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  refreshConversations();
                  refreshGroups();
                }}
                className="text-xs font-semibold text-red-700 hover:underline shrink-0"
              >
                Retry
              </button>
            </div>
          ) : filteredChats.length === 0 ? (
            <div className="mx-3 xs:mx-4 md:mx-0 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center">
              <MessageCircle className="w-5 h-5 text-slate-400 mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-slate-700">
                {query ? 'No matching chats' : 'No accepted conversations yet'}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {query
                  ? 'Try searching for another name.'
                  : 'Accepted message requests and joined group chats will appear here.'}
              </p>
            </div>
          ) : (
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar px-3 xs:px-4 md:px-0 pb-1 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-3 md:overflow-visible">
              {filteredChats.map((chat) => (
                <Link
                  key={chat.key}
                  href={chat.href}
                  onClick={() => {
                    if (chat.kind === 'group') {
                      markGroupRead(chat.id);
                    } else {
                      markChatRead(chat.id);
                    }
                  }}
                  className="w-[210px] md:w-auto shrink-0 bg-white rounded-2xl p-2.5 md:p-3 flex items-center gap-2.5 border border-slate-100 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:border-slate-200 active:scale-98 transition-all cursor-pointer"
                >
                  <div className="relative shrink-0">
                    <div
                      className={`w-11 h-11 overflow-hidden shadow-xs ${
                        chat.kind === 'group' ? 'rounded-xl' : 'rounded-full'
                      }`}
                    >
                      <UserAvatar
                        src={chat.avatar}
                        name={chat.name}
                        alt={chat.name}
                        size={44}
                        showSkeleton
                        fallbackClassName="bg-gradient-to-tr from-[#3b82f6] via-[#4f46e5] to-[#7c3aed] text-white text-sm"
                      />
                    </div>
                    {chat.kind === 'group' && (
                      <span className="w-4 h-4 rounded-full bg-indigo-600 text-white border-2 border-white flex items-center justify-center absolute -bottom-1 -right-1 shadow-xs">
                        <Users className="w-2.5 h-2.5" />
                      </span>
                    )}
                    {chat.unread && (
                      <span
                        data-testid={`unread-dot-${chat.kind}-${chat.id}`}
                        aria-label="Unread messages"
                        className="w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-white absolute -top-0.5 -left-0.5 z-10 shadow-xs"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {chat.name}
                      </span>
                      {chat.lastMessageAt && (
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {formatRelativeTime(chat.lastMessageAt)}
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-[11px] truncate mt-0.5 ${
                        chat.unread ? 'font-semibold text-slate-800' : 'text-slate-500'
                      }`}
                    >
                      {chat.lastMessage}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* 4. Section: Groups (replaces Community section) */}
        <section className="pt-3 md:pt-4 pb-1" aria-label="Groups">
          <div className="px-3 xs:px-4 md:px-0 flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-[15px] md:text-base font-bold text-slate-900 tracking-tight truncate">
                Groups
              </h2>
              {groups.length > 0 && (
                <span className="text-xs text-slate-400 font-normal shrink-0">
                  {groups.length}
                </span>
              )}
            </div>

            <Link
              href="/groups/new"
              className="h-8 px-3 rounded-full bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-[11px] font-semibold inline-flex items-center gap-1 shadow-xs transition shrink-0"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Create Group</span>
            </Link>
          </div>

          {isLoadingGroups && groups.length === 0 ? (
            <div className="flex gap-2.5 px-3 xs:px-4 md:px-0 pb-1">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="w-[180px] h-[84px] rounded-2xl bg-slate-100 animate-pulse shrink-0"
                />
              ))}
            </div>
          ) : groupsError && groups.length === 0 ? (
            <div className="mx-3 xs:mx-4 md:mx-0 rounded-2xl border border-red-100 bg-red-50/70 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-red-700 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="truncate">{groupsError}</span>
              </div>
              <button
                type="button"
                onClick={() => loadGroups(debouncedQuery)}
                className="text-xs font-semibold text-red-700 hover:underline shrink-0"
              >
                Retry
              </button>
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="mx-3 xs:mx-4 md:mx-0 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center">
              <Users className="w-5 h-5 text-slate-400 mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-slate-700">
                {query ? 'No matching groups' : 'No groups available yet'}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {query
                  ? 'Try a different search term.'
                  : 'Create a group to start chatting with multiple people.'}
              </p>
            </div>
          ) : (
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar px-3 xs:px-4 md:px-0 pb-1 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-3 md:overflow-visible">
              {filteredGroups.map((group) => (
                <div
                  key={group.id}
                  onClick={() => setActiveGroup(group)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveGroup(group);
                    }
                  }}
                  className="w-[210px] md:w-auto shrink-0 bg-white rounded-2xl p-3 flex items-start gap-3 border border-slate-100 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:border-slate-200 active:scale-98 transition-all cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-xl relative shrink-0">
                    <div className="w-11 h-11 rounded-xl overflow-hidden shadow-xs">
                      <UserAvatar
                        src={group.imageUrl}
                        name={group.name}
                        alt={group.name}
                        size={44}
                        showSkeleton
                        fallbackClassName="bg-gradient-to-tr from-indigo-500 to-blue-600 text-white text-sm"
                      />
                    </div>
                    <span className="w-4 h-4 rounded-full bg-indigo-600 text-white flex items-center justify-center border-2 border-white absolute -bottom-1 -right-1 shadow-xs">
                      <Users className="w-2.5 h-2.5" />
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {group.name}
                      </span>
                      {group.isMember && (
                        <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full shrink-0">
                          Joined
                        </span>
                      )}
                    </div>
                    {group.description && (
                      <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                        {group.description}
                      </p>
                    )}
                    <p className="text-[10px] font-medium text-blue-600 mt-1">
                      {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 5. Section: Bots (kept exactly as-is) */}
        <section className="pt-2 md:pt-4 pb-2">
          <div className="px-3 xs:px-4 md:px-0 flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-[15px] md:text-base font-bold text-slate-900 tracking-tight flex items-center gap-1 truncate">
                Bots
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 stroke-[2.2] shrink-0" />
              </h2>
              <span className="text-xs text-slate-400 font-normal shrink-0">Smart tools</span>
            </div>
            <button
              type="button"
              onClick={() => showToast('Opening Bot Store')}
              className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 active:scale-95 transition shrink-0"
            >
              Store
            </button>
          </div>

          <div className="flex gap-2.5 overflow-x-auto no-scrollbar px-3 xs:px-4 md:px-0 pb-1 md:grid md:grid-cols-2 lg:grid-cols-4 md:gap-3 md:overflow-visible">
            {filteredBots.map((bot) => (
              <div
                key={bot.id}
                onClick={() => setActiveBot(bot)}
                className="w-[74px] md:w-auto shrink-0 bg-white rounded-2xl p-2 md:p-3.5 flex flex-col md:flex-row items-center md:gap-3 border border-slate-100 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:border-slate-200 active:scale-95 transition-all cursor-pointer"
              >
                <div className="w-11 h-11 rounded-2xl relative overflow-visible flex items-center justify-center shrink-0">
                  <div
                    className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${bot.gradient} flex items-center justify-center text-white shadow-xs`}
                  >
                    {bot.iconType === 'zap' && <Zap className="w-5 h-5 fill-white/20 stroke-white stroke-[2.2]" />}
                    {bot.iconType === 'wand' && <Wand2 className="w-5 h-5 stroke-white stroke-[2.2]" />}
                    {bot.iconType === 'languages' && <Languages className="w-5 h-5 stroke-white stroke-[2.2]" />}
                    {bot.iconType === 'code' && <Code2 className="w-5 h-5 text-cyan-300 stroke-[2.2]" />}
                  </div>

                  <div
                    className={`w-3 h-3 rounded-full ${bot.badgeColor} border-2 border-white absolute -top-0.5 -right-0.5 shadow-xs flex items-center justify-center`}
                  >
                    <span className={`w-1 h-1 rounded-full ${bot.badgeDot}`} />
                  </div>
                </div>

                <div className="w-full min-w-0 flex flex-col items-center md:items-start">
                  <span className="text-[11px] md:text-xs font-semibold text-slate-900 mt-1.5 md:mt-0 truncate w-full text-center md:text-left">
                    {bot.name}
                  </span>

                  <div className="flex items-center gap-1 justify-center md:justify-start mt-0.5 w-full">
                    {bot.subIconType === 'palette' && <Palette className="w-3 h-3 text-slate-400 shrink-0" />}
                    {bot.subIconType === 'film' && <Film className="w-3 h-3 text-slate-400 shrink-0" />}
                    {bot.subIconType === 'globe' && <Globe className="w-3 h-3 text-slate-400 shrink-0" />}
                    {bot.subIconType === 'terminal' && <Terminal className="w-3 h-3 text-slate-400 shrink-0" />}
                    <span className="text-[10px] text-slate-400 font-medium truncate">{bot.subtitle}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 6. Section: Contents from friends (real backend feed) */}
        <section className="pt-3 md:pt-5 max-w-[630px] w-full mx-auto">
          <div className="px-3 xs:px-4 md:px-0 flex items-center justify-between gap-2 mb-3 relative">
            <div className="min-w-0">
              <h2 className="text-[15px] md:text-base font-bold text-slate-900 tracking-tight truncate">
                Contents from friends
              </h2>
              <p className="text-xs text-slate-400 font-normal mt-0.5 truncate">
                Recent posts from your circle
              </p>
            </div>

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowFilterMenu((prev) => !prev)}
                className="bg-[#eff6ff] text-blue-600 hover:bg-blue-100 text-xs font-semibold px-3 py-1.5 rounded-full flex items-center gap-1 border border-blue-100/80 active:scale-95 transition"
              >
                <span>{feedFilter}</span>
                <ChevronDown className="w-3 h-3 stroke-[2.5]" />
              </button>

              {showFilterMenu && (
                <div className="absolute right-0 mt-1.5 w-32 bg-white rounded-xl shadow-lg border border-slate-100 py-1 z-40 animate-in fade-in zoom-in-95 duration-150">
                  {(['Following', 'For You'] as const).map((filter) => (
                    <button
                      key={filter}
                      onClick={() => {
                        setFeedFilter(filter);
                        setShowFilterMenu(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between transition-colors ${
                        feedFilter === filter
                          ? 'font-semibold text-blue-600 bg-blue-50/50'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{filter}</span>
                      {feedFilter === filter && <Check className="w-3.5 h-3.5 text-blue-600" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {isLoadingPosts ? (
            <SectionLoader label="Loading posts..." size="md" tone="muted" minHeightClassName="py-12" />
          ) : postsError ? (
            <div className="mx-3 xs:mx-4 md:mx-0 rounded-2xl border border-red-100 bg-red-50/70 px-4 py-5 text-center space-y-2">
              <AlertCircle className="w-5 h-5 text-red-500 mx-auto" />
              <p className="text-xs text-red-700">{postsError}</p>
              <button
                type="button"
                onClick={() => loadPosts(feedFilter)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:underline"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="mx-3 xs:mx-4 md:mx-0 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
              <p className="text-xs font-semibold text-slate-700">No posts to display</p>
              <p className="text-[11px] text-slate-400 mt-1">
                {feedFilter === 'Following'
                  ? 'Follow people or switch to For You to see posts.'
                  : 'Check back soon for new posts.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4 md:space-y-5 divide-y divide-slate-100 md:divide-y-0">
              {filteredPosts.map((post, idx) => (
                <PostCard
                  key={post.id}
                  post={post}
                  isPriority={idx === 0}
                  animatingHeart={animatingHeartPostId === post.id}
                  onToggleLike={handleToggleLike}
                  onDoubleTap={handleDoubleTap}
                  onToggleSave={handleToggleSave}
                  onShare={() => handleShare(post)}
                  onToggleFollow={(username) => {
                    const targetPost = posts.find((p) => p.author.username === username);
                    const currentlyFollowing = targetPost?.author.isFollowing ?? false;
                    followMutation.mutate(
                      {
                        username,
                        userId: targetPost?.author.id,
                        isFollowing: currentlyFollowing,
                        isPrivate: targetPost?.author.isPrivate,
                      },
                      {
                        onSuccess: (result) => {
                          setPosts((prev) =>
                            prev.map((p) =>
                              p.author.username === username
                                ? {
                                    ...p,
                                    author: {
                                      ...p.author,
                                      isFollowing: result.relationship.isFollowing,
                                    },
                                  }
                                : p,
                            ),
                          );
                          showToast(
                            result.relationship.isFollowing
                              ? `Followed @${username}`
                              : `Unfollowed @${username}`,
                          );
                        },
                      },
                    );
                  }}
                  onOpenComments={() => handleOpenComments(post)}
                  onSearchTag={(tag) => setSearchQuery(tag)}
                  onReport={() => setReportingPost(post)}
                  onRemove={async (postId) => {
                    const res = await apiClient.posts.delete(postId);
                    if (res.success) {
                      setPosts((prev) => prev.filter((p) => p.id !== postId));
                      showToast('Post removed');
                    } else {
                      showToast(res.error?.message || 'Unable to remove post');
                    }
                  }}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Report Content Sheet */}
      {reportingPost && (
        <ReportBottomSheet
          post={reportingPost}
          isOpen={Boolean(reportingPost)}
          onClose={() => setReportingPost(null)}
          onSubmit={(_post, _comment) =>
            showToast('Report submitted. Thank you for your feedback.')
          }
        />
      )}

      {/* MODAL 1: Group Info & Membership Sheet */}
      <ResponsiveDialog
        isOpen={Boolean(activeGroup)}
        onClose={() => setActiveGroup(null)}
        maxWidth="md"
        ariaLabel={activeGroup?.name || 'Group details'}
        className="p-5 space-y-4"
      >
        {activeGroup && (
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 border border-slate-100">
                  <UserAvatar
                    src={activeGroup.imageUrl}
                    name={activeGroup.name}
                    alt={activeGroup.name}
                    size={48}
                    showSkeleton
                    fallbackClassName="bg-gradient-to-tr from-indigo-500 to-blue-600 text-white"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-base text-slate-900 truncate">
                    {activeGroup.name}
                  </h3>
                  <span className="text-xs text-blue-600 font-semibold">
                    {activeGroup.memberCount}{' '}
                    {activeGroup.memberCount === 1 ? 'member' : 'members'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setActiveGroup(null)}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 shrink-0"
                aria-label="Close group modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {activeGroup.description && (
              <p className="text-xs text-slate-600 leading-relaxed">
                {activeGroup.description}
              </p>
            )}

            <div className="flex gap-2 pt-2">
              {activeGroup.isMember && (
                <Link
                  href={`/chat/group/${activeGroup.id}`}
                  onClick={() => setActiveGroup(null)}
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 text-white hover:bg-blue-700 text-xs font-semibold text-center shadow-md shadow-blue-500/20 transition"
                >
                  Open Group Chat
                </Link>
              )}
              <button
                type="button"
                disabled={isUpdatingMembership}
                onClick={() => handleToggleGroupMembership(activeGroup)}
                className={`flex-1 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-50 ${
                  activeGroup.isMember
                    ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    : 'bg-blue-600 text-white hover:bg-blue-700 shadow-md shadow-blue-500/25'
                }`}
              >
                {isUpdatingMembership
                  ? 'Updating...'
                  : activeGroup.isMember
                    ? 'Leave Group'
                    : 'Join Group'}
              </button>
            </div>
          </>
        )}
      </ResponsiveDialog>

      {/* MODAL 2: Bot Store & Interactive Prompt Sheet (kept as-is) */}
      <ResponsiveDialog
        isOpen={Boolean(activeBot)}
        onClose={() => setActiveBot(null)}
        maxWidth="md"
        ariaLabel={activeBot?.name || 'Bot details'}
        className="p-5 space-y-4"
      >
        {activeBot && (
          <>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${activeBot.gradient} flex items-center justify-center text-white shadow-md shrink-0`}
                >
                  {activeBot.iconType === 'zap' && <Zap className="w-6 h-6 fill-white/20" />}
                  {activeBot.iconType === 'wand' && <Wand2 className="w-6 h-6" />}
                  {activeBot.iconType === 'languages' && <Languages className="w-6 h-6" />}
                  {activeBot.iconType === 'code' && <Code2 className="w-6 h-6 text-cyan-300" />}
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-base text-slate-900 truncate">{activeBot.name}</h3>
                  <span className="text-xs text-emerald-600 font-semibold">
                    Active Agent • {activeBot.subtitle}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setActiveBot(null)}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 shrink-0"
                aria-label="Close bot modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">{activeBot.description}</p>

            <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Sample Instruction
              </span>
              <p className="text-xs font-mono text-slate-700 break-words">
                {activeBot.samplePrompt}
              </p>
            </div>

            <button
              onClick={() => {
                showToast(`Running "${activeBot.samplePrompt}" on ${activeBot.name}...`);
                setActiveBot(null);
              }}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-md shadow-blue-500/25 transition active:scale-98"
            >
              Run Prompt in {activeBot.name}
            </button>
          </>
        )}
      </ResponsiveDialog>

      {/* MODAL 3: Comments Sheet */}
      <ResponsiveDialog
        isOpen={Boolean(activeCommentPost)}
        onClose={() => setActiveCommentPostId(null)}
        maxWidth="md"
        ariaLabel="Comments"
      >
        {activeCommentPost && (
          <>
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">
                Comments ({activeCommentPost.commentCount})
              </h3>
              <button
                onClick={() => setActiveCommentPostId(null)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600"
                aria-label="Close comments"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 flex-1 overflow-y-auto space-y-3.5 max-h-[340px]">
              {isLoadingComments ? (
                <div className="py-6 flex justify-center text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
              ) : activeCommentPost.comments.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-4">No comments yet.</p>
              ) : (
                activeCommentPost.comments.map((c) => (
                  <div key={c.id} className="flex items-start gap-2.5 text-xs">
                    <div className="w-7 h-7 rounded-full bg-slate-100 font-bold text-slate-600 flex items-center justify-center shrink-0 text-[10px]">
                      {c.user.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-slate-800 break-words">
                        <strong className="font-semibold text-slate-900 mr-1.5">{c.user}</strong>
                        {c.text}
                      </p>
                      <span className="text-[10px] text-slate-400 mt-0.5 block">{c.timeAgo}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-3 border-t border-slate-100 flex items-center gap-2">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddComment()}
                placeholder="Add a comment..."
                className="flex-1 min-w-0 bg-slate-100 text-xs px-3.5 py-2.5 rounded-full outline-none focus:ring-2 focus:ring-blue-500/20"
              />
              <button
                onClick={handleAddComment}
                disabled={!commentInput.trim() || isSubmittingComment}
                className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center hover:bg-blue-700 disabled:opacity-40 transition shrink-0"
                aria-label="Send comment"
              >
                <SendHorizontal className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </ResponsiveDialog>
    </div>
  );
}
