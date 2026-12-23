'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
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
} from 'lucide-react';
import {
  SocketEvents,
  type FeedTab,
  type FeedTypeFilter,
  type LiveCommentDto,
  type LiveSessionDto,
} from '@social/types';
import { useAuth } from '@/providers/auth-provider';
import { useSocket } from '@/providers/socket-provider';
import { SearchBar } from '@/components/search-bar';
import type { UserStoryGroup } from '@/lib/stories-data';
import { api } from '@/lib/api-client';
import { subscribeToLiveKitRoom } from '@/lib/livekit-browser';
import { PostCard } from '@/components/post-card';
import {
  mapCommentDtoToItem,
  mapFeedPostToUiPost,
  type Post,
  type CommentItem,
} from '@/types/post';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { ToastBanner } from '@/components/ui/toast-banner';

const ReportBottomSheet = dynamic(
  () => import('@/components/report-bottom-sheet').then((m) => m.ReportBottomSheet),
  { ssr: false },
);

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

  const [animatingHeartPostId, setAnimatingHeartPostId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeCommentPostId, setActiveCommentPostId] = useState<string | null>(null);
  const [isLoadingComments, setIsLoadingComments] = useState<boolean>(false);
  const [commentInput, setCommentInput] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState<boolean>(false);
  const [reportingPost, setReportingPost] = useState<Post | null>(null);
  const [visibleVideoIds, setVisibleVideoIds] = useState<Record<string, boolean>>({});
  const [activeLives, setActiveLives] = useState<LiveSessionDto[]>([]);
  const [selectedLive, setSelectedLive] = useState<LiveSessionDto | null>(null);
  const [liveComments, setLiveComments] = useState<LiveCommentDto[]>([]);
  const [liveCommentInput, setLiveCommentInput] = useState('');
  const [isSendingLiveComment, setIsSendingLiveComment] = useState(false);
  const [isLiveVideoReady, setIsLiveVideoReady] = useState(false);

  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
              avatarUrl: g.avatarUrl || '/images/default-avatar.png',
              isVerified: g.isVerified,
              image: g.image || g.stories[0]?.mediaUrl || '/images/default-avatar.png',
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
    };

    const handleLiveEnded = (payload: { id?: string }) => {
      if (!payload?.id) return;
      setActiveLives((prev) => prev.filter((l) => l.id !== payload.id));
      setSelectedLive((curr) => (curr?.id === payload.id ? null : curr));
    };

    socket.on(SocketEvents.LIVE_STARTED, handleLiveStarted);
    socket.on(SocketEvents.LIVE_ENDED, handleLiveEnded);
    return () => {
      socket.off(SocketEvents.LIVE_STARTED, handleLiveStarted);
      socket.off(SocketEvents.LIVE_ENDED, handleLiveEnded);
    };
  }, [socket]);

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
          if (!cancelled && res.success && res.data?.livekitUrl && res.data?.token) {
            livekitRoom = await subscribeToLiveKitRoom({
              url: res.data.livekitUrl,
              token: res.data.token,
              videoEl: liveVideoRef.current,
              onTrackReady: () => {
                if (!cancelled) setIsLiveVideoReady(true);
              },
            });
          }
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
          setFeedError(null);
          setNextCursor(undefined);
          setHasMore(false);
          setIsLoadingFeed(false);
        }
        return;
      }

      if (opts.reset) {
        setIsLoadingFeed(true);
        setFeedError(null);
      } else {
        setIsLoadingMore(true);
      }

      const res = await api.feed.getFeed({
        tab: activeTab,
        type: typeFilter,
        cursor: opts.cursor,
        limit: 15,
      });

      if (res.success && res.data) {
        const mapped = res.data.items.map((dto) => mapFeedPostToUiPost(dto, user?.id));
        setPosts((prev) => {
          if (opts.reset) return mapped;
          const existingIds = new Set(prev.map((p) => p.id));
          return [...prev, ...mapped.filter((p) => !existingIds.has(p.id))];
        });
        setNextCursor(res.data.nextCursor);
        setHasMore(Boolean(res.data.hasMore));
        setFeedError(null);
      } else if (opts.reset) {
        setFeedError(res.error?.message || 'Unable to load your feed right now.');
      } else {
        showToast(res.error?.message || 'Failed to load more posts');
      }

      setIsLoadingFeed(false);
      setIsLoadingMore(false);
    },
    [activeTab, typeFilter, user, showToast],
  );

  // Refetch feed whenever tab, type filter, or auth status changes
  useEffect(() => {
    if (activeTab === 'following' && isLoading) {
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
  }, [activeTab, typeFilter, user?.id, isLoading, fetchFeedPage]);

  // Infinite scroll trigger
  useEffect(() => {
    if (!hasMore || !nextCursor || isLoadingMore || isLoadingFeed || feedError) return;
    const target = loadMoreRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchFeedPage({ reset: false, cursor: nextCursor });
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, nextCursor, isLoadingMore, isLoadingFeed, feedError, fetchFeedPage]);

  const handleVideoVisibilityChange = useCallback((postId: string, isVisible: boolean) => {
    setVisibleVideoIds((prev) => {
      if (Boolean(prev[postId]) === isVisible) return prev;
      return { ...prev, [postId]: isVisible };
    });
  }, []);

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
      const target = posts.find((p) => p.id === postId);
      if (!target) return;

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
      } else {
        setPosts((prev) =>
          prev.map((post) =>
            post.id === postId ? { ...post, likedByMe: wasLiked, likeCount: prevCount } : post,
          ),
        );
        showToast(res.error?.message || 'Could not update like');
      }
    },
    [posts, requireAuth, showToast],
  );

  const handleDoubleTap = useCallback(
    async (postId: string) => {
      setAnimatingHeartPostId(postId);
      setTimeout(() => setAnimatingHeartPostId(null), 900);

      if (!user) return;
      const target = posts.find((p) => p.id === postId);
      if (!target || target.likedByMe) return;

      const prevCount = target.likeCount;
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? { ...post, likedByMe: true, likeCount: prevCount + 1 }
            : post,
        ),
      );

      const res = await api.posts.like(postId);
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
            post.id === postId ? { ...post, likedByMe: false, likeCount: prevCount } : post,
          ),
        );
      }
    },
    [posts, user],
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
    async (post: Post) => {
      const url =
        typeof window !== 'undefined'
          ? `${window.location.origin}/profile/${post.author.username}`
          : '';
      if (typeof window !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(url || window.location.href);
        showToast(`Link for @${post.author.username}'s post copied`);
      } else {
        showToast('Share link ready');
      }
    },
    [showToast],
  );

  const handleToggleFollow = useCallback(
    async (username: string) => {
      if (!requireAuth('follow creators')) return;
      const targetPost = posts.find((p) => p.author.username === username);
      if (!targetPost) return;

      const wasFollowing = targetPost.author.isFollowing;
      const nextFollowing = !wasFollowing;

      setPosts((prev) =>
        prev.map((post) =>
          post.author.username === username
            ? { ...post, author: { ...post.author, isFollowing: nextFollowing } }
            : post,
        ),
      );

      const res = nextFollowing
        ? await api.users.follow(username)
        : await api.users.unfollow(username);

      if (res.success && res.data) {
        const confirmed = res.data.relationship.isFollowing;
        setPosts((prev) =>
          prev.map((post) =>
            post.author.username === username
              ? { ...post, author: { ...post.author, isFollowing: confirmed } }
              : post,
          ),
        );
        showToast(confirmed ? `Followed @${username}` : `Unfollowed @${username}`);
      } else {
        setPosts((prev) =>
          prev.map((post) =>
            post.author.username === username
              ? { ...post, author: { ...post.author, isFollowing: wasFollowing } }
              : post,
          ),
        );
        showToast(res.error?.message || 'Could not update follow status');
      }
    },
    [posts, requireAuth, showToast],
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

  const handleOpenComments = useCallback(async (post: Post) => {
    setActiveCommentPostId(post.id);
    setCommentInput('');
    setIsLoadingComments(true);

    const res = await api.posts.getComments(post.id, { limit: 30 });
    if (res.success && res.data) {
      const mappedComments = res.data.items.map(mapCommentDtoToItem);
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, comments: mappedComments } : p)),
      );
    }
    setIsLoadingComments(false);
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
        setPosts((prev) => prev.filter((p) => p.id !== postId));
        showToast('Post deleted');
      } else {
        showToast(res.error?.message || 'Failed to delete post');
      }
    },
    [requireAuth, showToast],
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
    setIsSubmittingComment(true);
    const res = await api.posts.addComment(activeCommentPost.id, { text });
    setIsSubmittingComment(false);

    if (res.success && res.data) {
      const created: CommentItem = mapCommentDtoToItem(res.data);
      setPosts((prev) =>
        prev.map((post) =>
          post.id === activeCommentPost.id
            ? {
                ...post,
                comments: [...post.comments, created],
                commentCount: post.commentCount + 1,
              }
            : post,
        ),
      );
      setCommentInput('');
      showToast('Comment posted');
    } else {
      showToast(res.error?.message || 'Failed to post comment');
    }
  };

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
            {user.avatarUrl ? (
              <Image
                src={user.avatarUrl}
                alt={user.name || user.username || 'Profile'}
                width={32}
                height={32}
                sizes="32px"
                quality={75}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xs font-bold text-blue-600 uppercase">
                {(user.name || user.username || 'U').charAt(0)}
              </span>
            )}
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
                    <Image
                      src={live.host.avatarUrl || '/images/default-avatar.png'}
                      alt={live.host.username}
                      width={28}
                      height={28}
                      sizes="28px"
                      className="w-full h-full object-cover"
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
                  <div className="w-[46px] h-[58px] md:w-[54px] md:h-[68px] rounded-[13px] md:rounded-2xl border-2 border-blue-500 overflow-hidden shadow-xs group-hover:scale-105 group-active:scale-95 transition-transform shrink-0">
                    <Image
                      src={story.image}
                      alt={story.username}
                      width={54}
                      height={68}
                      sizes="54px"
                      quality={75}
                      loading={index < 6 ? 'eager' : 'lazy'}
                      className="w-full h-full object-cover block"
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
                {displayedPosts.map((post, index) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    isPriority={index === 0}
                    animatingHeart={animatingHeartPostId === post.id}
                    isVideoActive={activeVideoPostId === post.id}
                    onVideoVisibilityChange={handleVideoVisibilityChange}
                    onToggleLike={handleToggleLike}
                    onDoubleTap={handleDoubleTap}
                    onToggleSave={handleToggleSave}
                    onShare={handleShare}
                    onToggleFollow={handleToggleFollow}
                    onOpenComments={handleOpenComments}
                    onSearchTag={(tag) => setSearchQuery(tag)}
                    onReport={handleReport}
                    onRemove={handleRemovePost}
                    onDeletePost={handleDeletePost}
                    onVotePoll={handleVotePoll}
                  />
                ))}

                {/* Infinite Scroll Sentinel / Footer */}
                <div ref={loadMoreRef} className="py-6 text-center text-xs text-slate-400">
                  {isLoadingMore ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                      Loading more posts...
                    </span>
                  ) : hasMore ? (
                    <button
                      type="button"
                      onClick={() => nextCursor && fetchFeedPage({ reset: false, cursor: nextCursor })}
                      className="text-blue-600 font-semibold hover:underline"
                    >
                      Load more
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-blue-500" />
                      You&apos;ve viewed all {displayedPosts.length} posts!
                    </span>
                  )}
                </div>
              </>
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
                    href="/create"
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
                {user.avatarUrl ? (
                  <Image
                    src={user.avatarUrl}
                    alt={user.name || user.username || 'Profile'}
                    width={44}
                    height={44}
                    sizes="44px"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-sm font-bold text-blue-600 uppercase">
                    {(user.name || user.username || 'U').charAt(0)}
                  </span>
                )}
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
                    <div className="w-9 h-9 rounded-full ring-2 ring-blue-500 overflow-hidden shrink-0">
                      <Image
                        src={story.image}
                        alt={story.username}
                        width={36}
                        height={36}
                        sizes="36px"
                        className="w-full h-full object-cover"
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

      {/* Interactive Comments Drawer / Modal */}
      <ResponsiveDialog
        isOpen={Boolean(activeCommentPost)}
        onClose={() => setActiveCommentPostId(null)}
        maxWidth="md"
        ariaLabel="Comments"
        className="p-4 xs:p-5"
      >
        {activeCommentPost && (
          <>
            <div className="w-12 h-1 bg-slate-300 rounded-full mx-auto mb-3 md:hidden" />
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="min-w-0">
                <h4 className="font-bold text-sm text-slate-900">Comments</h4>
                <p className="text-[11px] text-slate-400 truncate">
                  Post by @{activeCommentPost.author.username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveCommentPostId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full shrink-0"
                aria-label="Close comments"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-3 space-y-3 max-h-64 md:max-h-80 no-scrollbar">
              {isLoadingComments ? (
                <div className="py-6 flex justify-center text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
              ) : activeCommentPost.comments.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  No comments yet. Be the first to comment!
                </p>
              ) : (
                activeCommentPost.comments.map((c) => (
                  <div key={c.id} className="text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 truncate">@{c.user}</span>
                      <span className="text-[10px] text-slate-400 shrink-0">{c.timeAgo}</span>
                    </div>
                    <p className="text-slate-600 break-words">{c.text}</p>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleAddComment}
              className="pt-2 border-t border-slate-100 flex items-center gap-2"
            >
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder="Add a comment..."
                className="flex-1 min-w-0 bg-slate-100 px-3 py-2 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <button
                type="submit"
                className="text-xs font-semibold text-blue-600 px-3 py-2 disabled:opacity-50 shrink-0"
                disabled={!commentInput.trim() || isSubmittingComment}
              >
                {isSubmittingComment ? 'Posting...' : 'Post'}
              </button>
            </form>
          </>
        )}
      </ResponsiveDialog>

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
                  <Image
                    src={selectedLive.host.avatarUrl || '/images/default-avatar.png'}
                    alt={selectedLive.host.username}
                    width={36}
                    height={36}
                    sizes="36px"
                    className="w-full h-full object-cover"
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
                        setActiveLives((prev) => prev.filter((l) => l.id !== selectedLive.id));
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
    </div>
  );
}
