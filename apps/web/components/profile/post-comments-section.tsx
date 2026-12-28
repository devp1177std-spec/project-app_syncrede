'use client';

import React, { useState } from 'react';
import { InfiniteData, useQueryClient } from '@tanstack/react-query';
import {
  MessageCircle,
  Send,
  Trash2,
  CornerDownRight,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  RefreshCw,
  Loader2,
  X,
} from 'lucide-react';
import type { PostCommentDto, PostCommentsResponseDto } from '@social/types';
import { useAuth } from '@/providers/auth-provider';
import { usePostComments } from '@/hooks/use-post-comments';
import { apiClient } from '@/lib/api-client';
import { applyPostEngagementUpdate } from '@/lib/post-engagement-sync';
import { VerifiedBadge } from '@/components/ui/verified-badge';

interface PostCommentsSectionProps {
  postId: string;
  postAuthorId: string;
  commentCount: number;
  canInteract?: boolean;
}

function formatCommentTimestamp(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;

  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  });
}

function CommentAvatar({
  avatarUrl,
  displayName,
  size = 'md',
}: {
  avatarUrl?: string | null;
  displayName: string;
  size?: 'sm' | 'md';
}) {
  const sizeClass = size === 'sm' ? 'w-6 h-6 text-[10px]' : 'w-8 h-8 text-xs';
  const initial = (displayName || 'U').trim().charAt(0).toUpperCase();

  if (avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt={displayName}
        className={`${sizeClass} rounded-full object-cover border border-slate-100 shrink-0 bg-slate-100`}
        loading="lazy"
      />
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-full bg-gradient-to-tr from-slate-200 to-slate-100 text-slate-500 font-bold flex items-center justify-center shrink-0 border border-slate-100`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}

export function PostCommentsSection({
  postId,
  postAuthorId,
  commentCount,
  canInteract = true,
}: PostCommentsSectionProps) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const {
    data,
    isLoading,
    isError,
    error,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
  } = usePostComments({
    postId,
    limit: 20,
    enabled: canInteract,
  });

  const [commentText, setCommentText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<{
    id: string;
    username: string;
  } | null>(null);

  // Per-comment replies state (loaded lazily on expand, or immediately when posting a reply)
  const [repliesByParent, setRepliesByParent] = useState<
    Record<
      string,
      {
        items: PostCommentDto[];
        expanded: boolean;
        loading: boolean;
        hasMore: boolean;
        nextCursor?: string;
        error?: string | null;
      }
    >
  >({});

  const comments = data?.pages.flatMap((page) => page.items) ?? [];

  const canDeleteComment = (comment: PostCommentDto): boolean => {
    if (!user || comment.id.startsWith('temp-')) return false;
    return comment.author.id === user.id || postAuthorId === user.id;
  };

  const loadReplies = async (parentId: string, cursor?: string) => {
    setRepliesByParent((prev) => ({
      ...prev,
      [parentId]: {
        items: cursor ? prev[parentId]?.items ?? [] : [],
        expanded: true,
        loading: true,
        hasMore: prev[parentId]?.hasMore ?? false,
        nextCursor: prev[parentId]?.nextCursor,
        error: null,
      },
    }));

    try {
      const res = await apiClient.posts.getComments(postId, {
        parentId,
        cursor,
        limit: 20,
      });

      if (res.success && res.data) {
        setRepliesByParent((prev) => {
          const existing = cursor ? prev[parentId]?.items ?? [] : [];
          const existingIds = new Set(existing.map((c) => c.id));
          const merged = [
            ...existing,
            ...res.data!.items.filter((c) => !existingIds.has(c.id)),
          ];
          return {
            ...prev,
            [parentId]: {
              items: merged,
              expanded: true,
              loading: false,
              hasMore: res.data!.hasMore,
              nextCursor: res.data!.nextCursor,
              error: null,
            },
          };
        });
      } else {
        setRepliesByParent((prev) => ({
          ...prev,
          [parentId]: {
            ...(prev[parentId] ?? { items: [], expanded: true, hasMore: false }),
            loading: false,
            error: res.error?.message || 'Failed to load replies',
          },
        }));
      }
    } catch {
      setRepliesByParent((prev) => ({
        ...prev,
        [parentId]: {
          ...(prev[parentId] ?? { items: [], expanded: true, hasMore: false }),
          loading: false,
          error: 'Failed to load replies',
        },
      }));
    }
  };

  const toggleReplies = (parentId: string) => {
    const current = repliesByParent[parentId];
    if (current?.expanded) {
      setRepliesByParent((prev) => ({
        ...prev,
        [parentId]: { ...prev[parentId], expanded: false },
      }));
      return;
    }

    if (current && current.items.length > 0 && !current.error) {
      setRepliesByParent((prev) => ({
        ...prev,
        [parentId]: { ...prev[parentId], expanded: true },
      }));
      return;
    }

    void loadReplies(parentId);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed || !user || isSubmitting || !canInteract) return;

    setActionError(null);
    const parentId = replyTarget?.id;
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const nowIso = new Date().toISOString();
    const optimisticComment: PostCommentDto = {
      id: tempId,
      postId,
      parentId: parentId ?? null,
      text: trimmed,
      createdAt: nowIso,
      updatedAt: nowIso,
      author: {
        id: user.id,
        username: user.username || 'you',
        displayName: user.name || user.username || 'You',
        avatarUrl: user.avatarUrl ?? null,
        isVerified: Boolean(user.isVerified),
      },
      replyCount: 0,
    };

    const prevCount = commentCount;
    const optimisticCount = prevCount + 1;
    const prevQueryData = queryClient.getQueryData<
      InfiniteData<PostCommentsResponseDto, string | undefined>
    >(['post-comments', postId]);

    setCommentText('');
    setReplyTarget(null);
    setIsSubmitting(true);

    // Optimistic count sync across insights modal + profile grid
    applyPostEngagementUpdate(queryClient, {
      postId,
      commentCount: optimisticCount,
    });

    if (parentId) {
      // Optimistically show reply under parent & bump replyCount on parent
      setRepliesByParent((prev) => {
        const existing = prev[parentId] ?? {
          items: [],
          expanded: true,
          loading: false,
          hasMore: false,
        };
        return {
          ...prev,
          [parentId]: {
            ...existing,
            expanded: true,
            items: [...existing.items, optimisticComment],
          },
        };
      });
      queryClient.setQueryData<
        InfiniteData<PostCommentsResponseDto, string | undefined>
      >(['post-comments', postId], (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((c) =>
              c.id === parentId
                ? { ...c, replyCount: (c.replyCount ?? 0) + 1 }
                : c,
            ),
          })),
        };
      });
    } else {
      queryClient.setQueryData<
        InfiniteData<PostCommentsResponseDto, string | undefined>
      >(['post-comments', postId], (old) => {
        if (!old) {
          return {
            pageParams: [undefined],
            pages: [{ items: [optimisticComment], hasMore: false }],
          };
        }
        const lastIdx = old.pages.length - 1;
        return {
          ...old,
          pages: old.pages.map((page, idx) =>
            idx === lastIdx
              ? { ...page, items: [...page.items, optimisticComment] }
              : page,
          ),
        };
      });
    }

    try {
      const res = await apiClient.posts.addComment(postId, {
        text: trimmed,
        ...(parentId ? { parentId } : {}),
      });

      if (res.success && res.data) {
        const created = res.data;
        if (parentId) {
          setRepliesByParent((prev) => {
            const existing = prev[parentId];
            if (!existing) return prev;
            return {
              ...prev,
              [parentId]: {
                ...existing,
                items: existing.items.map((c) => (c.id === tempId ? created : c)),
              },
            };
          });
        } else {
          queryClient.setQueryData<
            InfiniteData<PostCommentsResponseDto, string | undefined>
          >(['post-comments', postId], (old) => {
            if (!old) return old;
            return {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                items: page.items.map((c) => (c.id === tempId ? created : c)),
              })),
            };
          });
        }
      } else {
        throw new Error(res.error?.message || 'Failed to post comment');
      }
    } catch (err) {
      // Roll back optimistic comment/reply and count
      applyPostEngagementUpdate(queryClient, {
        postId,
        commentCount: prevCount,
      });
      if (prevQueryData) {
        queryClient.setQueryData(['post-comments', postId], prevQueryData);
      }
      if (parentId) {
        setRepliesByParent((prev) => {
          const existing = prev[parentId];
          if (!existing) return prev;
          return {
            ...prev,
            [parentId]: {
              ...existing,
              items: existing.items.filter((c) => c.id !== tempId),
            },
          };
        });
      }
      setCommentText(trimmed);
      setActionError(err instanceof Error ? err.message : 'Failed to post comment');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (comment: PostCommentDto, parentId?: string) => {
    if (!canDeleteComment(comment)) return;
    setActionError(null);

    const prevCount = commentCount;
    const optimisticCount = Math.max(0, prevCount - 1);
    const prevQueryData = queryClient.getQueryData<
      InfiniteData<PostCommentsResponseDto, string | undefined>
    >(['post-comments', postId]);
    const prevReplies = parentId ? repliesByParent[parentId] : undefined;

    applyPostEngagementUpdate(queryClient, {
      postId,
      commentCount: optimisticCount,
    });

    if (parentId) {
      setRepliesByParent((prev) => {
        const existing = prev[parentId];
        if (!existing) return prev;
        return {
          ...prev,
          [parentId]: {
            ...existing,
            items: existing.items.filter((c) => c.id !== comment.id),
          },
        };
      });
      queryClient.setQueryData<
        InfiniteData<PostCommentsResponseDto, string | undefined>
      >(['post-comments', postId], (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((c) =>
              c.id === parentId
                ? { ...c, replyCount: Math.max(0, (c.replyCount ?? 0) - 1) }
                : c,
            ),
          })),
        };
      });
    } else {
      queryClient.setQueryData<
        InfiniteData<PostCommentsResponseDto, string | undefined>
      >(['post-comments', postId], (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.filter((c) => c.id !== comment.id),
          })),
        };
      });
    }

    try {
      const res = await apiClient.posts.deleteComment(postId, comment.id);
      if (!res.success) {
        throw new Error(res.error?.message || 'Failed to delete comment');
      }
    } catch (err) {
      applyPostEngagementUpdate(queryClient, {
        postId,
        commentCount: prevCount,
      });
      if (prevQueryData) {
        queryClient.setQueryData(['post-comments', postId], prevQueryData);
      }
      if (parentId && prevReplies) {
        setRepliesByParent((prev) => ({
          ...prev,
          [parentId]: prevReplies,
        }));
      }
      setActionError(err instanceof Error ? err.message : 'Failed to delete comment');
    }
  };

  if (!canInteract) {
    return null;
  }

  return (
    <section
      aria-label="Comments"
      data-testid="post-comments-section"
      className="pt-3 border-t border-slate-100 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <MessageCircle className="w-3.5 h-3.5" />
          <span>Comments ({commentCount.toLocaleString()})</span>
        </h3>
      </div>

      {/* Inline Comment Composer */}
      {user ? (
        <form onSubmit={handleSubmit} className="space-y-1.5">
          {replyTarget && (
            <div className="flex items-center justify-between px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-[11px] font-medium">
              <span className="flex items-center gap-1 truncate">
                <CornerDownRight className="w-3 h-3 shrink-0" />
                Replying to @{replyTarget.username}
              </span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Cancel reply"
                className="p-0.5 hover:bg-blue-100 rounded-full"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <CommentAvatar
              avatarUrl={user.avatarUrl}
              displayName={user.name || user.username || 'You'}
              size="sm"
            />
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={
                replyTarget
                  ? `Reply to @${replyTarget.username}...`
                  : 'Write a comment...'
              }
              aria-label="Add a comment"
              className="flex-1 min-w-0 bg-slate-100 px-3 py-2 rounded-full text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:bg-white border border-transparent focus:border-blue-400 transition"
            />
            <button
              type="submit"
              disabled={!commentText.trim() || isSubmitting}
              aria-label="Post comment"
              className="h-8 px-3 rounded-full bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold flex items-center gap-1 transition-colors shrink-0"
            >
              {isSubmitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span className="hidden xs:inline">Post</span>
            </button>
          </div>
          {actionError && (
            <p role="alert" className="text-[11px] text-red-600 pl-8">
              {actionError}
            </p>
          )}
        </form>
      ) : (
        <p className="text-xs text-slate-400 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
          Sign in to add or reply to comments.
        </p>
      )}

      {/* Loading State */}
      {isLoading && (
        <div data-testid="comments-loading" className="space-y-3 py-2 animate-pulse">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-full bg-slate-200/70 shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 w-28 rounded-full bg-slate-200/70" />
                <div className="h-3 w-3/4 rounded-full bg-slate-200/70" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {!isLoading && isError && (
        <div
          data-testid="comments-error"
          className="py-6 flex flex-col items-center justify-center text-center gap-2 rounded-2xl bg-red-50/50 border border-red-100"
        >
          <AlertCircle className="w-5 h-5 text-red-500" />
          <p className="text-xs font-medium text-slate-700">
            {error instanceof Error ? error.message : 'Unable to load comments.'}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-3 py-1 rounded-full bg-white border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !isError && comments.length === 0 && (
        <div
          data-testid="comments-empty"
          className="py-6 flex flex-col items-center justify-center text-center rounded-2xl bg-slate-50 border border-slate-100"
        >
          <MessageCircle className="w-5 h-5 text-slate-300 mb-1.5" />
          <p className="text-xs font-semibold text-slate-600">No comments yet</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Be the first to share a thought on this post.
          </p>
        </div>
      )}

      {/* Full Comments List */}
      {!isLoading && !isError && comments.length > 0 && (
        <ul className="space-y-3" data-testid="comments-list">
          {comments.map((comment) => {
            const replyState = repliesByParent[comment.id];
            const replyCount = Math.max(
              comment.replyCount ?? 0,
              replyState?.items.length ?? 0,
            );
            const isTemp = comment.id.startsWith('temp-');

            return (
              <li
                key={comment.id}
                data-testid={`comment-item-${comment.id}`}
                className={`space-y-2 ${isTemp ? 'opacity-70' : ''}`}
              >
                <div className="flex items-start gap-2.5">
                  <CommentAvatar
                    avatarUrl={comment.author.avatarUrl}
                    displayName={comment.author.displayName || comment.author.username}
                  />

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          @{comment.author.username}
                        </span>
                        {comment.author.isVerified && <VerifiedBadge />}
                        <span className="text-[11px] text-slate-400 shrink-0">
                          · {formatCommentTimestamp(comment.createdAt)}
                        </span>
                      </div>

                      {canDeleteComment(comment) && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(comment)}
                          aria-label={`Delete comment by @${comment.author.username}`}
                          className="text-slate-400 hover:text-red-500 p-1 rounded-full transition-colors shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                      {comment.text}
                    </p>

                    <div className="flex items-center gap-3 pt-0.5">
                      {user && !isTemp && (
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTarget({
                              id: comment.id,
                              username: comment.author.username,
                            })
                          }
                          className="text-[11px] font-semibold text-slate-500 hover:text-blue-600 transition-colors"
                        >
                          Reply
                        </button>
                      )}

                      {replyCount > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleReplies(comment.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 transition-colors"
                        >
                          {replyState?.expanded ? (
                            <>
                              <ChevronUp className="w-3 h-3" />
                              Hide replies
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3 h-3" />
                              View {replyCount} {replyCount === 1 ? 'reply' : 'replies'}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Nested Replies Thread */}
                {replyState?.expanded && (
                  <div
                    data-testid={`replies-thread-${comment.id}`}
                    className="pl-10 space-y-2.5 border-l-2 border-slate-100 ml-4"
                  >
                    {replyState.loading && replyState.items.length === 0 && (
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 py-1">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Loading replies...
                      </div>
                    )}

                    {replyState.error && (
                      <p className="text-[11px] text-red-500">{replyState.error}</p>
                    )}

                    {replyState.items.map((reply) => (
                      <div
                        key={reply.id}
                        data-testid={`reply-item-${reply.id}`}
                        className="flex items-start gap-2"
                      >
                        <CommentAvatar
                          avatarUrl={reply.author.avatarUrl}
                          displayName={reply.author.displayName || reply.author.username}
                          size="sm"
                        />
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-[11px] font-bold text-slate-900 truncate">
                                @{reply.author.username}
                              </span>
                              {reply.author.isVerified && <VerifiedBadge />}
                              <span className="text-[10px] text-slate-400 shrink-0">
                                · {formatCommentTimestamp(reply.createdAt)}
                              </span>
                            </div>

                            {canDeleteComment(reply) && (
                              <button
                                type="button"
                                onClick={() => void handleDelete(reply, comment.id)}
                                aria-label={`Delete reply by @${reply.author.username}`}
                                className="text-slate-400 hover:text-red-500 p-0.5 rounded-full transition-colors shrink-0"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                            {reply.text}
                          </p>
                        </div>
                      </div>
                    ))}

                    {replyState.hasMore && (
                      <button
                        type="button"
                        disabled={replyState.loading}
                        onClick={() =>
                          void loadReplies(comment.id, replyState.nextCursor)
                        }
                        className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50"
                      >
                        {replyState.loading ? 'Loading...' : 'Load more replies'}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Load More Top-Level Comments Button */}
      {hasNextPage && (
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
            className="px-4 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            {isFetchingNextPage && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isFetchingNextPage ? 'Loading...' : 'Load more comments'}
          </button>
        </div>
      )}
    </section>
  );
}
