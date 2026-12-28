'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { ChevronLeft, AlertCircle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { usePostDetail } from '@/hooks/use-post-detail';
import { useAuth } from '@/providers/auth-provider';
import { api } from '@/lib/api-client';
import { PostCard } from '@/components/post-card';
import { PostCommentsSection } from '@/components/profile/post-comments-section';
import { ToastBanner } from '@/components/ui/toast-banner';
import { SectionLoader } from '@/components/ui/loader';
import { mapFeedPostToUiPost, type Post } from '@/types/post';

const ShareToChatSheet = dynamic(
  () => import('@/components/share-to-chat-sheet').then((m) => m.ShareToChatSheet),
  { ssr: false },
);

export default function PostDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const postId = typeof params?.id === 'string' ? params.id : '';

  const { data: postDto, isLoading, isError, error } = usePostDetail({ postId });
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [animatingHeart, setAnimatingHeart] = useState(false);
  const commentsContainerRef = React.useRef<HTMLDivElement | null>(null);

  const scrollToComments = () => {
    const el = commentsContainerRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const input = el.querySelector('input[aria-label="Add a comment"]') as HTMLInputElement | null;
    if (input) {
      setTimeout(() => input.focus(), 200);
    }
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

  const post = useMemo<Post | null>(() => {
    if (!postDto) return null;
    return mapFeedPostToUiPost(postDto, user?.id);
  }, [postDto, user?.id]);

  const handleToggleLike = async () => {
    if (!post) return;
    if (!user) {
      showToast('Please sign in to like posts');
      return;
    }
    const nextLiked = !post.likedByMe;
    const res = nextLiked
      ? await api.posts.like(post.id)
      : await api.posts.unlike(post.id);
    if (res.success && res.data) {
      queryClient.setQueryData(['post-detail', postId], (prev: any) =>
        prev
          ? {
              ...prev,
              likedByMe: res.data!.liked,
              likeCount: res.data!.likeCount,
            }
          : prev,
      );
    }
  };

  const handleDoubleTap = () => {
    if (!post) return;
    setAnimatingHeart(true);
    setTimeout(() => setAnimatingHeart(false), 600);
    if (!post.likedByMe) {
      void handleToggleLike();
    }
  };

  const handleToggleSave = async () => {
    if (!post) return;
    if (!user) {
      showToast('Please sign in to save posts');
      return;
    }
    const res = post.savedByMe
      ? await api.posts.unsave(post.id)
      : await api.posts.save(post.id);
    if (res.success && res.data) {
      queryClient.setQueryData(['post-detail', postId], (prev: any) =>
        prev ? { ...prev, savedByMe: res.data!.saved } : prev,
      );
      showToast(res.data.saved ? 'Saved post' : 'Removed from saved');
    }
  };

  return (
    <div className="min-h-[100dvh] bg-slate-50 pb-20">
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-slate-100 px-3 py-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Back"
          className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-700 transition"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-bold text-slate-900">Post</h1>
      </div>

      <div className="max-w-xl mx-auto pt-3 px-0 sm:px-3">
        {isLoading ? (
          <SectionLoader label="Loading post..." size="md" tone="primary" minHeightClassName="py-16" />
        ) : isError || !post ? (
          <div className="mx-3 mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <AlertCircle className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <h2 className="text-sm font-bold text-slate-900">Content unavailable</h2>
            <p className="text-xs text-slate-500 mt-1">
              {error instanceof Error
                ? error.message
                : 'This post may have been deleted or you do not have access to it.'}
            </p>
            <Link
              href="/"
              className="inline-flex items-center justify-center mt-4 px-4 py-2 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition"
            >
              Back to Home
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            <PostCard
              post={post}
              isPriority
              isAuthenticated={Boolean(user)}
              showInlineComments={false}
              animatingHeart={animatingHeart}
              onToggleLike={handleToggleLike}
              onDoubleTap={handleDoubleTap}
              onToggleSave={handleToggleSave}
              onShare={(p) => {
                if (!user) {
                  showToast('Please sign in to share posts');
                  return;
                }
                setSharePost(p);
              }}
              onToggleFollow={() => {
                const handle = post.author.username || post.author.id;
                if (handle) {
                  router.push(`/profile/${encodeURIComponent(handle)}`);
                }
              }}
              onOpenComments={() => {
                scrollToComments();
              }}
              onSearchTag={(tag) => router.push(`/search?q=${encodeURIComponent(tag)}`)}
              onReport={() => showToast('Open this post from the feed to report it')}
              onRemove={() => router.back()}
            />

            {/* Full comments always visible below the post on the post detail page */}
            <div
              ref={commentsContainerRef}
              id="post-comments-section-anchor"
              className="mx-0 sm:mx-0 bg-white sm:rounded-2xl border border-slate-100 px-4 py-4 shadow-2xs"
            >
              <PostCommentsSection
                postId={post.id}
                postAuthorId={post.author.id || ''}
                commentCount={post.commentCount}
                canInteract={!post.processingStatus || post.processingStatus === 'READY'}
              />
            </div>
          </div>
        )}
      </div>

      <ShareToChatSheet
        post={sharePost}
        isOpen={Boolean(sharePost)}
        onClose={() => setSharePost(null)}
        onShared={(result) => {
          queryClient.setQueryData(['post-detail', postId], (prev: any) =>
            prev ? { ...prev, shareCount: result.shareCount } : prev,
          );
          if (result.sent.length > 0 && result.failed.length === 0) {
            showToast(
              `Shared to ${result.sent.length} ${result.sent.length === 1 ? 'chat' : 'chats'}`,
            );
          }
        }}
      />

      {toastMessage && <ToastBanner message={toastMessage} />}
    </div>
  );
}
