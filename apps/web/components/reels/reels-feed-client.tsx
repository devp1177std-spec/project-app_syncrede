'use client';

import React, { useState, useRef, useEffect, useCallback, useContext } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { QueryClientContext } from '@tanstack/react-query';
import {
  BarChart2,
  Camera,
  Check,
  Heart,
  MessageCircle,
  Send,
  MoreHorizontal,
  Music,
  Volume2,
  VolumeX,
  Play,
  Bookmark,
  Link2,
  EyeOff,
  Flag,
  ChevronUp,
  ChevronDown,
  X,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { SectionLoader } from '@/components/ui/loader';
import { api } from '@/lib/api-client';
import {
  formatReelCount,
  mapFeedPostToReelItem,
  type ReelItem,
  type ReelComment,
} from '@/lib/reels-data';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { ToastBanner } from '@/components/ui/toast-banner';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { AppImage } from '@/components/ui/app-image';
import { UserAvatar } from '@/components/ui/user-avatar';
import { resolveMediaUrl } from '@/lib/media-url';
import { useReelMediaController } from '@/hooks/use-reel-media-controller';
import { applyPostEngagementUpdate } from '@/lib/post-engagement-sync';
import {
  getTelemetrySessionId,
  onRerankSuggested,
  trackUserEvent,
} from '@/lib/events-tracker';
import { bumpSessionCounter, setSessionSurface } from '@/lib/telemetry/session-tracker';
import { useVideoTelemetry } from '@/hooks/use-video-telemetry';
import { formatRelativeTime, type Post } from '@/types/post';
import { useOptionalAuth } from '@/providers/auth-provider';
import { useSocket } from '@/providers/socket-provider';
import { FeedExhaustionBanner } from '@/components/feed-exhaustion-banner';
import {
  consumePendingContentSync,
  subscribeContentSync,
} from '@/lib/content-sync';
import {
  SocketEvents,
  type ExhaustionInfoDto,
  type PostDeletedPayload,
  type PostEngagementUpdatedPayload,
} from '@social/types';

interface ReelVideoProps {
  reelId: string;
  src: string;
  muted: boolean;
  preload: 'none' | 'metadata' | 'auto';
  registerVideo: (reelId: string, element: HTMLVideoElement | null) => void;
  attachTelemetry?: (reelId: string, element: HTMLVideoElement | null) => void;
}

const ReelVideo = React.memo(function ReelVideo({
  reelId,
  src,
  muted,
  preload,
  registerVideo,
  attachTelemetry,
}: ReelVideoProps) {
  const handleRef = useCallback(
    (el: HTMLVideoElement | null) => {
      registerVideo(reelId, el);
      attachTelemetry?.(reelId, el);
    },
    [reelId, registerVideo, attachTelemetry],
  );

  return (
    <video
      ref={handleRef}
      src={src}
      loop
      playsInline
      muted={muted}
      preload={preload}
      data-reel-id={reelId}
      className="w-full h-full object-cover"
    />
  );
});

const ReportBottomSheet = dynamic(
  () => import('@/components/report-bottom-sheet').then((m) => m.ReportBottomSheet),
  { ssr: false }
);

const ShareToChatSheet = dynamic(
  () => import('@/components/share-to-chat-sheet').then((m) => m.ShareToChatSheet),
  { ssr: false }
);

interface ReelsFeedClientProps {
  initialReels?: ReelItem[];
}

function reelToPostStub(reel: ReelItem): Post {
  return {
    id: reel.id,
    type: 'REEL',
    author: {
      username: reel.author.username,
      displayName: reel.author.displayName,
      avatarUrl: reel.author.avatarUrl,
      isVerified: reel.author.isVerified,
      location: 'Reels',
      isFollowing: reel.author.isFollowing,
    },
    mediaUrl: reel.mediaUrl,
    mediaAlt: reel.mediaAlt,
    caption: reel.caption,
    likeCount: reel.likeCount,
    commentCount: reel.commentCount,
    likedByMe: reel.likedByMe,
    savedByMe: reel.savedByMe,
    timeAgo: 'Just now',
    comments: [],
  };
}

interface CommentsPanelContentProps {
  activeCommentReel: ReelItem | null;
  commentInput: string;
  onCommentInputChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
  isDocked?: boolean;
}

function CommentsPanelContent({
  activeCommentReel,
  commentInput,
  onCommentInputChange,
  onSubmit,
  onClose,
  isDocked = false,
}: CommentsPanelContentProps) {
  return (
    <>
      {!isDocked && (
        <div className="w-12 h-1 bg-slate-300 rounded-full mx-auto mb-3 md:hidden" />
      )}

      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <h2 className="text-base font-bold text-slate-900">
          Comments ({activeCommentReel?.commentCount ?? 0})
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close comments"
          className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div
        className={`flex-1 overflow-y-auto py-3 space-y-3.5 ${
          isDocked ? 'min-h-0' : 'max-h-[55dvh] md:max-h-[60dvh] min-h-[160px]'
        }`}
      >
        {activeCommentReel && activeCommentReel.comments.length > 0 ? (
          activeCommentReel.comments.map((cm) => (
            <div key={cm.id} className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-full bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                <UserAvatar
                  src={cm.avatarUrl}
                  name={cm.user}
                  alt={cm.user}
                  size={32}
                  fallbackClassName="text-[11px] text-slate-600"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900">
                  @{cm.user}{' '}
                  <span className="font-normal text-slate-400">· {cm.timeAgo}</span>
                </p>
                <p className="text-[13px] text-slate-700 leading-snug mt-0.5 break-words">
                  {cm.text}
                </p>
              </div>
            </div>
          ))
        ) : (
          <p className="text-xs text-slate-400 text-center py-8">
            No comments yet. Start the conversation!
          </p>
        )}
      </div>

      <form
        onSubmit={onSubmit}
        className="pt-3 border-t border-slate-100 flex items-center gap-2"
      >
        <input
          type="text"
          value={commentInput}
          onChange={(e) => onCommentInputChange(e.target.value)}
          placeholder={
            activeCommentReel
              ? `Add a comment for @${activeCommentReel.author.username}...`
              : 'Add a comment...'
          }
          className="flex-1 min-w-0 px-3.5 py-2.5 text-xs bg-slate-100 rounded-full text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:bg-white border border-transparent focus:border-blue-600 transition-all"
        />
        <button
          type="submit"
          disabled={!commentInput.trim()}
          aria-label="Post comment"
          className="w-9 h-9 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-all active:scale-95"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </>
  );
}

export function ReelsFeedClient({ initialReels = [] }: ReelsFeedClientProps) {
  const queryClient = useContext(QueryClientContext);
  const { socket } = useSocket();
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const authLoading = Boolean(auth?.isLoading);
  const [reels, setReels] = useState<ReelItem[]>(initialReels);
  const reelsRef = useRef<ReelItem[]>(initialReels);
  useEffect(() => {
    reelsRef.current = reels;
  }, [reels]);
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [isLoadingInitial, setIsLoadingInitial] = useState<boolean>(initialReels.length === 0);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [exhaustion, setExhaustion] = useState<ExhaustionInfoDto | null>(null);
  const [includeRemaining, setIncludeRemaining] = useState<boolean>(false);
  const [isContinuingRemaining, setIsContinuingRemaining] = useState<boolean>(false);
  const [continueError, setContinueError] = useState<string | null>(null);
  const [votingOptionId, setVotingOptionId] = useState<string | null>(null);
  const [isDesktopXl, setIsDesktopXl] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fetchEpochRef = useRef<number>(0);
  const isFetchingMoreRef = useRef<boolean>(false);
  const stopAllMediaRef = useRef<() => void>(() => {});
  const showToastRef = useRef<(msg: string) => void>(() => {});
  const exhaustionRef = useRef<ExhaustionInfoDto | null>(null);
  const includeRemainingRef = useRef<boolean>(false);
  const shownReelIdsRef = useRef<Set<string>>(new Set(initialReels.map((r) => r.id)));
  exhaustionRef.current = exhaustion;
  includeRemainingRef.current = includeRemaining;

  const getRemainingKey = useCallback(
    () => `rec_remaining_REELS_${user?.id || 'anon'}_REEL`,
    [user?.id],
  );

  const readPersistedRemaining = useCallback((): boolean => {
    if (typeof window === 'undefined' || !user) return false;
    try {
      return window.sessionStorage.getItem(getRemainingKey()) === '1';
    } catch {
      return false;
    }
  }, [getRemainingKey, user]);

  const persistRemaining = useCallback(
    (val: boolean) => {
      if (typeof window === 'undefined' || !user) return;
      try {
        if (val) window.sessionStorage.setItem(getRemainingKey(), '1');
        else window.sessionStorage.removeItem(getRemainingKey());
      } catch {
        // Non-fatal
      }
    },
    [getRemainingKey, user],
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 1280px)');
    setIsDesktopXl(mql.matches);
    const onChange = (e: MediaQueryListEvent) => setIsDesktopXl(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  const fetchReels = useCallback(
    async (mode: 'initial' | 'refresh' | 'more', cursorOverride?: string | null) => {
      const useDynamic = Boolean(user && typeof api.feed.getNextBatch === 'function');

      if (mode === 'more') {
        if (exhaustionRef.current && exhaustionRef.current.type !== 'NONE') return;
        if (isFetchingMoreRef.current) return;

        if (useDynamic) {
          isFetchingMoreRef.current = true;
          setIsLoadingMore(true);

          const controller = new AbortController();
          abortControllerRef.current = controller;
          const epoch = fetchEpochRef.current;

          try {
            const res = await api.feed.getNextBatch(
              {
                tab: 'for-you',
                type: 'REEL',
                surface: 'REELS',
                limit: 8,
                sessionId: getTelemetrySessionId(),
                excludePostIds: Array.from(shownReelIdsRef.current),
                triggerReason: 'PAGINATION',
                batchIndex: ++batchIndexRef.current,
                includeRemaining: includeRemainingRef.current,
              },
              { signal: controller.signal },
            );
            if (controller.signal.aborted || epoch !== fetchEpochRef.current) return;

            if (res.success && res.data) {
              activeBatchIdRef.current = res.data.batchId;
              const incoming = res.data.items.map(mapFeedPostToReelItem);
              const unique = incoming.filter((item) => !shownReelIdsRef.current.has(item.id));
              for (const item of unique) shownReelIdsRef.current.add(item.id);
              if (unique.length > 0) {
                setReels((prev) => {
                  const seen = new Set(prev.map((r) => r.id));
                  const fresh = unique.filter((item) => !seen.has(item.id));
                  return fresh.length > 0 ? [...prev, ...fresh] : prev;
                });
              }

              const ex = res.data.exhaustion ?? null;
              const isExhausted = Boolean(ex && ex.type !== 'NONE');
              setExhaustion(isExhausted ? ex : null);
              setNextCursor(null);
              setHasMore(Boolean(res.data.hasMore && !isExhausted));
              setFetchError(null);
            } else if (!res.success) {
              const msg = res.error?.message || 'Failed to load more reels';
              setFetchError(msg);
              showToastRef.current(msg);
            }
          } catch (err) {
            if (
              controller.signal.aborted ||
              epoch !== fetchEpochRef.current ||
              (err instanceof Error && err.name === 'AbortError')
            ) {
              return;
            }
            const msg = err instanceof Error ? err.message : 'Failed to load more reels';
            setFetchError(msg);
            showToastRef.current(msg);
          } finally {
            if (abortControllerRef.current === controller) {
              abortControllerRef.current = null;
            }
            isFetchingMoreRef.current = false;
            setIsLoadingMore(false);
          }
          return;
        }

        const cursorToUse = cursorOverride ?? nextCursor;
        if (!cursorToUse) return;
        isFetchingMoreRef.current = true;
        setIsLoadingMore(true);

        const controller = new AbortController();
        abortControllerRef.current = controller;
        const epoch = fetchEpochRef.current;

        try {
          const res = await api.feed.getFeed(
            { type: 'REEL', limit: 20, cursor: cursorToUse },
            { signal: controller.signal },
          );
          if (controller.signal.aborted || epoch !== fetchEpochRef.current) return;

          if (res.success && res.data) {
            const incoming = res.data.items.map(mapFeedPostToReelItem);
            setReels((prev) => {
              const seen = new Set(prev.map((r) => r.id));
              const unique = incoming.filter((item) => !seen.has(item.id));
              for (const item of unique) shownReelIdsRef.current.add(item.id);
              return unique.length > 0 ? [...prev, ...unique] : prev;
            });
            setNextCursor(res.data.nextCursor ?? null);
            setHasMore(Boolean(res.data.hasMore && res.data.nextCursor));
            setFetchError(null);
          } else if (!res.success) {
            const msg = res.error?.message || 'Failed to load more reels';
            setFetchError(msg);
            showToastRef.current(msg);
          }
        } catch (err) {
          if (
            controller.signal.aborted ||
            epoch !== fetchEpochRef.current ||
            (err instanceof Error && err.name === 'AbortError')
          ) {
            return;
          }
          const msg = err instanceof Error ? err.message : 'Failed to load more reels';
          setFetchError(msg);
          showToastRef.current(msg);
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          isFetchingMoreRef.current = false;
          setIsLoadingMore(false);
        }
        return;
      }

      // Abort any previous in-flight request (initial, refresh, or pagination).
      abortControllerRef.current?.abort();
      isFetchingMoreRef.current = false;
      setIsLoadingMore(false);

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const epoch = ++fetchEpochRef.current;

      setFetchError(null);
      setExhaustion(null);
      setContinueError(null);
      batchIndexRef.current = 0;
      const persistedRemaining = useDynamic ? readPersistedRemaining() : false;
      setIncludeRemaining(persistedRemaining);
      includeRemainingRef.current = persistedRemaining;
      if (mode === 'refresh') {
        setIsRefreshing(true);
      }

      try {
        if (useDynamic) {
          const res = await api.feed.getNextBatch(
            {
              tab: 'for-you',
              type: 'REEL',
              surface: 'REELS',
              limit: 8,
              sessionId: getTelemetrySessionId(),
              excludePostIds: [],
              triggerReason: 'INITIAL',
              batchIndex: 0,
              includeRemaining: persistedRemaining,
            },
            { signal: controller.signal },
          );
          if (controller.signal.aborted || epoch !== fetchEpochRef.current) return;

          if (res.success && res.data) {
            activeBatchIdRef.current = res.data.batchId;
            const items = res.data.items.map(mapFeedPostToReelItem);
            shownReelIdsRef.current = new Set(items.map((r) => r.id));
            const ex = res.data.exhaustion ?? null;
            const isExhausted = Boolean(ex && ex.type !== 'NONE');
            setExhaustion(isExhausted ? ex : null);
            setNextCursor(null);
            setHasMore(Boolean(res.data.hasMore && !isExhausted));
            setFetchError(null);

            if (mode === 'refresh') {
              stopAllMediaRef.current();
              setActiveIndex(0);
              setIsPaused(false);
              scrollerRef.current?.scrollTo?.({ top: 0, behavior: 'auto' });
            } else {
              setActiveIndex((prev) => (items.length > 0 ? Math.min(prev, items.length - 1) : 0));
            }
            setReels(items);
          } else if (!res.success) {
            setFetchError(res.error?.message || 'Unable to load reels');
          }
          return;
        }

        const res = await api.feed.getFeed(
          { type: 'REEL', limit: 20 },
          { signal: controller.signal },
        );
        if (controller.signal.aborted || epoch !== fetchEpochRef.current) return;

        if (res.success && res.data) {
          const items = res.data.items.map(mapFeedPostToReelItem);
          shownReelIdsRef.current = new Set(items.map((r) => r.id));
          setNextCursor(res.data.nextCursor ?? null);
          setHasMore(Boolean(res.data.hasMore && res.data.nextCursor));
          setExhaustion(null);
          setFetchError(null);

          if (mode === 'refresh') {
            stopAllMediaRef.current();
            setActiveIndex(0);
            setIsPaused(false);
            scrollerRef.current?.scrollTo?.({ top: 0, behavior: 'auto' });
          } else {
            setActiveIndex((prev) => (items.length > 0 ? Math.min(prev, items.length - 1) : 0));
          }
          setReels(items);
        } else if (!res.success) {
          setFetchError(res.error?.message || 'Unable to load reels');
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          epoch !== fetchEpochRef.current ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        setFetchError(err instanceof Error ? err.message : 'Unable to load reels');
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        if (epoch === fetchEpochRef.current) {
          setIsLoadingInitial(false);
          setIsRefreshing(false);
        }
      }
    },
    [nextCursor, user, readPersistedRemaining],
  );

  const handleContinueRemainingReels = useCallback(async () => {
    if (!user || isContinuingRemaining || !exhaustion || !exhaustion.canContinueWithRemaining) {
      return;
    }
    setIsContinuingRemaining(true);
    setContinueError(null);
    const sourceBatchId = exhaustion.batchId;

    try {
      const res = await api.feed.getNextBatch({
        tab: 'for-you',
        type: 'REEL',
        surface: 'REELS',
        limit: 8,
        sessionId: getTelemetrySessionId(),
        excludePostIds: Array.from(shownReelIdsRef.current),
        triggerReason: 'EXHAUSTION_EXPAND',
        batchIndex: ++batchIndexRef.current,
        includeRemaining: true,
        exhaustionBatchId: sourceBatchId,
      });

      if (res.success && res.data) {
        activeBatchIdRef.current = res.data.batchId;
        const incoming = res.data.items.map(mapFeedPostToReelItem);
        const unique = incoming.filter((r) => !shownReelIdsRef.current.has(r.id));
        for (const r of unique) shownReelIdsRef.current.add(r.id);

        if (unique.length > 0) {
          // Append AFTER existing reels without modifying activeIndex or interrupting playback
          setReels((prev) => {
            const seen = new Set(prev.map((r) => r.id));
            const fresh = unique.filter((r) => !seen.has(r.id));
            return fresh.length > 0 ? [...prev, ...fresh] : prev;
          });
          setIncludeRemaining(true);
          includeRemainingRef.current = true;
          persistRemaining(true);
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
                  message: "You've finished all available Reels for now.",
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
        setContinueError(res.error?.message || 'Could not load remaining Reels. Please try again.');
      }
    } catch (err: any) {
      setContinueError(err?.message || 'Could not load remaining Reels. Please try again.');
    } finally {
      setIsContinuingRemaining(false);
    }
  }, [user, isContinuingRemaining, exhaustion, persistRemaining]);

  const fetchReelsRef = useRef(fetchReels);
  fetchReelsRef.current = fetchReels;

  useEffect(() => {
    if (authLoading) return;
    fetchReelsRef.current('initial');

    const onContentPublished = (e: Event) => {
      const detail = (e as CustomEvent<{ kind?: string }>).detail;
      if (!detail?.kind || detail.kind === 'reel') {
        fetchReelsRef.current('refresh');
      }
    };

    window.addEventListener('social:content-published', onContentPublished);

    const applyReelSync = (msg: {
      kind: string;
      postId?: string;
      postType?: string;
      likedByMe?: boolean;
      likeCount?: number;
      savedByMe?: boolean;
    }) => {
      if (msg.kind === 'post_deleted' && msg.postId) {
        shownReelIdsRef.current.delete(msg.postId);
        setReels((prev) => prev.filter((r) => r.id !== msg.postId));
        return;
      }
      if (msg.kind === 'like_changed' && msg.postId) {
        setReels((prev) =>
          prev.map((r) =>
            r.id === msg.postId
              ? {
                  ...r,
                  ...(typeof msg.likedByMe === 'boolean' ? { likedByMe: msg.likedByMe } : {}),
                  ...(typeof msg.likeCount === 'number' ? { likeCount: Math.max(0, msg.likeCount) } : {}),
                }
              : r,
          ),
        );
        return;
      }
      if (msg.kind === 'save_changed' && msg.postId && typeof msg.savedByMe === 'boolean') {
        setReels((prev) =>
          prev.map((r) => (r.id === msg.postId ? { ...r, savedByMe: msg.savedByMe! } : r)),
        );
      }
    };

    for (const pending of consumePendingContentSync('REELS')) {
      applyReelSync(pending);
    }
    const unsubscribeCrossTab = subscribeContentSync(applyReelSync);

    return () => {
      fetchEpochRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      isFetchingMoreRef.current = false;
      window.removeEventListener('social:content-published', onContentPublished);
      unsubscribeCrossTab();
    };
  }, [authLoading, user?.id]);

  // Real-time Socket.IO sync for Reels engagement counts and deletions
  useEffect(() => {
    if (!socket) return;

    const handleEngagementUpdated = (payload: PostEngagementUpdatedPayload) => {
      if (!payload?.postId) return;
      setReels((prev) =>
        prev.map((r) => {
          if (r.id !== payload.postId) return r;
          return {
            ...r,
            ...(typeof payload.likeCount === 'number'
              ? { likeCount: Math.max(0, payload.likeCount) }
              : {}),
            ...(typeof payload.commentCount === 'number'
              ? { commentCount: Math.max(0, payload.commentCount) }
              : {}),
          };
        }),
      );
    };

    const handlePostDeleted = (payload: PostDeletedPayload) => {
      if (!payload?.postId) return;
      shownReelIdsRef.current.delete(payload.postId);
      setReels((prev) => prev.filter((r) => r.id !== payload.postId));
    };

    socket.on(SocketEvents.POST_ENGAGEMENT_UPDATED, handleEngagementUpdated);
    socket.on(SocketEvents.POST_DELETED, handlePostDeleted);

    return () => {
      socket.off(SocketEvents.POST_ENGAGEMENT_UPDATED, handleEngagementUpdated);
      socket.off(SocketEvents.POST_DELETED, handlePostDeleted);
    };
  }, [socket]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [expandedCaptions, setExpandedCaptions] = useState<Record<string, boolean>>({});
  const [heartBurstId, setHeartBurstId] = useState<string | null>(null);
  const [activeCommentReelId, setActiveCommentReelId] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [menuReel, setMenuReel] = useState<ReelItem | null>(null);
  const [reportingReel, setReportingReel] = useState<ReelItem | null>(null);
  const [sharingReel, setSharingReel] = useState<ReelItem | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const programmaticTargetRef = useRef<number | null>(null);
  const programmaticTargetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeIndexRef = useRef<number>(activeIndex);
  activeIndexRef.current = activeIndex;

  const activeReel = reels[activeIndex] ?? null;
  const activeCommentReel = reels.find((r) => r.id === activeCommentReelId) ?? null;
  const hasRealVideoProgressRef = useRef<boolean>(false);
  const lastRerankAtRef = useRef<number>(0);
  const batchIndexRef = useRef<number>(0);
  const activeBatchIdRef = useRef<string | null>(null);
  const impressedReelIdsRef = useRef<Set<string>>(new Set());

  const { registerVideo, stopAll: stopAllMedia } = useReelMediaController({
    activeReelId: activeReel?.id ?? null,
    activeAudioUrl: activeReel?.audioUrl ?? null,
    activeAudioVolume: activeReel?.audioVolume ?? 100,
    isPaused,
    isMuted,
  });
  stopAllMediaRef.current = stopAllMedia;

  const { attachVideo: attachActiveVideoTelemetry } = useVideoTelemetry({
    postId: activeReel?.mediaType === 'video' ? activeReel.id : null,
    feedSurface: 'REELS',
    isVisible: Boolean(activeReel) && !activeCommentReelId && !menuReel && !reportingReel,
    batchId: activeBatchIdRef.current,
    sourceTab: 'for-you',
    onProgress: useCallback((pct: number) => {
      hasRealVideoProgressRef.current = true;
      setProgress(pct);
    }, []),
  });

  const attachTelemetryForReel = useCallback(
    (reelId: string, element: HTMLVideoElement | null) => {
      if (reelId === activeReel?.id) {
        attachActiveVideoTelemetry(element);
      }
    },
    [activeReel?.id, attachActiveVideoTelemetry],
  );

  useEffect(() => {
    hasRealVideoProgressRef.current = false;
    if (!activeReel) return;
    setSessionSurface('REELS', activeReel.id);
    if (impressedReelIdsRef.current.has(activeReel.id)) return;
    const timer = setTimeout(() => {
      if (impressedReelIdsRef.current.has(activeReel.id)) return;
      impressedReelIdsRef.current.add(activeReel.id);
      bumpSessionCounter('videosDisplayed');
      trackUserEvent({
        eventId: `imp:${getTelemetrySessionId()}:REELS:${activeReel.id}`,
        postId: activeReel.id,
        type: 'IMPRESSION',
        feedSurface: 'REELS',
        sourceTab: 'for-you',
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [activeReel?.id]);

  useEffect(() => {
    const unsubscribe = onRerankSuggested(() => {
      if (!user) return;
      if (exhaustionRef.current && exhaustionRef.current.type !== 'NONE') return;
      const now = Date.now();
      if (now - lastRerankAtRef.current < 4000) return;
      if (isFetchingMoreRef.current) return;
      lastRerankAtRef.current = now;

      const curIdx = activeIndexRef.current;
      const lockedPrefix = reelsRef.current.slice(0, curIdx + 2);
      const excludeIds = Array.from(
        new Set([...lockedPrefix.map((r) => r.id), ...Array.from(shownReelIdsRef.current)]),
      );

      api.feed
        .getNextBatch({
          tab: 'for-you',
          type: 'REEL',
          surface: 'REELS',
          limit: 8,
          sessionId: getTelemetrySessionId(),
          excludePostIds: excludeIds,
          triggerReason: 'INTEREST_SHIFT',
          batchIndex: ++batchIndexRef.current,
          includeRemaining: includeRemainingRef.current,
        })
        .then((res) => {
          if (!res.success || !res.data) return;
          activeBatchIdRef.current = res.data.batchId;
          if (res.data.exhaustion && res.data.exhaustion.type !== 'NONE') {
            setExhaustion(res.data.exhaustion);
            setHasMore(false);
            return;
          }
          if (res.data.items.length === 0) return;
          const incoming = res.data.items.map(mapFeedPostToReelItem);
          const uniqueNew = incoming.filter((r) => !shownReelIdsRef.current.has(r.id));
          for (const r of uniqueNew) shownReelIdsRef.current.add(r.id);
          if (uniqueNew.length > 0) {
            setReels((prev) => {
              const safeIdx = activeIndexRef.current;
              const keep = prev.slice(0, safeIdx + 2);
              const keepSet = new Set(keep.map((r) => r.id));
              const fresh = uniqueNew.filter((r) => !keepSet.has(r.id));
              return fresh.length > 0 ? [...keep, ...fresh] : prev;
            });
          }
        })
        .catch(() => {});
    });
    return unsubscribe;
  }, [user?.id]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 2400);
  }, []);
  showToastRef.current = showToast;

  useEffect(() => {
    // Stop auto-loading when paused at exhaustion so we never fetch/advance into unrelated Reels
    if (exhaustion && exhaustion.type !== 'NONE') return;
    if (
      !isLoadingMore &&
      !isRefreshing &&
      !fetchError &&
      reels.length > 0 &&
      hasMore &&
      activeIndex >= reels.length - 3
    ) {
      fetchReels('more', nextCursor);
    }
  }, [activeIndex, reels.length, hasMore, nextCursor, isLoadingMore, isRefreshing, fetchError, exhaustion, fetchReels]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (heartBurstTimerRef.current) clearTimeout(heartBurstTimerRef.current);
      if (programmaticTargetTimerRef.current) clearTimeout(programmaticTargetTimerRef.current);
      stopAllMedia();
    };
  }, [stopAllMedia]);

  useEffect(() => {
    setProgress(0);
  }, [activeIndex, reels.length]);

  useEffect(() => {
    if (isPaused || !activeReel || activeCommentReelId || menuReel || reportingReel) {
      return;
    }

    const durationMs = (activeReel.durationSec || 15) * 1000;
    const tickMs = 120;
    const step = (tickMs / durationMs) * 100;

    const timer = setInterval(() => {
      if (hasRealVideoProgressRef.current) return;
      setProgress((prev) => (prev + step >= 100 ? 0 : prev + step));
    }, tickMs);

    return () => clearInterval(timer);
  }, [isPaused, activeReel, activeCommentReelId, menuReel, reportingReel]);

  const hasExhaustionSlide = Boolean(exhaustion && exhaustion.type !== 'NONE' && user);
  const totalSlides = reels.length + (hasExhaustionSlide ? 1 : 0);

  const scrollToReel = useCallback(
    (nextIndex: number) => {
      const container = scrollerRef.current;
      if (!container || nextIndex < 0 || nextIndex >= totalSlides) return;
      const slideHeight = container.clientHeight;
      programmaticTargetRef.current = nextIndex;
      if (programmaticTargetTimerRef.current) {
        clearTimeout(programmaticTargetTimerRef.current);
      }
      programmaticTargetTimerRef.current = setTimeout(() => {
        programmaticTargetRef.current = null;
      }, 700);
      stopAllMedia();
      container.scrollTo({
        top: nextIndex * slideHeight,
        behavior: 'smooth',
      });
      setActiveIndex(nextIndex);
      setIsPaused(false);
    },
    [totalSlides, stopAllMedia]
  );

  // Sync activeIndex with scroll-snap position
  const handleScroll = useCallback(() => {
    const container = scrollerRef.current;
    if (!container || container.clientHeight === 0) return;

    const target = programmaticTargetRef.current;
    if (target !== null) {
      const targetTop = target * container.clientHeight;
      if (Math.abs(container.scrollTop - targetTop) < 2) {
        programmaticTargetRef.current = null;
        if (programmaticTargetTimerRef.current) {
          clearTimeout(programmaticTargetTimerRef.current);
          programmaticTargetTimerRef.current = null;
        }
      }
      return;
    }

    const index = Math.round(container.scrollTop / container.clientHeight);
    if (index !== activeIndexRef.current && index >= 0 && index < totalSlides) {
      activeIndexRef.current = index;
      stopAllMedia();
      setActiveIndex(index);
      setIsPaused(false);
    }
  }, [totalSlides, stopAllMedia]);

  // Keyboard navigation on desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeCommentReelId || menuReel || reportingReel) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToReel(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToReel(activeIndex - 1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((prev) => !prev);
      } else if (e.key === 'm' || e.key === 'M') {
        setIsMuted((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, activeCommentReelId, menuReel, reportingReel, scrollToReel]);

  const handleVoteReelPoll = useCallback(
    async (reelId: string, optionId: string) => {
      if (votingOptionId) return;
      setVotingOptionId(optionId);
      try {
        const res = await api.posts.votePoll(reelId, optionId);
        if (res.success && res.data) {
          setReels((prev) =>
            prev.map((r) => (r.id === reelId ? { ...r, poll: res.data! } : r)),
          );
          showToast('Vote recorded');
        } else {
          showToast(res.error?.message || 'Could not submit vote');
        }
      } finally {
        setVotingOptionId(null);
      }
    },
    [votingOptionId, showToast],
  );

  const handleToggleLike = useCallback(
    async (reelId: string) => {
      const target = reelsRef.current.find((r) => r.id === reelId);
      if (!target) return;

      const prevLiked = target.likedByMe;
      const prevCount = target.likeCount;
      const nextLiked = !prevLiked;
      const optimisticCount = nextLiked ? prevCount + 1 : Math.max(0, prevCount - 1);

      setReels((prev) =>
        prev.map((reel) =>
          reel.id === reelId
            ? { ...reel, likedByMe: nextLiked, likeCount: optimisticCount }
            : reel,
        ),
      );

      if (queryClient) {
        applyPostEngagementUpdate(queryClient, {
          postId: reelId,
          likedByMe: nextLiked,
          likeCount: optimisticCount,
        });
      }

      try {
        const res = nextLiked
          ? await api.posts.like(reelId)
          : await api.posts.unlike(reelId);

        if (res.success && res.data) {
          setReels((prev) =>
            prev.map((reel) =>
              reel.id === reelId
                ? {
                    ...reel,
                    likedByMe: res.data!.liked,
                    likeCount: res.data!.likeCount,
                  }
                : reel,
            ),
          );
          if (queryClient) {
            applyPostEngagementUpdate(queryClient, {
              postId: reelId,
              likedByMe: res.data.liked,
              likeCount: res.data.likeCount,
            });
          }
        } else if (res.error) {
          setReels((prev) =>
            prev.map((reel) =>
              reel.id === reelId
                ? { ...reel, likedByMe: prevLiked, likeCount: prevCount }
                : reel,
            ),
          );
          if (queryClient) {
            applyPostEngagementUpdate(queryClient, {
              postId: reelId,
              likedByMe: prevLiked,
              likeCount: prevCount,
            });
          }
          showToast(res.error.message || 'Could not update like');
        }
      } catch {
        setReels((prev) =>
          prev.map((reel) =>
            reel.id === reelId
              ? { ...reel, likedByMe: prevLiked, likeCount: prevCount }
              : reel,
          ),
        );
        if (queryClient) {
          applyPostEngagementUpdate(queryClient, {
            postId: reelId,
            likedByMe: prevLiked,
            likeCount: prevCount,
          });
        }
      }
    },
    [queryClient, showToast],
  );

  const handleDoubleTapLike = useCallback(
    async (reelId: string) => {
      setHeartBurstId(reelId);
      if (heartBurstTimerRef.current) clearTimeout(heartBurstTimerRef.current);
      heartBurstTimerRef.current = setTimeout(() => setHeartBurstId(null), 850);

      const target = reelsRef.current.find((r) => r.id === reelId);
      if (!target || target.likedByMe) return;

      const prevCount = target.likeCount;
      const optimisticCount = prevCount + 1;

      setReels((prev) =>
        prev.map((reel) =>
          reel.id === reelId
            ? { ...reel, likedByMe: true, likeCount: optimisticCount }
            : reel,
        ),
      );

      if (queryClient) {
        applyPostEngagementUpdate(queryClient, {
          postId: reelId,
          likedByMe: true,
          likeCount: optimisticCount,
        });
      }

      try {
        const res = await api.posts.like(reelId);
        if (res.success && res.data) {
          setReels((prev) =>
            prev.map((reel) =>
              reel.id === reelId
                ? {
                    ...reel,
                    likedByMe: res.data!.liked,
                    likeCount: res.data!.likeCount,
                  }
                : reel,
            ),
          );
          if (queryClient) {
            applyPostEngagementUpdate(queryClient, {
              postId: reelId,
              likedByMe: res.data.liked,
              likeCount: res.data.likeCount,
            });
          }
        } else if (res.error) {
          setReels((prev) =>
            prev.map((reel) =>
              reel.id === reelId
                ? { ...reel, likedByMe: false, likeCount: prevCount }
                : reel,
            ),
          );
          if (queryClient) {
            applyPostEngagementUpdate(queryClient, {
              postId: reelId,
              likedByMe: false,
              likeCount: prevCount,
            });
          }
        }
      } catch {
        setReels((prev) =>
          prev.map((reel) =>
            reel.id === reelId
              ? { ...reel, likedByMe: false, likeCount: prevCount }
              : reel,
          ),
        );
      }
    },
    [queryClient],
  );

  const handleViewportTap = useCallback(
    (reelId: string) => {
      const now = Date.now();
      if (now - lastTapRef.current < 260) {
        if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
        lastTapRef.current = 0;
        handleDoubleTapLike(reelId);
      } else {
        lastTapRef.current = now;
        singleTapTimerRef.current = setTimeout(() => {
          setIsPaused((prev) => !prev);
        }, 265);
      }
    },
    [handleDoubleTapLike]
  );

  const handleToggleFollow = useCallback(
    async (username: string) => {
      const target = reelsRef.current.find((r) => r.author.username === username);
      if (!target) return;
      const prevFollowing = target.author.isFollowing;
      const nextFollowingState = !prevFollowing;

      setReels((prev) =>
        prev.map((reel) =>
          reel.author.username === username
            ? { ...reel, author: { ...reel.author, isFollowing: nextFollowingState } }
            : reel,
        ),
      );

      try {
        const res = nextFollowingState
          ? await api.users.follow(username)
          : await api.users.unfollow(username);
        if (res.success) {
          showToast(
            res.data?.status === 'REQUESTED'
              ? `Follow request sent to @${username}`
              : nextFollowingState
                ? `Following @${username}`
                : `Unfollowed @${username}`,
          );
        } else {
          setReels((prev) =>
            prev.map((reel) =>
              reel.author.username === username
                ? { ...reel, author: { ...reel.author, isFollowing: prevFollowing } }
                : reel,
            ),
          );
          showToast(res.error?.message || 'Could not update follow');
        }
      } catch {
        setReels((prev) =>
          prev.map((reel) =>
            reel.author.username === username
              ? { ...reel, author: { ...reel.author, isFollowing: prevFollowing } }
              : reel,
          ),
        );
        showToast('Could not update follow');
      }
    },
    [showToast]
  );

  const handleToggleSave = useCallback(
    async (reelId: string) => {
      const target = reelsRef.current.find((r) => r.id === reelId);
      if (!target) return;
      const prevSaved = target.savedByMe;
      const nextSaved = !prevSaved;

      setReels((prev) =>
        prev.map((reel) => (reel.id === reelId ? { ...reel, savedByMe: nextSaved } : reel)),
      );

      try {
        const res = nextSaved ? await api.posts.save(reelId) : await api.posts.unsave(reelId);
        if (res.success) {
          showToast(nextSaved ? 'Saved to bookmarks' : 'Removed from bookmarks');
          if (queryClient) {
            void queryClient.invalidateQueries({ queryKey: ['post-detail', reelId] });
          }
        } else {
          setReels((prev) =>
            prev.map((reel) => (reel.id === reelId ? { ...reel, savedByMe: prevSaved } : reel)),
          );
          showToast(res.error?.message || 'Could not update bookmark');
        }
      } catch {
        setReels((prev) =>
          prev.map((reel) => (reel.id === reelId ? { ...reel, savedByMe: prevSaved } : reel)),
        );
        showToast('Could not update bookmark');
      }
    },
    [queryClient, showToast]
  );

  const handleCopyLink = useCallback(
    async (reel: ReelItem) => {
      const url =
        typeof window !== 'undefined' ? `${window.location.origin}/reels?id=${reel.id}` : '';
      try {
        if (typeof window !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(url || window.location.href);
        }
        showToast(`Link for @${reel.author.username}'s reel copied`);
      } catch {
        showToast('Share link ready');
      }
    },
    [showToast]
  );

  const handleShare = useCallback((reel: ReelItem) => {
    setSharingReel(reel);
  }, []);

  const handleHideReel = useCallback(
    (reelId: string) => {
      setReels((prev) => {
        const filtered = prev.filter((r) => r.id !== reelId);
        if (activeIndex >= filtered.length && filtered.length > 0) {
          setActiveIndex(filtered.length - 1);
        }
        return filtered;
      });
      setMenuReel(null);
      showToast("We'll show fewer reels like this");
      api.posts.notInterested(reelId).catch(() => {});
    },
    [activeIndex, showToast]
  );

  // Load persisted comments from backend whenever a reel's comments panel opens
  useEffect(() => {
    if (!activeCommentReelId) return;
    let cancelled = false;
    api.posts
      .getComments(activeCommentReelId, { limit: 30, order: 'desc' })
      .then((res) => {
        if (cancelled || !res.success || !res.data) return;
        const mapped: ReelComment[] = res.data.items.map((c) => ({
          id: c.id,
          user: c.author.username,
          avatarUrl: c.author.avatarUrl ?? undefined,
          text: c.text,
          timeAgo: formatRelativeTime(c.createdAt),
        }));
        setReels((prev) =>
          prev.map((reel) =>
            reel.id === activeCommentReelId
              ? { ...reel, comments: mapped }
              : reel,
          ),
        );
      })
      .catch(() => {
        // Keep existing comments if offline/unavailable
      });
    return () => {
      cancelled = true;
    };
  }, [activeCommentReelId]);

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentInput.trim();
    if (!trimmed || !activeCommentReel || isSubmittingComment) return;

    const reelId = activeCommentReel.id;
    const prevCount = activeCommentReel.commentCount;
    const optimisticCount = prevCount + 1;
    const tempId = `rc-${Date.now()}`;
    const optimisticComment: ReelComment = {
      id: tempId,
      user: 'you',
      text: trimmed,
      timeAgo: 'Just now',
    };

    setIsSubmittingComment(true);
    setReels((prev) =>
      prev.map((reel) =>
        reel.id === reelId
          ? {
              ...reel,
              comments: [optimisticComment, ...reel.comments],
              commentCount: optimisticCount,
            }
          : reel,
      ),
    );
    setCommentInput('');

    if (queryClient) {
      applyPostEngagementUpdate(queryClient, {
        postId: reelId,
        commentCount: optimisticCount,
      });
    }

    try {
      const res = await api.posts.addComment(reelId, { text: trimmed });
      if (res.success && res.data) {
        const persisted: ReelComment = {
          id: res.data.id,
          user: res.data.author.username,
          avatarUrl: res.data.author.avatarUrl ?? undefined,
          text: res.data.text,
          timeAgo: formatRelativeTime(res.data.createdAt),
        };
        setReels((prev) =>
          prev.map((reel) =>
            reel.id === reelId
              ? {
                  ...reel,
                  comments: reel.comments.map((c) => (c.id === tempId ? persisted : c)),
                }
              : reel,
          ),
        );
        if (queryClient) {
          void queryClient.invalidateQueries({ queryKey: ['post-comments', reelId] });
          void queryClient.invalidateQueries({ queryKey: ['post-detail', reelId] });
        }
        showToast('Comment posted');
      } else if (res.error) {
        setReels((prev) =>
          prev.map((reel) =>
            reel.id === reelId
              ? {
                  ...reel,
                  comments: reel.comments.filter((c) => c.id !== tempId),
                  commentCount: prevCount,
                }
              : reel,
          ),
        );
        setCommentInput(trimmed);
        if (queryClient) {
          applyPostEngagementUpdate(queryClient, {
            postId: reelId,
            commentCount: prevCount,
          });
        }
        showToast(res.error.message || 'Could not post comment');
      }
    } catch {
      setReels((prev) =>
        prev.map((reel) =>
          reel.id === reelId
            ? {
                ...reel,
                comments: reel.comments.filter((c) => c.id !== tempId),
                commentCount: prevCount,
              }
            : reel,
        ),
      );
      setCommentInput(trimmed);
      if (queryClient) {
        applyPostEngagementUpdate(queryClient, {
          postId: reelId,
          commentCount: prevCount,
        });
      }
      showToast('Could not post comment');
    } finally {
      setIsSubmittingComment(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row items-center justify-center gap-0 md:gap-5 xl:gap-6 bg-black md:bg-slate-50 relative select-none overflow-hidden h-[calc(100dvh_-_56px_-_env(safe-area-inset-bottom,0px))] md:h-[100dvh] md:py-5 md:px-6">
      {/* Toast Notification */}
      {toastMessage && <ToastBanner message={toastMessage} />}

      {/* Main 9:16 Vertical Reel Container */}
      <div className="relative w-full flex-1 min-h-0 md:flex-none md:aspect-[9/16] md:h-[min(852px,calc(100dvh_-_2.5rem))] md:w-auto md:max-w-[calc(100%-4.5rem)] xl:max-w-[460px] md:rounded-[28px] lg:rounded-[32px] md:border md:border-slate-200/80 md:shadow-phone overflow-hidden bg-black flex flex-col shrink-0">
        {/* Top Pinned Overlay Header */}
        <header className="absolute top-0 inset-x-0 z-20 px-3.5 xs:px-5 pt-3 xs:pt-3.5 pb-6 flex items-center justify-between bg-gradient-to-b from-black/55 via-black/20 to-transparent pointer-events-none">
          <h1 className="text-xl xs:text-[22px] font-bold text-white tracking-tight pointer-events-auto drop-shadow-xs">
            Reels
          </h1>

          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={() => {
                setIsMuted((prev) => !prev);
                showToast(isMuted ? 'Audio unmuted' : 'Audio muted');
              }}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="w-10 h-10 xs:w-11 xs:h-11 rounded-full bg-black/30 hover:bg-black/45 backdrop-blur-sm text-white flex items-center justify-center active:scale-95 transition-all"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <Link
              href="/create?tab=reels"
              aria-label="Create new reel"
              className="w-10 h-10 xs:w-11 xs:h-11 rounded-full bg-black/30 hover:bg-black/45 backdrop-blur-sm text-white flex items-center justify-center active:scale-95 transition-all"
            >
              <Camera className="w-5 h-5 stroke-[2]" />
            </Link>
          </div>
        </header>

        {/* Non-blocking fetch error banner with retry when fallback/existing reels are shown */}
        {reels.length > 0 && fetchError && (
          <div
            role="status"
            aria-live="polite"
            className="absolute top-16 inset-x-3.5 z-30 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/70 backdrop-blur-md border border-white/15 text-white text-xs shadow-lg"
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">{fetchError}</span>
            </span>
            <button
              type="button"
              onClick={() => fetchReels('refresh')}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-50 font-semibold shrink-0 transition-colors"
            >
              <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Scroll-Snap Vertical Feed */}
        {reels.length > 0 ? (
          <div
            ref={scrollerRef}
            onScroll={handleScroll}
            aria-label="Reels vertical feed"
            className="absolute inset-0 w-full h-full overflow-y-auto snap-y snap-mandatory no-scrollbar scroll-smooth"
          >
            {reels.map((reel, idx) => {
              const isCurrent = idx === activeIndex;
              const isExpanded = Boolean(expandedCaptions[reel.id]);

              return (
                <article
                  key={reel.id}
                  aria-label={`Reel by @${reel.author.username}`}
                  className="relative w-full h-full snap-start snap-always shrink-0 overflow-hidden bg-slate-950"
                >
                  {/* Media Layer (Tap to Play/Pause, Double-Tap to Like) */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => handleViewportTap(reel.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleViewportTap(reel.id);
                    }}
                    aria-label={isPaused ? 'Resume reel' : 'Pause reel'}
                    className="absolute inset-0 cursor-pointer focus:outline-none"
                  >
                    {reel.mediaUrl ? (
                      reel.mediaType === 'video' ? (
                        <ReelVideo
                          reelId={reel.id}
                          src={resolveMediaUrl(reel.mediaUrl)}
                          muted={isCurrent && !reel.audioUrl ? isMuted : true}
                          preload={Math.abs(idx - activeIndex) <= 1 ? 'metadata' : 'none'}
                          registerVideo={registerVideo}
                          attachTelemetry={attachTelemetryForReel}
                        />
                      ) : (
                        <AppImage
                          src={reel.mediaUrl}
                          alt={reel.mediaAlt}
                          priority={idx === 0}
                          showSkeleton
                          objectFit="cover"
                          wrapperClassName="w-full h-full"
                          className={`w-full h-full object-cover transition-transform duration-700 ${
                            isCurrent && !isPaused ? 'scale-[1.015]' : 'scale-100'
                          }`}
                        />
                      )
                    ) : (
                      <div
                        className="w-full h-full flex items-center justify-center p-8 text-center"
                        style={{
                          background:
                            reel.background?.value ||
                            'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                        }}
                      >
                        {!reel.poll && reel.caption && (
                          <p className="text-2xl font-extrabold text-white leading-snug drop-shadow-md break-words max-w-xs">
                            {reel.caption}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Interactive Poll Overlay (Poll-Only or Media+Poll Reel) */}
                  {reel.poll && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute inset-x-3 xs:inset-x-6 top-1/2 -translate-y-1/2 z-20 max-h-[55%] overflow-y-auto no-scrollbar bg-white/95 backdrop-blur-md rounded-2xl p-3.5 xs:p-4 shadow-2xl space-y-2.5 text-slate-900"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-sm">
                        <BarChart2 className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>{reel.poll.question}</span>
                      </div>
                      <div className="space-y-2">
                        {reel.poll.options.map((opt) => {
                          const total = reel.poll!.totalVotes;
                          const pct = total > 0 ? Math.round((opt.voteCount / total) * 100) : 0;
                          const isSelected = reel.poll!.userVotedOptionId === opt.id;
                          const hasVoted = Boolean(reel.poll!.userVotedOptionId);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={isSelected || votingOptionId !== null}
                              onClick={() => handleVoteReelPoll(reel.id, opt.id)}
                              aria-label={
                                hasVoted
                                  ? `Poll option ${opt.text}: ${pct}% (${opt.voteCount} votes)${
                                      isSelected ? ', selected' : ', click to change vote'
                                    }`
                                  : `Vote for ${opt.text}`
                              }
                              className={`relative w-full text-left rounded-xl border px-3 py-2 text-xs font-medium overflow-hidden transition ${
                                isSelected
                                  ? 'border-blue-500 bg-blue-50/60 text-blue-700 font-semibold'
                                  : 'border-slate-200 bg-white hover:border-blue-400 text-slate-800'
                              }`}
                            >
                              {hasVoted && (
                                <span
                                  className={`absolute inset-y-0 left-0 ${
                                    isSelected ? 'bg-blue-500/15' : 'bg-slate-200/50'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              )}
                              <span className="relative z-10 flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5">
                                  {isSelected && <Check className="w-3.5 h-3.5 text-blue-600" />}
                                  {opt.text}
                                </span>
                                {hasVoted && <span className="text-slate-600">{pct}%</span>}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {reel.poll.totalVotes} {reel.poll.totalVotes === 1 ? 'vote' : 'votes'}
                      </p>
                    </div>
                  )}

                  {/* Bottom Gradient Scrim */}
                  <div className="absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />

                  {/* Centered Pause Indicator */}
                  {isCurrent && isPaused && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
                      <div className="w-16 h-16 rounded-full bg-black/45 backdrop-blur-md border border-white/15 flex items-center justify-center text-white animate-in zoom-in-95 duration-150">
                        <Play className="w-7 h-7 fill-white ml-0.5" />
                      </div>
                    </div>
                  )}

                  {/* Double-Tap Heart Burst Animation */}
                  {heartBurstId === reel.id && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                      <Heart className="w-24 h-24 text-white fill-rose-500 drop-shadow-2xl animate-ping" />
                    </div>
                  )}

                  {/* Right Vertical Action Rail */}
                  <div className="absolute right-2.5 xs:right-3 bottom-4 xs:bottom-5 z-20 flex flex-col items-center gap-3 xs:gap-4">
                    {/* Like */}
                    <button
                      type="button"
                      onClick={() => handleToggleLike(reel.id)}
                      aria-label={reel.likedByMe ? 'Unlike reel' : 'Like reel'}
                      aria-pressed={reel.likedByMe}
                      className="min-w-[40px] min-h-[40px] xs:min-w-[44px] xs:min-h-[44px] flex flex-col items-center justify-center gap-1 text-white active:scale-90 transition-transform"
                    >
                      <Heart
                        className={`w-6 h-6 xs:w-7 xs:h-7 drop-shadow-sm transition-colors ${
                          reel.likedByMe
                            ? 'fill-rose-500 text-rose-500'
                            : 'text-white stroke-[2]'
                        }`}
                      />
                      <span className="text-[11px] xs:text-xs font-semibold tabular-nums drop-shadow-xs">
                        {formatReelCount(reel.likeCount)}
                      </span>
                    </button>

                    {/* Comment */}
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCommentReelId(reel.id);
                        setCommentInput('');
                      }}
                      aria-label={`Comments (${reel.commentCount})`}
                      className="min-w-[40px] min-h-[40px] xs:min-w-[44px] xs:min-h-[44px] flex flex-col items-center justify-center gap-1 text-white active:scale-90 transition-transform"
                    >
                      <MessageCircle className="w-6 h-6 xs:w-7 xs:h-7 stroke-[2] drop-shadow-sm" />
                      <span className="text-[11px] xs:text-xs font-semibold tabular-nums drop-shadow-xs">
                        {formatReelCount(reel.commentCount)}
                      </span>
                    </button>

                    {/* Share */}
                    <button
                      type="button"
                      onClick={() => handleShare(reel)}
                      aria-label="Share reel"
                      className="min-w-[40px] min-h-[40px] xs:min-w-[44px] xs:min-h-[44px] flex flex-col items-center justify-center gap-1 text-white active:scale-90 transition-transform"
                    >
                      <Send className="w-6 h-6 xs:w-[26px] xs:h-[26px] stroke-[2] drop-shadow-sm" />
                    </button>

                    {/* More Options */}
                    <button
                      type="button"
                      onClick={() => setMenuReel(reel)}
                      aria-label="More reel options"
                      className="min-w-[40px] min-h-[40px] xs:min-w-[44px] xs:min-h-[44px] flex items-center justify-center text-white active:scale-90 transition-transform"
                    >
                      <MoreHorizontal className="w-6 h-6" />
                    </button>

                    {/* Audio Cover Art */}
                    <button
                      type="button"
                      onClick={() => showToast(`Playing ${reel.audioTitle}`)}
                      aria-label={`Audio: ${reel.audioTitle}`}
                      className="w-7 h-7 rounded-md border-[1.5px] border-white overflow-hidden shadow-md active:scale-95 transition-transform"
                    >
                      <AppImage
                        src={reel.audioCoverUrl}
                        alt={reel.audioTitle}
                        width={28}
                        height={28}
                        showSkeleton={false}
                        objectFit="cover"
                        className="w-full h-full object-cover"
                        fallback={<div className="w-full h-full bg-slate-700" />}
                      />
                    </button>
                  </div>

                  {/* Bottom-Left Creator, Follow, Caption & Audio Metadata */}
                  <div className="absolute left-3.5 xs:left-4 right-14 xs:right-16 bottom-4 xs:bottom-5 z-20 flex flex-col gap-1.5 xs:gap-2 text-white">
                    {/* Author Row */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Link
                        href={`/profile/${encodeURIComponent(reel.author.username || reel.author.id || '')}`}
                        className="w-8 h-8 rounded-full border border-white/75 overflow-hidden shrink-0 bg-slate-800"
                      >
                        <UserAvatar
                          src={reel.author.avatarUrl}
                          name={reel.author.displayName || reel.author.username}
                          alt={reel.author.displayName || reel.author.username}
                          size={32}
                          fallbackClassName="text-[11px] bg-slate-700 text-white"
                        />
                      </Link>

                      <Link
                        href={`/profile/${encodeURIComponent(reel.author.username || reel.author.id || '')}`}
                        className="flex items-center gap-1 text-sm font-semibold text-white hover:underline truncate"
                      >
                        <span className="truncate">
                          {reel.author.username && reel.author.username !== reel.author.id
                            ? reel.author.username
                            : reel.author.displayName || 'User'}
                        </span>
                        {reel.author.isVerified && (
                          <VerifiedBadge className="w-3.5 h-3.5 text-sky-400" />
                        )}
                      </Link>

                      <button
                        type="button"
                        onClick={() => handleToggleFollow(reel.author.username)}
                        aria-pressed={reel.author.isFollowing}
                        className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border transition-all active:scale-95 shrink-0 ${
                          reel.author.isFollowing
                            ? 'bg-white/20 border-white/50 text-white'
                            : 'bg-black/15 border-white/75 text-white hover:bg-white/15'
                        }`}
                      >
                        {reel.author.isFollowing ? 'Following' : 'Follow'}
                      </button>
                    </div>

                    {/* Caption with expandable ...more */}
                    <div className="text-xs xs:text-[13px] leading-snug text-white/95">
                      <p className={isExpanded ? '' : 'line-clamp-1'}>
                        {reel.caption}
                      </p>
                      {reel.caption.length > 44 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCaptions((prev) => ({
                              ...prev,
                              [reel.id]: !isExpanded,
                            }))
                          }
                          className="text-xs font-medium text-white/70 hover:text-white mt-0.5"
                        >
                          {isExpanded ? 'less' : '...more'}
                        </button>
                      )}
                    </div>

                    {/* Audio Ticker Row */}
                    <button
                      type="button"
                      onClick={() => showToast(`Audio: ${reel.audioTitle}`)}
                      className="flex items-center gap-1.5 text-xs font-medium text-white/95 w-fit max-w-full hover:opacity-85 transition-opacity"
                    >
                      <Music className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{reel.audioTitle}</span>
                    </button>
                  </div>

                  {/* Playback Scrubber Track */}
                  <div className="absolute bottom-0 inset-x-0 h-[2px] bg-white/25 z-20">
                    <div
                      className="h-full bg-white transition-all duration-100"
                      style={{ width: `${isCurrent ? progress : 0}%` }}
                    />
                  </div>
                </article>
              );
            })}

            {hasExhaustionSlide && exhaustion && (
              <section
                aria-label="Reels exhaustion status"
                className="relative w-full h-full snap-start snap-always shrink-0 overflow-hidden bg-slate-950"
              >
                <FeedExhaustionBanner
                  variant="reels"
                  exhaustion={exhaustion}
                  isContinuing={isContinuingRemaining}
                  continueError={continueError}
                  onContinueRemaining={handleContinueRemainingReels}
                />
              </section>
            )}
          </div>
        ) : isLoadingInitial ? (
          <SectionLoader
            label="Loading reels..."
            size="lg"
            tone="white"
            className="flex-1 text-white/80"
          />
        ) : fetchError ? (
          <div
            role="alert"
            className="flex-1 flex flex-col items-center justify-center text-center px-6 text-white"
          >
            <AlertCircle className="w-8 h-8 text-amber-400 mb-3" />
            <p className="text-sm font-semibold">Couldn&apos;t load reels</p>
            <p className="text-xs text-slate-400 mt-1 mb-4 max-w-xs">{fetchError}</p>
            <button
              type="button"
              onClick={() => fetchReels('refresh')}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Try again</span>
            </button>
          </div>
        ) : hasExhaustionSlide && exhaustion ? (
          <div className="flex-1 w-full h-full">
            <FeedExhaustionBanner
              variant="reels"
              exhaustion={exhaustion}
              isContinuing={isContinuingRemaining}
              continueError={continueError}
              onContinueRemaining={handleContinueRemainingReels}
            />
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-6 text-white">
            <p className="text-sm font-semibold">No more reels right now</p>
            <p className="text-xs text-slate-400 mt-1 mb-4">
              Reload the feed to watch curated creator reels again.
            </p>
            <button
              type="button"
              onClick={() => {
                setReels(initialReels);
                setActiveIndex(0);
                setFetchError(null);
              }}
              className="px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white transition-colors"
            >
              Reset Reels Feed
            </button>
          </div>
        )}
      </div>

      {/* Desktop Prev / Next Reel Controls (Light Shell Consistent) */}
      {totalSlides > 1 && (
        <div className="hidden md:flex flex-col items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => scrollToReel(activeIndex - 1)}
            disabled={activeIndex === 0}
            aria-label="Previous reel"
            className="w-11 h-11 rounded-full bg-white hover:bg-slate-100 border border-slate-200/80 text-slate-700 shadow-xs flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none transition-all active:scale-95"
          >
            <ChevronUp className="w-5 h-5" />
          </button>

          <div className="text-[11px] font-semibold text-slate-500 text-center tabular-nums">
            {Math.min(activeIndex + 1, reels.length)}/{reels.length}
          </div>

          <button
            type="button"
            onClick={() => scrollToReel(activeIndex + 1)}
            disabled={activeIndex >= totalSlides - 1}
            aria-label="Next reel"
            className="w-11 h-11 rounded-full bg-white hover:bg-slate-100 border border-slate-200/80 text-slate-700 shadow-xs flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none transition-all active:scale-95"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Docked Comments Panel on Desktop (xl+) */}
      {isDesktopXl && activeCommentReel && (
        <aside
          aria-label="Reel comments"
          className="w-[360px] xl:w-[380px] h-[min(852px,calc(100dvh-2.5rem))] bg-white rounded-3xl border border-slate-200/80 shadow-card p-5 flex flex-col shrink-0 animate-in fade-in slide-in-from-right-4 duration-200"
        >
          <CommentsPanelContent
            activeCommentReel={activeCommentReel}
            commentInput={commentInput}
            onCommentInputChange={setCommentInput}
            onSubmit={handleAddComment}
            onClose={() => setActiveCommentReelId(null)}
            isDocked
          />
        </aside>
      )}

      {/* Comments Drawer / Modal (<xl) */}
      {!isDesktopXl && (
        <ResponsiveDialog
          isOpen={Boolean(activeCommentReel)}
          onClose={() => setActiveCommentReelId(null)}
          maxWidth="md"
          ariaLabel="Reel comments"
          className="p-4 xs:p-5"
        >
          <CommentsPanelContent
            activeCommentReel={activeCommentReel}
            commentInput={commentInput}
            onCommentInputChange={setCommentInput}
            onSubmit={handleAddComment}
            onClose={() => setActiveCommentReelId(null)}
          />
        </ResponsiveDialog>
      )}

      {/* More Options Sheet */}
      <ResponsiveDialog
        isOpen={Boolean(menuReel)}
        onClose={() => setMenuReel(null)}
        maxWidth="xs"
        ariaLabel="Reel options"
        className="p-4"
      >
        <div className="w-12 h-1 bg-slate-300 rounded-full mx-auto mb-3 md:hidden" />
        {menuReel && (
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => {
                handleToggleSave(menuReel.id);
                setMenuReel(null);
              }}
              className="w-full px-3 py-3 rounded-xl hover:bg-slate-50 flex items-center gap-3 text-sm font-medium text-slate-800 transition-colors text-left"
            >
              <Bookmark
                className={`w-4 h-4 ${menuReel.savedByMe ? 'fill-blue-600 text-blue-600' : 'text-slate-600'}`}
              />
              <span>{menuReel.savedByMe ? 'Remove from saved' : 'Save reel'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                handleCopyLink(menuReel);
                setMenuReel(null);
              }}
              className="w-full px-3 py-3 rounded-xl hover:bg-slate-50 flex items-center gap-3 text-sm font-medium text-slate-800 transition-colors text-left"
            >
              <Link2 className="w-4 h-4 text-slate-600" />
              <span>Copy link</span>
            </button>

            <button
              type="button"
              onClick={() => handleHideReel(menuReel.id)}
              className="w-full px-3 py-3 rounded-xl hover:bg-slate-50 flex items-center gap-3 text-sm font-medium text-slate-800 transition-colors text-left"
            >
              <EyeOff className="w-4 h-4 text-slate-600" />
              <span>Not interested</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const target = menuReel;
                setMenuReel(null);
                setReportingReel(target);
              }}
              className="w-full px-3 py-3 rounded-xl hover:bg-red-50 flex items-center gap-3 text-sm font-semibold text-red-600 transition-colors text-left"
            >
              <Flag className="w-4 h-4" />
              <span>Report</span>
            </button>
          </div>
        )}
      </ResponsiveDialog>

      {/* Report Bottom Sheet */}
      <ReportBottomSheet
        post={reportingReel ? reelToPostStub(reportingReel) : null}
        isOpen={Boolean(reportingReel)}
        onClose={() => setReportingReel(null)}
        onSubmit={() => {
          showToast('Report submitted. Thank you for your feedback.');
        }}
      />

      <ShareToChatSheet
        post={sharingReel ? reelToPostStub(sharingReel) : null}
        isOpen={Boolean(sharingReel)}
        onClose={() => setSharingReel(null)}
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
