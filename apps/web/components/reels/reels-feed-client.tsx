'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import {
  Camera,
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
} from 'lucide-react';
import { INITIAL_REELS, formatReelCount, type ReelItem, type ReelComment } from '@/lib/reels-data';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { ToastBanner } from '@/components/ui/toast-banner';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import type { Post } from '@/types/post';

const ReportBottomSheet = dynamic(
  () => import('@/components/report-bottom-sheet').then((m) => m.ReportBottomSheet),
  { ssr: false }
);

interface ReelsFeedClientProps {
  initialReels?: ReelItem[];
}

function reelToPostStub(reel: ReelItem): Post {
  return {
    id: reel.id,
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

export function ReelsFeedClient({ initialReels = INITIAL_REELS }: ReelsFeedClientProps) {
  const [reels, setReels] = useState<ReelItem[]>(initialReels);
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
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeReel = reels[activeIndex] ?? null;
  const activeCommentReel = reels.find((r) => r.id === activeCommentReelId) ?? null;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Simulated smooth playback progress bar for active reel
  useEffect(() => {
    setProgress(0);
  }, [activeIndex, reels.length]);

  useEffect(() => {
    if (isPaused || !activeReel || activeCommentReelId || menuReel || reportingReel) {
      return;
    }

    const durationMs = (activeReel.durationSec || 15) * 1000;
    const tickMs = 80;
    const step = (tickMs / durationMs) * 100;

    const timer = setInterval(() => {
      setProgress((prev) => (prev + step >= 100 ? 0 : prev + step));
    }, tickMs);

    return () => clearInterval(timer);
  }, [isPaused, activeReel, activeCommentReelId, menuReel, reportingReel]);

  const scrollToReel = useCallback(
    (nextIndex: number) => {
      const container = scrollerRef.current;
      if (!container || nextIndex < 0 || nextIndex >= reels.length) return;
      const slideHeight = container.clientHeight;
      container.scrollTo({
        top: nextIndex * slideHeight,
        behavior: 'smooth',
      });
      setActiveIndex(nextIndex);
      setIsPaused(false);
    },
    [reels.length]
  );

  // Sync activeIndex with scroll-snap position
  const handleScroll = useCallback(() => {
    const container = scrollerRef.current;
    if (!container || container.clientHeight === 0) return;
    const index = Math.round(container.scrollTop / container.clientHeight);
    if (index !== activeIndex && index >= 0 && index < reels.length) {
      setActiveIndex(index);
      setIsPaused(false);
    }
  }, [activeIndex, reels.length]);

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

  const handleToggleLike = useCallback((reelId: string) => {
    setReels((prev) =>
      prev.map((reel) => {
        if (reel.id !== reelId) return reel;
        const nextLiked = !reel.likedByMe;
        return {
          ...reel,
          likedByMe: nextLiked,
          likeCount: nextLiked ? reel.likeCount + 1 : Math.max(0, reel.likeCount - 1),
        };
      })
    );
  }, []);

  const handleDoubleTapLike = useCallback((reelId: string) => {
    setReels((prev) =>
      prev.map((reel) => {
        if (reel.id !== reelId) return reel;
        if (reel.likedByMe) return reel;
        return {
          ...reel,
          likedByMe: true,
          likeCount: reel.likeCount + 1,
        };
      })
    );
    setHeartBurstId(reelId);
    setTimeout(() => setHeartBurstId(null), 850);
  }, []);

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
    (username: string) => {
      let nextFollowingState = false;
      setReels((prev) =>
        prev.map((reel) => {
          if (reel.author.username !== username) return reel;
          nextFollowingState = !reel.author.isFollowing;
          return {
            ...reel,
            author: {
              ...reel.author,
              isFollowing: nextFollowingState,
            },
          };
        })
      );
      showToast(nextFollowingState ? `Following @${username}` : `Unfollowed @${username}`);
    },
    [showToast]
  );

  const handleToggleSave = useCallback(
    (reelId: string) => {
      let savedState = false;
      setReels((prev) =>
        prev.map((reel) => {
          if (reel.id !== reelId) return reel;
          savedState = !reel.savedByMe;
          return { ...reel, savedByMe: savedState };
        })
      );
      showToast(savedState ? 'Saved to bookmarks' : 'Removed from bookmarks');
    },
    [showToast]
  );

  const handleShare = useCallback(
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
    },
    [activeIndex, showToast]
  );

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim() || !activeCommentReel) return;

    const newComment: ReelComment = {
      id: `rc-${Date.now()}`,
      user: 'you',
      text: commentInput.trim(),
      timeAgo: 'Just now',
    };

    setReels((prev) =>
      prev.map((reel) =>
        reel.id === activeCommentReel.id
          ? {
              ...reel,
              comments: [newComment, ...reel.comments],
              commentCount: reel.commentCount + 1,
            }
          : reel
      )
    );
    setCommentInput('');
    showToast('Comment posted');
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row items-center justify-center bg-black md:bg-slate-950 relative select-none overflow-hidden h-[calc(100dvh-56px)] md:h-[100dvh] md:py-5 md:px-6">
      {/* Toast Notification */}
      {toastMessage && <ToastBanner message={toastMessage} />}

      {/* Main 9:16 Vertical Reel Container */}
      <div className="relative w-full h-full md:h-[min(852px,calc(100dvh-2.5rem))] md:w-[410px] lg:w-[420px] md:rounded-[32px] md:border md:border-white/10 md:shadow-2xl overflow-hidden bg-black flex flex-col shrink-0">
        {/* Top Pinned Overlay Header */}
        <header className="absolute top-0 inset-x-0 z-20 px-4 xs:px-5 pt-3.5 pb-6 flex items-center justify-between bg-gradient-to-b from-black/55 via-black/20 to-transparent pointer-events-none">
          <h1 className="text-[22px] font-bold text-white tracking-tight pointer-events-auto drop-shadow-xs">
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
              className="w-9 h-9 rounded-full bg-black/30 hover:bg-black/45 backdrop-blur-sm text-white flex items-center justify-center active:scale-95 transition-all"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <Link
              href="/create?tab=reels"
              aria-label="Create new reel"
              className="w-9 h-9 rounded-full bg-black/30 hover:bg-black/45 backdrop-blur-sm text-white flex items-center justify-center active:scale-95 transition-all"
            >
              <Camera className="w-5 h-5 stroke-[2]" />
            </Link>
          </div>
        </header>

        {/* Scroll-Snap Vertical Feed */}
        {reels.length > 0 ? (
          <div
            ref={scrollerRef}
            onScroll={handleScroll}
            aria-label="Reels vertical feed"
            className="flex-1 w-full h-full overflow-y-auto snap-y snap-mandatory no-scrollbar scroll-smooth"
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
                    <Image
                      src={reel.mediaUrl}
                      alt={reel.mediaAlt}
                      fill
                      sizes="(max-width: 768px) 100vw, 420px"
                      priority={idx === 0}
                      className={`object-cover transition-transform duration-700 ${
                        isCurrent && !isPaused ? 'scale-[1.015]' : 'scale-100'
                      }`}
                    />
                  </div>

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
                  <div className="absolute right-3 bottom-5 z-20 flex flex-col items-center gap-4">
                    {/* Like */}
                    <button
                      type="button"
                      onClick={() => handleToggleLike(reel.id)}
                      aria-label={reel.likedByMe ? 'Unlike reel' : 'Like reel'}
                      aria-pressed={reel.likedByMe}
                      className="flex flex-col items-center gap-1 text-white active:scale-90 transition-transform"
                    >
                      <Heart
                        className={`w-7 h-7 drop-shadow-sm transition-colors ${
                          reel.likedByMe
                            ? 'fill-rose-500 text-rose-500'
                            : 'text-white stroke-[2]'
                        }`}
                      />
                      <span className="text-xs font-semibold tabular-nums drop-shadow-xs">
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
                      className="flex flex-col items-center gap-1 text-white active:scale-90 transition-transform"
                    >
                      <MessageCircle className="w-7 h-7 stroke-[2] drop-shadow-sm" />
                      <span className="text-xs font-semibold tabular-nums drop-shadow-xs">
                        {formatReelCount(reel.commentCount)}
                      </span>
                    </button>

                    {/* Share */}
                    <button
                      type="button"
                      onClick={() => handleShare(reel)}
                      aria-label="Share reel"
                      className="flex flex-col items-center gap-1 text-white active:scale-90 transition-transform"
                    >
                      <Send className="w-[26px] h-[26px] stroke-[2] drop-shadow-sm" />
                    </button>

                    {/* More Options */}
                    <button
                      type="button"
                      onClick={() => setMenuReel(reel)}
                      aria-label="More reel options"
                      className="w-8 h-8 flex items-center justify-center text-white active:scale-90 transition-transform"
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
                      <Image
                        src={reel.audioCoverUrl}
                        alt={reel.audioTitle}
                        width={28}
                        height={28}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  </div>

                  {/* Bottom-Left Creator, Follow, Caption & Audio Metadata */}
                  <div className="absolute left-4 right-16 bottom-5 z-20 flex flex-col gap-2 text-white">
                    {/* Author Row */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Link
                        href={`/profile/${reel.author.username}`}
                        className="w-8 h-8 rounded-full border border-white/75 overflow-hidden shrink-0 bg-slate-800"
                      >
                        <Image
                          src={reel.author.avatarUrl}
                          alt={reel.author.displayName}
                          width={32}
                          height={32}
                          className="w-full h-full object-cover"
                        />
                      </Link>

                      <Link
                        href={`/profile/${reel.author.username}`}
                        className="flex items-center gap-1 text-sm font-semibold text-white hover:underline truncate"
                      >
                        <span className="truncate">{reel.author.username}</span>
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
                    <div className="text-[13px] leading-snug text-white/95">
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
              }}
              className="px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white transition-colors"
            >
              Reset Reels Feed
            </button>
          </div>
        )}
      </div>

      {/* Desktop Prev / Next Reel Controls */}
      {reels.length > 1 && (
        <div className="hidden md:flex flex-col gap-3 ml-5 shrink-0">
          <button
            type="button"
            onClick={() => scrollToReel(activeIndex - 1)}
            disabled={activeIndex === 0}
            aria-label="Previous reel"
            className="w-11 h-11 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center disabled:opacity-30 disabled:pointer-events-none transition-all active:scale-95"
          >
            <ChevronUp className="w-5 h-5" />
          </button>

          <div className="text-[11px] font-semibold text-slate-400 text-center tabular-nums">
            {activeIndex + 1}/{reels.length}
          </div>

          <button
            type="button"
            onClick={() => scrollToReel(activeIndex + 1)}
            disabled={activeIndex >= reels.length - 1}
            aria-label="Next reel"
            className="w-11 h-11 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center disabled:opacity-30 disabled:pointer-events-none transition-all active:scale-95"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Comments Drawer / Modal */}
      <ResponsiveDialog
        isOpen={Boolean(activeCommentReel)}
        onClose={() => setActiveCommentReelId(null)}
        maxWidth="md"
        ariaLabel="Reel comments"
        className="p-4 xs:p-5"
      >
        <div className="w-12 h-1 bg-slate-300 rounded-full mx-auto mb-3 md:hidden" />

        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900">
            Comments ({activeCommentReel?.commentCount ?? 0})
          </h2>
          <button
            type="button"
            onClick={() => setActiveCommentReelId(null)}
            aria-label="Close comments"
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-3 space-y-3.5 max-h-[45dvh] min-h-[160px]">
          {activeCommentReel && activeCommentReel.comments.length > 0 ? (
            activeCommentReel.comments.map((cm) => (
              <div key={cm.id} className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-full bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                  {cm.avatarUrl ? (
                    <Image
                      src={cm.avatarUrl}
                      alt={cm.user}
                      width={32}
                      height={32}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xs font-bold text-blue-600 uppercase">
                      {cm.user.charAt(0)}
                    </span>
                  )}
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
          onSubmit={handleAddComment}
          className="pt-3 border-t border-slate-100 flex items-center gap-2"
        >
          <input
            type="text"
            value={commentInput}
            onChange={(e) => setCommentInput(e.target.value)}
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
      </ResponsiveDialog>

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
                handleShare(menuReel);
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
    </div>
  );
}
