'use client';

import React, { useMemo } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Hash,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import type { TopicDto } from '@social/types';
import {
  extractHashtags,
  MAX_POST_TOPICS,
  MIN_POST_TOPICS,
} from '@social/validation';

export type PublishPhase = 'editing' | 'uploading' | 'processing' | 'failed' | 'published';

interface PublishPostSheetProps {
  open: boolean;
  kind: 'post' | 'reels';
  previewUrl?: string | null;
  isVideo?: boolean;
  description: string;
  onDescriptionChange: (value: string) => void;
  topics: TopicDto[];
  topicsLoading?: boolean;
  selectedTopicIds: string[];
  onToggleTopic: (topicId: string) => void;
  phase: PublishPhase;
  uploadProgress: number;
  errorMessage?: string | null;
  onClose: () => void;
  onPublish: () => void;
  onRetry?: () => void;
  onDone?: () => void;
}

export function PublishPostSheet({
  open,
  kind,
  previewUrl,
  isVideo = false,
  description,
  onDescriptionChange,
  topics,
  topicsLoading = false,
  selectedTopicIds,
  onToggleTopic,
  phase,
  uploadProgress,
  errorMessage,
  onClose,
  onPublish,
  onRetry,
  onDone,
}: PublishPostSheetProps) {
  const parsedHashtags = useMemo(() => extractHashtags(description), [description]);

  if (!open) return null;

  const isBusy = phase === 'uploading';
  const canSubmit =
    phase === 'editing' &&
    selectedTopicIds.length >= MIN_POST_TOPICS &&
    selectedTopicIds.length <= MAX_POST_TOPICS;

  const title = kind === 'reels' ? 'New Reel' : 'New Post';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Publish ${kind === 'reels' ? 'Reel' : 'Post'}`}
    >
      <div className="w-full h-[92dvh] md:h-auto md:max-h-[86dvh] md:max-w-[440px] bg-[#111419] text-white md:rounded-[28px] rounded-t-[28px] border border-white/10 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Back to editor"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-40 flex items-center justify-center transition"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h2 className="text-sm font-bold tracking-tight">{title}</h2>
          <div className="w-9" aria-hidden="true" />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {/* Status Views: Uploading / Processing / Published / Failed */}
          {phase === 'uploading' && (
            <div className="rounded-2xl bg-blue-500/10 border border-blue-500/30 p-4 space-y-3">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-blue-300">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  {uploadProgress > 0 && uploadProgress < 100
                    ? `Uploading media... ${uploadProgress}%`
                    : `Publishing ${kind === 'reels' ? 'reel' : 'post'}...`}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all duration-200"
                  style={{ width: `${Math.max(8, uploadProgress)}%` }}
                />
              </div>
            </div>
          )}

          {phase === 'processing' && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-5 text-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin text-amber-300 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-amber-200">Processing your video</p>
                <p className="text-xs text-slate-300">
                  We&apos;re optimizing it for playback. It will appear in the feed automatically once ready.
                </p>
              </div>
              {onDone && (
                <button
                  type="button"
                  onClick={onDone}
                  className="mt-2 px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition"
                >
                  Go to Feed
                </button>
              )}
            </div>
          )}

          {phase === 'published' && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 text-center space-y-3">
              <CheckCircle2 className="w-7 h-7 text-emerald-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-emerald-200">
                  {kind === 'reels' ? 'Reel published!' : 'Post published!'}
                </p>
                <p className="text-xs text-slate-300">Your post is now live.</p>
              </div>
              {onDone && (
                <button
                  type="button"
                  onClick={onDone}
                  className="mt-2 px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition"
                >
                  Done
                </button>
              )}
            </div>
          )}

          {phase === 'failed' && (
            <div className="rounded-2xl bg-red-500/10 border border-red-500/30 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-red-300">Upload failed</p>
                  <p className="text-xs text-slate-300">
                    {errorMessage || 'Something went wrong while publishing. Please try again.'}
                  </p>
                </div>
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-bold transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Publish</span>
                </button>
              )}
            </div>
          )}

          {/* Media + Description */}
          <div className="flex items-start gap-3">
            {previewUrl ? (
              <div className="w-20 h-24 rounded-xl overflow-hidden bg-slate-800 border border-white/10 shrink-0 relative">
                {isVideo ? (
                  <video
                    src={previewUrl}
                    className="w-full h-full object-cover"
                    muted
                    playsInline
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewUrl}
                    alt="Preview"
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
            ) : null}

            <div className="flex-1 min-w-0 space-y-1.5">
              <label
                htmlFor="publish-description"
                className="text-xs font-semibold text-slate-300 block"
              >
                Description <span className="text-slate-500 font-normal">(optional)</span>
              </label>
              <textarea
                id="publish-description"
                value={description}
                onChange={(e) => onDescriptionChange(e.target.value)}
                maxLength={2000}
                rows={4}
                disabled={isBusy || phase === 'processing' || phase === 'published'}
                placeholder="Write a caption and add #hashtags..."
                className="w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 resize-none disabled:opacity-50"
              />
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>Use #hashtags to help people discover this</span>
                <span>{description.length}/2000</span>
              </div>
            </div>
          </div>

          {/* Parsed Hashtags Preview */}
          {parsedHashtags.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Hash className="w-3.5 h-3.5 text-blue-400" />
                <span>Detected hashtags ({parsedHashtags.length})</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {parsedHashtags.map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-1 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300 text-xs font-medium"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Topics Picker (Required 1-3) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                <span>
                  Topics <span className="text-red-400">*</span>
                </span>
              </div>
              <span
                className={`text-[11px] font-medium ${
                  selectedTopicIds.length >= MIN_POST_TOPICS
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              >
                {selectedTopicIds.length}/{MAX_POST_TOPICS} selected (pick {MIN_POST_TOPICS}–{MAX_POST_TOPICS})
              </span>
            </div>

            {topicsLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-400 py-3">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading topics...</span>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {topics.map((topic) => {
                  const selected = selectedTopicIds.includes(topic.id);
                  const disabled =
                    isBusy ||
                    phase === 'processing' ||
                    phase === 'published' ||
                    (!selected && selectedTopicIds.length >= MAX_POST_TOPICS);
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => onToggleTopic(topic.id)}
                      disabled={disabled}
                      aria-pressed={selected}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition active:scale-95 disabled:opacity-40 ${
                        selected
                          ? 'bg-blue-600 border-blue-500 text-white shadow-sm shadow-blue-600/30'
                          : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      {selected && <Check className="w-3.5 h-3.5" />}
                      <span>{topic.name}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedTopicIds.length === 0 && phase === 'editing' && (
              <p className="text-[11px] text-amber-400">
                Select at least 1 topic so we can recommend your {kind === 'reels' ? 'reel' : 'post'} to the right audience.
              </p>
            )}
          </div>
        </div>

        {/* Footer CTA */}
        {(phase === 'editing' || phase === 'uploading' || phase === 'failed') && (
          <div className="p-4 border-t border-white/10 bg-[#111419] shrink-0">
            <button
              type="button"
              onClick={phase === 'failed' && onRetry ? onRetry : onPublish}
              disabled={phase === 'failed' ? false : !canSubmit || isBusy}
              className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-sm shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 transition"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {uploadProgress > 0 && uploadProgress < 100
                      ? `Uploading ${uploadProgress}%...`
                      : 'Publishing...'}
                  </span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>
                    {phase === 'failed'
                      ? 'Retry Publish'
                      : kind === 'reels'
                        ? 'Publish Reel'
                        : 'Publish Post'}
                  </span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
