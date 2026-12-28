import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { SocketEvents } from '@social/types';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { REC_LIVE_CHANNEL } from '../sessions/sessions.service';
import { AdminAnalyticsService } from './admin-analytics.service';

const FLUSH_INTERVAL_MS = 1500;

/**
 * Aggregates Redis Pub/Sub events from `rec:live:channel` into 1.5s micro-batches
 * and broadcasts them to authorized admins in the `admin:analytics` Socket.IO room.
 */
@Injectable()
export class AdminAnalyticsStreamService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AdminAnalyticsStreamService.name);
  private subscriber: Redis | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private pendingEvents: any[] = [];
  private pendingCounters: Record<string, number> = {};
  private hasChanges = false;
  private pendingBatches: any[] = [];
  private pendingAlerts: any[] = [];

  constructor(
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly analyticsService: AdminAnalyticsService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (typeof (this.redisClient as any).duplicate !== 'function') return;
    try {
      this.subscriber = this.redisClient.duplicate();
      this.subscriber.on('message', (_channel, raw) => this.handleMessage(raw));
      this.subscriber.on('error', (err) => {
        this.logger.warn(`Analytics Redis subscriber error: ${err?.message}`);
      });
      await this.subscriber.subscribe(REC_LIVE_CHANNEL);
      this.flushTimer = setInterval(() => void this.flush(), FLUSH_INTERVAL_MS);
    } catch (err: any) {
      this.logger.warn(`Failed to initialize AdminAnalyticsStreamService: ${err?.message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.subscriber) {
      await this.subscriber.unsubscribe(REC_LIVE_CHANNEL).catch(() => {});
      await this.subscriber.quit().catch(() => {});
      this.subscriber = null;
    }
  }

  private handleMessage(raw: string): void {
    try {
      const msg = JSON.parse(raw);
      if (!msg?.kind) return;

      this.hasChanges = true;
      if (msg.counters && typeof msg.counters === 'object') {
        for (const [k, v] of Object.entries(msg.counters)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            this.pendingCounters[k] = (this.pendingCounters[k] ?? 0) + v;
          }
        }
      }

      if (msg.kind === 'event_batch' && Array.isArray(msg.events)) {
        for (const ev of msg.events) {
          this.pendingEvents.push({ ...ev, userId: msg.userId });
        }
        if (msg.userId) {
          this.realtimeGateway.emitToRoom(
            `admin:analytics:user:${msg.userId}`,
            SocketEvents.ADMIN_ANALYTICS_EVENT_BATCH,
            { userId: msg.userId, events: msg.events },
          );
        }
      } else if (msg.kind === 'server_event' && msg.event) {
        this.pendingEvents.push({ ...msg.event, userId: msg.userId });
        if (msg.userId) {
          this.realtimeGateway.emitToRoom(
            `admin:analytics:user:${msg.userId}`,
            SocketEvents.ADMIN_ANALYTICS_EVENT_BATCH,
            { userId: msg.userId, events: [msg.event] },
          );
        }
      } else if (msg.kind === 'batch_created') {
        this.pendingBatches.push(msg);
      } else if (msg.kind === 'exhaustion_alert') {
        this.pendingAlerts.push(msg);
      } else if (msg.kind === 'profile_updated' && msg.userId) {
        this.realtimeGateway.emitToRoom(
          `admin:analytics:user:${msg.userId}`,
          SocketEvents.ADMIN_ANALYTICS_PROFILE_UPDATED,
          msg,
        );
      } else if (msg.kind === 'config_updated') {
        this.realtimeGateway.emitToRoom(
          'admin:analytics',
          SocketEvents.ADMIN_ANALYTICS_CONFIG_UPDATED,
          msg,
        );
      }
    } catch {
      // Ignore malformed Pub/Sub messages
    }
  }

  private async flush(): Promise<void> {
    if (
      !this.hasChanges &&
      this.pendingEvents.length === 0 &&
      this.pendingBatches.length === 0 &&
      this.pendingAlerts.length === 0
    ) {
      return;
    }

    const events = this.pendingEvents.splice(0, 50);
    const counters = { ...this.pendingCounters };
    const batches = this.pendingBatches.splice(0, 20);
    const alerts = this.pendingAlerts.splice(0, 20);
    this.pendingCounters = {};
    this.hasChanges = false;

    try {
      const liveSummary = await this.analyticsService.getLiveSummary();
      this.realtimeGateway.emitToRoom('admin:analytics', SocketEvents.ADMIN_ANALYTICS_LIVE_METRICS, {
        summary: liveSummary,
        deltas: counters,
        ts: new Date().toISOString(),
      });
    } catch {
      // Non-fatal
    }

    if (events.length > 0) {
      this.realtimeGateway.emitToRoom('admin:analytics', SocketEvents.ADMIN_ANALYTICS_EVENT_BATCH, {
        events,
        ts: new Date().toISOString(),
      });
    }
    if (batches.length > 0) {
      this.realtimeGateway.emitToRoom('admin:analytics', SocketEvents.ADMIN_ANALYTICS_BATCH_CREATED, {
        batches,
        ts: new Date().toISOString(),
      });
    }
    if (alerts.length > 0) {
      this.realtimeGateway.emitToRoom('admin:analytics', SocketEvents.ADMIN_ANALYTICS_EXHAUSTION_ALERT, {
        alerts,
        ts: new Date().toISOString(),
      });
    }
  }
}
