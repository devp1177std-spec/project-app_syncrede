'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart2,
  ChevronLeft,
  ChevronRight,
  Film,
  ImageOff,
  Layers,
  Loader2,
  Play,
  Radio,
  X,
} from 'lucide-react';
import { AppImage } from '@/components/ui/app-image';
import { UserAvatar } from '@/components/ui/user-avatar';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { resolveMediaUrl } from '@/lib/media-url';

export interface UntaggedPostMedia {
  id: string;
  type: 'IMAGE' | 'VIDEO';
  url: string;
  thumbnailUrl?: string | null;
  durationMs?: number | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  order: number;
}

export interface UntaggedTopicOption {
  id: string;
  slug: string;
  name: string;
}

export interface UntaggedPostPoll {
  id: string;
  question: string;
  isClosed?: boolean;
  totalVotes?: number;
  options: Array<{ id: string; text: string; voteCount: number; order: number }>;
}

export interface UntaggedPostLiveSession {
  id: string;
  title?: string | null;
  status: 'LIVE' | 'ENDED';
  thumbnailUrl?: string | null;
  recordingUrl?: string | null;
}

export interface UntaggedPostItem {
  id: string;
  type: 'IMAGE' | 'VIDEO' | 'ALBUM' | 'TEXT' | 'POLL' | 'REEL' | 'LIVE';
  caption: string;
  hashtags?: string[];
  durationMs?: number | null;
  background?: { type?: string; value?: string } | null;
  textOverlays?: any;
  poll?: UntaggedPostPoll | null;
  liveSession?: UntaggedPostLiveSession | null;
  createdAt: string;
  authorUsername: string;
  authorDisplayName?: string;
  authorAvatarUrl?: string | null;
  author?: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  media?: UntaggedPostMedia[];
  topics?: UntaggedTopicOption[];
}

export interface UntaggedPostsPagination {
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

interface UntaggedPostsPanelProps {
  posts: UntaggedPostItem[];
  topics: UntaggedTopicOption[];
  pagination: UntaggedPostsPagination;
  loading?: boolean;
  maxTopics?: number;
  onPageChange: (nextPage: number) => void;
  onSavePostTopics: (
    postId: string,
    topicIds: string[],
  ) => Promise<{ success: boolean; error?: string }>;
  onNotify?: (type: 'success' | 'error', message: string) => void;
}

export function formatDuration(durationMs?: number | null): string | null {
  if (!durationMs || !Number.isFinite(durationMs) || durationMs <= 0) return null;
  const totalSeconds = Math.round(durationMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatPostDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isVideoItem(media?: UntaggedPostMedia | null, postType?: string): boolean {
  if (media) return media.type === 'VIDEO';
  return postType === 'VIDEO' || postType === 'REEL';
}

function getBackgroundStyle(background?: { type?: string; value?: string } | null): React.CSSProperties | null {
  if (!background?.value || typeof background.value !== 'string') return null;
  if (background.type === 'gradient') {
    return { backgroundImage: background.value };
  }
  if (background.type === 'color' || background.value.startsWith('#') || background.value.startsWith('rgb')) {
    return { backgroundColor: background.value };
  }
  if (background.value.startsWith('linear-gradient') || background.value.startsWith('radial-gradient')) {
    return { backgroundImage: background.value };
  }
  return null;
}

function getEffectiveMediaList(post: UntaggedPostItem): UntaggedPostMedia[] {
  const sorted = Array.isArray(post.media)
    ? [...post.media].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    : [];
  if (sorted.length > 0) return sorted;

  // Live replay posts store video/thumbnail on liveSession instead of PostMedia
  if (post.type === 'LIVE' && post.liveSession) {
    if (post.liveSession.recordingUrl || post.liveSession.thumbnailUrl) {
      return [
        {
          id: `live-${post.liveSession.id}`,
          type: post.liveSession.recordingUrl ? 'VIDEO' : 'IMAGE',
          url: post.liveSession.recordingUrl || post.liveSession.thumbnailUrl || '',
          thumbnailUrl: post.liveSession.thumbnailUrl ?? null,
          durationMs: post.durationMs ?? null,
          order: 0,
        },
      ];
    }
  }
  return [];
}

function PollSummary({ poll, compact = false }: { poll: UntaggedPostPoll; compact?: boolean }) {
  return (
    <div className={`rounded-lg border border-slate-200 bg-white ${compact ? 'p-2' : 'p-3'} space-y-1.5`}>
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-700">
        <BarChart2 className="h-3.5 w-3.5 shrink-0" />
        <span className={compact ? 'line-clamp-1' : ''}>{poll.question}</span>
      </div>
      {!compact && (
        <div className="space-y-1">
          {poll.options.map((opt) => (
            <div
              key={opt.id}
              className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1 text-xs text-slate-700 border border-slate-100"
            >
              <span>{opt.text}</span>
              <span className="text-[10px] font-medium text-slate-400">
                {opt.voteCount} {opt.voteCount === 1 ? 'vote' : 'votes'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MediaPlaceholder({
  isVideo = false,
  label = 'Media unavailable',
  className = '',
}: {
  isVideo?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={`flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-400 ${className}`}
    >
      {isVideo ? (
        <Film className="h-6 w-6 stroke-[1.75]" aria-hidden="true" />
      ) : (
        <ImageOff className="h-6 w-6 stroke-[1.75]" aria-hidden="true" />
      )}
      <span className="text-[10px] font-medium text-center px-1">{label}</span>
    </div>
  );
}

function CaptionText({
  caption,
  expanded,
  onToggle,
  alwaysFull = false,
}: {
  caption: string;
  expanded: boolean;
  onToggle?: () => void;
  alwaysFull?: boolean;
}) {
  if (!caption.trim()) {
    return <p className="text-xs italic text-slate-400">No caption</p>;
  }
  const canExpand = !alwaysFull && (caption.length > 140 || caption.includes('\n'));
  return (
    <div className="space-y-1">
      <p
        className={`text-xs text-slate-700 whitespace-pre-wrap break-words ${
          !alwaysFull && !expanded ? 'line-clamp-2' : ''
        }`}
      >
        {caption}
      </p>
      {canExpand && onToggle && (
        <button
          type="button"
          onClick={onToggle}
          className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}

function HashtagList({ hashtags }: { hashtags?: string[] }) {
  if (!hashtags || hashtags.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {hashtags.map((tag) => {
        const clean = tag.replace(/^#+/, '');
        return (
          <span
            key={clean}
            className="inline-flex rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700"
          >
            #{clean}
          </span>
        );
      })}
    </div>
  );
}

function CategoryChipRow({
  topics,
  selectedIds,
  saving,
  showShortcuts = false,
  maxTopics = 3,
  onToggle,
  onSave,
}: {
  topics: UntaggedTopicOption[];
  selectedIds: string[];
  saving: boolean;
  showShortcuts?: boolean;
  maxTopics?: number;
  onToggle: (topicId: string) => void;
  onSave: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {topics.map((topic, idx) => {
        const active = selectedIds.includes(topic.id);
        const disabled = !active && selectedIds.length >= maxTopics;
        const shortcut = showShortcuts && idx < 10 ? (idx === 9 ? '0' : String(idx + 1)) : null;
        return (
          <button
            key={topic.id}
            type="button"
            disabled={saving || disabled}
            onClick={() => onToggle(topic.id)}
            title={shortcut ? `Shortcut: ${shortcut}` : undefined}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition ${
              active
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 disabled:opacity-45'
            }`}
          >
            {shortcut && (
              <span
                className={`text-[9px] font-mono px-1 rounded ${
                  active ? 'bg-indigo-500 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {shortcut}
              </span>
            )}
            <span>{topic.name}</span>
          </button>
        );
      })}
      <button
        type="button"
        disabled={selectedIds.length === 0 || saving}
        onClick={onSave}
        className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-1 rounded-md bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 disabled:opacity-40"
      >
        {saving && <Loader2 className="h-3 w-3 animate-spin" />}
        {saving ? 'Saving...' : 'Save'}
      </button>
    </div>
  );
}

export function UntaggedPostsPanel({
  posts,
  topics,
  pagination,
  loading = false,
  maxTopics = 3,
  onPageChange,
  onSavePostTopics,
  onNotify,
}: UntaggedPostsPanelProps) {
  const [topicDrafts, setTopicDrafts] = useState<Record<string, string[]>>({});
  const [expandedCaptions, setExpandedCaptions] = useState<Record<string, boolean>>({});
  const [savingPostId, setSavingPostId] = useState<string | null>(null);
  const [activePostId, setActivePostId] = useState<string | null>(null);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [videoErrorKey, setVideoErrorKey] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const activeIndex = useMemo(
    () => (activePostId ? posts.findIndex((p) => p.id === activePostId) : -1),
    [posts, activePostId],
  );
  const activePost = activeIndex >= 0 ? posts[activeIndex] : null;

  const stopActiveVideo = useCallback(() => {
    const el = videoRef.current;
    if (el) {
      try {
        el.pause();
        el.currentTime = 0;
      } catch {
        // Ignore media teardown errors in non-media environments
      }
    }
  }, []);

  const closeModal = useCallback(() => {
    stopActiveVideo();
    setActivePostId(null);
    setCarouselIndex(0);
    setVideoErrorKey(null);
  }, [stopActiveVideo]);

  const openModal = useCallback((postId: string, startIndex = 0) => {
    stopActiveVideo();
    setActivePostId(postId);
    setCarouselIndex(startIndex);
    setVideoErrorKey(null);
  }, [stopActiveVideo]);

  const goToPostIndex = useCallback(
    (nextIndex: number) => {
      if (nextIndex < 0 || nextIndex >= posts.length) return;
      stopActiveVideo();
      setActivePostId(posts[nextIndex].id);
      setCarouselIndex(0);
      setVideoErrorKey(null);
    },
    [posts, stopActiveVideo],
  );

  // Stop playback when unmounting
  useEffect(() => stopActiveVideo, [stopActiveVideo]);

  // If the active post is removed externally, close cleanly
  useEffect(() => {
    if (activePostId && activeIndex === -1) {
      closeModal();
    }
  }, [activePostId, activeIndex, closeModal]);

  const toggleTopic = useCallback(
    (postId: string, topicId: string) => {
      setTopicDrafts((prev) => {
        const curr = prev[postId] || [];
        const next = curr.includes(topicId)
          ? curr.filter((id) => id !== topicId)
          : curr.length < maxTopics
            ? [...curr, topicId]
            : curr;
        return { ...prev, [postId]: next };
      });
    },
    [maxTopics],
  );

  const handleSave = useCallback(
    async (postId: string, fromModal = false) => {
      const selected = topicDrafts[postId] || [];
      if (selected.length === 0 || savingPostId === postId) return;

      const currentIdx = posts.findIndex((p) => p.id === postId);
      const nextCandidateId =
        currentIdx >= 0
          ? posts[currentIdx + 1]?.id ?? posts[currentIdx - 1]?.id ?? null
          : null;

      setSavingPostId(postId);
      try {
        const result = await onSavePostTopics(postId, selected);
        if (result.success) {
          setTopicDrafts((prev) => {
            const copy = { ...prev };
            delete copy[postId];
            return copy;
          });
          onNotify?.('success', `Saved categories for post ${postId}.`);
          if (fromModal) {
            stopActiveVideo();
            setCarouselIndex(0);
            setVideoErrorKey(null);
            setActivePostId(nextCandidateId);
          }
        } else {
          // Keep draft selection on failure
          onNotify?.('error', result.error || 'Failed to update topics');
        }
      } catch (err: any) {
        onNotify?.('error', err?.message || 'Failed to update topics');
      } finally {
        setSavingPostId(null);
      }
    },
    [topicDrafts, savingPostId, posts, onSavePostTopics, onNotify, stopActiveVideo],
  );

  // Modal keyboard shortcuts
  useEffect(() => {
    if (!activePost) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      const isFormControl =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);
      const isVideoEl = tag === 'VIDEO';
      const isCarouselControl = Boolean(target?.closest?.('[data-carousel-control]'));

      if (e.key === 'ArrowLeft') {
        if (isFormControl || isVideoEl || isCarouselControl) return;
        if (activeIndex > 0) {
          e.preventDefault();
          goToPostIndex(activeIndex - 1);
        }
        return;
      }

      if (e.key === 'ArrowRight') {
        if (isFormControl || isVideoEl || isCarouselControl) return;
        if (activeIndex < posts.length - 1) {
          e.preventDefault();
          goToPostIndex(activeIndex + 1);
        }
        return;
      }

      if (/^[0-9]$/.test(e.key)) {
        if (isFormControl) return;
        const topicIdx = e.key === '0' ? 9 : Number(e.key) - 1;
        const topic = topics[topicIdx];
        if (topic) {
          e.preventDefault();
          toggleTopic(activePost.id, topic.id);
        }
        return;
      }

      if (e.key === 'Enter') {
        if (isFormControl || isVideoEl || tag === 'BUTTON' || tag === 'A') return;
        const selected = topicDrafts[activePost.id] || [];
        if (selected.length > 0 && savingPostId !== activePost.id) {
          e.preventDefault();
          void handleSave(activePost.id, true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activePost,
    activeIndex,
    posts.length,
    topics,
    topicDrafts,
    savingPostId,
    closeModal,
    goToPostIndex,
    toggleTopic,
    handleSave,
  ]);

  const activeMediaList = useMemo(() => {
    if (!activePost) return [];
    return getEffectiveMediaList(activePost);
  }, [activePost]);

  const activeBgStyle = activePost ? getBackgroundStyle(activePost.background) : null;
  const activeIsRichCanvas = Boolean(
    activePost &&
      activeMediaList.length === 0 &&
      (activeBgStyle || activePost.poll),
  );

  const safeCarouselIdx =
    activeMediaList.length > 0 ? Math.min(carouselIndex, activeMediaList.length - 1) : 0;
  const activeMedia = activeMediaList[safeCarouselIdx] ?? null;
  const activeMediaUrl = resolveMediaUrl(activeMedia?.url);
  const activePosterUrl = resolveMediaUrl(activeMedia?.thumbnailUrl);
  const activeIsVideo = isVideoItem(activeMedia, activePost?.type);
  const activeMediaKey = activePost && activeMedia ? `${activePost.id}:${activeMedia.id}` : '';
  const activeVideoFailed = Boolean(activeMediaKey && videoErrorKey === activeMediaKey);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h3 className="text-sm font-bold text-slate-900">
          Untagged / Uncategorized Posts ({pagination.total})
        </h3>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />}
      </div>

      <div className="p-4 space-y-3">
        {posts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
            All posts are categorized.
          </div>
        ) : (
          posts.map((post) => {
            const draft = topicDrafts[post.id] || [];
            const mediaList = getEffectiveMediaList(post);
            const firstMedia = mediaList[0] ?? null;
            const bgStyle = mediaList.length === 0 ? getBackgroundStyle(post.background) : null;
            const isPollCard = mediaList.length === 0 && Boolean(post.poll) && !bgStyle;
            const isTextOnly = post.type === 'TEXT' && mediaList.length === 0 && !bgStyle;
            const isCarousel = post.type === 'ALBUM' || mediaList.length > 1;
            const isLive = post.type === 'LIVE';
            const isVideo = !isTextOnly && !isPollCard && !bgStyle && isVideoItem(firstMedia, post.type);
            const thumbSrc = firstMedia
              ? firstMedia.thumbnailUrl || (firstMedia.type === 'IMAGE' ? firstMedia.url : null)
              : null;
            const durationText = formatDuration(firstMedia?.durationMs ?? post.durationMs);
            const authorUsername = post.author?.username || post.authorUsername;
            const authorName = post.author?.displayName || post.authorDisplayName || authorUsername;
            const authorAvatar = post.author?.avatarUrl ?? post.authorAvatarUrl ?? null;

            return (
              <div
                key={post.id}
                data-testid={`untagged-post-card-${post.id}`}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-3"
              >
                <div className="flex gap-3">
                  {/* Left thumbnail (hidden for text-only and media-less poll posts) */}
                  {!isTextOnly && !isPollCard && (
                    <button
                      type="button"
                      onClick={() => openModal(post.id, 0)}
                      aria-label={isVideo ? `Play video for post ${post.id}` : `Preview post ${post.id}`}
                      className="group relative h-[120px] w-[120px] shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 text-left focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {bgStyle ? (
                        <div
                          style={bgStyle}
                          className="h-full w-full flex flex-col items-center justify-center p-2 text-center text-white"
                        >
                          {post.poll ? (
                            <BarChart2 className="h-4 w-4 mb-1 opacity-90 shrink-0" aria-hidden="true" />
                          ) : null}
                          <span className="text-[11px] font-semibold leading-tight line-clamp-4 drop-shadow-sm">
                            {post.poll?.question || post.caption || 'Reel'}
                          </span>
                        </div>
                      ) : thumbSrc ? (
                        <AppImage
                          src={thumbSrc}
                          alt={post.caption || `Post ${post.id} media`}
                          objectFit="cover"
                          loading="lazy"
                          className="h-full w-full object-cover"
                          fallback={
                            <MediaPlaceholder
                              isVideo={isVideo}
                              label="Media unavailable"
                              className="h-full w-full"
                            />
                          }
                        />
                      ) : isLive && firstMedia?.url ? (
                        <div className="h-full w-full flex flex-col items-center justify-center gap-1 bg-slate-900 text-slate-200">
                          <Radio className="h-5 w-5 text-rose-400" aria-hidden="true" />
                          <span className="text-[10px] font-medium">
                            {post.liveSession?.status === 'LIVE' ? 'Live now' : 'Replay'}
                          </span>
                        </div>
                      ) : (
                        <MediaPlaceholder
                          isVideo={isVideo}
                          label={isVideo ? 'Video' : 'Media unavailable'}
                          className="h-full w-full"
                        />
                      )}

                      {/* Video play icon & duration badge */}
                      {isVideo && (
                        <>
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition">
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white shadow">
                              <Play className="h-4 w-4 fill-white ml-0.5" aria-hidden="true" />
                            </span>
                          </span>
                          {durationText && (
                            <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              {durationText}
                            </span>
                          )}
                        </>
                      )}

                      {/* Carousel item count badge */}
                      {isCarousel && (
                        <span className="pointer-events-none absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          <Layers className="h-3 w-3" aria-hidden="true" />
                          {mediaList.length}
                        </span>
                      )}
                    </button>
                  )}

                  {/* Right metadata & caption */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <div className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100">
                        <UserAvatar
                          src={authorAvatar}
                          name={authorName}
                          alt={`@${authorUsername}`}
                          size={28}
                          className="h-7 w-7 rounded-full"
                          fallbackClassName="text-[10px]"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-semibold text-slate-900">@{authorUsername}</span>
                          <span className="font-mono text-[11px] text-slate-400">{post.id}</span>
                          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {post.type}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatPostDate(post.createdAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openModal(post.id, 0)}
                        className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Preview
                      </button>
                    </div>

                    <CaptionText
                      caption={post.caption || ''}
                      alwaysFull={isTextOnly}
                      expanded={Boolean(expandedCaptions[post.id])}
                      onToggle={() =>
                        setExpandedCaptions((prev) => ({
                          ...prev,
                          [post.id]: !prev[post.id],
                        }))
                      }
                    />
                    {post.poll && <PollSummary poll={post.poll} compact />}
                    <HashtagList hashtags={post.hashtags} />
                  </div>
                </div>

                {/* Category chips + Save */}
                <CategoryChipRow
                  topics={topics}
                  selectedIds={draft}
                  saving={savingPostId === post.id}
                  maxTopics={maxTopics}
                  onToggle={(topicId) => toggleTopic(post.id, topicId)}
                  onSave={() => void handleSave(post.id, false)}
                />
              </div>
            );
          })
        )}
      </div>

      <AdminPagination
        page={pagination.page}
        limit={pagination.limit}
        total={pagination.total}
        hasMore={pagination.hasMore}
        onPageChange={onPageChange}
      />

      {/* Preview & Tagging Modal */}
      {activePost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="untagged-preview-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-slate-200">
                  <UserAvatar
                    src={activePost.author?.avatarUrl ?? activePost.authorAvatarUrl ?? null}
                    name={
                      activePost.author?.displayName ||
                      activePost.authorDisplayName ||
                      activePost.authorUsername
                    }
                    size={32}
                    className="h-8 w-8 rounded-full"
                    fallbackClassName="text-xs"
                  />
                </div>
                <div className="min-w-0">
                  <h2
                    id="untagged-preview-title"
                    className="truncate text-sm font-semibold text-slate-900"
                  >
                    @{activePost.author?.username || activePost.authorUsername} ·{' '}
                    <span className="font-mono font-normal text-slate-500">{activePost.id}</span>
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {formatPostDate(activePost.createdAt)} · Post {activeIndex + 1} of {posts.length}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={activeIndex <= 0}
                  onClick={() => goToPostIndex(activeIndex - 1)}
                  aria-label="Previous post"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={activeIndex >= posts.length - 1}
                  onClick={() => goToPostIndex(activeIndex + 1)}
                  aria-label="Next post"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close preview"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Large Media Area (hidden for plain text-only posts without background/poll) */}
              {!(activePost.type === 'TEXT' && activeMediaList.length === 0 && !activeIsRichCanvas) && (
                <div className="relative flex items-center justify-center rounded-xl bg-slate-950 overflow-hidden min-h-[260px] max-h-[55vh]">
                  {activeIsRichCanvas && activeBgStyle ? (
                    <div
                      style={activeBgStyle}
                      className="w-full min-h-[280px] flex flex-col items-center justify-center gap-4 p-8 text-center text-white"
                    >
                      {activePost.poll ? (
                        <div className="w-full max-w-md rounded-xl bg-white/95 p-4 text-left text-slate-900 shadow-lg space-y-2.5">
                          <div className="flex items-center gap-2 text-sm font-bold text-indigo-700">
                            <BarChart2 className="h-4 w-4 shrink-0" />
                            <span>{activePost.poll.question}</span>
                          </div>
                          <div className="space-y-1.5">
                            {activePost.poll.options.map((opt) => (
                              <div
                                key={opt.id}
                                className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800"
                              >
                                <span>{opt.text}</span>
                                <span className="text-[11px] text-slate-500">
                                  {opt.voteCount} {opt.voteCount === 1 ? 'vote' : 'votes'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="max-w-lg text-2xl font-bold leading-snug drop-shadow">
                          {activePost.caption || 'Reel'}
                        </p>
                      )}
                    </div>
                  ) : activeIsRichCanvas && activePost.poll ? (
                    <div className="w-full bg-slate-50 p-6 flex justify-center">
                      <div className="w-full max-w-md">
                        <PollSummary poll={activePost.poll} />
                      </div>
                    </div>
                  ) : activeMedia && activeIsVideo ? (
                    activeMediaUrl && !activeVideoFailed ? (
                      <video
                        key={activeMediaKey}
                        ref={videoRef}
                        src={activeMediaUrl}
                        poster={activePosterUrl || undefined}
                        controls
                        playsInline
                        preload="metadata"
                        onError={() => setVideoErrorKey(activeMediaKey)}
                        className="max-h-[55vh] w-full object-contain bg-black"
                      />
                    ) : (
                      <MediaPlaceholder
                        isVideo
                        label="Video unavailable"
                        className="h-64 w-full bg-slate-900 text-slate-400"
                      />
                    )
                  ) : activeMedia && activeMediaUrl ? (
                    <AppImage
                      key={activeMediaKey}
                      src={activeMediaUrl}
                      alt={activePost.caption || `Post ${activePost.id} media`}
                      objectFit="contain"
                      priority
                      className="max-h-[55vh] w-full object-contain"
                      fallback={
                        <MediaPlaceholder
                          label="Media unavailable"
                          className="h-64 w-full bg-slate-900 text-slate-400"
                        />
                      }
                    />
                  ) : (
                    <MediaPlaceholder
                      isVideo={activeIsVideo}
                      label="Media unavailable"
                      className="h-64 w-full bg-slate-900 text-slate-400"
                    />
                  )}

                  {/* Carousel controls */}
                  {activeMediaList.length > 1 && (
                    <>
                      <button
                        type="button"
                        data-carousel-control="prev"
                        disabled={safeCarouselIdx <= 0}
                        onClick={() => {
                          stopActiveVideo();
                          setVideoErrorKey(null);
                          setCarouselIndex((i) => Math.max(0, i - 1));
                        }}
                        aria-label="Previous media item"
                        className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-2 text-white hover:bg-black/80 disabled:opacity-30"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        data-carousel-control="next"
                        disabled={safeCarouselIdx >= activeMediaList.length - 1}
                        onClick={() => {
                          stopActiveVideo();
                          setVideoErrorKey(null);
                          setCarouselIndex((i) => Math.min(activeMediaList.length - 1, i + 1));
                        }}
                        aria-label="Next media item"
                        className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-2 text-white hover:bg-black/80 disabled:opacity-30"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                      <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-2.5 py-0.5 text-[11px] font-medium text-white">
                        {safeCarouselIdx + 1} / {activeMediaList.length}
                      </span>
                    </>
                  )}
                </div>
              )}

              {/* Full Caption & Hashtags */}
              <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50 p-3">
                <CaptionText caption={activePost.caption || ''} expanded alwaysFull />
                <HashtagList hashtags={activePost.hashtags} />
              </div>

              {/* Synced Category Chips + Save */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>Select up to {maxTopics} categories</span>
                  <span>Shortcuts: ←/→ posts · 1–9, 0 categories · Enter save · Esc close</span>
                </div>
                <CategoryChipRow
                  topics={topics}
                  selectedIds={topicDrafts[activePost.id] || []}
                  saving={savingPostId === activePost.id}
                  showShortcuts
                  maxTopics={maxTopics}
                  onToggle={(topicId) => toggleTopic(activePost.id, topicId)}
                  onSave={() => void handleSave(activePost.id, true)}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
