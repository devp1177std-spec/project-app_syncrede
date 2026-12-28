'use client';

import { useEffect, useState } from 'react';
import { SocketEvents } from '@social/types';
import { useSocket } from '@/providers/socket-provider';

export interface LiveAdminSummary {
  activeUsers: number;
  activeSessions: number;
  watchingVideos: number;
  scrollingHome: number;
  scrollingReels: number;
  today: {
    recommended: number;
    displayed: number;
    watched: number;
    impressions: number;
    completed: number;
    skipped: number;
    replays: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    avgWatchDurationMs: number;
    avgCompletionPct: number;
    avgActiveSessionMs: number;
  };
  generatedAt: string;
}

export function useAdminAnalyticsSocket(options?: {
  paused?: boolean;
  watchUserId?: string | null;
}) {
  const { socket, isConnected } = useSocket();
  const paused = Boolean(options?.paused);
  const watchUserId = options?.watchUserId ?? null;

  const [isSubscribed, setIsSubscribed] = useState(false);
  const [liveSummary, setLiveSummary] = useState<LiveAdminSummary | null>(null);
  const [liveEvents, setLiveEvents] = useState<any[]>([]);
  const [liveBatches, setLiveBatches] = useState<any[]>([]);
  const [exhaustionAlerts, setExhaustionAlerts] = useState<any[]>([]);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [profilePulseAt, setProfilePulseAt] = useState<string | null>(null);
  const [configUpdatedAt, setConfigUpdatedAt] = useState<string | null>(null);

  useEffect(() => {
    if (!socket || !isConnected || paused) {
      setIsSubscribed(false);
      return;
    }

    socket.emit(
      SocketEvents.ADMIN_ANALYTICS_SUBSCRIBE,
      {},
      (ack?: { subscribed?: boolean }) => {
        setIsSubscribed(Boolean(ack?.subscribed));
      },
    );

    const onLiveMetrics = (payload: { summary?: LiveAdminSummary; ts?: string }) => {
      if (payload?.summary) {
        setLiveSummary(payload.summary);
        setLastUpdatedAt(payload.ts || new Date().toISOString());
      }
    };

    const onEventBatch = (payload: { events?: any[]; ts?: string }) => {
      if (Array.isArray(payload?.events) && payload.events.length > 0) {
        setLiveEvents((prev) => [...payload.events!, ...prev].slice(0, 100));
        setLastUpdatedAt(payload.ts || new Date().toISOString());
      }
    };

    const onBatchCreated = (payload: { batches?: any[] }) => {
      if (Array.isArray(payload?.batches) && payload.batches.length > 0) {
        setLiveBatches((prev) => [...payload.batches!, ...prev].slice(0, 40));
      }
    };

    const onExhaustionAlert = (payload: { alerts?: any[] }) => {
      if (Array.isArray(payload?.alerts) && payload.alerts.length > 0) {
        setExhaustionAlerts((prev) => {
          const map = new Map<string, any>();
          // Keep existing items keyed by batchId/id
          for (const existing of prev) {
            const key = existing.batchId || existing.id;
            if (key) map.set(key, existing);
          }
          // Merge incoming alerts (continuation updates overwrite in place!)
          for (const incoming of payload.alerts!) {
            const key = incoming.batchId || incoming.id || `${incoming.userId}:${incoming.surface}:${incoming.ts}`;
            const existing = map.get(key);
            map.set(
              key,
              existing
                ? {
                    ...existing,
                    ...incoming,
                    ts: incoming.isUpdate ? existing.ts : incoming.ts || existing.ts,
                  }
                : incoming,
            );
          }
          return Array.from(map.values())
            .sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime())
            .slice(0, 40);
        });
      }
    };

    const onProfileUpdated = () => {
      setProfilePulseAt(new Date().toISOString());
    };

    const onConfigUpdated = (payload: { ts?: string }) => {
      setConfigUpdatedAt(payload?.ts || new Date().toISOString());
    };

    socket.on(SocketEvents.ADMIN_ANALYTICS_LIVE_METRICS, onLiveMetrics);
    socket.on(SocketEvents.ADMIN_ANALYTICS_EVENT_BATCH, onEventBatch);
    socket.on(SocketEvents.ADMIN_ANALYTICS_BATCH_CREATED, onBatchCreated);
    socket.on(SocketEvents.ADMIN_ANALYTICS_EXHAUSTION_ALERT, onExhaustionAlert);
    socket.on(SocketEvents.ADMIN_ANALYTICS_PROFILE_UPDATED, onProfileUpdated);
    socket.on(SocketEvents.ADMIN_ANALYTICS_CONFIG_UPDATED, onConfigUpdated);

    return () => {
      socket.emit(SocketEvents.ADMIN_ANALYTICS_UNSUBSCRIBE, {});
      socket.off(SocketEvents.ADMIN_ANALYTICS_LIVE_METRICS, onLiveMetrics);
      socket.off(SocketEvents.ADMIN_ANALYTICS_EVENT_BATCH, onEventBatch);
      socket.off(SocketEvents.ADMIN_ANALYTICS_BATCH_CREATED, onBatchCreated);
      socket.off(SocketEvents.ADMIN_ANALYTICS_EXHAUSTION_ALERT, onExhaustionAlert);
      socket.off(SocketEvents.ADMIN_ANALYTICS_PROFILE_UPDATED, onProfileUpdated);
      socket.off(SocketEvents.ADMIN_ANALYTICS_CONFIG_UPDATED, onConfigUpdated);
      setIsSubscribed(false);
    };
  }, [socket, isConnected, paused]);

  useEffect(() => {
    if (!socket || !isConnected || !watchUserId || paused) return;
    socket.emit(SocketEvents.ADMIN_ANALYTICS_WATCH_USER, { userId: watchUserId });
    return () => {
      socket.emit(SocketEvents.ADMIN_ANALYTICS_UNWATCH_USER, { userId: watchUserId });
    };
  }, [socket, isConnected, watchUserId, paused]);

  return {
    isConnected,
    isSubscribed,
    liveSummary,
    liveEvents,
    liveBatches,
    exhaustionAlerts,
    lastUpdatedAt,
    profilePulseAt,
    configUpdatedAt,
  };
}
