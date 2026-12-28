'use client';

import React, { useEffect, useRef } from 'react';
import {
  BarChart2,
  FileText,
  Film,
  ImageOff,
  Layers,
  Radio,
  RefreshCw,
  Video,
} from 'lucide-react';
import type { ProfilePostCategory, UserGridPostItem } from '@social/types';
import { ComponentLoader } from '@/components/ui/loader';
import { ProfilePostPreviewCard } from './profile-post-preview-card';

interface ProfilePostsGridProps {
  items: UserGridPostItem[];
  category?: ProfilePostCategory;
  isOwnProfile?: boolean;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  onFetchNextPage: () => void;
  onRetry: () => void;
  onPostClick?: (post: UserGridPostItem) => void;
  onInspectClick?: (post: UserGridPostItem) => void;
  compactBottom?: boolean;
}

const EMPTY_STATE_COPY: Record<
  ProfilePostCategory,
  {
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  ALL: {
    title: 'No posts yet',
    description: 'Published posts across all formats will appear here.',
    icon: Layers,
  },
  VIDEO: {
    title: 'No videos yet',
    description: 'Published videos will appear here.',
    icon: Video,
  },
  REEL: {
    title: 'No reels yet',
    description: 'Short-form vertical reels will appear here.',
    icon: Film,
  },
  POLL: {
    title: 'No polls yet',
    description: 'Published polls and voting results will appear here.',
    icon: BarChart2,
  },
  TEXT_POST: {
    title: 'No text posts yet',
    description: 'Published text posts will appear here.',
    icon: FileText,
  },
  LIVE: {
    title: 'No live broadcasts yet',
    description: 'Active and past live streams will appear here.',
    icon: Radio,
  },
};

function getGridClassName(category: ProfilePostCategory): string {
  switch (category) {
    case 'VIDEO':
    case 'LIVE':
      return 'grid grid-cols-1 sm:grid-cols-2 gap-3';
    case 'POLL':
    case 'TEXT_POST':
      return 'grid grid-cols-1 sm:grid-cols-2 gap-3';
    case 'REEL':
      return 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 md:gap-3';
    case 'ALL':
    default:
      return 'grid grid-cols-2 sm:grid-cols-3 gap-2 md:gap-3';
  }
}

function getSkeletonAspectClass(category: ProfilePostCategory): string {
  switch (category) {
    case 'VIDEO':
    case 'LIVE':
      return 'aspect-video rounded-2xl';
    case 'POLL':
    case 'TEXT_POST':
      return 'h-40 rounded-2xl';
    case 'REEL':
      return 'aspect-[9/16] rounded-xl';
    case 'ALL':
    default:
      return 'aspect-square rounded-xl';
  }
}

export function ProfilePostsGrid({
  items,
  category = 'ALL',
  isOwnProfile = false,
  isLoading,
  isError,
  errorMessage,
  hasNextPage,
  isFetchingNextPage,
  onFetchNextPage,
  onRetry,
  onPostClick,
  onInspectClick,
  compactBottom = false,
}: ProfilePostsGridProps) {
  const observerRef = useRef<HTMLDivElement | null>(null);

  // Infinite Scroll Intersection Observer
  useEffect(() => {
    if (!hasNextPage || isFetchingNextPage || isLoading) return;

    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onFetchNextPage();
        }
      },
      { threshold: 0.1 },
    );

    const currentTarget = observerRef.current;
    if (currentTarget) {
      observer.observe(currentTarget);
    }

    return () => {
      if (currentTarget) {
        observer.unobserve(currentTarget);
      }
    };
  }, [hasNextPage, isFetchingNextPage, isLoading, onFetchNextPage]);

  const gridClassName = getGridClassName(category);

  // Loading State (Skeleton matching active category layout)
  if (isLoading && items.length === 0) {
    const skeletonCount = category === 'VIDEO' || category === 'LIVE' || category === 'POLL' || category === 'TEXT_POST' ? 4 : 9;
    const skeletonClass = getSkeletonAspectClass(category);
    return (
      <div
        data-testid="profile-posts-loading"
        className={`w-full px-4 sm:px-5 mt-3 pb-6 ${gridClassName}`}
      >
        {Array.from({ length: skeletonCount }).map((_, i) => (
          <div
            key={i}
            className={`${skeletonClass} bg-slate-200/70 animate-pulse`}
          />
        ))}
      </div>
    );
  }

  // Error State
  if (isError && items.length === 0) {
    return (
      <div
        data-testid="profile-posts-error"
        className="w-full px-5 py-12 flex flex-col items-center justify-center text-center"
      >
        <div className="w-12 h-12 rounded-full bg-red-50 text-red-500 flex items-center justify-center mb-3">
          <ImageOff className="w-6 h-6 stroke-[1.75]" />
        </div>
        <p className="text-sm font-semibold text-slate-800">
          Failed to load posts
        </p>
        <p className="text-xs text-slate-400 mt-1 max-w-[260px]">
          {errorMessage || 'There was an issue fetching posts. Please try again.'}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 px-4 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      </div>
    );
  }

  // Empty State (category-specific, never shows mock content)
  if (items.length === 0) {
    const empty = EMPTY_STATE_COPY[category] || EMPTY_STATE_COPY.ALL;
    const EmptyIcon = empty.icon;
    return (
      <div
        data-testid={`profile-posts-empty-${category}`}
        className="w-full px-5 py-16 flex flex-col items-center justify-center text-center"
      >
        <div className="w-14 h-14 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-300 mb-3 shadow-2xs">
          <EmptyIcon className="w-7 h-7 stroke-[1.5]" />
        </div>
        <p className="text-sm font-semibold text-slate-800">{empty.title}</p>
        <p className="text-xs text-slate-400 mt-1 max-w-[240px]">
          {empty.description}
        </p>
      </div>
    );
  }

  // Populated Grid / Cards
  return (
    <div
      data-testid={`profile-posts-grid-${category}`}
      className={`w-full px-4 sm:px-5 mt-3 flex flex-col ${compactBottom ? 'pb-2' : 'pb-6'}`}
    >
      <div className={gridClassName}>
        {items.map((post) => (
          <ProfilePostPreviewCard
            key={post.id}
            post={post}
            category={category}
            isOwnProfile={isOwnProfile}
            onPostClick={onPostClick}
            onInspectClick={onInspectClick}
          />
        ))}
      </div>

      {/* Inline error banner when pagination fails after initial items loaded */}
      {isError && items.length > 0 && (
        <div className="mt-4 flex items-center justify-center gap-2 text-xs text-red-600">
          <span>Failed to load more posts.</span>
          <button
            type="button"
            onClick={onRetry}
            className="font-semibold underline hover:text-red-700"
          >
            Retry
          </button>
        </div>
      )}

      {/* Sentinel Element for Infinite Scroll */}
      <div ref={observerRef} className="w-full min-h-[24px] mt-2 flex justify-center items-center">
        {isFetchingNextPage && (
          <ComponentLoader size="xs" tone="primary" label="Loading more posts..." />
        )}
      </div>
    </div>
  );
}
