import type {
  ClientUserEventType,
  FeedSurface,
  TrackEventItemDto,
  VideoWatchSessionUpdateDto,
} from '@social/types';
import { api } from '@/lib/api-client';

const FLUSH_INTERVAL_MS = 3000;
const MAX_BATCH_SIZE = 25;
const MAX_RETRIES = 3;
const MAX_QUEUED_EVENTS = 250;
const HIGH_PRIORITY_EVENTS = new Set<ClientUserEventType>([
  'NOT_INTERESTED',
  'REPORT_CONTENT',
  'QUICK_SKIP',
  'COMPLETION',
  'REPLAY',
  'SHARE',
  'FOLLOW_FROM_POST',
]);

const OVERFLOW_STORAGE_KEY = 'social_rec_telemetry_queue_v1';

let queue: TrackEventItemDto[] = [];
const watchSessionQueue = new Map<string, VideoWatchSessionUpdateDto>();
const emittedEventIds = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let retryCount = 0;
let isFlushing = false;
let cachedSessionId: string | null = null;
let unloadListenersAttached = false;
const rerankListeners = new Set<() => void>();

export function getTelemetrySessionId(): string {
  if (cachedSessionId) return cachedSessionId;
  if (typeof window === 'undefined') return 'ssr';
  try {
    const existing = window.sessionStorage.getItem('social_rec_session_id');
    if (existing) {
      cachedSessionId = existing;
      return existing;
    }
    const created = `s_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem('social_rec_session_id', created);
    cachedSessionId = created;
    return created;
  } catch {
    cachedSessionId = `s_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    return cachedSessionId;
  }
}

export function onRerankSuggested(cb: () => void): () => void {
  rerankListeners.add(cb);
  return () => {
    rerankListeners.delete(cb);
  };
}

function notifyRerankSuggested(): void {
  for (const cb of rerankListeners) {
    try {
      cb();
    } catch {
      // Never break telemetry loop
    }
  }
}

function persistOverflow(): void {
  if (typeof window === 'undefined') return;
  try {
    if (queue.length === 0) {
      window.localStorage.removeItem(OVERFLOW_STORAGE_KEY);
      return;
    }
    const trimmed = queue.slice(-100);
    window.localStorage.setItem(OVERFLOW_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors
  }
}

function restoreOverflow(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(OVERFLOW_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item?.eventId && !emittedEventIds.has(item.eventId) && queue.length < MAX_QUEUED_EVENTS) {
          emittedEventIds.add(item.eventId);
          queue.push(item);
        }
      }
    }
    window.localStorage.removeItem(OVERFLOW_STORAGE_KEY);
  } catch {
    // Ignore parse errors
  }
}

function attachUnloadListeners(): void {
  if (unloadListenersAttached || typeof window === 'undefined') return;
  unloadListenersAttached = true;

  restoreOverflow();

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      void flushEvents({ beacon: true });
    }
  };
  const onPageHide = () => {
    void flushEvents({ beacon: true });
  };
  const onOnline = () => {
    if (queue.length > 0 || watchSessionQueue.size > 0) {
      void flushEvents();
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('online', onOnline);
}

function makeEventId(type: ClientUserEventType, entityId: string): string {
  return `${type.toLowerCase()}:${entityId}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
}

export async function flushEvents(options?: { beacon?: boolean }): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (queue.length === 0 && watchSessionQueue.size === 0) return;
  if (isFlushing && !options?.beacon) return;

  const eventsBatch = queue.splice(0, MAX_BATCH_SIZE);
  const wsBatch = Array.from(watchSessionQueue.values()).slice(0, 20);
  for (const ws of wsBatch) {
    watchSessionQueue.delete(ws.watchSessionId);
  }

  isFlushing = true;
  try {
    const res = await api.events.trackBatch(
      eventsBatch,
      wsBatch.length > 0 ? wsBatch : undefined,
      options?.beacon ? { keepalive: true, endpoint: 'beacon' } : undefined,
    );

    if (res?.success) {
      retryCount = 0;
      if (res.data?.shouldRerank) {
        notifyRerankSuggested();
      }
      persistOverflow();
    } else if (!options?.beacon && retryCount < MAX_RETRIES) {
      retryCount++;
      queue = [...eventsBatch, ...queue].slice(-MAX_QUEUED_EVENTS);
      for (const ws of wsBatch) {
        if (!watchSessionQueue.has(ws.watchSessionId)) {
          watchSessionQueue.set(ws.watchSessionId, ws);
        }
      }
      persistOverflow();
      flushTimer = setTimeout(() => void flushEvents(), 1500 * Math.pow(2, retryCount - 1));
      return;
    }
  } catch {
    if (!options?.beacon && retryCount < MAX_RETRIES) {
      retryCount++;
      queue = [...eventsBatch, ...queue].slice(-MAX_QUEUED_EVENTS);
      for (const ws of wsBatch) {
        if (!watchSessionQueue.has(ws.watchSessionId)) {
          watchSessionQueue.set(ws.watchSessionId, ws);
        }
      }
      persistOverflow();
      flushTimer = setTimeout(() => void flushEvents(), 1500 * Math.pow(2, retryCount - 1));
      return;
    }
  } finally {
    isFlushing = false;
  }

  if (queue.length > 0 || watchSessionQueue.size > 0) {
    flushTimer = setTimeout(() => void flushEvents(), 500);
  }
}

/**
 * Queues a client-side behavioural event to be sent in batches to POST /api/events.
 * Supports deterministic eventIds for React StrictMode & retry deduplication.
 */
export function trackUserEvent(input: {
  postId?: string | null;
  type: ClientUserEventType;
  watchPct?: number | null;
  watchDurationMs?: number | null;
  activeDurationMs?: number | null;
  replayCount?: number | null;
  feedSurface?: FeedSurface | null;
  targetEntityId?: string | null;
  metadata?: Record<string, unknown> | null;
  sourceTab?: string | null;
  eventId?: string;
}): void {
  if (typeof window === 'undefined') return;
  attachUnloadListeners();

  const entityKey = input.postId || input.targetEntityId || 'global';
  const eventId = input.eventId || makeEventId(input.type, entityKey);

  // Client-side idempotency guard against StrictMode double effects / rerenders
  if (emittedEventIds.has(eventId)) return;
  emittedEventIds.add(eventId);
  if (emittedEventIds.size > 2000) {
    const first = emittedEventIds.values().next().value;
    if (first) emittedEventIds.delete(first);
  }

  if (queue.length >= MAX_QUEUED_EVENTS) {
    queue.shift();
  }

  queue.push({
    eventId,
    postId: input.postId ?? null,
    type: input.type,
    watchPct: input.watchPct ?? null,
    watchDurationMs: input.watchDurationMs ?? null,
    activeDurationMs: input.activeDurationMs ?? null,
    replayCount: input.replayCount ?? null,
    feedSurface: input.feedSurface ?? null,
    targetEntityId: input.targetEntityId ?? null,
    metadata: input.metadata ?? null,
    sourceTab: input.sourceTab ?? null,
    sessionId: getTelemetrySessionId(),
    createdAt: new Date().toISOString(),
  });

  if (HIGH_PRIORITY_EVENTS.has(input.type) || queue.length >= MAX_BATCH_SIZE) {
    void flushEvents();
    return;
  }

  if (!flushTimer) {
    flushTimer = setTimeout(() => void flushEvents(), FLUSH_INTERVAL_MS);
  }
}

/**
 * Queues an upsertable VideoWatchSession snapshot (coalesced by watchSessionId).
 */
export function trackVideoWatchSession(update: VideoWatchSessionUpdateDto): void {
  if (typeof window === 'undefined' || !update.postId || !update.watchSessionId) return;
  attachUnloadListeners();

  watchSessionQueue.set(update.watchSessionId, {
    ...update,
    sessionId: update.sessionId ?? getTelemetrySessionId(),
  });

  if (update.endedAt || update.completed || update.skipped) {
    void flushEvents();
    return;
  }

  if (!flushTimer) {
    flushTimer = setTimeout(() => void flushEvents(), FLUSH_INTERVAL_MS);
  }
}

export function clearEventQueue(): void {
  queue = [];
  watchSessionQueue.clear();
  emittedEventIds.clear();
  retryCount = 0;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}
