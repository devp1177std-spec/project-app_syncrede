import type { FeedSurface } from '@social/types';
import { api } from '@/lib/api-client';
import { getTelemetrySessionId } from '@/lib/events-tracker';

const HEARTBEAT_INTERVAL_MS = 20_000;
const IDLE_THRESHOLD_MS = 60_000;

interface SessionState {
  started: boolean;
  startedAtMs: number;
  lastTickMs: number;
  lastUserActivityMs: number;
  activeDurationMs: number;
  homeFeedMs: number;
  reelsFeedMs: number;
  videoWatchMs: number;
  currentSurface: FeedSurface;
  currentPostId: string | null;
  videosDisplayed: number;
  videosWatched: number;
  videosSkipped: number;
  interactionsCount: number;
}

const state: SessionState = {
  started: false,
  startedAtMs: 0,
  lastTickMs: 0,
  lastUserActivityMs: 0,
  activeDurationMs: 0,
  homeFeedMs: 0,
  reelsFeedMs: 0,
  videoWatchMs: 0,
  currentSurface: 'HOME',
  currentPostId: null,
  videosDisplayed: 0,
  videosWatched: 0,
  videosSkipped: 0,
  interactionsCount: 0,
};

let tickTimer: ReturnType<typeof setInterval> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let cleanupListeners: (() => void) | null = null;

function advanceTime(): void {
  const now = Date.now();
  const delta = Math.max(0, Math.min(2000, now - state.lastTickMs));
  state.lastTickMs = now;

  if (typeof document === 'undefined' || document.visibilityState !== 'visible') {
    return;
  }
  const isIdle = now - state.lastUserActivityMs > IDLE_THRESHOLD_MS;
  if (isIdle) return;

  state.activeDurationMs += delta;
  if (state.currentSurface === 'REELS') state.reelsFeedMs += delta;
  else if (state.currentSurface === 'HOME') state.homeFeedMs += delta;
}

function buildPayload() {
  const now = Date.now();
  return {
    clientSessionId: getTelemetrySessionId(),
    activeDurationMs: Math.round(state.activeDurationMs),
    totalDurationMs: Math.max(0, now - state.startedAtMs),
    homeFeedMs: Math.round(state.homeFeedMs),
    reelsFeedMs: Math.round(state.reelsFeedMs),
    videoWatchMs: Math.round(state.videoWatchMs),
    currentSurface: state.currentSurface,
    currentPostId: state.currentPostId,
    videosDisplayed: state.videosDisplayed,
    videosWatched: state.videosWatched,
    videosSkipped: state.videosSkipped,
    interactionsCount: state.interactionsCount,
  };
}

export function startAppSession(initialSurface: FeedSurface = 'HOME'): () => void {
  if (typeof window === 'undefined') return () => {};
  if (state.started) {
    state.currentSurface = initialSurface;
    return () => {};
  }

  const now = Date.now();
  state.started = true;
  state.startedAtMs = now;
  state.lastTickMs = now;
  state.lastUserActivityMs = now;
  state.currentSurface = initialSurface;

  void api.sessions
    .start({
      clientSessionId: getTelemetrySessionId(),
      surface: initialSurface,
      deviceInfo: {
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
      },
    })
    .catch(() => {});

  const markActivity = () => {
    state.lastUserActivityMs = Date.now();
  };
  const onVisibility = () => {
    state.lastTickMs = Date.now();
    if (document.visibilityState === 'visible') markActivity();
    else {
      void api.sessions.heartbeat(buildPayload()).catch(() => {});
    }
  };
  const onPageHide = () => {
    advanceTime();
    void api.sessions.end({ ...buildPayload(), endedAt: new Date().toISOString() }, { keepalive: true }).catch(() => {});
  };

  window.addEventListener('pointerdown', markActivity, { passive: true });
  window.addEventListener('scroll', markActivity, { passive: true });
  window.addEventListener('keydown', markActivity, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);

  tickTimer = setInterval(advanceTime, 1000);
  heartbeatTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      advanceTime();
      void api.sessions.heartbeat(buildPayload()).catch(() => {});
    }
  }, HEARTBEAT_INTERVAL_MS);

  cleanupListeners = () => {
    window.removeEventListener('pointerdown', markActivity);
    window.removeEventListener('scroll', markActivity);
    window.removeEventListener('keydown', markActivity);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
    if (tickTimer) clearInterval(tickTimer);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    tickTimer = null;
    heartbeatTimer = null;
    state.started = false;
  };

  return cleanupListeners;
}

export function setSessionSurface(surface: FeedSurface, postId?: string | null): void {
  if (!state.started) return;
  advanceTime();
  state.currentSurface = surface;
  if (postId !== undefined) state.currentPostId = postId;
}

export function addSessionWatchTime(ms: number): void {
  if (!state.started || ms <= 0) return;
  state.videoWatchMs += ms;
}

export function bumpSessionCounter(
  field: 'videosDisplayed' | 'videosWatched' | 'videosSkipped' | 'interactionsCount',
  delta = 1,
): void {
  if (!state.started || delta <= 0) return;
  state[field] += delta;
}
