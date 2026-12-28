'use client';

import React from 'react';
import { AlertCircle, CheckCircle2, Compass, Loader2, RotateCcw, Sparkles, Tag, Hash } from 'lucide-react';
import type { ExhaustionInfoDto, ExhaustionType } from '@social/types';

export const EXHAUSTION_TYPE_LABELS: Record<ExhaustionType, string> = {
  NONE: 'Active',
  RELATED_CONTENT_FINISHED: 'Related content finished',
  RELATED_REELS_FINISHED: 'Related Reels finished',
  CANDIDATE_POOL_EXHAUSTED: 'Candidate pool exhausted',
  ALL_CONTENT_FINISHED: 'All available content finished',
};

export function getExhaustionHeadline(type: ExhaustionType, surface: 'HOME' | 'REELS'): string {
  switch (type) {
    case 'RELATED_REELS_FINISHED':
      return 'Related Reels finished';
    case 'RELATED_CONTENT_FINISHED':
      return 'Related content finished';
    case 'CANDIDATE_POOL_EXHAUSTED':
      return 'Recommendation pool exhausted';
    case 'ALL_CONTENT_FINISHED':
      return surface === 'REELS'
        ? 'All available Reels finished'
        : 'All available content finished';
    default:
      return '';
  }
}

interface FeedExhaustionBannerProps {
  variant: 'home' | 'reels';
  exhaustion: ExhaustionInfoDto;
  isContinuing?: boolean;
  isBrowsingSeen?: boolean;
  continueError?: string | null;
  onContinueRemaining?: () => void;
  onBrowseSeen?: () => void;
}

export function FeedExhaustionBanner({
  variant,
  exhaustion,
  isContinuing = false,
  isBrowsingSeen = false,
  continueError = null,
  onContinueRemaining,
  onBrowseSeen,
}: FeedExhaustionBannerProps) {
  if (!exhaustion || exhaustion.type === 'NONE') return null;

  const isReels = variant === 'reels';
  const isAllDone = exhaustion.type === 'ALL_CONTENT_FINISHED' || !exhaustion.canContinueWithRemaining;
  const headline = getExhaustionHeadline(exhaustion.type, isReels ? 'REELS' : 'HOME');
  const ctaLabel = isReels ? 'Continue with remaining Reels' : 'Continue with remaining contents';

  const topics = exhaustion.exhaustedTopics ?? [];
  const hashtags = exhaustion.exhaustedHashtags ?? [];

  const Icon = isAllDone ? CheckCircle2 : Compass;

  if (isReels) {
    return (
      <div
        data-testid="reels-exhaustion-banner"
        data-exhaustion-type={exhaustion.type}
        className="w-full h-full flex flex-col items-center justify-center px-6 py-10 text-center text-white bg-gradient-to-b from-slate-900 via-slate-950 to-black"
      >
        <div
          className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-4 border ${
            isAllDone
              ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
              : 'bg-blue-500/15 border-blue-400/30 text-blue-300'
          }`}
        >
          <Icon className="w-7 h-7" />
        </div>

        <h3 className="text-lg font-bold text-white max-w-xs">{headline}</h3>
        <p className="text-xs text-slate-300 mt-2 max-w-xs leading-relaxed">
          {exhaustion.message}
        </p>

        {(topics.length > 0 || hashtags.length > 0) && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 mt-4 max-w-xs">
            {topics.slice(0, 4).map((t) => (
              <span
                key={`rt-${t.id}`}
                className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[11px] font-medium text-slate-200"
              >
                <Tag className="w-3 h-3 text-blue-300" />
                {t.name}
              </span>
            ))}
            {hashtags.slice(0, 3).map((tag) => (
              <span
                key={`rh-${tag}`}
                className="inline-flex items-center gap-0.5 rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[11px] font-medium text-slate-200"
              >
                <Hash className="w-3 h-3 text-indigo-300" />
                {tag.replace(/^#+/, '')}
              </span>
            ))}
          </div>
        )}

        {continueError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-1.5 rounded-xl bg-rose-500/20 border border-rose-400/30 px-3 py-2 text-xs text-rose-100 max-w-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{continueError}</span>
          </div>
        )}

        {!isAllDone && onContinueRemaining && (
          <button
            type="button"
            disabled={isContinuing}
            onClick={onContinueRemaining}
            className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-5 py-2.5 text-xs font-semibold text-white shadow-lg transition active:scale-95"
          >
            {isContinuing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading remaining Reels...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{continueError ? 'Retry remaining Reels' : ctaLabel}</span>
              </>
            )}
          </button>
        )}

        {!isAllDone && exhaustion.remainingEligibleCount > 0 && (
          <p className="mt-2.5 text-[11px] text-slate-400">
            {exhaustion.remainingEligibleCount} other eligible{' '}
            {exhaustion.remainingEligibleCount === 1 ? 'Reel' : 'Reels'} available
          </p>
        )}

        {isAllDone && onBrowseSeen && (
          <button
            type="button"
            disabled={isBrowsingSeen}
            onClick={onBrowseSeen}
            className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 disabled:opacity-60 px-5 py-2.5 text-xs font-semibold text-white shadow-lg transition active:scale-95"
          >
            {isBrowsingSeen ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading seen Reels...</span>
              </>
            ) : (
              <>
                <RotateCcw className="w-4 h-4" />
                <span>Browse seen Reels</span>
              </>
            )}
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="home-exhaustion-banner"
      data-exhaustion-type={exhaustion.type}
      className={`my-4 mx-3 xs:mx-4 md:mx-0 rounded-2xl border p-5 text-center space-y-3 ${
        isAllDone
          ? 'border-emerald-200/80 bg-emerald-50/50'
          : 'border-blue-200/80 bg-blue-50/50'
      }`}
    >
      <div
        className={`w-11 h-11 rounded-2xl mx-auto flex items-center justify-center ${
          isAllDone ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
        }`}
      >
        <Icon className="w-5 h-5" />
      </div>

      <div className="space-y-1">
        <h3 className="text-sm font-bold text-slate-900">{headline}</h3>
        <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
          {exhaustion.message}
        </p>
      </div>

      {(topics.length > 0 || hashtags.length > 0) && (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {topics.slice(0, 4).map((t) => (
            <span
              key={`ht-${t.id}`}
              className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700"
            >
              <Tag className="w-3 h-3 text-blue-500" />
              {t.name}
            </span>
          ))}
          {hashtags.slice(0, 3).map((tag) => (
            <span
              key={`hh-${tag}`}
              className="inline-flex items-center gap-0.5 rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700"
            >
              <Hash className="w-3 h-3 text-indigo-500" />
              {tag.replace(/^#+/, '')}
            </span>
          ))}
        </div>
      )}

      {continueError && (
        <div
          role="alert"
          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-1.5 text-xs text-rose-700"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{continueError}</span>
        </div>
      )}

      {!isAllDone && onContinueRemaining && (
        <div className="pt-1 flex flex-col items-center gap-1.5">
          <button
            type="button"
            disabled={isContinuing}
            onClick={onContinueRemaining}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white shadow-xs transition active:scale-95"
          >
            {isContinuing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading remaining contents...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>{continueError ? 'Retry remaining contents' : ctaLabel}</span>
              </>
            )}
          </button>
          {exhaustion.remainingEligibleCount > 0 && (
            <span className="text-[11px] text-slate-500">
              {exhaustion.remainingEligibleCount} other eligible{' '}
              {exhaustion.remainingEligibleCount === 1 ? 'post' : 'posts'} available
            </span>
          )}
        </div>
      )}

      {isAllDone && onBrowseSeen && (
        <div className="pt-1 flex flex-col items-center gap-1.5">
          <button
            type="button"
            disabled={isBrowsingSeen}
            onClick={onBrowseSeen}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-900 hover:bg-slate-800 disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white shadow-xs transition active:scale-95"
          >
            {isBrowsingSeen ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading seen posts...</span>
              </>
            ) : (
              <>
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Browse seen posts</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
