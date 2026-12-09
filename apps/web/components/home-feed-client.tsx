'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import {
  X,
  Sparkles,
  LogIn,
} from 'lucide-react';
import { useAuth } from '@/providers/auth-provider';
import { SearchBar } from '@/components/search-bar';
import type { UserStoryGroup } from '@/lib/stories-data';
import { api } from '@/lib/api-client';
import { PostCard } from '@/components/post-card';
import type { Post, CommentItem } from '@/types/post';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { ToastBanner } from '@/components/ui/toast-banner';

const ReportBottomSheet = dynamic(
  () => import('@/components/report-bottom-sheet').then((m) => m.ReportBottomSheet),
  { ssr: false }
);

interface HomeFeedClientProps {
  initialPosts: Post[];
  initialStories: UserStoryGroup[];
  hasSessionCookie: boolean;
}

export function HomeFeedClient({
  initialPosts,
  initialStories,
  hasSessionCookie,
}: HomeFeedClientProps) {
  const { user, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<'for-you' | 'following'>('for-you');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedStories, setFeedStories] = useState<UserStoryGroup[]>(initialStories);
  const [posts, setPosts] = useState<Post[]>(initialPosts);

  useEffect(() => {
    let cancelled = false;
    const loadStories = () => {
      api.stories
        .getFeed()
        .then((res) => {
          if (!cancelled && res.success && res.data && res.data.length > 0) {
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
            const merged = [
              ...mapped,
              ...initialStories.filter(
                (m) => !mapped.some((a) => a.username.toLowerCase() === m.username.toLowerCase())
              ),
            ];
            setFeedStories(merged);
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

    const timer = setTimeout(loadStories, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [initialStories]);

  const [animatingHeartPostId, setAnimatingHeartPostId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeCommentPost, setActiveCommentPost] = useState<Post | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [reportingPost, setReportingPost] = useState<Post | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2400);
  }, []);

  const handleToggleLike = useCallback((postId: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          const nextLiked = !post.likedByMe;
          const nextCount = nextLiked ? post.likeCount + 1 : Math.max(0, post.likeCount - 1);
          return {
            ...post,
            likedByMe: nextLiked,
            likeCount: nextCount,
          };
        }
        return post;
      })
    );
  }, []);

  const handleDoubleTap = useCallback((postId: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          const nextLiked = true;
          const nextCount = post.likedByMe ? post.likeCount : post.likeCount + 1;
          return {
            ...post,
            likedByMe: nextLiked,
            likeCount: nextCount,
          };
        }
        return post;
      })
    );
    setAnimatingHeartPostId(postId);
    setTimeout(() => setAnimatingHeartPostId(null), 900);
  }, []);

  const handleToggleSave = useCallback((postId: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          const nextSaved = !post.savedByMe;
          showToast(nextSaved ? 'Saved to bookmarks' : 'Removed from bookmarks');
          return {
            ...post,
            savedByMe: nextSaved,
          };
        }
        return post;
      })
    );
  }, [showToast]);

  const handleShare = useCallback(async (post: Post) => {
    const url = typeof window !== 'undefined' ? `${window.location.origin}/profile/${post.author.username}` : '';
    if (typeof window !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(url || window.location.href);
      showToast(`Link for @${post.author.username}'s post copied`);
    } else {
      showToast('Share link ready');
    }
  }, [showToast]);

  const handleToggleFollow = useCallback((username: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.author.username === username) {
          const nextFollowing = !post.author.isFollowing;
          showToast(nextFollowing ? `Followed @${username}` : `Unfollowed @${username}`);
          return {
            ...post,
            author: {
              ...post.author,
              isFollowing: nextFollowing,
            },
          };
        }
        return post;
      })
    );
  }, [showToast]);

  const handleOpenComments = useCallback((post: Post) => {
    setActiveCommentPost(post);
    setCommentInput('');
  }, []);

  const handleRemovePost = useCallback((postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    showToast('Post removed from feed');
  }, [showToast]);

  const handleReport = useCallback((post: Post) => {
    setReportingPost(post);
  }, []);

  const handleReportSubmit = useCallback((_post: Post, _comment: string) => {
    showToast('Report submitted. Thank you for your feedback.');
  }, [showToast]);

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim() || !activeCommentPost) return;

    const newComment: CommentItem = {
      id: Date.now().toString(),
      user: 'you',
      text: commentInput.trim(),
      timeAgo: 'Just now',
    };

    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === activeCommentPost.id) {
          const updatedComments = [...post.comments, newComment];
          const updatedPost = {
            ...post,
            comments: updatedComments,
            commentCount: post.commentCount + 1,
          };
          setActiveCommentPost(updatedPost);
          return updatedPost;
        }
        return post;
      })
    );

    setCommentInput('');
    showToast('Comment posted');
  };

  // Filter posts based on active tab and search query
  const displayedPosts = useMemo(() => {
    return posts.filter((post) => {
      if (activeTab === 'following' && !post.author.isFollowing) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchAuthor = post.author.username.toLowerCase().includes(q) || post.author.displayName.toLowerCase().includes(q);
        const matchLocation = post.author.location.toLowerCase().includes(q);
        const matchCaption = post.caption.toLowerCase().includes(q);
        const matchTags = post.tags?.some((t) => t.toLowerCase().includes(q));
        return matchAuthor || matchLocation || matchCaption || matchTags;
      }
      return true;
    });
  }, [posts, activeTab, searchQuery]);

  const filteredStories = useMemo(() => {
    return searchQuery
      ? feedStories.filter((s) => s.username.toLowerCase().includes(searchQuery.toLowerCase()))
      : feedStories;
  }, [feedStories, searchQuery]);

  // Avoid CLS: while auth is loading, match the server-rendered session hint
  const showLoggedOutBanner = isLoading ? !hasSessionCookie : !user;

  return (
    <div className="flex-1 flex flex-col bg-white select-none relative pb-4 md:pb-8">
      {/* Toast Notification */}
      {toastMessage && <ToastBanner message={toastMessage} />}

      {/* 1. Top Header Bar (Mobile only; desktop uses SideNav) */}
      <header className="md:hidden w-full h-12 px-3 xs:px-4 flex items-center justify-between bg-white shrink-0 sticky top-0 z-30 border-b border-slate-50">
        {/* Left: Brand Knot circular emblem */}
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

        {/* Center: SocialFeed brand title */}
        <h1 className="text-[19px] font-bold text-blue-600 tracking-tight text-center truncate px-2">
          SocialFeed
        </h1>

        {/* Right: User avatar with blue ring OR Login button */}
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

      {/* Main Responsive Workspace (Centered Feed + Desktop Right Rail) */}
      <div className="w-full max-w-[1060px] mx-auto flex-1 flex flex-col xl:flex-row xl:items-start xl:justify-center xl:gap-8 md:px-6 md:py-5">
        {/* Primary Feed Column */}
        <div className="w-full max-w-[630px] mx-auto xl:mx-0 flex-1 min-w-0 flex flex-col">
          {/* Top Banner when user profile is not available (shown inline below xl, or in right rail on xl+) */}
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

          {/* 2. Search Bar with Smart Dropdown */}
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

          {/* 3. Stories Row */}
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

          {/* 4. Section Tabs: "For you" / "Following" */}
          <div className="px-3 xs:px-4 md:px-0 py-2 md:py-3 flex items-center justify-between shrink-0 border-b border-slate-100 md:border-b-0">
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

          {/* 5. Main Feed Posts (10 Unique Creators) */}
          <div className="flex-1 flex flex-col divide-y divide-slate-100 md:divide-y-0 md:gap-5">
            {displayedPosts.length > 0 ? (
              displayedPosts.map((post, index) => (
                <PostCard
                  key={post.id}
                  post={post}
                  isPriority={index === 0}
                  animatingHeart={animatingHeartPostId === post.id}
                  onToggleLike={handleToggleLike}
                  onDoubleTap={handleDoubleTap}
                  onToggleSave={handleToggleSave}
                  onShare={handleShare}
                  onToggleFollow={handleToggleFollow}
                  onOpenComments={handleOpenComments}
                  onSearchTag={(tag) => setSearchQuery(tag)}
                  onReport={handleReport}
                  onRemove={handleRemovePost}
                />
              ))
            ) : (
              /* Empty Search / Following Tab State */
              <div className="p-8 text-center flex flex-col items-center justify-center min-h-[300px] space-y-2">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">
                  {activeTab === 'following' ? 'No Following Posts Yet' : 'No Results Found'}
                </h3>
                <p className="text-xs text-slate-500 max-w-[260px]">
                  {activeTab === 'following'
                    ? 'Follow more creators from "For you" to see their updates here.'
                    : `We couldn't find any posts matching "${searchQuery}".`}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('for-you');
                    setSearchQuery('');
                  }}
                  className="text-xs font-semibold text-blue-600 hover:underline pt-2"
                >
                  Reset Filters
                </button>
              </div>
            )}

            {/* Feed Footer */}
            {displayedPosts.length > 0 && (
              <div className="py-8 text-center text-xs text-slate-400 flex items-center justify-center gap-1.5">
                <Sparkles className="w-4 h-4 text-blue-500" />
                <span>You&apos;ve viewed all {displayedPosts.length} posts!</span>
              </div>
            )}
          </div>
        </div>

        {/* Desktop Right Rail (1280px+ / 1440px+) */}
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
        onClose={() => setActiveCommentPost(null)}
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
                onClick={() => setActiveCommentPost(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full shrink-0"
                aria-label="Close comments"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-3 space-y-3 max-h-64 md:max-h-80 no-scrollbar">
              {activeCommentPost.comments.map((c) => (
                <div key={c.id} className="text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">
                      @{c.user}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0">{c.timeAgo}</span>
                  </div>
                  <p className="text-slate-600 break-words">{c.text}</p>
                </div>
              ))}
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
                disabled={!commentInput.trim()}
              >
                Post
              </button>
            </form>
          </>
        )}
      </ResponsiveDialog>
    </div>
  );
}
