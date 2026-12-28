'use client';

import { useCallback, useEffect, useRef } from 'react';
import { resolveMediaUrl } from '@/lib/media-url';

export interface UseReelMediaControllerOptions {
  /** ID of the currently active/visible reel, or null when the feed is empty. */
  activeReelId: string | null;
  /** Optional separate audio track URL for the active reel (e.g. from StoryAudioDto). */
  activeAudioUrl?: string | null;
  /** Optional audio track volume on a 0-100 scale (defaults to 100). */
  activeAudioVolume?: number;
  /** Whether the user has paused the active reel. */
  isPaused: boolean;
  /** User's global mute preference (preserved across scrolling). */
  isMuted: boolean;
  /** Optional callback fired when a media playback error occurs (excluding AbortError/NotAllowedError). */
  onPlaybackError?: (reelId: string, error: unknown) => void;
}

export interface UseReelMediaControllerResult {
  /** Register or unregister a reel's HTMLVideoElement. Safe to pass to a memoized component ref. */
  registerVideo: (reelId: string, element: HTMLVideoElement | null) => void;
  /** Immediately pause and mute all managed video and audio elements. */
  stopAll: () => void;
}

function stopMediaElement(media: HTMLMediaElement | null | undefined, resetSrc = false): void {
  if (!media) return;
  try {
    media.muted = true;
    // Always invoke pause() even if media.paused is still true so any pending play() promise
    // is aborted per the HTMLMediaElement specification.
    media.pause();
  } catch {
    // Ignore errors in environments with partial media implementations (e.g. jsdom).
  }
  if (resetSrc) {
    try {
      media.removeAttribute('src');
      if (typeof media.load === 'function') {
        media.load();
      }
    } catch {
      // Ignore load/reset errors during teardown.
    }
  }
}

function isExpectedPlayRejection(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: string }).name;
  return name === 'AbortError' || name === 'NotAllowedError';
}

function clampVolume(volumePercent?: number): number {
  if (typeof volumePercent !== 'number' || Number.isNaN(volumePercent)) return 1;
  return Math.min(1, Math.max(0, volumePercent / 100));
}

/**
 * Coordinates HTMLVideoElement and optional HTMLAudioElement playback across a
 * vertical Reels feed so that at most one reel can play or produce audio at any moment.
 *
 * Guarantees:
 * - Previous reel(s) are synchronously muted and paused before the next reel starts.
 * - A monotonic epoch counter prevents stale play() promises from restarting inactive reels.
 * - Native `play` event guards immediately stop any inactive media element that starts unexpectedly.
 * - User mute preference is preserved across reel switches and tab switches.
 * - All media resources, refs, and event listeners are cleaned up on unmount, `pagehide`,
 *   and when the tab becomes hidden (`visibilitychange`).
 */
export function useReelMediaController({
  activeReelId,
  activeAudioUrl = null,
  activeAudioVolume = 100,
  isPaused,
  isMuted,
  onPlaybackError,
}: UseReelMediaControllerOptions): UseReelMediaControllerResult {
  const videoMapRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const videoCleanupMapRef = useRef<Map<string, () => void>>(new Map());
  const failedVideosRef = useRef<Set<string>>(new Set());

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCleanupRef = useRef<(() => void) | null>(null);
  const lastAudioUrlRef = useRef<string | null>(null);
  const lastActiveReelIdRef = useRef<string | null>(null);

  const playbackEpochRef = useRef<number>(0);
  const inFlightPlayRef = useRef<{ epoch: number; reelId: string; kind: 'video' | 'audio' } | null>(
    null,
  );
  const isUnmountedRef = useRef<boolean>(false);
  const isPageHiddenRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.hidden : false,
  );

  const onPlaybackErrorRef = useRef(onPlaybackError);
  onPlaybackErrorRef.current = onPlaybackError;

  const activeStateRef = useRef({
    activeReelId,
    activeAudioUrl: activeAudioUrl ? resolveMediaUrl(activeAudioUrl) : null,
    activeAudioVolume,
    isPaused,
    isMuted,
  });
  activeStateRef.current = {
    activeReelId,
    activeAudioUrl: activeAudioUrl ? resolveMediaUrl(activeAudioUrl) : null,
    activeAudioVolume,
    isPaused,
    isMuted,
  };

  const stopAllExcept = useCallback((exceptReelId: string | null, resetAudioSrc = false) => {
    videoMapRef.current.forEach((video, id) => {
      if (id !== exceptReelId) {
        stopMediaElement(video);
      }
    });

    if (exceptReelId === null || !activeStateRef.current.activeAudioUrl) {
      stopMediaElement(audioRef.current, resetAudioSrc);
      if (resetAudioSrc) {
        lastAudioUrlRef.current = null;
      }
    }
  }, []);

  const safePlay = useCallback(
    (
      media: HTMLMediaElement,
      epoch: number,
      reelId: string,
      kind: 'video' | 'audio',
      shouldStillPlay: () => boolean,
    ) => {
      // Prevent duplicate simultaneous play() requests for the same epoch/reel/kind.
      const inFlight = inFlightPlayRef.current;
      if (inFlight && inFlight.epoch === epoch && inFlight.reelId === reelId && inFlight.kind === kind) {
        return;
      }

      let playPromise: Promise<void> | undefined;
      try {
        playPromise = media.play();
      } catch (err) {
        if (!isExpectedPlayRejection(err)) {
          onPlaybackErrorRef.current?.(reelId, err);
        }
        return;
      }

      if (playPromise && typeof playPromise.then === 'function') {
        inFlightPlayRef.current = { epoch, reelId, kind };
        playPromise
          .then(() => {
            if (
              inFlightPlayRef.current?.epoch === epoch &&
              inFlightPlayRef.current?.kind === kind
            ) {
              inFlightPlayRef.current = null;
            }
            // Guard against stale async play() resolving after scrolling away, pausing, or unmounting.
            if (
              isUnmountedRef.current ||
              epoch !== playbackEpochRef.current ||
              isPageHiddenRef.current ||
              !shouldStillPlay()
            ) {
              stopMediaElement(media);
            }
          })
          .catch((err) => {
            if (
              inFlightPlayRef.current?.epoch === epoch &&
              inFlightPlayRef.current?.kind === kind
            ) {
              inFlightPlayRef.current = null;
            }
            if (!isExpectedPlayRejection(err)) {
              if (
                !isUnmountedRef.current &&
                epoch === playbackEpochRef.current &&
                activeStateRef.current.activeReelId === reelId
              ) {
                onPlaybackErrorRef.current?.(reelId, err);
              }
            }
          });
      }
    },
    [],
  );

  const ensureAudioElement = useCallback((): HTMLAudioElement | null => {
    if (audioRef.current) return audioRef.current;
    if (typeof Audio === 'undefined') return null;

    const audio = new Audio();
    audio.loop = true;
    audio.preload = 'metadata';
    audio.muted = true;

    const onNativeAudioPlay = () => {
      const current = activeStateRef.current;
      if (
        isUnmountedRef.current ||
        isPageHiddenRef.current ||
        current.isPaused ||
        current.isMuted ||
        !current.activeReelId ||
        !current.activeAudioUrl
      ) {
        stopMediaElement(audio);
      }
    };

    const onNativeAudioError = () => {
      stopMediaElement(audio);
    };

    audio.addEventListener('play', onNativeAudioPlay);
    audio.addEventListener('error', onNativeAudioError);

    audioCleanupRef.current = () => {
      audio.removeEventListener('play', onNativeAudioPlay);
      audio.removeEventListener('error', onNativeAudioError);
    };
    audioRef.current = audio;
    return audio;
  }, []);

  const syncPlayback = useCallback(() => {
    if (isUnmountedRef.current) return;

    const {
      activeReelId: currentReelId,
      activeAudioUrl: currentAudioUrl,
      activeAudioVolume: currentAudioVolume,
      isPaused: paused,
      isMuted: muted,
    } = activeStateRef.current;

    const epoch = ++playbackEpochRef.current;
    inFlightPlayRef.current = null;

    const didChangeReel = lastActiveReelIdRef.current !== currentReelId;
    lastActiveReelIdRef.current = currentReelId;

    // 1. Always stop & mute every inactive reel synchronously FIRST.
    stopAllExcept(currentReelId, false);

    // If no active reel, user paused, or page is hidden, stop the active reel too.
    if (!currentReelId || paused || isPageHiddenRef.current) {
      if (currentReelId) {
        stopMediaElement(videoMapRef.current.get(currentReelId));
      }
      stopMediaElement(audioRef.current);
      return;
    }

    const activeVideo = videoMapRef.current.get(currentReelId) ?? null;
    const hasSeparateAudio = Boolean(currentAudioUrl);

    // 2. Synchronize optional separate audio track (single shared element).
    if (hasSeparateAudio && currentAudioUrl) {
      const audio = ensureAudioElement();
      if (audio) {
        const audioSrcChanged = lastAudioUrlRef.current !== currentAudioUrl;
        if (audioSrcChanged) {
          stopMediaElement(audio);
          audio.src = currentAudioUrl;
          lastAudioUrlRef.current = currentAudioUrl;
        } else if (didChangeReel) {
          try {
            audio.currentTime = 0;
          } catch {
            // Ignore seek failures before metadata loads.
          }
        }
        audio.volume = clampVolume(currentAudioVolume);
        audio.muted = muted;

        if (muted) {
          stopMediaElement(audio);
        } else {
          safePlay(audio, epoch, currentReelId, 'audio', () => {
            const st = activeStateRef.current;
            return (
              st.activeReelId === currentReelId &&
              !st.isPaused &&
              !st.isMuted &&
              st.activeAudioUrl === currentAudioUrl
            );
          });
        }
      }
    } else if (audioRef.current) {
      stopMediaElement(audioRef.current, true);
      lastAudioUrlRef.current = null;
    }

    // 3. Synchronize the active reel's video element.
    if (activeVideo) {
      if (failedVideosRef.current.has(currentReelId)) {
        stopMediaElement(activeVideo);
        return;
      }

      if (didChangeReel) {
        try {
          if (activeVideo.readyState >= 1) {
            activeVideo.currentTime = 0;
          }
        } catch {
          // Ignore seek errors on unready media.
        }
      }

      // If a separate audio track is attached, keep the video muted to prevent overlapping audio.
      activeVideo.muted = hasSeparateAudio ? true : muted;

      safePlay(activeVideo, epoch, currentReelId, 'video', () => {
        const st = activeStateRef.current;
        return st.activeReelId === currentReelId && !st.isPaused;
      });
    }
  }, [ensureAudioElement, safePlay, stopAllExcept]);

  const stopAll = useCallback(() => {
    playbackEpochRef.current += 1;
    inFlightPlayRef.current = null;
    stopAllExcept(null, false);
  }, [stopAllExcept]);

  const registerVideo = useCallback(
    (reelId: string, element: HTMLVideoElement | null) => {
      const existing = videoMapRef.current.get(reelId);

      // Same element already registered — avoid duplicate event listeners.
      if (existing === element && element !== null) {
        return;
      }

      // Clean up any previously registered element for this reelId.
      if (existing) {
        videoCleanupMapRef.current.get(reelId)?.();
        videoCleanupMapRef.current.delete(reelId);
        stopMediaElement(existing);
        videoMapRef.current.delete(reelId);
      }

      if (!element) {
        failedVideosRef.current.delete(reelId);
        return;
      }

      // Attach defensive lifecycle listeners.
      const onNativePlay = () => {
        const current = activeStateRef.current;
        if (
          isUnmountedRef.current ||
          isPageHiddenRef.current ||
          current.isPaused ||
          current.activeReelId !== reelId
        ) {
          stopMediaElement(element);
        }
      };

      const onError = () => {
        failedVideosRef.current.add(reelId);
        stopMediaElement(element);
        if (
          !isUnmountedRef.current &&
          activeStateRef.current.activeReelId === reelId
        ) {
          onPlaybackErrorRef.current?.(reelId, element.error);
        }
      };

      const onLoadedData = () => {
        failedVideosRef.current.delete(reelId);
        const current = activeStateRef.current;
        if (
          !isUnmountedRef.current &&
          !isPageHiddenRef.current &&
          !current.isPaused &&
          current.activeReelId === reelId &&
          element.paused
        ) {
          syncPlayback();
        }
      };

      element.addEventListener('play', onNativePlay);
      element.addEventListener('error', onError);
      element.addEventListener('loadeddata', onLoadedData);

      videoCleanupMapRef.current.set(reelId, () => {
        element.removeEventListener('play', onNativePlay);
        element.removeEventListener('error', onError);
        element.removeEventListener('loadeddata', onLoadedData);
      });

      videoMapRef.current.set(reelId, element);

      // Enforce immediate state on newly mounted element.
      const current = activeStateRef.current;
      if (
        isUnmountedRef.current ||
        isPageHiddenRef.current ||
        current.isPaused ||
        current.activeReelId !== reelId
      ) {
        stopMediaElement(element);
      } else {
        syncPlayback();
      }
    },
    [syncPlayback],
  );

  // Sync playback whenever active reel, audio source/volume, pause, or mute state changes.
  useEffect(() => {
    syncPlayback();
  }, [activeReelId, activeAudioUrl, activeAudioVolume, isPaused, isMuted, syncPlayback]);

  // Handle tab visibility changes, pagehide, and component unmount cleanup.
  useEffect(() => {
    isUnmountedRef.current = false;

    const handleVisibilityChange = () => {
      const hidden = document.hidden;
      isPageHiddenRef.current = hidden;
      if (hidden) {
        stopAll();
      } else {
        syncPlayback();
      }
    };

    const handlePageHide = () => {
      stopAll();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handlePageHide);
    }

    const cleanupMaps = videoCleanupMapRef.current;
    const videoMap = videoMapRef.current;
    const failedVideos = failedVideosRef.current;

    return () => {
      isUnmountedRef.current = true;
      playbackEpochRef.current += 1;
      inFlightPlayRef.current = null;

      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide);
      }

      // Stop, mute, and detach listeners from every video element.
      videoMap.forEach((video, id) => {
        cleanupMaps.get(id)?.();
        stopMediaElement(video);
      });
      cleanupMaps.clear();
      videoMap.clear();
      failedVideos.clear();

      // Stop, reset, and release the shared audio element.
      audioCleanupRef.current?.();
      audioCleanupRef.current = null;
      stopMediaElement(audioRef.current, true);
      audioRef.current = null;
      lastAudioUrlRef.current = null;
      lastActiveReelIdRef.current = null;
    };
  }, [stopAll, syncPlayback]);

  return { registerVideo, stopAll };
}
