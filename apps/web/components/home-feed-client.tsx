'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { useQueryClient } from '@tanstack/react-query';
import {
  X,
  Sparkles,
  LogIn,
  RefreshCw,
  AlertCircle,
  Loader2,
  Plus,
  Radio,
  Users,
  Trash2,
} from 'lucide-react';
import {
  SocketEvents,
  type ExhaustionInfoDto,
  type FeedTab,
  type FeedTypeFilter,
  type FollowerCountUpdatedPayload,
  type LiveCommentDto,
  type LiveSessionDto,
  type PostCreatedPayload,
  type PostDeletedPayload,
  type PostEngagementUpdatedPayload,
} from '@social/types';
import { useAuth } from '@/providers/auth-provider';
import { useSocket } from '@/providers/socket-provider';
import { useFollowMutation } from '@/hooks/use-follow-mutation';
import { applyPostEngagementUpdate } from '@/lib/post-engagement-sync';
import {
  consumePendingContentSync,
  publishContentSync,
  subscribeContentSync,
} from '@/lib/content-sync';
import { getTelemetrySessionId, onRerankSuggested, trackUserEvent } from '@/lib/events-tracker';
import { bumpSessionCounter, setSessionSurface } from '@/lib/telemetry/session-tracker';
import { SearchBar } from '@/components/search-bar';
import type { UserStoryGroup } from '@/lib/stories-data';
import { api } from '@/lib/api-client';
import { subscribeToLiveKitRoom } from '@/lib/livekit-browser';
import { PostCard } from '@/components/post-card';
import { PostCommentsSheet } from '@/components/post-comments-sheet';
import { SuggestedAccountsStrip } from '@/components/suggested-accounts-strip';
import { FeedExhaustionBanner } from '@/components/feed-exhaustion-banner';
import {
  mapCommentDtoToItem,
  mapFeedPostToUiPost,
  type Post,
  type CommentItem,
} from '@/types/post';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { ToastBanner } from '@/components/ui/toast-banner';
import { InfiniteScrollLoader } from '@/components/ui/loader';
import { AppImage } from '@/components/ui/app-image';
import { UserAvatar } from '@/components/ui/user-avatar';

const ReportBottomSheet = dynamic(
  () => import('@/components/report-bottom-sheet').then((m) => m.ReportBottomSheet),
  { ssr: false },
);

const ShareToChatSheet = dynamic(
  () => import('@/components/share-to-chat-sheet').then((m) => m.ShareToChatSheet),
  { ssr: false },
);

const HOME_FOR_YOU_BATCH_SIZE = 3;
const HOME_FALLBACK_BATCH_SIZE = 15;
const MAX_EXCLUDE_POST_IDS = 500;

function getBoundedExcludeIds(ids: Set<string>): string[] {
  const arr = Array.from(ids);
  return arr.length > MAX_EXCLUDE_POST_IDS ? arr.slice(-MAX_EXCLUDE_POST_IDS) : arr;
}

const TYPE_FILTER_OPTIONS: Array<{ value: FeedTypeFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'MEDIA', label: 'Posts' },
  { value: 'REEL', label: 'Reels' },
  { value: 'TEXT', label: 'Text' },
  { value: 'POLL', label: 'Polls' },
];

interface HomeFeedClientProps {
  initialPosts?: Post[];
  initialStories?: UserStoryGroup[];
  hasSessionCookie: boolean;
}

export function HomeFeedClient({
  initialPosts = [],
  initialStories = [],
  hasSessionCookie,
}: HomeFeedClientProps) {
  const { user, isLoading } = useAuth();
  const { socket } = useSocket();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<FeedTab>('for-you');
  const [typeFilter, setTypeFilter] = useState<FeedTypeFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedStories, setFeedStories] = useState<UserStoryGroup[]>(initialStories);
  const [posts, setPosts] = useState<Post[]>(initialPosts);

  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(initialPosts.length === 0);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [exhaustion, setExhaustion] = useState<ExhaustionInfoDto | null>(null);
  const [includeRemaining, setIncludeRemaining] = useState<boolean>(false);
  const [includeSeen, setIncludeSeen] = useState<boolean>(false);
  const [isContinuingRemaining, setIsContinuingRemaining] = useState<boolean>(false);
  const [isBrowsingSeen, setIsBrowsingSeen] = useState<boolean>(false);
  const [newPostsAvailableCount, setNewPostsAvailableCount] = useState<number>(0);
  const [continueError, setContinueError] = useState<string | null>(null);

  const [animatingHeartPostId, setAnimatingHeartPostId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeCommentPostId, setActiveCommentPostId] = useState<string | null>(null);
  const [isLoadingComments, setIsLoadingComments] = useState<boolean>(false);
  const [commentInput, setCommentInput] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState<boolean>(false);
  const [reportingPost, setReportingPost] = useState<Post | null>(null);
  const [sharingPost, setSharingPost] = useState<Post | null>(null);
  const [visibleVideoIds, setVisibleVideoIds] = useState<Record<string, boolean>>({});
  const [activeLives, setActiveLives] = useState<LiveSessionDto[]>([]);
  const [selectedLive, setSelectedLive] = useState<LiveSessionDto | null>(null);
  const [liveComments, setLiveComments] = useState<LiveCommentDto[]>([]);
  const [liveCommentInput, setLiveCommentInput] = useState('');
  const [isSendingLiveComment, setIsSendingLiveComment] = useState(false);
  const [isLiveVideoReady, setIsLiveVideoReady] = useState(false);
  const [pendingFollowUsernames, setPendingFollowUsernames] = useState<Record<string, boolean>>({});

  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordedFeedViewIdsRef = useRef<Set<string>>(new Set());
  const inFlightLikePostIdsRef = useRef<Set<string>>(new Set());
  const shownPostIdsRef = useRef<Set<string>>(new Set(initialPosts.map((p) => p.id)));
  const batchIndexRef = useRef<number>(0);
  const exhaustionRef = useRef<ExhaustionInfoDto | null>(null);
  const includeRemainingRef = useRef<boolean>(false);
  const includeSeenRef = useRef<boolean>(false);
  const isLoadingMoreRef = useRef<boolean>(false);
  const pendingInterestShiftRef = useRef<boolean>(false);
  const sentinelIntersectingRef = useRef<boolean>(false);
  const feedAbortRef = useRef<AbortController | null>(null);
  const feedEpochRef = useRef<number>(0);
  exhaustionRef.current = exhaustion;
  includeRemainingRef.current = includeRemaining;
  includeSeenRef.current = includeSeen;
  isLoadingMoreRef.current = isLoadingMore;

  const getRemainingModeKey = useCallback(
    (tab: FeedTab, type: FeedTypeFilter) =>
      `rec_remaining_HOME_${user?.id || 'anon'}_${tab}_${type}`,
    [user?.id],
  );

  const readPersistedRemainingMode = useCallback(
    (tab: FeedTab, type: FeedTypeFilter): boolean => {
      if (typeof window === 'undefined' || !user) return false;
      try {
        return window.sessionStorage.getItem(getRemainingModeKey(tab, type)) === '1';
      } catch {
        return false;
      }
    },
    [getRemainingModeKey, user],
  );

  const persistRemainingMode = useCallback(
    (tab: FeedTab, type: FeedTypeFilter, value: boolean) => {
      if (typeof window === 'undefined' || !user) return;
      try {
        if (value) window.sessionStorage.setItem(getRemainingModeKey(tab, type), '1');
        else window.sessionStorage.removeItem(getRemainingModeKey(tab, type));
      } catch {
        // Non-fatal
      }
    },
    [getRemainingModeKey, user],
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Load live stories tray
  useEffect(() => {
    let cancelled = false;
    const loadStories = () => {
      api.stories
        .getFeed()
        .then((res) => {
          if (!cancelled && res.success && Array.isArray(res.data)) {
            const mapped: UserStoryGroup[] = res.data.map((g) => ({
              id: g.id,
              username: g.username,
              displayName: g.displayName,
              avatarUrl: g.avatarUrl || '',
              isVerified: g.isVerified,
              image: g.image || g.stories[0]?.mediaUrl || g.avatarUrl || '',
              hasUnseen: g.hasUnseen,
              stories: g.stories.map((s) => ({
                id: s.id,
                mediaUrl: s.mediaUrl || '',
                mediaType: (s.mediaType.toLowerCase() as 'image' | 'video') || 'image',
                duration: s.duration || 5000,
                timestamp: 'Just now',
                caption: s.caption || undefined,
                location: s.location || undefined,
              })),
            }));
            setFeedStories(mapped);
          }
        })
        .catch(() => {});
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const idleId = window.requestIdleCallback(loadStories, { timeout: 1500 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(idleId);
      };
    }

    const timer = setTimeout(loadStories, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // Load active Live Now streams
  useEffect(() => {
    let cancelled = false;
    api.live
      .getActive()
      .then((res) => {
        if (!cancelled && res.success && Array.isArray(res.data)) {
          setActiveLives(res.data);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  // Real-time Live Now strip updates when socket is connected
  useEffect(() => {
    if (!socket) return;

    const handleLiveStarted = (session: LiveSessionDto) => {
      setActiveLives((prev) => {
        if (prev.some((l) => l.id === session.id)) return prev;
        return [session, ...prev];
      });
      if (session.postId && activeTab === 'for-you' && typeFilter === 'ALL') {
        const postId = session.postId;
        setPosts((prev) => {
          if (prev.some((p) => p.id === postId || p.liveSession?.id === session.id)) {
            return prev;
          }
          const newLivePost: Post = {
            id: postId,
            type: 'LIVE',
            author: {
              id: session.host.id,
              username: session.host.username,
              displayName: session.host.displayName,
              avatarUrl: session.host.avatarUrl || '',
              isVerified: session.host.isVerified,
              location: '',
              isFollowing: false,
            },
            mediaUrl: '',
            mediaAlt: session.title?.trim() || `${session.host.username}'s live stream`,
            media: [],
            caption: session.title ?? '',
            tags: [],
            poll: null,
            liveSession: {
              id: session.id,
              hostId: session.hostId,
              title: session.title ?? null,
              status: session.status,
              roomName: session.roomName,
              provider: session.provider,
              thumbnailUrl: session.thumbnailUrl ?? null,
              playbackUrl: session.playbackUrl ?? null,
              recordingUrl: session.recordingUrl ?? null,
              viewerCount: session.viewerCount ?? 0,
              peakViewerCount: session.peakViewerCount ?? 0,
              startedAt: session.startedAt,
              endedAt: session.endedAt ?? null,
            },
            isOwner: Boolean(user?.id && user.id === session.hostId),
            likeCount: 0,
            commentCount: 0,
            likedByMe: false,
            savedByMe: false,
            timeAgo: 'Just now',
            comments: [],
          };
          return [newLivePost, ...prev];
        });
      }
    };

    const handleLiveEnded = (payload: {
      id?: string;
      endedAt?: string | null;
      recordingUrl?: string | null;
    }) => {
      if (!payload?.id) return;
      const endedAt = payload.endedAt ?? new Date().toISOString();
      setActiveLives((prev) => prev.filter((l) => l.id !== payload.id));
      setSelectedLive((curr) => (curr?.id === payload.id ? null : curr));
      setPosts((prev) =>
        prev.map((p) =>
          p.liveSession && p.liveSession.id === payload.id
            ? {
                ...p,
                liveSession: {
                  ...p.liveSession,
                  status: 'ENDED',
                  endedAt,
                  viewerCount: 0,
                  ...(payload.recordingUrl ? { recordingUrl: payload.recordingUrl } : {}),
                },
              }
            : p,
        ),
      );
    };

    socket.on(SocketEvents.LIVE_STARTED, handleLiveStarted);
    socket.on(SocketEvents.LIVE_ENDED, handleLiveEnded);

    const handleFollowerCountUpdated = (payload: FollowerCountUpdatedPayload) => {
      if (!payload || typeof payload.followerCount !== 'number') return;
      const safeCount = Math.max(0, payload.followerCount);
      setPosts((prev) =>
        prev.map((post) => {
          const matchesId = Boolean(payload.userId && post.author.id === payload.userId);
          const matchesUsername = Boolean(
            payload.username &&
              post.author.username.toLowerCase() === payload.username.toLowerCase(),
          );
          if (!matchesId && !matchesUsername) return post;
          return {
            ...post,
            author: {
              ...post.author,
              followerCount: safeCount,
            },
          };
        }),
      );
    };
    const handlePostEngagementUpdated = (payload: PostEngagementUpdatedPayload) => {
      if (!payload || !payload.postId) return;
      setPosts((prev) =>
        prev.map((post) => {
          if (post.id !== payload.postId) return post;
          return {
            ...post,
            ...(typeof payload.likeCount === 'number'
              ? { likeCount: Math.max(0, payload.likeCount) }
              : {}),
            ...(typeof payload.commentCount === 'number'
              ? { commentCount: Math.max(0, payload.commentCount) }
              : {}),
            ...(typeof payload.viewCount === 'number'
              ? { viewCount: Math.max(0, payload.viewCount) }
              : {}),
          };
        }),
      );
    };

    const handlePostDeleted = (payload: PostDeletedPayload) => {
      if (!payload?.postId) return;
      shownPostIdsRef.current.delete(payload.postId);
      setPosts((prev) => prev.filter((p) => p.id !== payload.postId));
    };

    const handlePostCreated = (payload: PostCreatedPayload) => {
      if (!payload?.postId) return;
      if (payload.authorId === user?.id) return; // Self-authored posts are excluded from For You
      if (payload.postType === 'REEL' && typeFilter !== 'REEL') return;
      if (payload.postType !== 'REEL' && typeFilter === 'REEL') return;
      setNewPostsAvailableCount((c) => c + 1);
    };

    socket.on(SocketEvents.USER_FOLLOWER_COUNT_UPDATED, handleFollowerCountUpdated);
    socket.on(SocketEvents.POST_ENGAGEMENT_UPDATED, handlePostEngagementUpdated);
    socket.on(SocketEvents.POST_DELETED, handlePostDeleted);
    socket.on(SocketEvents.POST_CREATED, handlePostCreated);

    return () => {
      socket.off(SocketEvents.LIVE_STARTED, handleLiveStarted);
      socket.off(SocketEvents.LIVE_ENDED, handleLiveEnded);
      socket.off(SocketEvents.USER_FOLLOWER_COUNT_UPDATED, handleFollowerCountUpdated);
      socket.off(SocketEvents.POST_ENGAGEMENT_UPDATED, handlePostEngagementUpdated);
      socket.off(SocketEvents.POST_DELETED, handlePostDeleted);
      socket.off(SocketEvents.POST_CREATED, handlePostCreated);
    };
  }, [socket, activeTab, typeFilter, user?.id]);

  // Active live viewer room join, heartbeat, viewer count & comment stream
  useEffect(() => {
    if (!selectedLive) return;
    const liveId = selectedLive.id;
    let cancelled = false;
    let livekitRoom: { disconnect: () => Promise<void> } | null = null;
    setIsLiveVideoReady(false);

    api.live
      .getComments(liveId, 50)
      .then((res) => {
        if (!cancelled && res.success && Array.isArray(res.data)) {
          setLiveComments(res.data);
        }
      })
      .catch(() => {});

    if (selectedLive.provider === 'livekit') {
      api.live
        .getToken(liveId)
        .then(async (res) => {
          if (cancelled || !res.success || !res.data?.livekitUrl || !res.data?.token) {
            return;
          }
          const sub = await subscribeToLiveKitRoom({
            url: res.data.livekitUrl,
            token: res.data.token,
            videoEl: liveVideoRef.current,
            onTrackReady: () => {
              if (!cancelled) setIsLiveVideoReady(true);
            },
          });
          if (cancelled) {
            sub.disconnect().catch(() => {});
            return;
          }
          livekitRoom = sub;
        })
        .catch(() => {});
    }

    if (!socket) {
      return () => {
        cancelled = true;
        livekitRoom?.disconnect().catch(() => {});
      };
    }

    socket.emit(SocketEvents.LIVE_JOIN, { liveId }, (ack?: { viewerCount?: number }) => {
      if (typeof ack?.viewerCount === 'number') {
        setSelectedLive((curr) =>
          curr?.id === liveId ? { ...curr, viewerCount: ack.viewerCount! } : curr,
        );
      }
    });

    const hbTimer = setInterval(() => {
      socket.emit(SocketEvents.LIVE_HEARTBEAT, { liveId });
    }, 20000);

    const onViewerCount = (payload: { liveId: string; viewerCount: number }) => {
      if (payload.liveId !== liveId) return;
      setSelectedLive((curr) =>
        curr?.id === liveId ? { ...curr, viewerCount: payload.viewerCount } : curr,
      );
      setActiveLives((prev) =>
        prev.map((l) => (l.id === liveId ? { ...l, viewerCount: payload.viewerCount } : l)),
      );
      setPosts((prev) =>
        prev.map((p) =>
          p.liveSession && p.liveSession.id === liveId
            ? {
                ...p,
                liveSession: {
                  ...p.liveSession,
                  viewerCount: payload.viewerCount,
                },
              }
            : p,
        ),
      );
    };

    const onNewComment = (comment: LiveCommentDto) => {
      if (comment.liveSessionId !== liveId) return;
      setLiveComments((prev) =>
        prev.some((c) => c.id === comment.id) ? prev : [...prev, comment],
      );
    };

    const onEnded = () => {
      showToast('Live stream has ended');
      setSelectedLive(null);
    };

    socket.on(SocketEvents.LIVE_VIEWER_COUNT, onViewerCount);
    socket.on(SocketEvents.LIVE_NEW_COMMENT, onNewComment);
    socket.on(SocketEvents.LIVE_ENDED, onEnded);

    return () => {
      cancelled = true;
      livekitRoom?.disconnect().catch(() => {});
      clearInterval(hbTimer);
      socket.emit(SocketEvents.LIVE_LEAVE, { liveId });
      socket.off(SocketEvents.LIVE_VIEWER_COUNT, onViewerCount);
      socket.off(SocketEvents.LIVE_NEW_COMMENT, onNewComment);
      socket.off(SocketEvents.LIVE_ENDED, onEnded);
    };
  }, [selectedLive?.id, selectedLive?.provider, socket, showToast]);

  const fetchFeedPage = useCallback(
    async (opts: { reset: boolean; cursor?: string }) => {
      // Never call tab=following while logged out
      if (activeTab === 'following' && !user) {
        if (opts.reset) {
          setPosts([]);
          shownPostIdsRef.current.clear();
          setFeedError(null);
          setNextCursor(undefined);
          setHasMore(false);
          setExhaustion(null);
          setContinueError(null);
          setIsLoadingFeed(false);
        }
        return;
      }

      if (opts.reset) {
        feedAbortRef.current?.abort();
        feedAbortRef.current = new AbortController();
        feedEpochRef.current += 1;
        setIsLoadingFeed(true);
        setFeedError(null);
        setLoadMoreError(null);
        setExhaustion(null);
        setContinueError(null);
        batchIndexRef.current = 0;
        pendingInterestShiftRef.current = false;
        setIncludeRemaining(false);
        includeRemainingRef.current = false;
        setIncludeSeen(false);
        includeSeenRef.current = false;
        setNewPostsAvailableCount(0);
        if (activeTab === 'for-you' && user) {
          persistRemainingMode(activeTab, typeFilter, false);
        }
      } else {
        if (isLoadingMoreRef.current) return;
        setIsLoadingMore(true);
        setLoadMoreError(null);
      }

      const epoch = feedEpochRef.current;
      const controller = opts.reset ? feedAbortRef.current : null;

      // Authenticated For You feed uses POST /api/feed/next for accurate exhaustion tracking
      if (user && activeTab === 'for-you' && typeof api.feed.getNextBatch === 'function') {
        const isHomeForYou = typeFilter !== 'REEL';
        const batchLimit = isHomeForYou ? HOME_FOR_YOU_BATCH_SIZE : HOME_FALLBACK_BATCH_SIZE;
        const excludeIds = opts.reset ? [] : getBoundedExcludeIds(shownPostIdsRef.current);
        const usedPendingShift = !opts.reset && isHomeForYou && pendingInterestShiftRef.current;
        const triggerReason = opts.reset
          ? 'INITIAL'
          : usedPendingShift
            ? 'INTEREST_SHIFT'
            : 'PAGINATION';
        if (usedPendingShift) {
          pendingInterestShiftRef.current = false;
        }
        const batchIdx = opts.reset ? 0 : ++batchIndexRef.current;
        try {
          const res = await api.feed.getNextBatch(
            {
              tab: 'for-you',
              type: typeFilter,
              surface: 'HOME',
              limit: batchLimit,
              sessionId: getTelemetrySessionId(),
              excludePostIds: excludeIds,
              triggerReason,
              batchIndex: batchIdx,
              includeRemaining: includeRemainingRef.current,
              ...(includeSeenRef.current ? { includeSeen: true } : {}),
            },
            controller ? { signal: controller.signal } : undefined,
          );
          if (controller?.signal.aborted || epoch !== feedEpochRef.current) return;

          if (res.success && res.data) {
            const rawItems = isHomeForYou
              ? res.data.items.slice(0, HOME_FOR_YOU_BATCH_SIZE)
              : res.data.items;
            const mapped = rawItems.map((dto) => mapFeedPostToUiPost(dto, user.id));
            if (opts.reset) {
              shownPostIdsRef.current = new Set(mapped.map((p) => p.id));
              setPosts(mapped);
            } else {
              const unique = mapped.filter((p) => !shownPostIdsRef.current.has(p.id));
              for (const p of unique) shownPostIdsRef.current.add(p.id);
              setPosts((prev) => {
                if (unique.length === 0) return prev;
                const existingIds = new Set(prev.map((p) => p.id));
                return [...prev, ...unique.filter((p) => !existingIds.has(p.id))];
              });
            }

            const ex = res.data.exhaustion ?? null;
            const isExhausted = Boolean(ex && ex.type !== 'NONE');
            setExhaustion(isExhausted ? ex : null);
            setNextCursor(undefined);
            setHasMore(Boolean(res.data.hasMore && !isExhausted));
            setFeedError(null);
            setLoadMoreError(null);
          } else if (opts.reset) {
            setFeedError(res.error?.message || 'Unable to load your feed right now.');
          } else {
            if (usedPendingShift) pendingInterestShiftRef.current = true;
            const msg = res.error?.message || 'Failed to load more posts';
            setLoadMoreError(msg);
            showToast(msg);
          }
        } catch (err: any) {
          if (controller?.signal.aborted || epoch !== feedEpochRef.current || err?.name === 'AbortError') {
            return;
          }
          if (opts.reset) {
            setFeedError(err?.message || 'Unable to load your feed right now.');
          } else {
            if (usedPendingShift) pendingInterestShiftRef.current = true;
            const msg = err?.message || 'Failed to load more posts';
            setLoadMoreError(msg);
            showToast(msg);
          }
        } finally {
          if (epoch === feedEpochRef.current) {
            setIsLoadingFeed(false);
            setIsLoadingMore(false);
          }
        }
        return;
      }

      // Anonymous users and Following tab keep cursor-based GET /api/feed
      const res = await api.feed.getFeed({
        tab: activeTab,
        type: typeFilter,
        cursor: opts.cursor,
        limit: HOME_FALLBACK_BATCH_SIZE,
      });

      if (epoch !== feedEpochRef.current) return;

      if (res.success && res.data) {
        const mapped = res.data.items.map((dto) => mapFeedPostToUiPost(dto, user?.id));
        setPosts((prev) => {
          if (opts.reset) {
            shownPostIdsRef.current = new Set(mapped.map((p) => p.id));
            return mapped;
          }
          const existingIds = new Set(prev.map((p) => p.id));
          const unique = mapped.filter((p) => !existingIds.has(p.id));
          for (const p of unique) shownPostIdsRef.current.add(p.id);
          return [...prev, ...unique];
        });
        setNextCursor(res.data.nextCursor);
        setHasMore(Boolean(res.data.hasMore));
        setExhaustion(null);
        setFeedError(null);
        setLoadMoreError(null);
      } else if (opts.reset) {
        setFeedError(res.error?.message || 'Unable to load your feed right now.');
      } else {
        const msg = res.error?.message || 'Failed to load more posts';
        setLoadMoreError(msg);
        showToast(msg);
      }

      setIsLoadingFeed(false);
      setIsLoadingMore(false);
    },
    [activeTab, typeFilter, user, showToast, persistRemainingMode],
  );

  const handleContinueRemainingHome = useCallback(async () => {
    if (!user || isContinuingRemaining || !exhaustion || !exhaustion.canContinueWithRemaining) {
      return;
    }
    setIsContinuingRemaining(true);
    setContinueError(null);
    const sourceBatchId = exhaustion.batchId;

    const isHomeForYou = typeFilter !== 'REEL';
    const batchLimit = isHomeForYou ? HOME_FOR_YOU_BATCH_SIZE : HOME_FALLBACK_BATCH_SIZE;
    const epoch = feedEpochRef.current;

    try {
      const res = await api.feed.getNextBatch({
        tab: 'for-you',
        type: typeFilter,
        surface: 'HOME',
        limit: batchLimit,
        sessionId: getTelemetrySessionId(),
        excludePostIds: getBoundedExcludeIds(shownPostIdsRef.current),
        triggerReason: 'EXHAUSTION_EXPAND',
        batchIndex: ++batchIndexRef.current,
        includeRemaining: true,
        exhaustionBatchId: sourceBatchId,
      });

      if (epoch !== feedEpochRef.current) return;

      if (res.success && res.data) {
        const rawItems = isHomeForYou
          ? res.data.items.slice(0, HOME_FOR_YOU_BATCH_SIZE)
          : res.data.items;
        const mapped = rawItems.map((dto) => mapFeedPostToUiPost(dto, user.id));
        const unique = mapped.filter((p) => !shownPostIdsRef.current.has(p.id));
        for (const p of unique) shownPostIdsRef.current.add(p.id);
        if (unique.length > 0) {
          setPosts((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            return [...prev, ...unique.filter((p) => !existingIds.has(p.id))];
          });
          setIncludeRemaining(true);
          includeRemainingRef.current = true;
          persistRemainingMode('for-you', typeFilter, true);
        }

        const nextEx = res.data.exhaustion ?? null;
        if (unique.length === 0) {
          setExhaustion(
            nextEx && nextEx.type !== 'NONE'
              ? nextEx
              : {
                  ...exhaustion,
                  type: 'ALL_CONTENT_FINISHED',
                  level: 'GLOBAL_EXHAUSTED',
                  message: "You've finished all available posts for now.",
                  remainingEligibleCount: 0,
                  canContinueWithRemaining: false,
                },
          );
          setHasMore(false);
        } else if (nextEx && nextEx.type !== 'NONE') {
          setExhaustion(nextEx);
          setHasMore(false);
        } else {
          setExhaustion(null);
          setHasMore(Boolean(res.data.hasMore));
        }
      } else {
        setContinueError(res.error?.message || 'Could not load remaining contents. Please try again.');
      }
    } catch (err: any) {
      setContinueError(err?.message || 'Could not load remaining contents. Please try again.');
    } finally {
      setIsContinuingRemaining(false);
    }
  }, [user, isContinuingRemaining, exhaustion, typeFilter, persistRemainingMode]);

  const handleBrowseSeenHome = useCallback(async () => {
    if (!user || isBrowsingSeen || !exhaustion || exhaustion.type === 'NONE') {
      return;
    }
    setIsBrowsingSeen(true);
    setContinueError(null);

    const isHomeForYou = typeFilter !== 'REEL';
    const batchLimit = isHomeForYou ? HOME_FOR_YOU_BATCH_SIZE : HOME_FALLBACK_BATCH_SIZE;
    const epoch = feedEpochRef.current;

    try {
      const res = await api.feed.getNextBatch({
        tab: 'for-you',
        type: typeFilter,
        surface: 'HOME',
        limit: batchLimit,
        sessionId: getTelemetrySessionId(),
        excludePostIds: getBoundedExcludeIds(shownPostIdsRef.current),
        triggerReason: 'PAGINATION',
        batchIndex: ++batchIndexRef.current,
        includeRemaining: true,
        includeSeen: true,
      });

      if (epoch !== feedEpochRef.current) return;

      if (res.success && res.data) {
        const rawItems = isHomeForYou
          ? res.data.items.slice(0, HOME_FOR_YOU_BATCH_SIZE)
          : res.data.items;
        const mapped = rawItems.map((dto) => mapFeedPostToUiPost(dto, user.id));
        const unique = mapped.filter((p) => !shownPostIdsRef.current.has(p.id));
        for (const p of unique) shownPostIdsRef.current.add(p.id);
        if (unique.length > 0) {
          setPosts((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            return [...prev, ...unique.filter((p) => !existingIds.has(p.id))];
          });
          setIncludeRemaining(true);
          includeRemainingRef.current = true;
          setIncludeSeen(true);
          includeSeenRef.current = true;
        }

        const nextEx = res.data.exhaustion ?? null;
        if (unique.length === 0) {
          setExhaustion(
            nextEx && nextEx.type !== 'NONE'
              ? nextEx
              : {
                  ...exhaustion,
                  type: 'ALL_CONTENT_FINISHED',
                  level: 'GLOBAL_EXHAUSTED',
                  message: "You've finished browsing all available posts for now.",
                  remainingEligibleCount: 0,
                  canContinueWithRemaining: false,
                },
          );
          setHasMore(false);
        } else if (nextEx && nextEx.type !== 'NONE') {
          setExhaustion(nextEx);
          setHasMore(false);
        } else {
          setExhaustion(null);
          setHasMore(Boolean(res.data.hasMore));
        }
      } else {
        setContinueError(res.error?.message || 'Could not load seen posts. Please try again.');
      }
    } catch (err: any) {
      setContinueError(err?.message || 'Could not load seen posts. Please try again.');
    } finally {
      setIsBrowsingSeen(false);
    }
  }, [user, isBrowsingSeen, exhaustion, typeFilter]);

  // Refetch feed whenever tab, type filter, or auth status changes
  // (waits for auth resolution like Reels to avoid double INITIAL fetches & anonymous flash)
  useEffect(() => {
    if (isLoading) {
      return;
    }
    if (activeTab === 'following' && !user) {
      setPosts([]);
      setFeedError(null);
      setNextCursor(undefined);
      setHasMore(false);
      setIsLoadingFeed(false);
      return;
    }
    fetchFeedPage({ reset: true });
    return () => {
      feedEpochRef.current += 1;
      feedAbortRef.current?.abort();
    };
  }, [activeTab, typeFilter, user?.id, isLoading, fetchFeedPage]);

  // Refetch home feed when new content is published from the create flow
  useEffect(() => {
    const onContentPublished = (e: Event) => {
      const detail = (e as CustomEvent<{ kind?: string }>).detail;
      if (detail?.kind === 'story') {
        api.stories
          .getFeed()
          .then((res) => {
            if (res.success && Array.isArray(res.data)) {
              setFeedStories(
                res.data.map((g) => ({
                  id: g.id,
                  username: g.username,
                  displayName: g.displayName,
                  avatarUrl: g.avatarUrl || '',
                  isVerified: g.isVerified,
                  image: g.image || g.stories[0]?.mediaUrl || g.avatarUrl || '',
                  hasUnseen: g.hasUnseen,
                  stories: g.stories.map((s) => ({
                    id: s.id,
                    mediaUrl: s.mediaUrl || '',
                    mediaType: (s.mediaType.toLowerCase() as 'image' | 'video') || 'image',
                    duration: s.duration || 5000,
                    timestamp: 'Just now',
                    caption: s.caption || undefined,
                    location: s.location || undefined,
                  })),
                })),
              );
            }
          })
          .catch(() => {});
        return;
      }
      fetchFeedPage({ reset: true });
    };

    window.addEventListener('social:content-published', onContentPublished);

    const applySyncMessage = (msg: {
      kind: string;
      postId?: string;
      postType?: string;
      likedByMe?: boolean;
      likeCount?: number;
      savedByMe?: boolean;
    }) => {
      if (msg.kind === 'post_deleted' && msg.postId) {
        shownPostIdsRef.current.delete(msg.postId);
        setPosts((prev) => prev.filter((p) => p.id !== msg.postId));
        return;
      }
      if (msg.kind === 'like_changed' && msg.postId) {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === msg.postId
              ? {
                  ...p,
                  ...(typeof msg.likedByMe === 'boolean' ? { likedByMe: msg.likedByMe } : {}),
                  ...(typeof msg.likeCount === 'number' ? { likeCount: Math.max(0, msg.likeCount) } : {}),
                }
              : p,
          ),
        );
        return;
      }
      if (msg.kind === 'save_changed' && msg.postId && typeof msg.savedByMe === 'boolean') {
        setPosts((prev) =>
          prev.map((p) => (p.id === msg.postId ? { ...p, savedByMe: msg.savedByMe! } : p)),
        );
        return;
      }
      if (msg.kind === 'post_created' && msg.postType !== 'REEL') {
        setNewPostsAvailableCount((c) => c + 1);
      }
    };

    // Replay any mutations that occurred while Home was unmounted (e.g. publishing on /create)
    for (const pending of consumePendingContentSync('HOME')) {
      applySyncMessage(pending);
    }

    const unsubscribeCrossTab = subscribeContentSync((msg) => {
      applySyncMessage(msg);
      if (msg.kind === 'post_deleted' || msg.kind === 'post_created') {
        void queryClient.invalidateQueries({ queryKey: ['user-posts'] });
        void queryClient.invalidateQueries({ queryKey: ['profile'] });
      }
    });

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        for (const pending of consumePendingContentSync('HOME')) {
          applySyncMessage(pending);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('social:content-published', onContentPublished);
      unsubscribeCrossTab();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fetchFeedPage, queryClient]);

  // Infinite scroll trigger (stops automatically when paused at exhaustion or after a load error)
  useEffect(() => {
    const isPausedAtExhaustion = Boolean(exhaustion && exhaustion.type !== 'NONE');
    const usesDynamicPagination = Boolean(user && activeTab === 'for-you');
    if (
      isPausedAtExhaustion ||
      !hasMore ||
      (!usesDynamicPagination && !nextCursor) ||
      isLoadingMore ||
      isLoadingFeed ||
      feedError ||
      loadMoreError
    ) {
      sentinelIntersectingRef.current = false;
      return;
    }
    const target = loadMoreRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const isIntersecting = Boolean(entries[0]?.isIntersecting);
        sentinelIntersectingRef.current = isIntersecting;
        if (isIntersecting) {
          fetchFeedPage({ reset: false, cursor: usesDynamicPagination ? undefined : nextCursor });
        }
      },
      { threshold: 0.1, rootMargin: '350px 0px' },
    );

    observer.observe(target);
    return () => {
      sentinelIntersectingRef.current = false;
      observer.disconnect();
    };
  }, [hasMore, nextCursor, isLoadingMore, isLoadingFeed, feedError, loadMoreError, exhaustion, user, activeTab, fetchFeedPage]);

  const handleVideoVisibilityChange = useCallback((postId: string, isVisible: boolean) => {
    setVisibleVideoIds((prev) => {
      if (Boolean(prev[postId]) === isVisible) return prev;
      return { ...prev, [postId]: isVisible };
    });
  }, []);

  // Track unique feed impressions per session when posts enter the viewport
  // (decoupled from viewCount so owner posts still emit IMPRESSION telemetry without inflating viewCount)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;

    const recordablePosts = new Map(
      posts
        .filter(
          (p) =>
            (p.processingStatus ?? 'READY') === 'READY' &&
            !recordedFeedViewIdsRef.current.has(p.id),
        )
        .map((p) => [p.id, p]),
    );
    if (recordablePosts.size === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.5) continue;
          const rawId = entry.target.id;
          if (!rawId.startsWith('post-')) continue;
          const postId = rawId.slice(5);
          const post = recordablePosts.get(postId);
          if (!post || recordedFeedViewIdsRef.current.has(postId)) {
            continue;
          }
          recordedFeedViewIdsRef.current.add(postId);
          observer.unobserve(entry.target);
          bumpSessionCounter('videosDisplayed');
          trackUserEvent({
            eventId: `imp:${getTelemetrySessionId()}:HOME:${postId}`,
            postId,
            type: 'IMPRESSION',
            feedSurface: 'HOME',
            sourceTab: activeTab,
          });
          if (!post.isOwner && typeof api.posts?.recordView === 'function') {
            api.posts
              .recordView(postId)
              .then((res) => {
                if (res?.success && res.data?.counted) {
                  applyPostEngagementUpdate(queryClient, {
                    postId,
                    viewCount: res.data.viewCount,
                  });
                }
              })
              .catch(() => {});
          }
        }
      },
      { threshold: 0.5 },
    );

    for (const postId of recordablePosts.keys()) {
      const el = document.getElementById(`post-${postId}`);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [posts, queryClient, activeTab]);

  // Keep session surface synced & defer INTEREST_SHIFT reranking on Home For You until the next
  // batch of 3 is needed (avoids eager extra fetches and preserves displayed/unseen posts).
  // Home Reels filter chip (typeFilter === 'REEL') retains its existing behavior.
  useEffect(() => {
    setSessionSurface('HOME');
    if (!user || activeTab !== 'for-you') return;
    let lastRerankMs = 0;
    return onRerankSuggested(() => {
      if (exhaustionRef.current && exhaustionRef.current.type !== 'NONE') return;
      if (typeFilter !== 'REEL') {
        pendingInterestShiftRef.current = true;
        return;
      }
      const now = Date.now();
      if (now - lastRerankMs < 5000) return;
      lastRerankMs = now;
      const epoch = feedEpochRef.current;
      api.feed
        .getNextBatch({
          tab: 'for-you',
          type: typeFilter,
          surface: 'HOME',
          limit: 10,
          sessionId: getTelemetrySessionId(),
          excludePostIds: getBoundedExcludeIds(shownPostIdsRef.current),
          triggerReason: 'INTEREST_SHIFT',
          includeRemaining: includeRemainingRef.current,
        })
        .then((res) => {
          if (epoch !== feedEpochRef.current) return;
          if (!res.success || !res.data) return;
          if (res.data.exhaustion && res.data.exhaustion.type !== 'NONE') {
            setExhaustion(res.data.exhaustion);
            setHasMore(false);
            return;
          }
          if (res.data.items.length === 0) return;
          const mapped = res.data.items.map((dto) => mapFeedPostToUiPost(dto, user?.id));
          const unique = mapped.filter((p) => !shownPostIdsRef.current.has(p.id));
          for (const p of unique) shownPostIdsRef.current.add(p.id);
          if (unique.length > 0) {
            setPosts((prev) => {
              const seen = new Set(prev.map((p) => p.id));
              const fresh = unique.filter((p) => !seen.has(p.id));
              return fresh.length > 0 ? [...prev, ...fresh] : prev;
            });
          }
          setHasMore(Boolean(res.data.hasMore));
        })
        .catch(() => {});
    });
  }, [user?.id, activeTab, typeFilter]);

  const requireAuth = useCallback(
    (actionLabel: string): boolean => {
      if (user) return true;
      showToast(`Sign in to ${actionLabel}`);
      return false;
    },
    [user, showToast],
  );

  const handleToggleLike = useCallback(
    async (postId: string) => {
      if (!requireAuth('like posts')) return;
      if (inFlightLikePostIdsRef.current.has(postId)) return;
      const target = posts.find((p) => p.id === postId);
      if (!target) return;

      inFlightLikePostIdsRef.current.add(postId);
      const wasLiked = target.likedByMe;
      const prevCount = target.likeCount;
      const nextLiked = !wasLiked;
      const optimisticCount = nextLiked ? prevCount + 1 : Math.max(0, prevCount - 1);

      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? { ...post, likedByMe: nextLiked, likeCount: optimisticCount }
            : post,
        ),
      );
      applyPostEngagementUpdate(queryClient, {
        postId,
        likeCount: optimisticCount,
        likedByMe: nextLiked,
      });

      try {
        const res = nextLiked ? await api.posts.like(postId) : await api.posts.unlike(postId);
        if (res.success && res.data) {
          setPosts((prev) =>
            prev.map((post) =>
              post.id === postId
                ? {
                    ...post,
                    likedByMe: res.data!.liked,
                    likeCount: res.data!.likeCount,
                  }
                : post,
            ),
          );
          applyPostEngagementUpdate(queryClient, {
            postId,
            likeCount: res.data.likeCount,
            likedByMe: res.data.liked,
          });
          publishContentSync({
            kind: 'like_changed',
            postId,
            likeCount: res.data.likeCount,
            likedByMe: res.data.liked,
          });
        } else {
          setPosts((prev) =>
            prev.map((post) =>
              post.id === postId ? { ...post, likedByMe: wasLiked, likeCount: prevCount } : post,
            ),
          );
          applyPostEngagementUpdate(queryClient, {
            postId,
            likeCount: prevCount,
            likedByMe: wasLiked,
          });
          showToast(res.error?.message || 'Could not update like');
        }
      } finally {
        inFlightLikePostIdsRef.current.delete(postId);
      }
    },
    [posts, queryClient, requireAuth, showToast],
  );

  const handleDoubleTap = useCallback(
    async (postId: string) => {
      setAnimatingHeartPostId(postId);
      setTimeout(() => setAnimatingHeartPostId(null), 900);

      if (!user) return;
      if (inFlightLikePostIdsRef.current.has(postId)) return;
      const target = posts.find((p) => p.id === postId);
      if (!target || target.likedByMe) return;

      inFlightLikePostIdsRef.current.add(postId);
      const prevCount = target.likeCount;
      const optimisticCount = prevCount + 1;
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? { ...post, likedByMe: true, likeCount: optimisticCount }
            : post,
        ),
      );
      applyPostEngagementUpdate(queryClient, {
        postId,
        likeCount: optimisticCount,
        likedByMe: true,
      });

      try {
        const res = await api.posts.like(postId);
        if (res.success && res.data) {
          setPosts((prev) =>
            prev.map((post) =>
              post.id === postId
                ? { ...post, likedByMe: res.data!.liked, likeCount: res.data!.likeCount }
                : post,
            ),
          );
          applyPostEngagementUpdate(queryClient, {
            postId,
            likeCount: res.data.likeCount,
            likedByMe: res.data.liked,
          });
          publishContentSync({
            kind: 'like_changed',
            postId,
            likeCount: res.data.likeCount,
            likedByMe: res.data.liked,
          });
        } else {
          setPosts((prev) =>
            prev.map((post) =>
              post.id === postId ? { ...post, likedByMe: false, likeCount: prevCount } : post,
            ),
          );
          applyPostEngagementUpdate(queryClient, {
            postId,
            likeCount: prevCount,
            likedByMe: false,
          });
        }
      } finally {
        inFlightLikePostIdsRef.current.delete(postId);
      }
    },
    [posts, queryClient, user],
  );

  const handleToggleSave = useCallback(
    async (postId: string) => {
      if (!requireAuth('save posts')) return;
      const target = posts.find((p) => p.id === postId);
      if (!target) return;

      const wasSaved = target.savedByMe;
      const nextSaved = !wasSaved;

      setPosts((prev) =>
        prev.map((post) => (post.id === postId ? { ...post, savedByMe: nextSaved } : post)),
      );
      showToast(nextSaved ? 'Saved to bookmarks' : 'Removed from bookmarks');

      const res = nextSaved ? await api.posts.save(postId) : await api.posts.unsave(postId);
      if (!res.success) {
        setPosts((prev) =>
          prev.map((post) => (post.id === postId ? { ...post, savedByMe: wasSaved } : post)),
        );
        showToast(res.error?.message || 'Could not update bookmark');
      }
    },
    [posts, requireAuth, showToast],
  );

  const handleShare = useCallback(
    (post: Post) => {
      if (!requireAuth('share posts')) return;
      setSharingPost(post);
    },
    [requireAuth],
  );

  const followMutation = useFollowMutation({
    onOptimisticUpdate: ({ targetUsername, targetUserId, isFollowing, followerDelta }) => {
      setPosts((prev) =>
        prev.map((post) => {
          const matchesId = Boolean(targetUserId && post.author.id === targetUserId);
          const matchesUsername =
            post.author.username.toLowerCase() === targetUsername.toLowerCase();
          if (!matchesId && !matchesUsername) return post;
          return {
            ...post,
            author: {
              ...post.author,
              isFollowing,
              ...(typeof post.author.followerCount === 'number' && {
                followerCount: Math.max(0, post.author.followerCount + followerDelta),
              }),
            },
          };
        }),
      );
    },
    onRollback: ({ targetUsername, targetUserId, isFollowing, followerDelta }) => {
      setPosts((prev) =>
        prev.map((post) => {
          const matchesId = Boolean(targetUserId && post.author.id === targetUserId);
          const matchesUsername =
            post.author.username.toLowerCase() === targetUsername.toLowerCase();
          if (!matchesId && !matchesUsername) return post;
          return {
            ...post,
            author: {
              ...post.author,
              isFollowing,
              ...(typeof post.author.followerCount === 'number' && {
                followerCount: Math.max(0, post.author.followerCount - followerDelta),
              }),
            },
          };
        }),
      );
    },
    onSuccess: (result, targetUsername) => {
      const confirmed = result.relationship.isFollowing;
      const serverFollowerCount =
        typeof result.followerCount === 'number'
          ? Math.max(0, result.followerCount)
          : undefined;
      setPosts((prev) =>
        prev.map((post) =>
          post.author.username.toLowerCase() === targetUsername.toLowerCase()
            ? {
                ...post,
                author: {
                  ...post.author,
                  isFollowing: confirmed,
                  ...(serverFollowerCount !== undefined && {
                    followerCount: serverFollowerCount,
                  }),
                },
              }
            : post,
        ),
      );
      if (result.status === 'REQUESTED') {
        showToast(`Follow request sent to @${targetUsername}`);
      } else {
        showToast(confirmed ? `Followed @${targetUsername}` : `Unfollowed @${targetUsername}`);
      }
    },
    onError: (err) => {
      showToast(err.message || 'Could not update follow status');
    },
  });

  const handleToggleFollow = useCallback(
    (username: string) => {
      if (!requireAuth('follow creators')) return;
      const normalized = username.toLowerCase();
      if (pendingFollowUsernames[normalized]) return;
      const targetPost = posts.find((p) => p.author.username.toLowerCase() === normalized);
      if (!targetPost) return;

      setPendingFollowUsernames((prev) => ({ ...prev, [normalized]: true }));
      followMutation.mutate(
        {
          username: targetPost.author.username,
          userId: targetPost.author.id,
          isFollowing: targetPost.author.isFollowing,
          isPrivate: targetPost.author.isPrivate,
        },
        {
          onSettled: () => {
            setPendingFollowUsernames((prev) => {
              const next = { ...prev };
              delete next[normalized];
              return next;
            });
          },
        },
      );
    },
    [posts, requireAuth, pendingFollowUsernames, followMutation],
  );

  const handleVotePoll = useCallback(
    async (postId: string, optionId: string) => {
      if (!requireAuth('vote in polls')) return;

      const res = await api.posts.votePoll(postId, optionId);
      if (res.success && res.data) {
        setPosts((prev) =>
          prev.map((post) => (post.id === postId ? { ...post, poll: res.data! } : post)),
        );
        showToast('Vote recorded');
      } else {
        showToast(res.error?.message || 'Could not submit vote');
      }
    },
    [requireAuth, showToast],
  );

  const handleOpenComments = useCallback((post: Post) => {
    setActiveCommentPostId(post.id);
  }, []);

  const handleInlineCommentAdded = useCallback((postId: string, comment: CommentItem) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              commentCount: (p.commentCount ?? 0) + 1,
              comments: [
                comment,
                ...p.comments.filter((c) => c.id !== comment.id),
              ].slice(0, 3),
            }
          : p,
      ),
    );
  }, []);

  const handleRemovePost = useCallback(
    (postId: string) => {
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      showToast('Post removed from feed');
    },
    [showToast],
  );

  const handleDeletePost = useCallback(
    async (postId: string) => {
      if (!requireAuth('delete your post')) return;
      const res = await api.posts.delete(postId);
      if (res.success) {
        shownPostIdsRef.current.delete(postId);
        setPosts((prev) => prev.filter((p) => p.id !== postId));
        void queryClient.invalidateQueries({ queryKey: ['user-posts'] });
        void queryClient.invalidateQueries({ queryKey: ['profile'] });
        queryClient.removeQueries({ queryKey: ['post-detail', postId] });
        publishContentSync({ kind: 'post_deleted', postId, authorId: user?.id });
        showToast('Post deleted');
      } else {
        showToast(res.error?.message || 'Failed to delete post');
      }
    },
    [queryClient, requireAuth, showToast, user?.id],
  );

  const handleReport = useCallback((post: Post) => {
    setReportingPost(post);
  }, []);

  const handleReportSubmit = useCallback(
    async (post: Post, comment: string) => {
      if (!requireAuth('report content')) return;
      const trimmed = comment.trim();
      const res = await api.reports.create({
        targetType: 'POST',
        targetId: post.id,
        reason: trimmed.slice(0, 120),
        details: trimmed.length > 120 ? trimmed : undefined,
      });
      if (res.success) {
        showToast('Report submitted. Thank you for your feedback.');
      } else {
        showToast(res.error?.message || 'Could not submit report.');
      }
    },
    [requireAuth, showToast],
  );

  const activeCommentPost = useMemo(
    () => posts.find((p) => p.id === activeCommentPostId) ?? null,
    [posts, activeCommentPostId],
  );

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim() || !activeCommentPost || isSubmittingComment) return;
    if (!requireAuth('post a comment')) return;

    const text = commentInput.trim();
    const postId = activeCommentPost.id;
    const prevCommentCount = activeCommentPost.commentCount;
    const optimisticCount = prevCommentCount + 1;
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimisticComment: CommentItem = {
      id: tempId,
      user: user?.username || user?.name || 'you',
      text,
      timeAgo: 'Just now',
      authorId: user?.id,
    };

    // Optimistic update on both Homepage state and Profile/Insights caches
    setPosts((prev) =>
      prev.map((post) =>
        post.id === postId
          ? {
              ...post,
              comments: [...post.comments, optimisticComment],
              commentCount: optimisticCount,
            }
          : post,
      ),
    );
    applyPostEngagementUpdate(queryClient, {
      postId,
      commentCount: optimisticCount,
    });
    setCommentInput('');
    setIsSubmittingComment(true);

    const res = await api.posts.addComment(postId, { text });
    setIsSubmittingComment(false);

    if (res.success && res.data) {
      const created: CommentItem = mapCommentDtoToItem(res.data);
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? {
                ...post,
                comments: post.comments.map((c) => (c.id === tempId ? created : c)),
              }
            : post,
        ),
      );
      showToast('Comment posted');
    } else {
      // Roll back optimistic comment and count on error
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? {
                ...post,
                comments: post.comments.filter((c) => c.id !== tempId),
                commentCount: prevCommentCount,
              }
            : post,
        ),
      );
      applyPostEngagementUpdate(queryClient, {
        postId,
        commentCount: prevCommentCount,
      });
      setCommentInput(text);
      showToast(res.error?.message || 'Failed to post comment');
    }
  };

  const handleDeleteComment = useCallback(
    async (postId: string, commentId: string) => {
      if (!requireAuth('delete a comment')) return;
      if (commentId.startsWith('temp-')) return;

      const targetPost = posts.find((p) => p.id === postId);
      if (!targetPost) return;

      const removedComment = targetPost.comments.find((c) => c.id === commentId);
      if (!removedComment) return;

      const prevComments = targetPost.comments;
      const prevCount = targetPost.commentCount;
      const optimisticCount = Math.max(0, prevCount - 1);

      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? {
                ...post,
                comments: post.comments.filter((c) => c.id !== commentId),
                commentCount: optimisticCount,
              }
            : post,
        ),
      );
      applyPostEngagementUpdate(queryClient, {
        postId,
        commentCount: optimisticCount,
      });

      const res = await api.posts.deleteComment(postId, commentId);
      if (res.success) {
        showToast('Comment deleted');
      } else {
        setPosts((prev) =>
          prev.map((post) =>
            post.id === postId
              ? {
                  ...post,
                  comments: prevComments,
                  commentCount: prevCount,
                }
              : post,
          ),
        );
        applyPostEngagementUpdate(queryClient, {
          postId,
          commentCount: prevCount,
        });
        showToast(res.error?.message || 'Failed to delete comment');
      }
    },
    [posts, queryClient, requireAuth, showToast],
  );

  // Client-side search filtering over loaded feed posts (q param is intentionally omitted from API)
  const displayedPosts = useMemo(() => {
    if (!searchQuery.trim()) return posts;
    const q = searchQuery.toLowerCase();
    return posts.filter((post) => {
      const matchAuthor =
        post.author.username.toLowerCase().includes(q) ||
        post.author.displayName.toLowerCase().includes(q);
      const matchLocation = post.author.location.toLowerCase().includes(q);
      const matchCaption = post.caption.toLowerCase().includes(q);
      const matchTags = post.tags?.some((t) => t.toLowerCase().includes(q));
      const matchPoll = post.poll?.question.toLowerCase().includes(q);
      return matchAuthor || matchLocation || matchCaption || matchTags || matchPoll;
    });
  }, [posts, searchQuery]);

  // Determine the single visible video/reel post allowed to play at once
  const activeVideoPostId = useMemo(() => {
    const firstVisible = displayedPosts.find((p) => {
      const t = p.type ?? 'IMAGE';
      const isVideo =
        t === 'REEL' || t === 'VIDEO' || p.media?.some((m) => m.type === 'VIDEO');
      return isVideo && visibleVideoIds[p.id];
    });
    return firstVisible?.id ?? null;
  }, [displayedPosts, visibleVideoIds]);

  const filteredStories = useMemo(() => {
    return searchQuery
      ? feedStories.filter((s) => s.username.toLowerCase().includes(searchQuery.toLowerCase()))
      : feedStories;
  }, [feedStories, searchQuery]);

  const showLoggedOutBanner = isLoading ? !hasSessionCookie : !user;
  const isLoggedOutFollowingTab = !isLoading && !user && activeTab === 'following';

  return (
    <div className="flex-1 flex flex-col bg-white select-none relative pb-4 md:pb-8">
      {/* Toast Notification */}
      {toastMessage && <ToastBanner message={toastMessage} />}

      {/* 1. Top Header Bar (Mobile only; desktop uses SideNav) */}
      <header className="md:hidden w-full h-12 px-3 xs:px-4 flex items-center justify-between bg-white shrink-0 sticky top-0 z-30 border-b border-slate-50">
        <button
          type="button"
          onClick={() => showToast('SocialFeed v1.0')}
          className="w-9 h-9 rounded-full border border-slate-200/80 bg-white flex items-center justify-center shadow-xs overflow-hidden active:scale-95 transition-transform shrink-0"
          aria-label="Feed brand menu"
        >
          <Image
            src="/images/logo.png"
            alt="SocialFeed Brand"
            width={32}
            height={32}
            sizes="32px"
            quality={75}
            priority
            className="w-8 h-8 object-contain"
          />
        </button>

        <h1 className="text-[19px] font-bold text-blue-600 tracking-tight text-center truncate px-2">
          SocialFeed
        </h1>

        {isLoading && hasSessionCookie ? (
          <div className="w-8 h-8 rounded-full bg-slate-100 animate-pulse shrink-0" />
        ) : user ? (
          <Link
            href="/profile"
            className="w-8 h-8 rounded-full ring-2 ring-blue-500 overflow-hidden active:scale-95 transition-transform shrink-0 flex items-center justify-center bg-slate-100"
            aria-label="Go to profile"
          >
            <UserAvatar
              src={user.avatarUrl}
              name={user.name || user.username || 'Profile'}
              alt={user.name || user.username || 'Profile'}
              size={32}
              fallbackClassName="text-xs text-blue-600 uppercase"
            />
          </Link>
        ) : (
          <Link
            href="/login"
            className="h-8 px-3 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-semibold rounded-full shadow-xs flex items-center justify-center gap-1.5 transition-all shrink-0"
            aria-label="Log in to sign in"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Log In</span>
          </Link>
        )}
      </header>

      {/* Main Responsive Workspace */}
      <div className="w-full max-w-[1060px] mx-auto flex-1 flex flex-col xl:flex-row xl:items-start xl:justify-center xl:gap-8 md:px-6 md:py-5">
        {/* Primary Feed Column */}
        <div className="w-full max-w-[630px] mx-auto xl:mx-0 flex-1 min-w-0 flex flex-col">
          {showLoggedOutBanner && (
            <div className="mx-3 xs:mx-4 md:mx-0 mt-2 md:mt-0 mb-2 md:mb-4 p-3 bg-blue-50/80 border border-blue-100 rounded-2xl flex items-center justify-between gap-3 shadow-xs xl:hidden">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-blue-600/10 text-blue-600 flex items-center justify-center shrink-0">
                  <LogIn className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    Sign in to SocialFeed
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Connect with creators, like, and comment
                  </p>
                </div>
              </div>
              <Link
                href="/login"
                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full shadow-xs shrink-0 active:scale-95 transition-all"
              >
                Sign In
              </Link>
            </div>
          )}

          {/* 2. Search Bar */}
          <div className="px-3 xs:px-4 md:px-0 pt-2 md:pt-0 pb-3 shrink-0">
            <SearchBar
              placeholder="Search feed, creators, and tags..."
              onSearchSubmit={(q) => setSearchQuery(q)}
            />
            {searchQuery && (
              <div className="pt-2 flex items-center justify-between gap-2 text-xs text-slate-500">
                <span className="truncate">
                  Filtering feed for &quot;<strong className="text-slate-800">{searchQuery}</strong>&quot;
                </span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-blue-600 font-semibold hover:underline shrink-0"
                >
                  Show all
                </button>
              </div>
            )}
          </div>

          {/* 2.5 Live Now Strip (own row above Stories, hidden when nobody is live) */}
          {activeLives.length > 0 && (
            <div
              data-testid="live-now-strip"
              className="px-3 xs:px-4 md:px-0 pb-2.5 flex items-center gap-2.5 overflow-x-auto no-scrollbar shrink-0"
            >
              {activeLives.map((live) => (
                <button
                  key={live.id}
                  type="button"
                  onClick={() => {
                    if (!user) {
                      showToast('Sign in to join live streams');
                      return;
                    }
                    setLiveComments([]);
                    setSelectedLive(live);
                  }}
                  className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-rose-50 border border-rose-200 hover:bg-rose-100/80 active:scale-95 transition-all shrink-0"
                  aria-label={`Join @${live.host.username} live stream`}
                >
                  <div className="w-7 h-7 rounded-full ring-2 ring-rose-500 overflow-hidden shrink-0 bg-slate-100">
                    <UserAvatar
                      src={live.host.avatarUrl}
                      name={live.host.username}
                      alt={live.host.username}
                      size={28}
                      fallbackClassName="text-[10px] text-rose-600"
                    />
                  </div>
                  <div className="flex flex-col items-start leading-none">
                    <div className="flex items-center gap-1">
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold uppercase tracking-wider">
                        <Radio className="w-2.5 h-2.5" />
                        Live
                      </span>
                      <span className="text-[11px] font-semibold text-slate-900 truncate max-w-[90px]">
                        @{live.host.username}
                      </span>
                    </div>
                    <span className="text-[10px] text-rose-600/80 mt-0.5">
                      {live.viewerCount} watching
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* 3. Live Stories Row */}
          {filteredStories.length > 0 && (
            <div className="px-3 xs:px-4 md:px-0 pb-2 md:pb-3 flex items-start gap-2.5 md:gap-3.5 overflow-x-auto no-scrollbar shrink-0">
              {filteredStories.map((story, index) => (
                <Link
                  key={story.id}
                  href={`/stories/${story.username}`}
                  className="flex flex-col items-center gap-1 shrink-0 cursor-pointer group"
                  aria-label={`View @${story.username}'s story`}
                >
                  <div className="w-[46px] h-[58px] md:w-[54px] md:h-[68px] rounded-[13px] md:rounded-2xl border-2 border-blue-500 overflow-hidden shadow-xs group-hover:scale-105 group-active:scale-95 transition-transform shrink-0 bg-slate-100">
                    <AppImage
                      src={story.image}
                      alt={story.username}
                      width={54}
                      height={68}
                      priority={index < 6}
                      showSkeleton
                      objectFit="cover"
                      className="w-full h-full object-cover block"
                      fallback={
                        <UserAvatar
                          src={story.avatarUrl}
                          name={story.displayName || story.username}
                          alt={story.username}
                          fallbackClassName="text-xs text-blue-600"
                        />
                      }
                    />
                  </div>
                  <span className="text-[10px] md:text-[11px] text-slate-500 tracking-tight font-normal truncate max-w-[52px] md:max-w-[60px] text-center">
                    {story.username}
                  </span>
                </Link>
              ))}
            </div>
          )}

          {/* 4. Section Tabs: "For you" / "Following" + Content Filter Pills */}
          <div className="px-3 xs:px-4 md:px-0 pt-2 pb-2 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('for-you')}
              className={`text-[17px] md:text-lg font-bold transition-colors ${
                activeTab === 'for-you'
                  ? 'text-slate-900'
                  : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              For you
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('following')}
              className={`text-xs md:text-sm font-medium transition-colors ${
                activeTab === 'following'
                  ? 'text-blue-600 font-bold'
                  : 'text-blue-500 hover:text-blue-600'
              }`}
            >
              Following
            </button>
          </div>

          {/* Type Filter Chips */}
          <div
            className="px-3 xs:px-4 md:px-0 pb-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-slate-100 md:border-b-0 shrink-0"
            role="tablist"
            aria-label="Filter feed by content type"
          >
            {TYPE_FILTER_OPTIONS.map((opt) => {
              const selected = typeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setTypeFilter(opt.value)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors shrink-0 ${
                    selected
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* 5. Main Feed Content */}
          <div className="flex-1 flex flex-col divide-y divide-slate-100 md:divide-y-0 md:gap-5">
            {isLoggedOutFollowingTab ? (
              <div className="p-8 text-center flex flex-col items-center justify-center min-h-[300px] space-y-3">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                  <LogIn className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">Sign in for Following</h3>
                <p className="text-xs text-slate-500 max-w-[260px]">
                  Sign in to see posts, reels, and polls from creators you follow.
                </p>
                <Link
                  href="/login"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full shadow-xs transition-colors"
                >
                  Sign In
                </Link>
              </div>
            ) : isLoadingFeed && posts.length === 0 ? (
              <div data-testid="feed-loading-skeleton" className="space-y-4 py-4 px-3 xs:px-4 md:px-0">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="rounded-2xl border border-slate-100 p-4 space-y-3 bg-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-slate-200 animate-pulse" />
                      <div className="space-y-1.5 flex-1">
                        <div className="h-3 w-28 bg-slate-200 rounded animate-pulse" />
                        <div className="h-2.5 w-20 bg-slate-100 rounded animate-pulse" />
                      </div>
                    </div>
                    <div className="h-56 w-full bg-slate-100 rounded-xl animate-pulse" />
                  </div>
                ))}
              </div>
            ) : feedError && posts.length === 0 ? (
              <div
                data-testid="feed-error-state"
                className="p-8 text-center flex flex-col items-center justify-center min-h-[300px] space-y-3"
              >
                <div className="w-12 h-12 rounded-full bg-red-50 text-red-500 flex items-center justify-center">
                  <AlertCircle className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">Failed to load feed</h3>
                <p className="text-xs text-slate-500 max-w-[260px]">{feedError}</p>
                <button
                  type="button"
                  onClick={() => fetchFeedPage({ reset: true })}
                  className="px-4 py-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              </div>
            ) : displayedPosts.length > 0 ? (
              <>
                {newPostsAvailableCount > 0 && (
                  <div className="sticky top-2 z-20 flex justify-center pointer-events-none">
                    <button
                      type="button"
                      data-testid="new-posts-pill"
                      onClick={() => {
                        setNewPostsAvailableCount(0);
                        fetchFeedPage({ reset: true });
                        window.scrollTo?.({ top: 0, behavior: 'smooth' });
                      }}
                      className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-1.5 shadow-md transition active:scale-95"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>
                        {newPostsAvailableCount === 1
                          ? 'New post available'
                          : `${newPostsAvailableCount} new posts available`}
                      </span>
                    </button>
                  </div>
                )}
                {displayedPosts.map((post, index) => (
                  <React.Fragment key={post.id}>
                    <PostCard
                      post={post}
                    isPriority={index === 0}
                    isAuthenticated={Boolean(user)}
                    animatingHeart={animatingHeartPostId === post.id}
                    isVideoActive={activeVideoPostId === post.id}
                    onVideoVisibilityChange={handleVideoVisibilityChange}
                    onToggleLike={handleToggleLike}
                    onDoubleTap={handleDoubleTap}
                    onToggleSave={handleToggleSave}
                    onShare={handleShare}
                    onToggleFollow={handleToggleFollow}
                    isFollowPending={Boolean(
                      pendingFollowUsernames[post.author.username.toLowerCase()],
                    )}
                    onOpenComments={handleOpenComments}
                    onCommentAdded={handleInlineCommentAdded}
                    onSearchTag={(tag) => setSearchQuery(tag)}
                    onReport={handleReport}
                    onRemove={handleRemovePost}
                    onDeletePost={handleDeletePost}
                    onVotePoll={handleVotePoll}
                    onJoinLive={(livePost) => {
                      if (!user) {
                        showToast('Sign in to join live streams');
                        return;
                      }
                      if (!livePost.liveSession || livePost.liveSession.status !== 'LIVE') return;
                      setLiveComments([]);
                      setSelectedLive({
                        ...livePost.liveSession,
                        postId: livePost.id,
                        host: {
                          id: livePost.author.id || livePost.liveSession.hostId,
                          username: livePost.author.username,
                          displayName: livePost.author.displayName,
                          avatarUrl: livePost.author.avatarUrl || null,
                          isVerified: livePost.author.isVerified,
                        },
                      });
                    }}
                  />
                    {activeTab === 'for-you' &&
                      !searchQuery.trim() &&
                      index === Math.min(1, displayedPosts.length - 1) && (
                        <SuggestedAccountsStrip />
                      )}
                  </React.Fragment>
                ))}

                {/* Infinite Scroll Sentinel / Exhaustion Banner */}
                <div ref={loadMoreRef}>
                  {exhaustion && exhaustion.type !== 'NONE' && activeTab === 'for-you' && user ? (
                    <FeedExhaustionBanner
                      variant="home"
                      exhaustion={exhaustion}
                      isContinuing={isContinuingRemaining}
                      isBrowsingSeen={isBrowsingSeen}
                      continueError={continueError}
                      onContinueRemaining={handleContinueRemainingHome}
                      onBrowseSeen={handleBrowseSeenHome}
                    />
                  ) : loadMoreError && !isLoadingMore ? (
                    <div
                      data-testid="feed-load-more-error"
                      className="py-5 px-4 text-center flex flex-col items-center gap-2"
                    >
                      <p className="text-xs text-slate-600">{loadMoreError}</p>
                      <button
                        type="button"
                        onClick={() =>
                          user && activeTab === 'for-you'
                            ? fetchFeedPage({ reset: false })
                            : nextCursor && fetchFeedPage({ reset: false, cursor: nextCursor })
                        }
                        className="px-4 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry
                      </button>
                    </div>
                  ) : (
                    <InfiniteScrollLoader
                      isLoading={isLoadingMore}
                      hasMore={hasMore}
                      loadingLabel="Loading more posts..."
                      loadMoreLabel="Load more"
                      onLoadMore={() =>
                        user && activeTab === 'for-you'
                          ? fetchFeedPage({ reset: false })
                          : nextCursor && fetchFeedPage({ reset: false, cursor: nextCursor })
                      }
                      endContent={
                        <span className="inline-flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4 text-blue-500" />
                          You&apos;ve viewed all {displayedPosts.length} posts!
                        </span>
                      }
                    />
                  )}
                </div>
              </>
            ) : exhaustion && exhaustion.type !== 'NONE' && activeTab === 'for-you' && user && !searchQuery ? (
              <FeedExhaustionBanner
                variant="home"
                exhaustion={exhaustion}
                isContinuing={isContinuingRemaining}
                isBrowsingSeen={isBrowsingSeen}
                continueError={continueError}
                onContinueRemaining={handleContinueRemainingHome}
                onBrowseSeen={handleBrowseSeenHome}
              />
            ) : (
              <div
                data-testid="feed-empty-state"
                className="p-8 text-center flex flex-col items-center justify-center min-h-[300px] space-y-2.5"
              >
                <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">
                  {searchQuery
                    ? 'No Results Found'
                    : activeTab === 'following'
                      ? 'No Following Posts Yet'
                      : 'No Posts Yet'}
                </h3>
                <p className="text-xs text-slate-500 max-w-[260px]">
                  {searchQuery
                    ? `We couldn't find any posts matching "${searchQuery}".`
                    : activeTab === 'following'
                      ? 'Follow more creators from "For you" to see their updates here.'
                      : 'Share a post, reel, text update, or poll to kick off the feed.'}
                </p>
                {searchQuery || activeTab === 'following' || typeFilter !== 'ALL' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('for-you');
                      setTypeFilter('ALL');
                      setSearchQuery('');
                    }}
                    className="text-xs font-semibold text-blue-600 hover:underline pt-1"
                  >
                    Reset Filters
                  </button>
                ) : (
                  <Link
                    href="/create?tab=post"
                    className="mt-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full inline-flex items-center gap-1.5 shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Create Post
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Desktop Right Rail (1280px+) */}
        <aside className="hidden xl:flex flex-col gap-4 w-72 desktop:w-80 shrink-0 sticky top-6">
          {showLoggedOutBanner ? (
            <div className="p-4 bg-blue-50/80 border border-blue-100 rounded-2xl flex flex-col gap-3 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-blue-600/10 text-blue-600 flex items-center justify-center shrink-0">
                  <LogIn className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">Sign in to SocialFeed</p>
                  <p className="text-xs text-slate-500">Connect with creators, like, and comment</p>
                </div>
              </div>
              <Link
                href="/login"
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl text-center shadow-xs transition-all"
              >
                Sign In
              </Link>
            </div>
          ) : user ? (
            <Link
              href="/profile"
              className="p-4 bg-slate-50/70 hover:bg-slate-50 border border-slate-100 rounded-2xl flex items-center gap-3 transition-colors"
            >
              <div className="w-11 h-11 rounded-full ring-2 ring-blue-500 overflow-hidden shrink-0 bg-slate-100 flex items-center justify-center">
                <UserAvatar
                  src={user.avatarUrl}
                  name={user.name || user.username || 'Profile'}
                  alt={user.name || user.username || 'Profile'}
                  size={44}
                  fallbackClassName="text-sm text-blue-600 uppercase"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {user.name || user.username}
                </p>
                {user.username && (
                  <p className="text-xs text-slate-400 truncate">@{user.username}</p>
                )}
              </div>
            </Link>
          ) : null}

          <div className="p-4 bg-white border border-slate-100 rounded-2xl shadow-card space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Active Stories
              </h2>
              <Link href="/stories" className="text-xs font-semibold text-blue-600 hover:underline">
                Watch all
              </Link>
            </div>
            {filteredStories.length > 0 ? (
              <div className="space-y-2.5">
                {filteredStories.slice(0, 5).map((story) => (
                  <Link
                    key={`rail-${story.id}`}
                    href={`/stories/${story.username}`}
                    className="flex items-center gap-3 p-1.5 -mx-1.5 rounded-xl hover:bg-slate-50 transition-colors"
                  >
                    <div className="w-9 h-9 rounded-full ring-2 ring-blue-500 overflow-hidden shrink-0 bg-slate-100">
                      <AppImage
                        src={story.image}
                        alt={story.username}
                        width={36}
                        height={36}
                        objectFit="cover"
                        className="w-full h-full object-cover"
                        fallback={
                          <UserAvatar
                            src={story.avatarUrl}
                            name={story.displayName || story.username}
                            alt={story.username}
                            fallbackClassName="text-[11px] text-blue-600"
                          />
                        }
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        @{story.username}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {story.stories.length} {story.stories.length === 1 ? 'story' : 'stories'}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">No active stories right now.</p>
            )}
          </div>
        </aside>
      </div>

      {/* Report Content Bottom Sheet */}
      {reportingPost && (
        <ReportBottomSheet
          post={reportingPost}
          isOpen={Boolean(reportingPost)}
          onClose={() => setReportingPost(null)}
          onSubmit={handleReportSubmit}
        />
      )}

      {/* Interactive Comments Drawer / Modal (reuses PostCommentsSection + React Query) */}
      <PostCommentsSheet
        post={activeCommentPost}
        isOpen={Boolean(activeCommentPost)}
        onClose={() => setActiveCommentPostId(null)}
      />

      {/* Live Stream Viewer Dialog */}
      <ResponsiveDialog
        isOpen={Boolean(selectedLive)}
        onClose={() => setSelectedLive(null)}
        maxWidth="md"
        ariaLabel="Live stream viewer"
        className="p-4 xs:p-5"
      >
        {selectedLive && (
          <>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full ring-2 ring-rose-500 overflow-hidden shrink-0 bg-slate-100">
                  <UserAvatar
                    src={selectedLive.host.avatarUrl}
                    name={selectedLive.host.username}
                    alt={selectedLive.host.username}
                    size={36}
                    fallbackClassName="text-xs text-rose-600"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold uppercase">
                      LIVE
                    </span>
                    <span className="font-bold text-sm text-slate-900 truncate">
                      @{selectedLive.host.username}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    <span>{selectedLive.viewerCount} watching</span>
                    {selectedLive.title && <span className="truncate">· {selectedLive.title}</span>}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {user?.id === selectedLive.hostId && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.live.end(selectedLive.id);
                      if (res.success) {
                        const endedAt = res.data?.endedAt ?? new Date().toISOString();
                        setActiveLives((prev) => prev.filter((l) => l.id !== selectedLive.id));
                        setPosts((prev) =>
                          prev.map((p) =>
                            p.liveSession && p.liveSession.id === selectedLive.id
                              ? {
                                  ...p,
                                  liveSession: {
                                    ...p.liveSession,
                                    status: 'ENDED',
                                    endedAt,
                                    viewerCount: 0,
                                  },
                                }
                              : p,
                          ),
                        );
                        setSelectedLive(null);
                        showToast('Live stream ended');
                      }
                    }}
                    className="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[11px] font-semibold"
                  >
                    End
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedLive(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full"
                  aria-label="Leave live stream"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="my-3 rounded-2xl bg-slate-950 text-white/80 overflow-hidden relative">
              {selectedLive.provider === 'livekit' && (
                <video
                  ref={liveVideoRef}
                  autoPlay
                  playsInline
                  className={`w-full h-56 object-cover bg-black ${isLiveVideoReady ? 'block' : 'hidden'}`}
                />
              )}
              {(!isLiveVideoReady || selectedLive.provider !== 'livekit') && (
                <div className="p-5 text-center space-y-1">
                  <Radio className="w-6 h-6 text-rose-500 mx-auto animate-pulse" />
                  <p className="text-xs font-semibold text-white">
                    {selectedLive.provider === 'mock'
                      ? 'Live Stream Active (Mock Provider)'
                      : 'Connecting to LiveKit stream...'}
                  </p>
                  <p className="text-[11px] text-white/60">Room: {selectedLive.roomName}</p>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto py-2 space-y-2 max-h-56 no-scrollbar">
              {liveComments.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-4">
                  No live comments yet. Say hello!
                </p>
              ) : (
                liveComments.map((c) => (
                  <div key={c.id} className="text-xs">
                    <span className="font-semibold text-slate-900 mr-1.5">@{c.username}</span>
                    <span className="text-slate-600 break-words">{c.text}</span>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!liveCommentInput.trim() || isSendingLiveComment) return;
                const text = liveCommentInput.trim();
                setIsSendingLiveComment(true);
                const res = await api.live.addComment(selectedLive.id, text);
                setIsSendingLiveComment(false);
                if (res.success && res.data) {
                  setLiveComments((prev) =>
                    prev.some((c) => c.id === res.data!.id) ? prev : [...prev, res.data!],
                  );
                  setLiveCommentInput('');
                } else {
                  showToast(res.error?.message || 'Failed to send comment');
                }
              }}
              className="pt-2 border-t border-slate-100 flex items-center gap-2"
            >
              <input
                type="text"
                value={liveCommentInput}
                onChange={(e) => setLiveCommentInput(e.target.value)}
                placeholder="Say something in live chat..."
                className="flex-1 min-w-0 bg-slate-100 px-3 py-2 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-rose-500"
              />
              <button
                type="submit"
                className="text-xs font-semibold text-rose-600 px-3 py-2 disabled:opacity-50 shrink-0"
                disabled={!liveCommentInput.trim() || isSendingLiveComment}
              >
                Send
              </button>
            </form>
          </>
        )}
      </ResponsiveDialog>

      <ShareToChatSheet
        post={sharingPost}
        isOpen={Boolean(sharingPost)}
        onClose={() => setSharingPost(null)}
        onShared={(result) => {
          if (result.sent.length > 0 && result.failed.length === 0) {
            showToast(
              `Shared to ${result.sent.length} ${result.sent.length === 1 ? 'chat' : 'chats'}`,
            );
          }
        }}
      />
    </div>
  );
}
