import { Queue, Worker, Job } from 'bullmq';
import Redis from 'ioredis';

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

function resolveUploadDir(): string {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const configured = process.env.LOCAL_STORAGE_DIR;
  if (configured) {
    return path.resolve(configured);
  }
  const cwdUploads = path.resolve(process.cwd(), 'uploads');
  if (fs.existsSync(cwdUploads)) {
    return cwdUploads;
  }
  const rootUploads = path.resolve(process.cwd(), '..', '..', 'uploads');
  if (fs.existsSync(rootUploads)) {
    return rootUploads;
  }
  return cwdUploads;
}

export async function handlePostPurgeMediaJob(data: {
  postId: string;
  fileKeys?: string[];
}): Promise<{ status: string; deletedCount: number; skippedCount: number }> {
  const { prisma } = await import('@social/database');
  const fs = await import('fs');
  const path = await import('path');

  const post = await prisma.post.findUnique({
    where: { id: data.postId },
    select: { id: true, deletedAt: true },
  });

  // Skip if post was restored or never soft-deleted
  if (post && post.deletedAt === null) {
    return { status: 'skipped_not_deleted', deletedCount: 0, skippedCount: data.fileKeys?.length ?? 0 };
  }

  const fileKeys = Array.from(new Set((data.fileKeys || []).filter(Boolean)));
  const baseUploadDir = resolveUploadDir();
  let deletedCount = 0;
  let skippedCount = 0;

  for (const rawKey of fileKeys) {
    const normalizedKey = rawKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedKey || normalizedKey.includes('..')) {
      skippedCount++;
      continue;
    }

    const [activeMediaRef, activeStoryRef, activeUserRef] = await Promise.all([
      prisma.postMedia.findFirst({
        where: {
          post: { deletedAt: null },
          OR: [
            { path: normalizedKey },
            { thumbnailPath: normalizedKey },
            { url: { endsWith: normalizedKey } },
            { thumbnailUrl: { endsWith: normalizedKey } },
          ],
        },
        select: { id: true },
      }),
      prisma.story.findFirst({
        where: {
          OR: [
            { mediaPath: normalizedKey },
            { mediaUrl: { endsWith: normalizedKey } },
          ],
        },
        select: { id: true },
      }),
      prisma.user.findFirst({
        where: {
          OR: [
            { image: { endsWith: normalizedKey } },
            { coverImage: { endsWith: normalizedKey } },
          ],
        },
        select: { id: true },
      }),
    ]);

    if (activeMediaRef || activeStoryRef || activeUserRef) {
      console.log(`[Worker] Skipping purge for referenced fileKey: ${normalizedKey}`);
      skippedCount++;
      continue;
    }

    const sanitizedKey = path.normalize(normalizedKey).replace(/^(\.\.[\/\\])+/, '');
    const fullPath = path.join(baseUploadDir, sanitizedKey);
    const relative = path.relative(baseUploadDir, fullPath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      skippedCount++;
      continue;
    }

    try {
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        fs.unlinkSync(fullPath);
        deletedCount++;
        console.log(`[Worker] Purged soft-deleted post media file: ${fullPath}`);
      }
    } catch (err: any) {
      console.warn(`[Worker] Failed purging file ${fullPath}: ${err.message}`);
    }
  }

  return { status: 'purged', deletedCount, skippedCount };
}

export function setupWorkers() {
  const videoWorker = new Worker(
    'video-processing',
    async (job: Job) => {
      console.log(`[Worker] Processing video job ${job.id}:`, job.data);
      // FFmpeg processing will be implemented in Feature 7
      return { status: 'completed' };
    },
    { connection: redisConnection },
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
      if (job.name === 'story:cleanup_expired') {
        try {
          const { prisma } = await import('@social/database');
          const fs = await import('fs');
          const path = await import('path');

          // Find expired stories to clean up their physical files on disk
          const expiredStories = await prisma.story.findMany({
            where: {
              expiresAt: { lte: new Date() },
            },
            select: { id: true, mediaPath: true },
          });

          const baseUploadDir = path.resolve(process.cwd(), 'uploads');
          for (const s of expiredStories) {
            if (s.mediaPath) {
              const fullPath = path.join(baseUploadDir, path.normalize(s.mediaPath).replace(/^(\.\.[\/\\])+/, ''));
              try {
                if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
                  fs.unlinkSync(fullPath);
                  console.log(`[Worker] Removed expired media file: ${fullPath}`);
                }
              } catch (e: any) {
                console.warn(`[Worker] Failed removing file ${fullPath}: ${e.message}`);
              }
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
        return handlePostPurgeMediaJob(job.data);
      }
      return { status: 'ignored' };
    },
    { connection: redisConnection },
  );

  videoWorker.on('completed', (job) => {
    console.log(`[Worker] Video job ${job.id} completed successfully`);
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

  return { videoWorker, notificationsWorker, storiesWorker, maintenanceWorker };
}
