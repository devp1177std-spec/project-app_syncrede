'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { FeedSurface } from '@social/types';
import { trackUserEvent, trackVideoWatchSession } from '@/lib/events-tracker';
import { addSessionWatchTime, bumpSessionCounter } from '@/lib/telemetry/session-tracker';

const MAX_TICK_DELTA_MS = 1500;
const SKIP_MAX_WATCH_MS = 3000;
const SKIP_MAX_COMPLETION_PCT = 20;
const COMPLETION_THRESHOLD_PCT = 95;
const MILESTONES = [25, 50, 75, 90] as const;

export interface UseVideoTelemetryOptions {
  postId: string | null;
  feedSurface: FeedSurface;
  isVisible: boolean;
  isEnabled?: boolean;
  batchId?: string | null;
  sourceTab?: string | null;
  onProgress?: (pct: number, currentSec: number, durationSec: number) => void;
}

interface ActiveWatchTracker {
  watchSessionId: string;
  postId: string;
  startedAtIso: string;
  displayedAtMs: number;
  lastTickMs: number | null;
  lastCurrentTimeSec: number;
  videoDurationMs: number;
  totalWatchMs: number;
  activeWatchMs: number;
  backgroundPlayMs: number;
  maxPositionMs: number;
  replayCount: number;
  pauseCount: number;
  resumeCount: number;
  wasMuted: boolean;
  muteToggles: number;
  playbackStarted: boolean;
  completed: boolean;
  skipped: boolean;
  milestonesHit: Set<number>;
  finalized: boolean;
}

/**
 * Read-only HTMLVideoElement telemetry hook.
 * NEVER calls `.play()`, `.pause()`, or mutates playback position, preserving
 * `useReelMediaController` single-active-video guarantees.
 */
export function useVideoTelemetry({
  postId,
  feedSurface,
  isVisible,
  isEnabled = true,
  batchId = null,
  sourceTab = 'for-you',
  onProgress,
}: UseVideoTelemetryOptions) {
  const trackerRef = useRef<ActiveWatchTracker | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const visibleRef = useRef(isVisible);
  visibleRef.current = isVisible;

  const finalizeTracker = useCallback(
    (tracker: ActiveWatchTracker | null) => {
      if (!tracker || tracker.finalized) return;
      tracker.finalized = true;

      const timeToScrollMs = Math.max(0, Date.now() - tracker.displayedAtMs);
      const completionPct =
        tracker.videoDurationMs > 0
          ? Math.min(100, Number(((tracker.maxPositionMs / tracker.videoDurationMs) * 100).toFixed(1)))
          : 0;

      const isQuickSkip =
        !tracker.completed &&
        tracker.activeWatchMs > 0 &&
        tracker.activeWatchMs < SKIP_MAX_WATCH_MS &&
        (tracker.videoDurationMs === 0 || completionPct < SKIP_MAX_COMPLETION_PCT);

      if (isQuickSkip) {
        tracker.skipped = true;
        bumpSessionCounter('videosSkipped');
        trackUserEvent({
          eventId: `skip:${tracker.watchSessionId}`,
          postId: tracker.postId,
          type: 'QUICK_SKIP',
          watchPct: completionPct,
          activeDurationMs: Math.round(tracker.activeWatchMs),
          feedSurface,
          sourceTab,
        });
      }

      if (tracker.playbackStarted || tracker.activeWatchMs > 0) {
        trackVideoWatchSession({
          watchSessionId: tracker.watchSessionId,
          postId: tracker.postId,
          feedSurface,
          batchId,
          videoDurationMs: Math.round(tracker.videoDurationMs),
          totalWatchMs: Math.round(tracker.totalWatchMs),
          activeWatchMs: Math.round(tracker.activeWatchMs),
          backgroundPlayMs: Math.round(tracker.backgroundPlayMs),
          maxPositionMs: Math.round(tracker.maxPositionMs),
          completionPct,
          completed: tracker.completed,
          replayCount: tracker.replayCount,
          skipped: tracker.skipped,
          timeToScrollMs: Math.round(timeToScrollMs),
          pauseCount: tracker.pauseCount,
          resumeCount: tracker.resumeCount,
          wasMuted: tracker.wasMuted,
          muteToggles: tracker.muteToggles,
          wasVisible: visibleRef.current,
          startedAt: tracker.startedAtIso,
          endedAt: new Date().toISOString(),
        });
      }
    },
    [batchId, feedSurface, sourceTab],
  );

  const initTracker = useCallback((pid: string, el: HTMLVideoElement | null): ActiveWatchTracker => {
    const durationMs =
      el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration * 1000 : 0;
    return {
      watchSessionId: `ws_${pid}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      postId: pid,
      startedAtIso: new Date().toISOString(),
      displayedAtMs: Date.now(),
      lastTickMs: null,
      lastCurrentTimeSec: el?.currentTime ?? 0,
      videoDurationMs: durationMs,
      totalWatchMs: 0,
      activeWatchMs: 0,
      backgroundPlayMs: 0,
      maxPositionMs: 0,
      replayCount: 0,
      pauseCount: 0,
      resumeCount: 0,
      wasMuted: el ? el.muted : true,
      muteToggles: 0,
      playbackStarted: false,
      completed: false,
      skipped: false,
      milestonesHit: new Set<number>(),
      finalized: false,
    };
  }, []);

  const attachVideo = useCallback(
    (el: HTMLVideoElement | null) => {
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
      videoElRef.current = el;
      if (!el || !postId || !isEnabled) return;

      const onLoadedMetadata = () => {
        const t = trackerRef.current;
        if (t && Number.isFinite(el.duration) && el.duration > 0) {
          t.videoDurationMs = el.duration * 1000;
        }
      };

      const onPlaying = () => {
        const t = trackerRef.current;
        if (!t || t.finalized) return;
        t.lastTickMs = Date.now();
        if (!t.playbackStarted) {
          t.playbackStarted = true;
          bumpSessionCounter('videosWatched');
          trackUserEvent({
            eventId: `play:${t.watchSessionId}`,
            postId: t.postId,
            type: 'PLAYBACK_START',
            feedSurface,
            sourceTab,
          });
        } else {
          t.resumeCount += 1;
          trackUserEvent({
            eventId: `resume:${t.watchSessionId}:${t.resumeCount}`,
            postId: t.postId,
            type: 'VIDEO_RESUME',
            feedSurface,
            sourceTab,
          });
        }
      };

      const onPause = () => {
        const t = trackerRef.current;
        if (!t || t.finalized || el.ended) return;
        t.lastTickMs = null;
        if (t.playbackStarted && visibleRef.current && document.visibilityState === 'visible') {
          t.pauseCount += 1;
          trackUserEvent({
            eventId: `pause:${t.watchSessionId}:${t.pauseCount}`,
            postId: t.postId,
            type: 'VIDEO_PAUSE',
            feedSurface,
            sourceTab,
          });
        }
      };

      const onTimeUpdate = () => {
        const t = trackerRef.current;
        if (!t || t.finalized) return;

        const durSec = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
        if (durSec > 0) t.videoDurationMs = durSec * 1000;
        const curSec = el.currentTime || 0;

        // Detect real loop replay (wrapped from >= 85% back to < 1.0s)
        if (durSec > 1 && t.lastCurrentTimeSec >= durSec * 0.85 && curSec < 1.0) {
          t.replayCount += 1;
          trackUserEvent({
            eventId: `replay:${t.watchSessionId}:${t.replayCount}`,
            postId: t.postId,
            type: 'REPLAY',
            replayCount: t.replayCount,
            watchPct: 100,
            activeDurationMs: Math.round(t.activeWatchMs),
            feedSurface,
            sourceTab,
          });
        }
        t.lastCurrentTimeSec = curSec;

        const now = Date.now();
        if (!el.paused && t.lastTickMs !== null) {
          const delta = Math.max(0, Math.min(MAX_TICK_DELTA_MS, now - t.lastTickMs));
          t.totalWatchMs += delta;
          const isForegroundActive =
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible' &&
            visibleRef.current;
          if (isForegroundActive) {
            t.activeWatchMs += delta;
            addSessionWatchTime(delta);
          } else {
            // Strictly exclude background playback from active watch time
            t.backgroundPlayMs += delta;
          }
        }
        t.lastTickMs = el.paused ? null : now;

        const posMs = curSec * 1000;
        if (posMs > t.maxPositionMs) t.maxPositionMs = posMs;

        if (durSec > 0) {
          const pct = Math.min(100, (curSec / durSec) * 100);
          onProgressRef.current?.(pct, curSec, durSec);

          const maxPct = Math.min(100, (t.maxPositionMs / (durSec * 1000)) * 100);
          for (const ms of MILESTONES) {
            if (maxPct >= ms && !t.milestonesHit.has(ms)) {
              t.milestonesHit.add(ms);
              trackUserEvent({
                eventId: `prog:${t.watchSessionId}:${ms}`,
                postId: t.postId,
                type: 'WATCH_PROGRESS',
                watchPct: ms,
                activeDurationMs: Math.round(t.activeWatchMs),
                watchDurationMs: Math.round(t.totalWatchMs),
                feedSurface,
                sourceTab,
              });
            }
          }

          if (maxPct >= COMPLETION_THRESHOLD_PCT && !t.completed) {
            t.completed = true;
            trackUserEvent({
              eventId: `comp:${t.watchSessionId}`,
              postId: t.postId,
              type: 'COMPLETION',
              watchPct: 100,
              activeDurationMs: Math.round(t.activeWatchMs),
              watchDurationMs: Math.round(t.totalWatchMs),
              feedSurface,
              sourceTab,
            });
          }
        }
      };

      const onEnded = () => {
        const t = trackerRef.current;
        if (!t || t.finalized) return;
        t.lastTickMs = null;
        if (!t.completed) {
          t.completed = true;
          t.maxPositionMs = Math.max(t.maxPositionMs, t.videoDurationMs);
          trackUserEvent({
            eventId: `comp:${t.watchSessionId}`,
            postId: t.postId,
            type: 'COMPLETION',
            watchPct: 100,
            activeDurationMs: Math.round(t.activeWatchMs),
            watchDurationMs: Math.round(t.totalWatchMs),
            feedSurface,
            sourceTab,
          });
        }
      };

      const onVolumeChange = () => {
        const t = trackerRef.current;
        if (!t || t.finalized) return;
        t.muteToggles += 1;
        t.wasMuted = el.muted;
        trackUserEvent({
          eventId: `mute:${t.watchSessionId}:${t.muteToggles}`,
          postId: t.postId,
          type: 'MUTE_TOGGLE',
          metadata: { muted: el.muted },
          feedSurface,
          sourceTab,
        });
      };

      el.addEventListener('loadedmetadata', onLoadedMetadata);
      el.addEventListener('playing', onPlaying);
      el.addEventListener('pause', onPause);
      el.addEventListener('timeupdate', onTimeUpdate);
      el.addEventListener('ended', onEnded);
      el.addEventListener('volumechange', onVolumeChange);

      cleanupRef.current = () => {
        el.removeEventListener('loadedmetadata', onLoadedMetadata);
        el.removeEventListener('playing', onPlaying);
        el.removeEventListener('pause', onPause);
        el.removeEventListener('timeupdate', onTimeUpdate);
        el.removeEventListener('ended', onEnded);
        el.removeEventListener('volumechange', onVolumeChange);
      };
    },
    [feedSurface, isEnabled, postId, sourceTab],
  );

  // Start a new watch tracker when postId becomes visible; finalize when leaving or unmounting
  useEffect(() => {
    if (!isEnabled || !postId || !isVisible) {
      if (trackerRef.current) {
        finalizeTracker(trackerRef.current);
        trackerRef.current = null;
      }
      return;
    }

    if (!trackerRef.current || trackerRef.current.postId !== postId) {
      if (trackerRef.current) {
        finalizeTracker(trackerRef.current);
      }
      trackerRef.current = initTracker(postId, videoElRef.current);
    }

    return () => {
      if (trackerRef.current) {
        finalizeTracker(trackerRef.current);
        trackerRef.current = null;
      }
    };
  }, [finalizeTracker, initTracker, isEnabled, isVisible, postId]);

  return { attachVideo };
}
