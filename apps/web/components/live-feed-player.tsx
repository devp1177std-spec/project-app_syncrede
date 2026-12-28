'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Maximize2,
  Radio,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import type { PostLiveSessionDto } from '@social/types';
import { api } from '@/lib/api-client';
import {
  subscribeToLiveKitRoom,
  type LiveKitSubscription,
} from '@/lib/livekit-browser';
import { formatLiveEndedTimestamp } from '@/types/post';
import { AppImage } from '@/components/ui/app-image';
import { resolveMediaUrl } from '@/lib/media-url';

interface LiveFeedPlayerProps {
  postId: string;
  liveSession: PostLiveSessionDto;
  title: string;
  isAuthenticated: boolean;
  onDoubleTap: () => void;
  onExpandLive?: () => void;
}

type ConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export function LiveFeedPlayer({
  postId,
  liveSession,
  title,
  isAuthenticated,
  onDoubleTap,
  onExpandLive,
}: LiveFeedPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const subscriptionRef = useRef<LiveKitSubscription | null>(null);

  const [isMuted, setIsMuted] = useState(true);
  const [connectionState, setConnectionState] = useState<ConnectionState>('idle');
  const [isTrackReady, setIsTrackReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [replayError, setReplayError] = useState(false);

  const isLiveActive = liveSession.status === 'LIVE';
  const liveEndedText = !isLiveActive
    ? formatLiveEndedTimestamp(liveSession.endedAt)
    : null;

  useEffect(() => {
    setReplayError(false);
  }, [liveSession.recordingUrl]);

  useEffect(() => {
    subscriptionRef.current?.setMuted(isMuted);
  }, [isMuted]);

  useEffect(() => {
    if (!isLiveActive || !isAuthenticated || liveSession.provider !== 'livekit') {
      subscriptionRef.current?.disconnect().catch(() => {});
      subscriptionRef.current = null;
      setConnectionState('idle');
      setIsTrackReady(false);
      setErrorMessage(null);
      return;
    }

    let cancelled = false;
    setConnectionState('connecting');
    setIsTrackReady(false);
    setErrorMessage(null);

    api.live
      .getToken(liveSession.id)
      .then(async (res) => {
        if (cancelled) return;
        if (!res.success || !res.data?.livekitUrl || !res.data?.token) {
          setConnectionState('error');
          setErrorMessage(res.error?.message || 'Unable to load live stream playback.');
          return;
        }

        const sub = await subscribeToLiveKitRoom({
          url: res.data.livekitUrl,
          token: res.data.token,
          videoEl: videoRef.current,
          muted: isMuted,
          onTrackReady: () => {
            if (cancelled) return;
            setIsTrackReady(true);
            setConnectionState('connected');
          },
          onReconnecting: () => {
            if (cancelled) return;
            setConnectionState('reconnecting');
          },
          onReconnected: () => {
            if (cancelled) return;
            setConnectionState('connected');
          },
          onDisconnected: () => {
            if (cancelled) return;
            setIsTrackReady(false);
            setConnectionState('error');
            setErrorMessage('Live stream connection lost.');
          },
        });

        if (cancelled) {
          sub.disconnect().catch(() => {});
          return;
        }

        subscriptionRef.current = sub;
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setConnectionState('error');
        setErrorMessage(
          err instanceof Error && err.message
            ? `Unable to connect to live broadcast: ${err.message}`
            : 'Unable to connect to live broadcast.',
        );
      });

    return () => {
      cancelled = true;
      subscriptionRef.current?.disconnect().catch(() => {});
      subscriptionRef.current = null;
    };
    // isMuted is synced via separate effect to avoid reconnecting on mute toggle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLiveActive, isAuthenticated, liveSession.id, liveSession.provider, retryNonce]);

  // 1. Ended Live Stream -> Replay video if recordingUrl exists, otherwise Live Ended state
  if (!isLiveActive) {
    if (liveSession.recordingUrl && !replayError) {
      return (
        <div
          data-testid={`post-live-body-${postId}`}
          onDoubleClick={onDoubleTap}
          className="w-full relative overflow-hidden bg-black"
        >
          <video
            data-testid={`post-live-replay-${postId}`}
            src={resolveMediaUrl(liveSession.recordingUrl)}
            poster={resolveMediaUrl(liveSession.thumbnailUrl) || undefined}
            controls
            playsInline
            preload="metadata"
            onError={() => setReplayError(true)}
            aria-label={`${title} replay video`}
            className="w-full max-h-[520px] object-contain mx-auto block bg-black"
          />
        </div>
      );
    }

    return (
      <div
        data-testid={`post-live-body-${postId}`}
        onDoubleClick={onDoubleTap}
        className="mx-3 xs:mx-4 my-1 rounded-2xl overflow-hidden relative border border-slate-200 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white"
      >
        {liveSession.thumbnailUrl && (
          <AppImage
            src={liveSession.thumbnailUrl}
            alt={title}
            showSkeleton={false}
            objectFit="cover"
            className="absolute inset-0 w-full h-full object-cover opacity-30"
            fallback={null}
          />
        )}
        <div className="relative z-10 p-5 sm:p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[190px]">
          <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center">
            <Radio className="w-6 h-6 text-white/80" />
          </div>
          <div className="space-y-1 max-w-md">
            <p className="text-sm sm:text-base font-bold leading-snug text-white">{title}</p>
            <p className="text-xs text-white/75">{liveEndedText || 'Live stream ended'}</p>
            {replayError && (
              <p
                data-testid={`post-live-replay-error-${postId}`}
                className="text-xs text-amber-300 font-medium pt-0.5"
              >
                Replay is unavailable or could not be loaded.
              </p>
            )}
            {liveSession.peakViewerCount > 0 && (
              <p className="text-[11px] text-white/60">
                Peak viewers: {liveSession.peakViewerCount}
              </p>
            )}
          </div>
          {replayError && liveSession.recordingUrl && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setReplayError(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry replay
            </button>
          )}
        </div>
      </div>
    );
  }

  // 2. Active Live Stream -> Inline Live Video Player
  return (
    <div
      data-testid={`post-live-body-${postId}`}
      onDoubleClick={onDoubleTap}
      className="w-full relative overflow-hidden bg-slate-950 text-white"
    >
      {liveSession.provider === 'livekit' && isAuthenticated ? (
        <div className="relative w-full min-h-[260px] bg-black flex items-center justify-center">
          <video
            ref={videoRef}
            data-testid={`post-live-video-${postId}`}
            autoPlay
            playsInline
            muted={isMuted}
            aria-label={`${title} live broadcast`}
            className="w-full max-h-[520px] object-contain mx-auto block bg-black"
          />

          {/* Connecting / Reconnecting overlay */}
          {(!isTrackReady || connectionState === 'reconnecting') &&
            connectionState !== 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 px-6 text-center">
                {liveSession.thumbnailUrl && (
                  <AppImage
                    src={liveSession.thumbnailUrl}
                    alt={title}
                    showSkeleton={false}
                    objectFit="cover"
                    className="absolute inset-0 w-full h-full object-cover opacity-25"
                    fallback={null}
                  />
                )}
                <div className="relative z-10 flex flex-col items-center gap-2">
                  <Spinner
                    size="lg"
                    tone="default"
                    className="text-rose-500"
                    label={connectionState === 'reconnecting' ? 'Reconnecting to live stream' : 'Connecting to live stream'}
                  />
                  <p className="text-xs font-medium text-white">
                    {connectionState === 'reconnecting'
                      ? 'Reconnecting to live stream...'
                      : 'Connecting to live stream...'}
                  </p>
                </div>
              </div>
            )}

          {/* Playback Error / Disconnected overlay */}
          {connectionState === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/90 px-6 text-center">
              <AlertCircle className="w-8 h-8 text-rose-400" />
              <p className="text-xs font-medium text-white/90">
                {errorMessage || 'Live stream playback unavailable.'}
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRetryNonce((n) => n + 1);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>
          )}

          {/* Bottom-right Video Controls (Mute + Expand to Live Chat) */}
          <div className="absolute bottom-3 right-3 z-10 flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsMuted((prev) => !prev);
              }}
              aria-label={isMuted ? 'Unmute live stream' : 'Mute live stream'}
              className="w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {onExpandLive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onExpandLive();
                }}
                aria-label="Open live stream with chat"
                className="px-2.5 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Watch Live</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Mock provider or unauthenticated fallback */
        <div className="relative p-5 sm:p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[220px] bg-gradient-to-br from-slate-900 via-rose-950/90 to-slate-900">
          {liveSession.thumbnailUrl && (
            <AppImage
              src={liveSession.thumbnailUrl}
              alt={title}
              showSkeleton={false}
              objectFit="cover"
              className="absolute inset-0 w-full h-full object-cover opacity-30"
              fallback={null}
            />
          )}
          <div className="relative z-10 flex flex-col items-center gap-2.5 max-w-md">
            <div className="w-12 h-12 rounded-full bg-rose-600/90 ring-4 ring-rose-500/30 flex items-center justify-center">
              <Radio className="w-6 h-6 text-white animate-pulse" />
            </div>
            <p className="text-sm sm:text-base font-bold leading-snug text-white">{title}</p>
            <p className="text-xs text-white/80">
              {!isAuthenticated
                ? 'Sign in to watch this live broadcast'
                : 'Live broadcast in progress'}
            </p>
            {onExpandLive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onExpandLive();
                }}
                className="px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-sm active:scale-95 transition"
              >
                Watch Live
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
