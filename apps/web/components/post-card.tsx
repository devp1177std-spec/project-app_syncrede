'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  Heart,
  MessageCircle,
  Send,
  Bookmark,
  MoreVertical,
  Flag,
  EyeOff,
  Trash2,
  Film,
  Volume2,
  VolumeX,
  Check,
  Clock,
  AlertCircle,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Music,
} from 'lucide-react';
import type { Post } from '@/types/post';
import { VerifiedBadge } from '@/components/ui/verified-badge';

interface PostCardProps {
  post: Post;
  isPriority?: boolean;
  animatingHeart: boolean;
  isVideoActive?: boolean;
  onVideoVisibilityChange?: (postId: string, isVisible: boolean) => void;
  onToggleLike: (postId: string) => void;
  onDoubleTap: (postId: string) => void;
  onToggleSave: (postId: string) => void;
  onShare: (post: Post) => void;
  onToggleFollow: (username: string) => void;
  onOpenComments: (post: Post) => void;
  onSearchTag: (tag: string) => void;
  onReport: (post: Post) => void;
  onRemove: (postId: string) => void;
  onDeletePost?: (postId: string) => void;
  onVotePoll?: (postId: string, optionId: string) => Promise<void> | void;
}

export const PostCard = React.memo(function PostCard({
  post,
  isPriority = false,
  animatingHeart,
  isVideoActive = false,
  onVideoVisibilityChange,
  onToggleLike,
  onDoubleTap,
  onToggleSave,
  onShare,
  onToggleFollow,
  onOpenComments,
  onSearchTag,
  onReport,
  onRemove,
  onDeletePost,
  onVotePoll,
}: PostCardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [dismissState, setDismissState] = useState<'idle' | 'overlay' | 'removing'>('idle');
  const [isMuted, setIsMuted] = useState(true);
  const [albumIndex, setAlbumIndex] = useState(0);
  const [votingOptionId, setVotingOptionId] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const dismissTimerRef = useRef<NodeJS.Timeout | null>(null);
  const removeTimerRef = useRef<NodeJS.Timeout | null>(null);

  const postType = post.type ?? 'IMAGE';
  const mediaList =
    post.media && post.media.length > 0
      ? post.media
      : post.mediaUrl
        ? [
            {
              id: `${post.id}-primary`,
              url: post.mediaUrl,
              thumbnailUrl: null,
              type: (postType === 'VIDEO' || postType === 'REEL' ? 'VIDEO' : 'IMAGE') as
                | 'IMAGE'
                | 'VIDEO',
              width: post.mediaWidth ?? null,
              height: post.mediaHeight ?? null,
              processingStatus: post.processingStatus ?? ('READY' as const),
              order: 0,
            },
          ]
        : [];

  const activeAlbumItem = mediaList[albumIndex] ?? mediaList[0];
  const isVideoPost =
    postType === 'REEL' ||
    postType === 'VIDEO' ||
    (postType === 'ALBUM' && activeAlbumItem?.type === 'VIDEO');

  // Close dropdown menu when clicking outside or pressing Escape
  useEffect(() => {
    if (!isMenuOpen) return;

    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
      if (removeTimerRef.current) clearTimeout(removeTimerRef.current);
    };
  }, []);

  // Observe video visibility so only one visible video/reel plays at a time
  useEffect(() => {
    if (!isVideoPost || !onVideoVisibilityChange) return;
    const target = videoContainerRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          onVideoVisibilityChange(post.id, entry.isIntersecting && entry.intersectionRatio >= 0.5);
        }
      },
      { threshold: [0, 0.5, 0.75] },
    );

    observer.observe(target);
    return () => {
      observer.disconnect();
      onVideoVisibilityChange(post.id, false);
    };
  }, [isVideoPost, onVideoVisibilityChange, post.id]);

  // Play/pause HTMLVideoElement based on coordinator active flag
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    const canPlay = (post.processingStatus ?? 'READY') === 'READY';
    if (isVideoActive && canPlay) {
      const promise = vid.play?.();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {});
      }
    } else {
      vid.pause?.();
    }
  }, [isVideoActive, post.processingStatus, albumIndex]);

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dismissState !== 'idle') return;
    setIsMenuOpen((prev) => !prev);
  };

  const handleReportClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dismissState !== 'idle') return;
    setIsMenuOpen(false);
    onReport(post);
  };

  const handleNotInterestedClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dismissState !== 'idle') return;
    setIsMenuOpen(false);
    setDismissState('overlay');

    // After 3 seconds, smoothly remove only that selected post from the feed
    dismissTimerRef.current = setTimeout(() => {
      setDismissState('removing');
      removeTimerRef.current = setTimeout(() => {
        onRemove(post.id);
      }, 300);
    }, 3000);
  };

  const handleDeleteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsMenuOpen(false);
    onDeletePost?.(post.id);
  };

  const handleVote = async (optionId: string) => {
    if (!onVotePoll || votingOptionId) return;
    setVotingOptionId(optionId);
    try {
      await onVotePoll(post.id, optionId);
    } finally {
      setVotingOptionId(null);
    }
  };

  const ownerStatusBadge =
    post.isOwner && (post.processingStatus === 'PROCESSING' || post.processingStatus === 'UPLOADING')
      ? {
          kind: 'processing' as const,
          label: 'Processing...',
        }
      : post.isOwner && post.processingStatus === 'FAILED'
        ? {
            kind: 'failed' as const,
            label: 'Processing failed',
          }
        : null;

  const renderPoll = () => {
    const poll = post.poll;
    if (!poll) return null;

    const isExpiredOrClosed = Boolean(
      poll.isClosed || (poll.expiresAt && new Date(poll.expiresAt).getTime() <= Date.now()),
    );
    const hasVoted = Boolean(poll.userVotedOptionId);
    const showResults = hasVoted || isExpiredOrClosed;

    return (
      <div
        data-testid={`post-poll-${post.id}`}
        className="mx-3 xs:mx-4 my-2 p-4 rounded-2xl border border-slate-100 bg-slate-50/70 space-y-3"
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-semibold text-slate-900 leading-snug">{poll.question}</p>
          {isExpiredOrClosed && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-semibold shrink-0">
              <Clock className="w-3 h-3" />
              Closed
            </span>
          )}
        </div>

        <div className="space-y-2">
          {poll.options.map((option) => {
            const percentage =
              poll.totalVotes > 0 ? Math.round((option.voteCount / poll.totalVotes) * 100) : 0;
            const isSelected = poll.userVotedOptionId === option.id;
            const isVotingThis = votingOptionId === option.id;

            return (
              <button
                key={option.id}
                type="button"
                disabled={showResults || votingOptionId !== null}
                onClick={() => handleVote(option.id)}
                aria-label={
                  showResults
                    ? `Poll option ${option.text}: ${percentage}% (${option.voteCount} votes)${
                        isSelected ? ', selected' : ''
                      }`
                    : `Vote for ${option.text}`
                }
                aria-pressed={isSelected}
                className={`relative w-full text-left rounded-xl border px-3.5 py-2.5 overflow-hidden transition-all ${
                  isSelected
                    ? 'border-blue-500 bg-white'
                    : showResults
                      ? 'border-slate-200 bg-white/80'
                      : 'border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/30 active:scale-[0.99]'
                } disabled:cursor-default`}
              >
                {showResults && (
                  <div
                    className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                      isSelected ? 'bg-blue-500/15' : 'bg-slate-200/50'
                    }`}
                    style={{ width: `${percentage}%` }}
                  />
                )}
                <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`flex items-center gap-1.5 font-medium ${
                      isSelected ? 'text-blue-700 font-semibold' : 'text-slate-800'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                    {isVotingThis && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                    <span>{option.text}</span>
                  </span>
                  {showResults && (
                    <span className="font-semibold text-slate-600 shrink-0">{percentage}%</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
          <span>
            {poll.totalVotes.toLocaleString()} {poll.totalVotes === 1 ? 'vote' : 'votes'}
          </span>
          <span>
            {isExpiredOrClosed
              ? 'Poll closed'
              : poll.expiresAt
                ? `Closes ${new Date(poll.expiresAt).toLocaleDateString()}`
                : 'Open poll'}
          </span>
        </div>
      </div>
    );
  };

  const renderMediaSection = () => {
    // 1. TEXT-only hero body
    if (postType === 'TEXT') {
      const bgStyle = post.background?.value ? { background: post.background.value } : undefined;
      const hasCustomBg = Boolean(post.background?.value);

      return (
        <div
          onDoubleClick={() => onDoubleTap(post.id)}
          style={bgStyle}
          className={`mx-3 xs:mx-4 my-1 rounded-2xl p-5 sm:p-6 relative cursor-pointer ${
            hasCustomBg
              ? 'text-white shadow-xs min-h-[160px] flex items-center justify-center text-center'
              : 'bg-slate-50 border border-slate-100 text-slate-900'
          }`}
        >
          <p
            className={`whitespace-pre-wrap break-words ${
              hasCustomBg
                ? 'text-base sm:text-lg font-bold leading-relaxed'
                : 'text-sm sm:text-[15px] font-normal leading-relaxed text-slate-800'
            }`}
          >
            {post.caption}
          </p>
          {animatingHeart && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none animate-in zoom-in-50 fade-in duration-200">
              <Heart className="w-20 h-20 text-white fill-white drop-shadow-lg" />
            </div>
          )}
        </div>
      );
    }

    // 2. POLL-only post renders poll block directly without empty image
    if (postType === 'POLL' && mediaList.length === 0) {
      return null;
    }

    if (mediaList.length === 0) {
      return null;
    }

    const currentItem = activeAlbumItem ?? mediaList[0];

    // 3. REEL or VIDEO item
    if (currentItem.type === 'VIDEO' || postType === 'REEL' || postType === 'VIDEO') {
      const isProcessing =
        post.processingStatus === 'PROCESSING' || post.processingStatus === 'UPLOADING';
      const isFailed = post.processingStatus === 'FAILED';

      return (
        <div
          ref={videoContainerRef}
          className="w-full relative overflow-hidden bg-slate-950 cursor-pointer"
          onDoubleClick={() => onDoubleTap(post.id)}
        >
          {currentItem.url && !isProcessing && !isFailed ? (
            <video
              ref={videoRef}
              src={currentItem.url}
              poster={currentItem.thumbnailUrl || undefined}
              preload="metadata"
              playsInline
              loop
              muted={isMuted}
              onClick={() => setIsMuted((prev) => !prev)}
              aria-label={post.mediaAlt}
              className="w-full max-h-[520px] object-contain mx-auto block bg-black"
            />
          ) : (
            <div className="w-full h-72 flex flex-col items-center justify-center gap-2 text-white/80 px-6 text-center bg-slate-900">
              {currentItem.thumbnailUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={currentItem.thumbnailUrl}
                  alt={post.mediaAlt}
                  className="absolute inset-0 w-full h-full object-cover opacity-30"
                />
              )}
              <div className="relative z-10 flex flex-col items-center gap-2">
                {isFailed ? (
                  <AlertCircle className="w-8 h-8 text-red-400" />
                ) : (
                  <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />
                )}
                <p className="text-xs font-medium text-white">
                  {isFailed
                    ? post.processingError || 'Video processing failed.'
                    : 'Processing video...'}
                </p>
              </div>
            </div>
          )}

          {/* Top-left Reel / Audio pill */}
          <div className="absolute top-3 left-3 z-10 flex items-center gap-1.5">
            {postType === 'REEL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-xs text-white text-[10px] font-semibold">
                <Film className="w-3 h-3" />
                Reel
              </span>
            )}
            {post.audio?.title && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-xs text-white text-[10px] font-medium max-w-[180px] truncate">
                <Music className="w-3 h-3 shrink-0" />
                <span className="truncate">{post.audio.title}</span>
              </span>
            )}
          </div>

          {/* Owner-only Processing / Failed badge */}
          {ownerStatusBadge && (
            <div className="absolute top-3 right-3 z-10">
              <span
                data-testid={`owner-status-badge-${post.id}`}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold text-white shadow-xs ${
                  ownerStatusBadge.kind === 'failed' ? 'bg-red-600/90' : 'bg-amber-500/90'
                }`}
              >
                {ownerStatusBadge.kind === 'processing' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <AlertCircle className="w-3 h-3" />
                )}
                {ownerStatusBadge.label}
              </span>
            </div>
          )}

          {/* Bottom-right Mute toggle */}
          {!isProcessing && !isFailed && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsMuted((prev) => !prev);
              }}
              aria-label={isMuted ? 'Unmute video' : 'Mute video'}
              className="absolute bottom-3 right-3 z-10 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          )}

          {animatingHeart && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none animate-in zoom-in-50 fade-in duration-200">
              <Heart className="w-20 h-20 text-white fill-white drop-shadow-lg" />
            </div>
          )}
        </div>
      );
    }

    // 4. IMAGE or ALBUM (image slide)
    return (
      <div
        className="w-full relative overflow-hidden bg-slate-100 cursor-pointer"
        onDoubleClick={() => onDoubleTap(post.id)}
      >
        <Image
          src={currentItem.url}
          alt={post.mediaAlt}
          width={currentItem.width ?? post.mediaWidth ?? 800}
          height={currentItem.height ?? post.mediaHeight ?? 533}
          sizes="(max-width: 767px) 100vw, 630px"
          quality={isPriority ? 80 : 75}
          priority={isPriority}
          loading={isPriority ? 'eager' : 'lazy'}
          className="w-full h-auto max-h-[460px] md:max-h-[540px] object-cover block"
        />

        {/* Album carousel navigation */}
        {mediaList.length > 1 && (
          <>
            <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-semibold">
              {albumIndex + 1}/{mediaList.length}
            </span>
            {albumIndex > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setAlbumIndex((i) => Math.max(0, i - 1));
                }}
                aria-label="Previous slide"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            {albumIndex < mediaList.length - 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setAlbumIndex((i) => Math.min(mediaList.length - 1, i + 1));
                }}
                aria-label="Next slide"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </>
        )}

        {/* Double Tap Floating Heart Animation */}
        {animatingHeart && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none animate-in zoom-in-50 fade-in duration-200">
            <Heart className="w-20 h-20 text-white fill-white drop-shadow-lg" />
          </div>
        )}
      </div>
    );
  };

  return (
    <article
      id={`post-${post.id}`}
      data-testid={`post-card-${post.id}`}
      className={`w-full bg-white relative transition-all duration-300 ease-in-out ${
        dismissState === 'removing'
          ? 'max-h-0 opacity-0 overflow-hidden py-0 my-0 scale-95 pointer-events-none'
          : 'pt-2 pb-4 md:rounded-2xl md:border md:border-slate-100 md:shadow-card'
      }`}
    >
      {/* 1. Post Author Header */}
      <div className="px-3 xs:px-4 py-2 flex items-center justify-between gap-2">
        <Link
          href={`/profile/${post.author.username}`}
          className="flex items-center gap-2.5 group min-w-0 flex-1"
        >
          {/* Creator circle avatar */}
          <div className="w-8 h-8 rounded-full overflow-hidden border border-slate-100 group-hover:ring-2 group-hover:ring-blue-500/30 transition-all shrink-0">
            <Image
              src={post.author.avatarUrl || '/images/default-avatar.png'}
              alt={post.author.displayName}
              width={32}
              height={32}
              sizes="32px"
              quality={75}
              loading={isPriority ? 'eager' : 'lazy'}
              className="w-full h-full object-cover"
            />
          </div>

          {/* Username + verified badge + location */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 leading-none">
              <span className="font-bold text-[13px] text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                {post.author.username}
              </span>
              {post.author.isVerified && <VerifiedBadge />}
            </div>
            <div className="flex items-center gap-1 text-[11px] text-slate-400 font-normal pt-0.5 min-w-0">
              {post.author.location && (
                <>
                  <span className="truncate">{post.author.location}</span>
                  <span className="shrink-0">•</span>
                </>
              )}
              <span className="shrink-0">{post.timeAgo}</span>
            </div>
          </div>
        </Link>

        {/* Header Right Actions: Follow button (hidden for self) + Three-dot action menu */}
        <div className="flex items-center gap-1.5 xs:gap-2 shrink-0">
          {!post.isOwner && (
            <button
              type="button"
              onClick={() => onToggleFollow(post.author.username)}
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-full transition ${
                post.author.isFollowing
                  ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  : 'bg-blue-50 text-blue-600 hover:bg-blue-100'
              }`}
            >
              {post.author.isFollowing ? 'Following' : '+ Follow'}
            </button>
          )}

          <div className="relative">
            <button
              ref={buttonRef}
              type="button"
              onClick={handleToggleMenu}
              className="text-slate-400 hover:text-slate-600 p-1 rounded-full active:scale-95 transition-transform"
              aria-label="Post actions"
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
            >
              <MoreVertical className="w-5 h-5 stroke-[1.8]" />
            </button>

            {isMenuOpen && (
              <div
                ref={menuRef}
                className="absolute right-0 top-full mt-1.5 w-56 bg-white rounded-xl shadow-lg border border-slate-100 py-1.5 z-30 animate-in fade-in zoom-in-95 duration-150 origin-top-right divide-y divide-slate-100"
                role="menu"
                aria-orientation="vertical"
              >
                {post.isOwner && onDeletePost ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleDeleteClick}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-red-600 hover:bg-red-50 flex items-center gap-2.5 transition-colors"
                  >
                    <Trash2 className="w-4 h-4 text-red-500" />
                    <span>Delete Post</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleReportClick}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 transition-colors"
                    >
                      <Flag className="w-4 h-4 text-slate-500" />
                      <span>Report Content</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleNotInterestedClick}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 transition-colors"
                    >
                      <EyeOff className="w-4 h-4 text-slate-500" />
                      <span>Not Interested in This Content</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. Post Content (Media / Reel / Album / Text Card) */}
      {renderMediaSection()}

      {/* Optional or Primary Poll Card */}
      {renderPoll()}

      {/* 3. Post Action Bar */}
      <div className="px-3 xs:px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-5 text-slate-800">
          <button
            type="button"
            onClick={() => onToggleLike(post.id)}
            className="hover:opacity-80 active:scale-125 transition-transform"
            aria-label={post.likedByMe ? 'Unlike post' : 'Like post'}
          >
            <Heart
              className={`w-6 h-6 transition-colors ${
                post.likedByMe
                  ? 'text-red-500 fill-red-500 stroke-red-500'
                  : 'stroke-[1.8]'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => onOpenComments(post)}
            className="hover:opacity-80 active:scale-110 transition-transform"
            aria-label="Comment on post"
          >
            <MessageCircle className="w-6 h-6 stroke-[1.8]" />
          </button>

          <button
            type="button"
            onClick={() => onShare(post)}
            className="hover:opacity-80 active:scale-110 transition-transform -rotate-12"
            aria-label="Share post"
          >
            <Send className="w-6 h-6 stroke-[1.8]" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onToggleSave(post.id)}
          className="hover:opacity-80 active:scale-110 transition-transform text-slate-800"
          aria-label={post.savedByMe ? 'Remove from saved' : 'Save post'}
        >
          <Bookmark
            className={`w-6 h-6 transition-colors ${
              post.savedByMe
                ? 'text-blue-600 fill-blue-600 stroke-blue-600'
                : 'stroke-[1.8]'
            }`}
          />
        </button>
      </div>

      {/* 4. Likes counter & Caption */}
      <div className="px-3 xs:px-4 space-y-1">
        <p className="text-xs font-semibold text-slate-900">
          {post.likeCount.toLocaleString()} {post.likeCount === 1 ? 'like' : 'likes'}
          {post.likedByPreviewUser && (
            <span className="font-normal text-slate-500 ml-1">
              including <span className="font-medium text-slate-800">@{post.likedByPreviewUser}</span>
            </span>
          )}
        </p>

        {postType !== 'TEXT' && post.caption && (
          <p className="text-xs text-slate-800 leading-relaxed break-words">
            <Link
              href={`/profile/${post.author.username}`}
              className="font-bold text-slate-900 mr-1.5 hover:text-blue-600"
            >
              {post.author.username}
            </Link>
            {post.caption}
          </p>
        )}

        {post.tags && post.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {post.tags.map((tag) => (
              <span
                key={tag}
                onClick={() => onSearchTag(tag.replace('#', ''))}
                className="text-[11px] text-blue-600 font-medium cursor-pointer hover:underline"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {post.commentCount > 0 && (
          <button
            type="button"
            onClick={() => onOpenComments(post)}
            className="text-[11px] text-slate-400 font-medium hover:text-slate-600 pt-0.5"
          >
            View all {post.commentCount} comments
          </button>
        )}
      </div>

      {/* 5. Darkened/Black Translucent Overlay for "Not Interested in This Content" */}
      {dismissState !== 'idle' && (
        <div
          data-testid={`post-overlay-${post.id}`}
          className="absolute inset-0 z-20 bg-black/80 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center text-white animate-in fade-in duration-200"
          role="status"
          aria-live="polite"
        >
          <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center mb-3">
            <EyeOff className="w-6 h-6 text-white" />
          </div>
          <h4 className="text-sm font-bold text-white mb-1">
            Not Interested in This Content
          </h4>
          <p className="text-xs text-white/70 max-w-[220px]">
            We won&apos;t show you posts like this anymore. Removing from feed...
          </p>
        </div>
      )}
    </article>
  );
});
