'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  X,
  Eye,
  Heart,
  MessageCircle,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  RefreshCw,
  Loader2,
  Film,
  Layers,
  Radio,
  BarChart2,
  FileText,
  Clock,
} from 'lucide-react';
import type { FeedPostDto, PostType } from '@social/types';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { AppImage } from '@/components/ui/app-image';
import { resolveMediaUrl } from '@/lib/media-url';
import { Spinner } from '@/components/ui/spinner';
import { PostCommentsSection } from './post-comments-section';
import { usePostDetail } from '@/hooks/use-post-detail';
import { apiClient } from '@/lib/api-client';
import { applyPostEngagementUpdate } from '@/lib/post-engagement-sync';
import { useAuth } from '@/providers/auth-provider';

interface PostInsightsModalProps {
  postId: string | null;
  profileUsername?: string;
  onClose: () => void;
}

const POST_TYPE_LABEL: Record<PostType, string> = {
  IMAGE: 'Post',
  ALBUM: 'Album',
  VIDEO: 'Video',
  REEL: 'Reel',
  TEXT: 'Text Post',
  POLL: 'Poll',
  LIVE: 'Live',
};

function formatPostDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function PostInsightsModal({
  postId,
  profileUsername,
  onClose,
}: PostInsightsModalProps) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: post, isLoading, isError, error, refetch } = usePostDetail({ postId });

  const [albumIndex, setAlbumIndex] = useState(0);
  const [isTogglingLike, setIsTogglingLike] = useState(false);
  const recordedViewIdsRef = useRef<Set<string>>(new Set());

  // Reset album carousel when opening a different post
  useEffect(() => {
    setAlbumIndex(0);
  }, [postId]);

  // Record a view when a non-owner opens a READY post
  useEffect(() => {
    if (!post || post.processingStatus !== 'READY') return;
    if (user?.id && user.id === post.authorId) return;
    if (recordedViewIdsRef.current.has(post.id)) return;

    recordedViewIdsRef.current.add(post.id);
    apiClient.posts
      .recordView(post.id)
      .then((res) => {
        if (res.success && res.data?.counted) {
          applyPostEngagementUpdate(queryClient, {
            postId: post.id,
            viewCount: res.data.viewCount,
          });
        }
      })
      .catch(() => {
        // Non-fatal view tracking error
      });
  }, [post, user?.id, queryClient]);

  const handleToggleLike = async () => {
    if (!post || !user || isTogglingLike || post.processingStatus !== 'READY') return;

    const wasLiked = post.likedByMe;
    const prevCount = post.likeCount;
    const nextLiked = !wasLiked;
    const optimisticCount = nextLiked ? prevCount + 1 : Math.max(0, prevCount - 1);

    setIsTogglingLike(true);
    applyPostEngagementUpdate(queryClient, {
      postId: post.id,
      likedByMe: nextLiked,
      likeCount: optimisticCount,
    });

    try {
      const res = nextLiked
        ? await apiClient.posts.like(post.id)
        : await apiClient.posts.unlike(post.id);

      if (res.success && res.data) {
        applyPostEngagementUpdate(queryClient, {
          postId: post.id,
          likedByMe: res.data.liked,
          likeCount: res.data.likeCount,
        });
      } else {
        applyPostEngagementUpdate(queryClient, {
          postId: post.id,
          likedByMe: wasLiked,
          likeCount: prevCount,
        });
      }
    } catch {
      applyPostEngagementUpdate(queryClient, {
        postId: post.id,
        likedByMe: wasLiked,
        likeCount: prevCount,
      });
    } finally {
      setIsTogglingLike(false);
    }
  };

  const renderContent = (item: FeedPostDto) => {
    const mediaList = item.media || [];
    const activeMedia = mediaList[albumIndex] ?? mediaList[0];
    const isProcessing =
      item.processingStatus === 'PROCESSING' || item.processingStatus === 'UPLOADING';
    const isFailed = item.processingStatus === 'FAILED';

    if (item.type === 'TEXT') {
      const hasCustomBg = Boolean(item.background?.value);
      return (
        <div
          style={hasCustomBg ? { background: item.background!.value } : undefined}
          className={`w-full rounded-2xl p-6 min-h-[180px] flex items-center justify-center text-center ${
            hasCustomBg
              ? 'text-white shadow-xs'
              : 'bg-slate-50 border border-slate-100 text-slate-900'
          }`}
        >
          <p className="whitespace-pre-wrap break-words text-base font-medium leading-relaxed">
            {item.caption || 'No text content'}
          </p>
        </div>
      );
    }

    if (item.type === 'LIVE' && item.liveSession) {
      const isLiveActive = item.liveSession.status === 'LIVE';
      return (
        <div className="w-full rounded-2xl overflow-hidden bg-slate-950 relative">
          {item.liveSession.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.liveSession.thumbnailUrl}
              alt={item.liveSession.title || 'Live session'}
              className="w-full max-h-[400px] object-cover opacity-80"
            />
          ) : (
            <div className="w-full h-56 flex flex-col items-center justify-center gap-2 text-slate-300">
              <Radio className="w-8 h-8 text-rose-500" />
              <span className="text-xs font-medium">
                {item.liveSession.title || 'Live Broadcast'}
              </span>
            </div>
          )}
          <span
            className={`absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${
              isLiveActive ? 'bg-rose-600 text-white' : 'bg-slate-900/80 text-white'
            }`}
          >
            <Radio className={`w-3 h-3 ${isLiveActive ? 'animate-pulse' : ''}`} />
            {isLiveActive ? 'Live' : 'Ended'}
          </span>
        </div>
      );
    }

    if (item.type === 'POLL' && mediaList.length === 0 && item.poll) {
      return (
        <div className="w-full rounded-2xl border border-slate-100 bg-slate-50/70 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">{item.poll.question}</p>
            {item.poll.isClosed && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-semibold shrink-0">
                <Clock className="w-3 h-3" />
                Closed
              </span>
            )}
          </div>
          <div className="space-y-2">
            {item.poll.options.map((option) => {
              const pct =
                item.poll!.totalVotes > 0
                  ? Math.round((option.voteCount / item.poll!.totalVotes) * 100)
                  : 0;
              return (
                <div
                  key={option.id}
                  className="relative rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 overflow-hidden"
                >
                  <div
                    className="absolute inset-y-0 left-0 bg-blue-500/15"
                    style={{ width: `${pct}%` }}
                  />
                  <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-800">{option.text}</span>
                    <span className="font-semibold text-slate-600">
                      {pct}% ({option.voteCount.toLocaleString()})
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-400">
            {item.poll.totalVotes.toLocaleString()}{' '}
            {item.poll.totalVotes === 1 ? 'vote' : 'votes'}
          </p>
        </div>
      );
    }

    if (!activeMedia) {
      return (
        <div className="w-full h-52 rounded-2xl bg-slate-50 border border-slate-100 flex flex-col items-center justify-center text-slate-400 gap-2">
          <Layers className="w-7 h-7 stroke-[1.5]" />
          <p className="text-xs font-medium">No preview available</p>
        </div>
      );
    }

    if (activeMedia.type === 'VIDEO' || item.type === 'VIDEO' || item.type === 'REEL') {
      if (isProcessing || isFailed) {
        return (
          <div className="w-full h-64 rounded-2xl bg-slate-900 flex flex-col items-center justify-center gap-2 text-white/90 px-6 text-center">
            {isFailed ? (
              <AlertCircle className="w-7 h-7 text-red-400" />
            ) : (
              <Spinner size="lg" tone="default" className="text-blue-400" label="Processing video" />
            )}
            <p className="text-xs font-medium">
              {isFailed
                ? item.processingError || 'Video processing failed.'
                : 'Processing video...'}
            </p>
          </div>
        );
      }

      return (
        <div className="w-full rounded-2xl overflow-hidden bg-black relative">
          <video
            src={resolveMediaUrl(activeMedia.url)}
            poster={resolveMediaUrl(activeMedia.thumbnailUrl) || undefined}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-[420px] object-contain mx-auto block bg-black"
          />
        </div>
      );
    }

    return (
      <div className="w-full rounded-2xl overflow-hidden bg-slate-100 relative">
        <AppImage
          src={activeMedia.url}
          alt={item.caption || 'Published post'}
          showSkeleton
          objectFit="contain"
          wrapperClassName="w-full min-h-[200px]"
          className="w-full max-h-[420px] object-contain mx-auto block bg-slate-950/5"
        />

        {mediaList.length > 1 && (
          <>
            <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-semibold">
              {albumIndex + 1}/{mediaList.length}
            </span>
            {albumIndex > 0 && (
              <button
                type="button"
                onClick={() => setAlbumIndex((i) => Math.max(0, i - 1))}
                aria-label="Previous slide"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            {albumIndex < mediaList.length - 1 && (
              <button
                type="button"
                onClick={() => setAlbumIndex((i) => Math.min(mediaList.length - 1, i + 1))}
                aria-label="Next slide"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </>
        )}
      </div>
    );
  };

  const renderHeaderIcon = (type?: PostType) => {
    switch (type) {
      case 'REEL':
        return <Film className="w-4 h-4 text-blue-600" />;
      case 'ALBUM':
        return <Layers className="w-4 h-4 text-blue-600" />;
      case 'POLL':
        return <BarChart2 className="w-4 h-4 text-blue-600" />;
      case 'TEXT':
        return <FileText className="w-4 h-4 text-blue-600" />;
      case 'LIVE':
        return <Radio className="w-4 h-4 text-rose-500" />;
      default:
        return null;
    }
  };

  return (
    <ResponsiveDialog
      isOpen={Boolean(postId)}
      onClose={onClose}
      maxWidth="lg"
      ariaLabel="Post Insights"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {renderHeaderIcon(post?.type)}
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 leading-tight truncate">
              {post ? `${POST_TYPE_LABEL[post.type] || 'Post'} Insights` : 'Post Insights'}
            </h2>
            {post?.createdAt && (
              <p className="text-[11px] text-slate-400 leading-tight">
                {formatPostDate(post.createdAt)}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close post insights"
          className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Content */}
      <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
        {/* Loading State */}
        {isLoading && (
          <div data-testid="post-insights-loading" className="space-y-4 animate-pulse">
            <div className="w-full h-64 rounded-2xl bg-slate-200/70" />
            <div className="h-4 w-3/4 rounded-full bg-slate-200/70" />
            <div className="grid grid-cols-3 gap-2.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-20 rounded-2xl bg-slate-200/70" />
              ))}
            </div>
          </div>
        )}

        {/* Error State */}
        {!isLoading && isError && (
          <div
            data-testid="post-insights-error"
            className="py-10 flex flex-col items-center justify-center text-center"
          >
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-500 flex items-center justify-center mb-3">
              <AlertCircle className="w-6 h-6 stroke-[1.75]" />
            </div>
            <p className="text-sm font-semibold text-slate-800">
              Unable to load post insights
            </p>
            <p className="text-xs text-slate-400 mt-1 max-w-[260px]">
              {error instanceof Error
                ? error.message
                : 'Something went wrong while fetching this post.'}
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              className="mt-4 px-4 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {/* Empty / Not Found State */}
        {!isLoading && !isError && !post && (
          <div
            data-testid="post-insights-empty"
            className="py-10 flex flex-col items-center justify-center text-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-slate-50 border border-slate-100 text-slate-300 flex items-center justify-center mb-3">
              <Layers className="w-6 h-6 stroke-[1.5]" />
            </div>
            <p className="text-sm font-semibold text-slate-800">Post not found</p>
            <p className="text-xs text-slate-400 mt-1">
              This post may have been removed or is unavailable.
            </p>
          </div>
        )}

        {/* Loaded Content + Insights Below */}
        {!isLoading && !isError && post && (
          <>
            {renderContent(post)}

            {/* Caption (skip for TEXT posts since it's already the hero content) */}
            {post.type !== 'TEXT' && post.caption && (
              <p className="text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                {post.caption}
              </p>
            )}

            {/* Engagement Insights Section (directly below content) */}
            <section
              aria-label="Engagement insights"
              className="pt-2 border-t border-slate-100 space-y-2.5"
            >
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Insights
              </h3>
              <div className="grid grid-cols-3 gap-2.5">
                {/* Views */}
                <div
                  data-testid="insight-views"
                  className="rounded-2xl bg-slate-50 border border-slate-100 p-3 flex flex-col items-center justify-center text-center gap-1"
                >
                  <Eye className="w-4 h-4 text-blue-600 stroke-[2]" />
                  <span className="text-base sm:text-lg font-bold text-slate-900 leading-none">
                    {(post.viewCount ?? 0).toLocaleString()}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">Views</span>
                </div>

                {/* Likes */}
                <button
                  type="button"
                  data-testid="insight-likes"
                  onClick={handleToggleLike}
                  disabled={!user || isTogglingLike || post.processingStatus !== 'READY'}
                  aria-label={post.likedByMe ? 'Unlike post' : 'Like post'}
                  aria-pressed={post.likedByMe}
                  className="rounded-2xl bg-slate-50 border border-slate-100 hover:bg-slate-100/80 disabled:hover:bg-slate-50 disabled:cursor-default p-3 flex flex-col items-center justify-center text-center gap-1 transition-colors"
                >
                  <Heart
                    className={`w-4 h-4 stroke-[2] transition-colors ${
                      post.likedByMe
                        ? 'text-red-500 fill-red-500'
                        : 'text-rose-500'
                    }`}
                  />
                  <span className="text-base sm:text-lg font-bold text-slate-900 leading-none">
                    {(post.likeCount ?? 0).toLocaleString()}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">Likes</span>
                </button>

                {/* Comments */}
                <div
                  data-testid="insight-comments"
                  className="rounded-2xl bg-slate-50 border border-slate-100 p-3 flex flex-col items-center justify-center text-center gap-1"
                >
                  <MessageCircle className="w-4 h-4 text-emerald-600 stroke-[2]" />
                  <span className="text-base sm:text-lg font-bold text-slate-900 leading-none">
                    {(post.commentCount ?? 0).toLocaleString()}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">Comments</span>
                </div>
              </div>
            </section>

            {/* Full Inline Comments Section (directly below content & insights) */}
            <PostCommentsSection
              postId={post.id}
              postAuthorId={post.authorId}
              commentCount={post.commentCount ?? 0}
              canInteract={post.processingStatus === 'READY'}
            />
          </>
        )}
      </div>
    </ResponsiveDialog>
  );
}
