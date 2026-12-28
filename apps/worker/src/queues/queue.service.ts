import { Queue, Worker, Job } from 'bullmq';
import Redis from 'ioredis';
import { processVideoJob } from './video-processor';
import {
  handleCleanupOrphansJob,
  handleFailStuckProcessingJob,
  handlePostPurgeMediaJob,
} from './maintenance-handlers';
import { processRecEventBatchJob } from './rec-events.job';
import { recomputeTrendingScores } from './trending.job';
import { closeStaleSessions } from './session-sweeper.job';
import { rebuildDirtyUsers } from './recommendation.job';
import { aggregateDailyMetrics } from './analytics.job';
import { runRetentionCleanup, takeDailyInterestSnapshots } from './trace-cleanup.job';
import { createWorkerStorageClient, deleteWorkerMediaKey } from '../media/storage-client';

export {
  handleCleanupOrphansJob,
  handleFailStuckProcessingJob,
  handlePostPurgeMediaJob,
  processVideoJob,
};

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
export const redisConnection = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
  enableReadyCheck: true,
  retryStrategy(times) {
    return Math.min(times * 500, 5000);
  },
});

redisConnection.on('connect', () => {
  console.log('[Worker Service] Connected to Redis successfully.');
});

redisConnection.on('ready', () => {
  console.log('[Worker Service] Redis client ready.');
});

redisConnection.on('reconnecting', (delay: number) => {
  console.warn(`[Worker Service] Redis client reconnecting in ${delay}ms...`);
});

redisConnection.on('close', () => {
  console.warn('[Worker Service] Redis connection closed.');
});

redisConnection.on('error', (err) => {
  console.warn(`[Worker Service] Redis connection error: ${err.message}`);
});

export const videoProcessingQueue = new Queue('video-processing', {
  connection: redisConnection,
});

export const notificationsQueue = new Queue('notifications', {
  connection: redisConnection,
});

export const storiesQueue = new Queue('stories', {
  connection: redisConnection,
});

export const maintenanceQueue = new Queue('maintenance', {
  connection: redisConnection,
});

export const recEventsQueue = new Queue('rec-events', {
  connection: redisConnection,
});

export const recAnalyticsQueue = new Queue('rec-analytics', {
  connection: redisConnection,
});

export const recMaintenanceQueue = new Queue('rec-maintenance', {
  connection: redisConnection,
});

/**
 * Registers repeatable BullMQ jobs for recommendation analytics, trending scores,
 * stale session cleanup, daily snapshots, dirty-user rebuilds, and retention cleanup.
 * Idempotent: safe to call on every worker boot.
 */
export async function scheduleRecommendationJobs(): Promise<void> {
  try {
    await Promise.all([
      recAnalyticsQueue.add(
        'rec:close_stale_sessions',
        {},
        {
          repeat: { every: 2 * 60 * 1000 }, // every 2 min
          jobId: 'repeat:rec:close_stale_sessions',
          removeOnComplete: 10,
          removeOnFail: 20,
        },
      ),
      recAnalyticsQueue.add(
        'rec:aggregate_daily',
        {},
        {
          repeat: { every: 15 * 60 * 1000 }, // every 15 min
          jobId: 'repeat:rec:aggregate_daily',
          removeOnComplete: 10,
          removeOnFail: 20,
        },
      ),
      recAnalyticsQueue.add(
        'rec:take_snapshots',
        {},
        {
          repeat: { pattern: '15 0 * * *' }, // 00:15 UTC daily
          jobId: 'repeat:rec:take_snapshots',
          removeOnComplete: 5,
          removeOnFail: 10,
        },
      ),
      recMaintenanceQueue.add(
        'rec:recompute_trending',
        {},
        {
          repeat: { every: 5 * 60 * 1000 }, // every 5 min
          jobId: 'repeat:rec:recompute_trending',
          removeOnComplete: 10,
          removeOnFail: 20,
        },
      ),
      recMaintenanceQueue.add(
        'rec:rebuild_profiles_batch',
        {},
        {
          repeat: { every: 10 * 60 * 1000 }, // every 10 min
          jobId: 'repeat:rec:rebuild_profiles_batch',
          removeOnComplete: 10,
          removeOnFail: 20,
        },
      ),
      recMaintenanceQueue.add(
        'rec:retention_cleanup',
        {},
        {
          repeat: { pattern: '0 3 * * *' }, // 03:00 UTC daily
          jobId: 'repeat:rec:retention_cleanup',
          removeOnComplete: 5,
          removeOnFail: 10,
        },
      ),
    ]);
    console.log('[Worker] Scheduled recommendation repeatable jobs.');
  } catch (err: any) {
    console.warn(`[Worker] Failed to schedule recommendation repeatable jobs: ${err?.message}`);
  }
}

export function setupWorkers() {
  const s3Client = createWorkerStorageClient();
  const videoConcurrency = Math.max(1, Number(process.env.VIDEO_WORKER_CONCURRENCY || 2));

  const enqueueNotification = async (name: string, payload: Record<string, unknown>) => {
    await notificationsQueue.add(name, payload, {
      removeOnComplete: true,
      removeOnFail: 100,
    });
  };

  const enqueuePurgeMedia = async (postId: string, fileKeys: string[]) => {
    const graceDays = Number(process.env.SOFT_DELETE_MEDIA_GRACE_DAYS || 7);
    await maintenanceQueue.add(
      'post:purge_media',
      { postId, fileKeys },
      {
        jobId: `post-purge-media-${postId}`,
        delay: graceDays * 24 * 60 * 60 * 1000,
        removeOnComplete: true,
        removeOnFail: 100,
      },
    );
  };

  const videoWorker = new Worker(
    'video-processing',
    async (job: Job) => {
      console.log(`[Worker] Processing video job ${job.id}:`, job.data);
      return processVideoJob(job, {
        s3: s3Client,
        invalidatePopularCache: async (authorId) => {
          await redisConnection.del(`user:${authorId}:popular_posts`);
        },
        enqueueNotification,
        enqueuePurgeMedia,
      });
    },
    {
      connection: redisConnection,
      concurrency: videoConcurrency,
    },
  );

  const notificationsWorker = new Worker(
    'notifications',
    async (job: Job) => {
      console.log(`[Worker] Notification job ${job.id} (${job.name}):`, job.data);
      switch (job.name) {
        case 'notification:new_follower':
          console.log(`[Worker] New follower notification dispatched to user ${job.data.targetUserId}`);
          break;
        case 'notification:follow_request':
          console.log(`[Worker] Follow request notification dispatched to user ${job.data.receiverId}`);
          break;
        case 'notification:follow_accepted':
          console.log(`[Worker] Follow accepted notification dispatched to user ${job.data.recipientId}`);
          break;
        case 'notification:verification_approved':
          console.log(`[Worker] Verification approved notification dispatched to user ${job.data.userId}`);
          break;
        case 'notification:verification_rejected':
          console.log(`[Worker] Verification rejected notification dispatched to user ${job.data.userId}`);
          break;
        case 'notification:post_ready':
          console.log(`[Worker] Post ready notification for user ${job.data.userId} (post ${job.data.postId})`);
          break;
        case 'notification:post_failed':
          console.log(
            `[Worker] Post failed notification for user ${job.data.userId} (post ${job.data.postId}): ${job.data.reason}`,
          );
          break;
        case 'notification:post_liked':
          console.log(`[Worker] Post liked notification for user ${job.data.authorId}`);
          break;
        case 'notification:post_commented':
          console.log(`[Worker] Post commented notification for user ${job.data.authorId}`);
          break;
        case 'notification:live_started':
          console.log(`[Worker] Live started notification for host ${job.data.hostId}`);
          break;
        default:
          console.log(`[Worker] Unknown notification job: ${job.name}`);
      }
      return { status: 'sent', jobName: job.name };
    },
    { connection: redisConnection },
  );

  const storiesWorker = new Worker(
    'stories',
    async (job: Job) => {
      console.log(`[Worker] Stories job ${job.id} (${job.name}):`, job.data);
      if (job.name === 'story:export_video') {
        const { processStoryVideoExportJob } = await import('../media/story-video-export.js');
        return processStoryVideoExportJob(job.data, s3Client);
      }
      if (job.name === 'story:cleanup_expired') {
        try {
          const { prisma } = await import('@social/database');
          const expiredStories = await prisma.story.findMany({
            where: {
              expiresAt: { lte: new Date() },
            },
            select: { id: true, mediaPath: true },
          });

          for (const s of expiredStories) {
            if (s.mediaPath) {
              await deleteWorkerMediaKey(s.mediaPath, s3Client);
            }
          }

          const result = await prisma.story.deleteMany({
            where: {
              expiresAt: { lte: new Date() },
            },
          });
          console.log(`[Worker] Cleaned up ${result.count} expired stories.`);
          return { status: 'cleaned', count: result.count };
        } catch (err) {
          console.error('[Worker] Error purging expired stories:', err);
          throw err;
        }
      }
      return { status: 'ignored' };
    },
    { connection: redisConnection },
  );

  const maintenanceWorker = new Worker(
    'maintenance',
    async (job: Job) => {
      console.log(`[Worker] Maintenance job ${job.id} (${job.name}):`, job.data);
      if (job.name === 'post:purge_media') {
        return handlePostPurgeMediaJob(job.data, { s3: s3Client });
      }
      if (job.name === 'post:fail_stuck_processing') {
        return handleFailStuckProcessingJob({ enqueueNotification });
      }
      if (job.name === 'storage:cleanup_orphans') {
        return handleCleanupOrphansJob({ s3: s3Client });
      }
      return { status: 'ignored' };
    },
    { connection: redisConnection },
  );

  const recEventsConcurrency = Math.max(1, Number(process.env.REC_EVENTS_CONCURRENCY || 8));
  const recEventsWorker = new Worker(
    'rec-events',
    async (job: Job) => {
      const { prisma } = await import('@social/database');
      if (job.name === 'rec:process_event_batch') {
        return processRecEventBatchJob(prisma, redisConnection, job.data);
      }
      return { status: 'ignored' };
    },
    { connection: redisConnection, concurrency: recEventsConcurrency },
  );

  const recAnalyticsWorker = new Worker(
    'rec-analytics',
    async (job: Job) => {
      const { prisma } = await import('@social/database');
      if (job.name === 'rec:close_stale_sessions') {
        return closeStaleSessions(prisma, redisConnection);
      }
      if (job.name === 'rec:aggregate_daily') {
        return aggregateDailyMetrics(prisma, new Date());
      }
      if (job.name === 'rec:take_snapshots') {
        return takeDailyInterestSnapshots(prisma, new Date());
      }
      return { status: 'ignored' };
    },
    { connection: redisConnection, concurrency: 2 },
  );

  const recMaintenanceWorker = new Worker(
    'rec-maintenance',
    async (job: Job) => {
      const { prisma } = await import('@social/database');
      if (job.name === 'rec:recompute_trending') {
        return recomputeTrendingScores(prisma, redisConnection);
      }
      if (job.name === 'rec:rebuild_profiles_batch') {
        return rebuildDirtyUsers(prisma, redisConnection);
      }
      if (job.name === 'rec:retention_cleanup') {
        return runRetentionCleanup(prisma);
      }
      return { status: 'ignored' };
    },
    { connection: redisConnection, concurrency: 1 },
  );

  videoWorker.on('completed', (job) => {
    console.log(`[Worker] Video job ${job.id} completed successfully`);
  });

  videoWorker.on('failed', (job, err) => {
    console.warn(`[Worker] Video job ${job?.id} failed: ${err?.message}`);
  });

  notificationsWorker.on('completed', (job) => {
    console.log(`[Worker] Notification job ${job.id} completed successfully`);
  });

  storiesWorker.on('completed', (job) => {
    console.log(`[Worker] Stories job ${job.id} completed successfully`);
  });

  maintenanceWorker.on('completed', (job) => {
    console.log(`[Worker] Maintenance job ${job.id} completed successfully`);
  });

  recEventsWorker.on('failed', (job, err) => {
    console.warn(`[Worker] rec-events job ${job?.id} failed: ${err?.message}`);
  });

  recAnalyticsWorker.on('failed', (job, err) => {
    console.warn(`[Worker] rec-analytics job ${job?.id} failed: ${err?.message}`);
  });

  recMaintenanceWorker.on('failed', (job, err) => {
    console.warn(`[Worker] rec-maintenance job ${job?.id} failed: ${err?.message}`);
  });

  return {
    videoWorker,
    notificationsWorker,
    storiesWorker,
    maintenanceWorker,
    recEventsWorker,
    recAnalyticsWorker,
    recMaintenanceWorker,
  };
}
