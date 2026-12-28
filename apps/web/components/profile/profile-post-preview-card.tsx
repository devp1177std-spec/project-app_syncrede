'use client';

import React, { useState } from 'react';
import {
  BarChart2,
  BarChart3,
  Clock,
  Eye,
  Film,
  Heart,
  Layers,
  MessageCircle,
  Play,
  Radio,
  Share2,
  Video,
} from 'lucide-react';
import type { ProfilePostCategory, UserGridPostItem } from '@social/types';
import { formatLiveEndedTimestamp } from '@/types/post';
import { resolveMediaUrl } from '@/lib/media-url';
import { AppImage } from '@/components/ui/app-image';

interface ProfilePostPreviewCardProps {
  post: UserGridPostItem;
  category: ProfilePostCategory;
  isOwnProfile?: boolean;
  onPostClick?: (post: UserGridPostItem) => void;
  onInspectClick?: (post: UserGridPostItem) => void;
}

export function formatDurationMs(durationMs?: number | null): string | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) {
    return null;
  }
  const totalSeconds = Math.max(1, Math.round(durationMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatCompactCount(count?: number): string {
  const n = typeof count === 'number' ? count : 0;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

function EngagementRow({
  post,
  showViews = true,
  showShares = false,
  dark = false,
}: {
  post: UserGridPostItem;
  showViews?: boolean;
  showShares?: boolean;
  dark?: boolean;
}) {
  const baseClass = dark ? 'text-white/90' : 'text-slate-500';
  return (
    <div className={`flex items-center gap-2.5 text-[11px] font-medium ${baseClass}`}>
      <span className="inline-flex items-center gap-1">
        <Heart className="w-3 h-3 shrink-0" />
        {formatCompactCount(post.likeCount)}
      </span>
      <span className="inline-flex items-center gap-1">
        <MessageCircle className="w-3 h-3 shrink-0" />
        {formatCompactCount(post.commentCount)}
      </span>
      {showViews && typeof post.viewCount === 'number' && (
        <span className="inline-flex items-center gap-1">
          <Eye className="w-3 h-3 shrink-0" />
          {formatCompactCount(post.viewCount)}
        </span>
      )}
      {showShares && typeof post.shareCount === 'number' && (
        <span className="inline-flex items-center gap-1">
          <Share2 className="w-3 h-3 shrink-0" />
          {formatCompactCount(post.shareCount)}
        </span>
      )}
    </div>
  );
}

function InsightsActionButton({
  post,
  onInspectClick,
  tone = 'light',
}: {
  post: UserGridPostItem;
  onInspectClick?: (post: UserGridPostItem) => void;
  tone?: 'light' | 'overlay';
}) {
  if (!onInspectClick) return null;
  const className =
    tone === 'overlay'
      ? 'absolute top-2 left-2 z-20 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-xs text-white text-[10px] font-semibold transition-colors shadow-xs'
      : 'inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-600 text-[10px] font-semibold transition-colors shrink-0';

  return (
    <button
      type="button"
      data-testid={`post-insights-btn-${post.id}`}
      aria-label={`View insights for ${post.type.toLowerCase()}`}
      onClick={(e) => {
        e.stopPropagation();
        onInspectClick(post);
      }}
      className={className}
    >
      <BarChart3 className="w-3 h-3 shrink-0" />
      <span className="hidden sm:inline">Insights</span>
    </button>
  );
}

function LiveMediaPreview({
  title,
  thumbnailUrl,
  recordingUrl,
  isLiveActive,
}: {
  title: string;
  thumbnailUrl?: string | null;
  recordingUrl?: string | null;
  isLiveActive: boolean;
}) {
  const [videoFailed, setVideoFailed] = useState(false);

  // 1. Prefer explicit live stream thumbnail when present
  if (thumbnailUrl) {
    return (
      <AppImage
        src={thumbnailUrl}
        alt={title}
        objectFit="cover"
        showSkeleton
        className="w-full h-full object-cover opacity-90 transition-transform duration-300 group-hover:scale-105"
        fallback={
          <div className="w-full h-full flex items-center justify-center bg-slate-900 text-slate-400">
            <Radio className={`w-7 h-7 ${isLiveActive ? 'text-rose-500 animate-pulse' : 'text-slate-400'}`} />
          </div>
        }
      />
    );
  }

  // 2. For ended Live posts without thumbnailUrl, preview the replay recording frame (never playbackUrl)
  if (!isLiveActive && recordingUrl && !videoFailed) {
    return (
      <video
        src={resolveMediaUrl(recordingUrl)}
        muted
        playsInline
        preload="metadata"
        onError={() => setVideoFailed(true)}
        aria-label={`${title} replay preview`}
        className="w-full h-full object-cover opacity-90 pointer-events-none"
      />
    );
  }

  // 3. Clean fallback when neither thumbnail nor recording preview is available
  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-slate-300 px-3 text-center">
      <Radio className={`w-7 h-7 ${isLiveActive ? 'text-rose-500 animate-pulse' : 'text-slate-400'}`} />
    </div>
  );
}

export function ProfilePostPreviewCard({
  post,
  category,
  isOwnProfile = false,
  onPostClick,
  onInspectClick,
}: ProfilePostPreviewCardProps) {
  const durationLabel = formatDurationMs(post.durationMs);
  const showInsights = Boolean(isOwnProfile && onInspectClick);
  const isMediaLessReel = post.type === 'REEL' && !post.thumbUrl;

  // POLL preview card (includes media-less Poll Reels)
  if (post.poll && (post.type === 'POLL' || isMediaLessReel)) {
    const visibleOptions = post.poll.options.slice(0, 4);
    const totalVotes = post.poll.totalVotes ?? 0;
    const isPollReel = post.type === 'REEL';
    const pollAspectClass = category === 'REEL' ? 'aspect-[9/16]' : '';

    return (
      <article
        data-testid={`profile-post-card-${post.id}`}
        data-post-type={post.type}
        className={`relative rounded-2xl border border-slate-200/80 bg-white hover:border-blue-200 hover:shadow-sm transition-all flex flex-col overflow-hidden ${pollAspectClass}`}
      >
        <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2.5">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                {isPollReel ? <Film className="w-3 h-3" /> : <BarChart2 className="w-3 h-3" />}
                {isPollReel ? 'Reel Poll' : 'Poll'}
              </span>
              <div className="flex items-center gap-1.5">
                {post.poll.isClosed && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-semibold">
                    <Clock className="w-2.5 h-2.5" />
                    Closed
                  </span>
                )}
                {showInsights && (
                  <InsightsActionButton post={post} onInspectClick={onInspectClick} />
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onPostClick?.(post)}
              aria-label={`Open poll: ${post.poll.question}`}
              className="text-left flex flex-col gap-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500 rounded-xl"
            >
              <p className="text-sm font-semibold text-slate-900 line-clamp-2 leading-snug">
                {post.poll.question}
              </p>

              <div className="space-y-1.5">
                {visibleOptions.map((option) => {
                  const pct =
                    totalVotes > 0 ? Math.round((option.voteCount / totalVotes) * 100) : 0;
                  const isSelected = post.poll?.userVotedOptionId === option.id;
                  return (
                    <div
                      key={option.id}
                      className={`relative rounded-lg border px-2.5 py-1.5 overflow-hidden ${
                        isSelected
                          ? 'border-blue-300 bg-blue-50/40'
                          : 'border-slate-200/80 bg-slate-50/60'
                      }`}
                    >
                      <div
                        className={`absolute inset-y-0 left-0 transition-all ${
                          isSelected ? 'bg-blue-500/20' : 'bg-slate-200/60'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                      <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 truncate">
                          {option.text}
                        </span>
                        <span className="font-semibold text-slate-600 shrink-0 tabular-nums">
                          {pct}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onPostClick?.(post)}
            aria-label={`Open poll results: ${post.poll.question}`}
            className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-left focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
          >
            <span className="text-[11px] font-medium text-slate-400">
              {totalVotes.toLocaleString()} {totalVotes === 1 ? 'vote' : 'votes'}
            </span>
            <EngagementRow post={post} showViews={false} showShares={category !== 'REEL'} />
          </button>
        </div>
      </article>
    );
  }

  // TEXT post preview card (includes media-less Text/Gradient Reels)
  if (post.type === 'TEXT' || (isMediaLessReel && (post.caption || post.background?.value))) {
    const isTextReel = post.type === 'REEL';
    const hasCustomBg = Boolean(post.background?.value);
    const textAspectClass =
      category === 'REEL' ? 'aspect-[9/16]' : category === 'ALL' && isTextReel ? 'aspect-square' : '';

    return (
      <article
        data-testid={`profile-post-card-${post.id}`}
        data-post-type={post.type}
        className={`relative rounded-2xl overflow-hidden flex flex-col transition-all ${textAspectClass} ${
          hasCustomBg
            ? 'shadow-xs hover:shadow-md'
            : 'border border-slate-200/80 bg-white hover:border-blue-200 hover:shadow-sm'
        }`}
      >
        {showInsights && (
          <InsightsActionButton
            post={post}
            onInspectClick={onInspectClick}
            tone={hasCustomBg ? 'overlay' : 'light'}
          />
        )}
        {isTextReel && (
          <div
            className="absolute top-2 right-2 z-10 w-5 h-5 rounded-md bg-black/45 backdrop-blur-xs flex items-center justify-center text-white shadow-xs pointer-events-none"
            title="Reel"
          >
            <Film className="w-3 h-3 stroke-[2.2]" />
          </div>
        )}
        <button
          type="button"
          onClick={() => onPostClick?.(post)}
          aria-label={isTextReel ? `Open reel${post.caption ? `: ${post.caption}` : ''}` : 'Open text post'}
          style={hasCustomBg ? { background: String(post.background?.value) } : undefined}
          className={`text-left w-full flex-1 flex flex-col justify-between gap-3 p-3.5 sm:p-4 min-h-[140px] focus:outline-none focus:ring-2 focus:ring-blue-500 ${
            hasCustomBg ? 'text-white' : 'text-slate-900'
          }`}
        >
          <p
            className={`text-xs sm:text-sm font-medium leading-relaxed line-clamp-5 whitespace-pre-wrap break-words ${
              showInsights && hasCustomBg ? 'pt-6' : ''
            } ${isTextReel && !post.caption ? 'opacity-80 italic' : ''}`}
          >
            {post.caption || (isTextReel ? 'Reel' : 'Text post')}
          </p>

          <div
            className={`pt-2 border-t flex items-center justify-between gap-2 ${
              hasCustomBg ? 'border-white/20' : 'border-slate-100'
            }`}
          >
            <EngagementRow post={post} showViews showShares={category !== 'REEL'} dark={hasCustomBg} />
          </div>
        </button>
      </article>
    );
  }

  // LIVE broadcast preview card (compact square tile inside ALL grid, 16:9 card inside LIVE tab)
  if (post.type === 'LIVE') {
    const isLiveActive = post.liveSession?.status === 'LIVE';
    const endedLabel =
      !isLiveActive && post.liveSession?.endedAt
        ? formatLiveEndedTimestamp(post.liveSession.endedAt)
        : null;
    const hasReplay = Boolean(!isLiveActive && post.liveSession?.recordingUrl);
    const title = post.liveSession?.title || post.caption || 'Live broadcast';
    const liveThumbnailUrl = post.liveSession?.thumbnailUrl ?? post.thumbUrl ?? null;
    const liveRecordingUrl = !isLiveActive ? post.liveSession?.recordingUrl ?? null : null;

    if (category === 'ALL') {
      return (
        <article
          data-testid={`profile-post-card-${post.id}`}
          data-post-type="LIVE"
          className="aspect-square rounded-xl overflow-hidden relative group bg-slate-950 shadow-2xs"
        >
          {showInsights && (
            <InsightsActionButton post={post} onInspectClick={onInspectClick} tone="overlay" />
          )}
          <button
            type="button"
            onClick={() => onPostClick?.(post)}
            aria-label={isLiveActive ? `Watch live: ${title}` : `Open ended live: ${title}`}
            className="w-full h-full relative block cursor-pointer select-none focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-inset text-left"
          >
            <LiveMediaPreview
              title={title}
              thumbnailUrl={liveThumbnailUrl}
              recordingUrl={liveRecordingUrl}
              isLiveActive={isLiveActive}
            />

            <div className="absolute top-1.5 right-1.5 flex items-center gap-1 pointer-events-none">
              {hasReplay && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-blue-600/90 text-white text-[9px] font-bold uppercase tracking-wider shadow-xs">
                  <Play className="w-2.5 h-2.5 fill-current" />
                  Replay
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider shadow-xs ${
                  isLiveActive
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-900/80 text-white/95'
                }`}
              >
                <Radio className={`w-2.5 h-2.5 ${isLiveActive ? 'animate-pulse' : ''}`} />
                {isLiveActive ? 'Live' : 'Ended'}
              </span>
            </div>

            <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 via-black/45 to-transparent pointer-events-none space-y-0.5">
              <p className="text-[11px] font-semibold text-white line-clamp-1">
                {title}
              </p>
              {isLiveActive && typeof post.liveSession?.viewerCount === 'number' ? (
                <p className="text-[10px] text-white/85 flex items-center gap-1">
                  <Eye className="w-2.5 h-2.5" />
                  {formatCompactCount(post.liveSession.viewerCount)} watching
                </p>
              ) : (
                endedLabel && (
                  <p className="text-[10px] text-white/75 line-clamp-1">{endedLabel}</p>
                )
              )}
            </div>
          </button>
        </article>
      );
    }

    return (
      <article
        data-testid={`profile-post-card-${post.id}`}
        data-post-type="LIVE"
        className="relative rounded-2xl border border-slate-200/80 bg-white hover:border-blue-200 hover:shadow-sm transition-all overflow-hidden flex flex-col group"
      >
        {showInsights && (
          <InsightsActionButton post={post} onInspectClick={onInspectClick} tone="overlay" />
        )}
        <button
          type="button"
          onClick={() => onPostClick?.(post)}
          aria-label={isLiveActive ? `Watch live: ${title}` : `Open ended live: ${title}`}
          className="text-left w-full flex-1 flex flex-col focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <div className="relative aspect-video w-full bg-slate-950 overflow-hidden">
            <LiveMediaPreview
              title={title}
              thumbnailUrl={liveThumbnailUrl}
              recordingUrl={liveRecordingUrl}
              isLiveActive={isLiveActive}
            />

            <div className="absolute top-2 right-2 flex items-center gap-1">
              {hasReplay && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-600/90 text-white text-[10px] font-bold uppercase tracking-wider shadow-xs">
                  <Play className="w-2.5 h-2.5 fill-current" />
                  Replay
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shadow-xs ${
                  isLiveActive
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-900/80 text-white/95'
                }`}
              >
                <Radio className={`w-2.5 h-2.5 ${isLiveActive ? 'animate-pulse' : ''}`} />
                {isLiveActive ? 'Live' : 'Ended'}
              </span>
            </div>

            {isLiveActive && typeof post.liveSession?.viewerCount === 'number' && (
              <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-xs text-white text-[10px] font-semibold">
                <Eye className="w-2.5 h-2.5" />
                {formatCompactCount(post.liveSession.viewerCount)} watching
              </span>
            )}
          </div>

          <div className="p-3 flex flex-col gap-1.5 flex-1 justify-between">
            <div>
              <p className="text-xs sm:text-sm font-semibold text-slate-900 line-clamp-1">
                {title}
              </p>
              {!isLiveActive && endedLabel && (
                <p className="text-[11px] text-slate-400 mt-0.5">{endedLabel}</p>
              )}
            </div>
            <EngagementRow post={post} showViews showShares={false} />
          </div>
        </button>
      </article>
    );
  }

  // VIDEO dedicated card preview (in VIDEO tab)
  const isVideoCard = post.type === 'VIDEO' && category === 'VIDEO';
  if (isVideoCard) {
    return (
      <article
        data-testid={`profile-post-card-${post.id}`}
        data-post-type="VIDEO"
        className="relative rounded-2xl border border-slate-200/80 bg-white hover:border-blue-200 hover:shadow-sm transition-all overflow-hidden flex flex-col group"
      >
        {showInsights && (
          <InsightsActionButton post={post} onInspectClick={onInspectClick} tone="overlay" />
        )}
        <button
          type="button"
          onClick={() => onPostClick?.(post)}
          aria-label={`Play video${post.caption ? `: ${post.caption}` : ''}`}
          className="text-left w-full flex flex-col flex-1 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <div className="relative aspect-video w-full bg-slate-900 overflow-hidden">
            {post.thumbUrl ? (
              <AppImage
                src={post.thumbUrl}
                alt={post.caption || 'Video thumbnail'}
                objectFit="cover"
                showSkeleton
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                fallback={
                  <div className="w-full h-full flex items-center justify-center bg-slate-800 text-slate-400">
                    <Video className="w-7 h-7" />
                  </div>
                }
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-slate-800 text-slate-400">
                <Video className="w-7 h-7" />
              </div>
            )}
            <div className="absolute inset-0 bg-black/15 flex items-center justify-center opacity-90 group-hover:opacity-100 transition-opacity">
              <div className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-xs text-white flex items-center justify-center shadow-md">
                <Play className="w-4 h-4 fill-current ml-0.5" />
              </div>
            </div>
            {durationLabel && (
              <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-semibold tabular-nums">
                {durationLabel}
              </span>
            )}
          </div>

          <div className="p-3 flex flex-col gap-1.5 flex-1 justify-between">
            {post.caption && (
              <p className="text-xs sm:text-sm font-medium text-slate-800 line-clamp-2">
                {post.caption}
              </p>
            )}
            <EngagementRow post={post} showViews showShares />
          </div>
        </button>
      </article>
    );
  }

  // Default media tile: IMAGE, ALBUM, REEL (with media), or VIDEO inside ALL grid
  const isReelAspect = category === 'REEL' || post.type === 'REEL';
  const aspectClass = category === 'REEL' ? 'aspect-[9/16]' : 'aspect-square';

  return (
    <article
      data-testid={`profile-post-card-${post.id}`}
      data-post-type={post.type}
      className={`${aspectClass} rounded-xl overflow-hidden relative group bg-slate-100 shadow-2xs`}
    >
      {showInsights && (
        <InsightsActionButton post={post} onInspectClick={onInspectClick} tone="overlay" />
      )}
      <button
        type="button"
        onClick={() => onPostClick?.(post)}
        aria-label={`Open ${post.type.toLowerCase()}`}
        className="w-full h-full relative block cursor-pointer select-none focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-inset text-left"
      >
        {post.thumbUrl ? (
          <AppImage
            src={post.thumbUrl}
            alt={post.caption || 'Post thumbnail'}
            objectFit="cover"
            showSkeleton
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            fallback={
              <div className="w-full h-full bg-gradient-to-tr from-slate-200 to-slate-100 flex items-center justify-center text-slate-300">
                <Layers className="w-6 h-6 stroke-[1.5]" />
              </div>
            }
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-tr from-slate-200 to-slate-100 flex items-center justify-center text-slate-300">
            {isReelAspect ? (
              <Film className="w-6 h-6 stroke-[1.5]" />
            ) : (
              <Layers className="w-6 h-6 stroke-[1.5]" />
            )}
          </div>
        )}

        {/* Top-Right Type Badge */}
        {post.type === 'ALBUM' && (
          <div
            className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md bg-black/55 backdrop-blur-xs flex items-center justify-center text-white shadow-xs pointer-events-none"
            title="Album (multiple items)"
          >
            <Layers className="w-3 h-3 stroke-[2.2]" />
          </div>
        )}

        {post.type === 'VIDEO' && (
          <div
            className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md bg-black/55 backdrop-blur-xs flex items-center justify-center text-white shadow-xs pointer-events-none"
            title="Video item"
          >
            <Video className="w-3 h-3 stroke-[2.2]" />
          </div>
        )}

        {post.type === 'REEL' && (
          <div
            className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md bg-black/55 backdrop-blur-xs flex items-center justify-center text-white shadow-xs pointer-events-none"
            title="Reel"
          >
            <Film className="w-3 h-3 stroke-[2.2]" />
          </div>
        )}

        {/* Duration Badge for Video & Reel */}
        {(post.type === 'VIDEO' || post.type === 'REEL') && durationLabel && (
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold tabular-nums pointer-events-none">
            {durationLabel}
          </span>
        )}

        {/* Bottom Engagement Overlay (always visible for Reels, hover on others) */}
        <div
          className={`absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/70 via-black/35 to-transparent transition-opacity pointer-events-none ${
            category === 'REEL' ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <EngagementRow post={post} showViews showShares={false} dark />
        </div>
      </button>
    </article>
  );
}
