import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { UnrecoverableError } from 'bullmq';
import { resolveLocalStorageDir } from '@social/database';
import { processVideoJob } from './video-processor';
import {
  handleCleanupOrphansJob,
  handleFailStuckProcessingJob,
  handlePostPurgeMediaJob,
} from './maintenance-handlers';

function createMockPrisma() {
  const tx: any = {
    post: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    postMedia: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    story: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(async (cb: any) => cb(tx)),
  };
  return tx;
}

describe('Worker Media & Maintenance Handlers', () => {
  describe('resolveLocalStorageDir', () => {
    it('resolves the same absolute path from root, apps/api, and apps/worker', () => {
      const repoRoot = path.resolve(__dirname, '../../../..');
      const fromRoot = resolveLocalStorageDir(undefined, repoRoot);
      const fromApi = resolveLocalStorageDir(undefined, path.join(repoRoot, 'apps', 'api'));
      const fromWorker = resolveLocalStorageDir(undefined, path.join(repoRoot, 'apps', 'worker'));
      expect(fromApi).toBe(fromRoot);
      expect(fromWorker).toBe(fromRoot);
    });
  });

  describe('handlePostPurgeMediaJob', () => {
    let tmpDir: string;
    let prevStorageDir: string | undefined;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-purge-test-'));
      prevStorageDir = process.env.LOCAL_STORAGE_DIR;
      process.env.LOCAL_STORAGE_DIR = tmpDir;
    });

    afterEach(() => {
      if (prevStorageDir === undefined) delete process.env.LOCAL_STORAGE_DIR;
      else process.env.LOCAL_STORAGE_DIR = prevStorageDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('deletes unreferenced local and S3 media files, skips referenced files, and is idempotent', async () => {
      const prisma = createMockPrisma();
      const s3Send = jest.fn().mockResolvedValue({});
      const s3 = {
        client: { send: s3Send } as any,
        bucketName: 'test-bucket',
        s3Configured: true,
      };

      const unusedKey = 'users/u1/posts/images/unused.jpg';
      const sharedKey = 'users/u1/posts/images/shared.jpg';
      const alreadyGoneKey = 'users/u1/posts/images/gone.jpg';

      const unusedFull = path.join(tmpDir, 'users', 'u1', 'posts', 'images', 'unused.jpg');
      const sharedFull = path.join(tmpDir, 'users', 'u1', 'posts', 'images', 'shared.jpg');
      fs.mkdirSync(path.dirname(unusedFull), { recursive: true });
      fs.writeFileSync(unusedFull, 'unused');
      fs.writeFileSync(sharedFull, 'shared');

      prisma.post.findUnique.mockResolvedValue({ id: 'post_del', deletedAt: new Date() });
      prisma.postMedia.findFirst
        .mockResolvedValueOnce(null) // unusedKey
        .mockResolvedValueOnce({ id: 'other_active_media' }) // sharedKey referenced by 2nd post
        .mockResolvedValueOnce(null); // alreadyGoneKey
      prisma.story.findFirst.mockResolvedValue(null);
      prisma.user.findFirst.mockResolvedValue(null);

      const res = await handlePostPurgeMediaJob(
        { postId: 'post_del', fileKeys: [unusedKey, sharedKey, alreadyGoneKey] },
        { prisma, s3 },
      );

      expect(res.status).toBe('purged');
      expect(res.skippedCount).toBe(1);
      expect(fs.existsSync(unusedFull)).toBe(false);
      expect(fs.existsSync(sharedFull)).toBe(true);
      expect(s3Send).toHaveBeenCalledTimes(2); // unused + alreadyGone (S3 delete is idempotent)
    });

    it('skips purge if the post was restored (deletedAt is null)', async () => {
      const prisma = createMockPrisma();
      prisma.post.findUnique.mockResolvedValue({ id: 'post_restored', deletedAt: null });

      const res = await handlePostPurgeMediaJob(
        { postId: 'post_restored', fileKeys: ['users/u1/posts/images/a.jpg'] },
        { prisma },
      );

      expect(res).toEqual({
        status: 'skipped_not_deleted',
        deletedCount: 0,
        skippedCount: 1,
      });
    });
  });

  describe('processVideoJob', () => {
    const baseJob = {
      id: 'job_1',
      attemptsMade: 0,
      opts: { attempts: 3 },
      data: {
        postId: 'post_reel_1',
        mediaId: 'media_1',
        userId: 'user_1',
        fileKey: 'users/user_1/reels/videos/raw.webm',
        type: 'REEL' as const,
        requestedLimitSec: 15,
      },
    };

    it('transcodes, generates poster, updates media, marks READY, emits notification, and deletes raw file last', async () => {
      const prisma = createMockPrisma();
      prisma.post.findUnique
        .mockResolvedValueOnce({ id: 'post_reel_1', authorId: 'user_1', deletedAt: null, processingStatus: 'PROCESSING' })
        .mockResolvedValueOnce({ id: 'post_reel_1', deletedAt: null, processingStatus: 'PROCESSING' })
        .mockResolvedValueOnce({ id: 'post_reel_1', authorId: 'user_1', deletedAt: null, processingStatus: 'PROCESSING' });
      prisma.post.updateMany.mockResolvedValue({ count: 1 });

      const callOrder: string[] = [];
      const deleteMedia = jest.fn(async (key: string) => {
        callOrder.push(`delete:${key}`);
        return true;
      });
      const enqueueNotification = jest.fn(async (name: string) => {
        callOrder.push(`notify:${name}`);
      });

      const res = await processVideoJob(baseJob, {
        prisma,
        ffmpegBin: 'ffmpeg',
        ffprobeBin: 'ffprobe',
        downloadMedia: jest.fn(async (_k, dest) => {
          fs.writeFileSync(dest, 'raw');
          return 'local';
        }),
        probeVideo: jest.fn(async () => ({
          durationSec: 12,
          durationMs: 12000,
          width: 1080,
          height: 1920,
          hasAudio: true,
        })),
        transcodeVideo: jest.fn(async (_bin, _in, out) => {
          fs.writeFileSync(out, 'mp4');
        }),
        extractPoster: jest.fn(async (_bin, _in, out) => {
          fs.writeFileSync(out, 'jpg');
        }),
        storeArtifact: jest.fn(async ({ fileKey }) => ({
          publicUrl: `http://localhost:4000/api/storage/files/${fileKey}`,
          path: fileKey,
          size: 1234,
        })),
        deleteMedia,
        invalidatePopularCache: jest.fn(async () => {
          callOrder.push('invalidateCache');
        }),
        enqueueNotification,
      });

      expect(res.status).toBe('completed');
      expect(prisma.postMedia.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            processingStatus: 'READY',
            path: 'users/user_1/processed/post_reel_1-media_1.mp4',
            thumbnailPath: 'users/user_1/processed/post_reel_1-media_1-poster.jpg',
          }),
        }),
      );
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user_1' },
        data: { postCount: { increment: 1 } },
      });
      expect(callOrder).toEqual([
        'invalidateCache',
        'notify:notification:post_ready',
        'delete:users/user_1/reels/videos/raw.webm',
      ]);
    });

    it('handles videos without audio track', async () => {
      const prisma = createMockPrisma();
      prisma.post.findUnique.mockResolvedValue({
        id: 'post_reel_1',
        authorId: 'user_1',
        deletedAt: null,
        processingStatus: 'PROCESSING',
      });
      prisma.post.updateMany.mockResolvedValue({ count: 1 });
      const transcodeMock = jest.fn(async (_bin, _in, out) => fs.writeFileSync(out, 'mp4'));

      await processVideoJob(baseJob, {
        prisma,
        ffmpegBin: 'ffmpeg',
        ffprobeBin: 'ffprobe',
        downloadMedia: jest.fn(async (_k, dest) => {
          fs.writeFileSync(dest, 'raw');
          return 'local';
        }),
        probeVideo: jest.fn(async () => ({
          durationSec: 5,
          durationMs: 5000,
          width: 720,
          height: 1280,
          hasAudio: false,
        })),
        transcodeVideo: transcodeMock,
        extractPoster: jest.fn(async (_bin, _in, out) => fs.writeFileSync(out, 'jpg')),
        storeArtifact: jest.fn(async ({ fileKey }) => ({
          publicUrl: `http://localhost:4000/api/storage/files/${fileKey}`,
          path: fileKey,
          size: 500,
        })),
        deleteMedia: jest.fn().mockResolvedValue(true),
      });

      expect(transcodeMock).toHaveBeenCalledWith(
        'ffmpeg',
        expect.any(String),
        expect.any(String),
        false,
        expect.any(Number),
      );
    });

    it.each([
      ['NO_VIDEO_STREAM', 'Uploaded file does not contain a valid video stream.'],
      ['INVALID_DURATION', 'Video duration could not be determined or is invalid.'],
      ['RESOLUTION_TOO_HIGH', 'Video resolution exceeds maximum supported size (4096px).'],
    ])('marks FAILED with user-safe message on ffprobe failure %s', async (errorCode, expectedMsg) => {
      const prisma = createMockPrisma();
      prisma.post.findUnique.mockResolvedValue({
        id: 'post_reel_1',
        authorId: 'user_1',
        deletedAt: null,
        processingStatus: 'PROCESSING',
      });
      prisma.post.updateMany.mockResolvedValue({ count: 1 });
      const enqueueNotification = jest.fn().mockResolvedValue(undefined);
      const enqueuePurgeMedia = jest.fn().mockResolvedValue(undefined);

      await expect(
        processVideoJob(baseJob, {
          prisma,
          ffmpegBin: 'ffmpeg',
          ffprobeBin: 'ffprobe',
          downloadMedia: jest.fn(async (_k, dest) => {
            fs.writeFileSync(dest, 'raw');
            return 'local';
          }),
          probeVideo: jest.fn().mockRejectedValue(new Error(errorCode)),
          deleteMedia: jest.fn().mockResolvedValue(true),
          enqueueNotification,
          enqueuePurgeMedia,
        }),
      ).rejects.toThrow(UnrecoverableError);

      expect(prisma.post.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            processingStatus: 'FAILED',
            processingError: expectedMsg,
          }),
        }),
      );
      expect(enqueueNotification).toHaveBeenCalledWith(
        'notification:post_failed',
        expect.objectContaining({ reason: expectedMsg }),
      );
      expect(enqueuePurgeMedia).toHaveBeenCalledWith('post_reel_1', [
        'users/user_1/reels/videos/raw.webm',
      ]);
    });

    it('rejects REEL exceeding requestedLimitSec + 1s grace using ffprobe duration', async () => {
      const prisma = createMockPrisma();
      prisma.post.findUnique.mockResolvedValue({
        id: 'post_reel_1',
        authorId: 'user_1',
        deletedAt: null,
        processingStatus: 'PROCESSING',
      });
      prisma.post.updateMany.mockResolvedValue({ count: 1 });

      await expect(
        processVideoJob(baseJob, {
          prisma,
          ffmpegBin: 'ffmpeg',
          ffprobeBin: 'ffprobe',
          downloadMedia: jest.fn(async (_k, dest) => {
            fs.writeFileSync(dest, 'raw');
            return 'local';
          }),
          probeVideo: jest.fn(async () => ({
            durationSec: 17,
            durationMs: 17000, // > (15 + 1) * 1000
            width: 1080,
            height: 1920,
            hasAudio: true,
          })),
          deleteMedia: jest.fn().mockResolvedValue(true),
        }),
      ).rejects.toThrow(UnrecoverableError);
    });

    it('skips idempotently if already READY or deleted before start', async () => {
      const prisma = createMockPrisma();
      prisma.post.findUnique.mockResolvedValueOnce({
        id: 'post_reel_1',
        authorId: 'user_1',
        deletedAt: null,
        processingStatus: 'READY',
      });

      const res = await processVideoJob(baseJob, { prisma });
      expect(res).toEqual({
        status: 'skipped',
        postId: 'post_reel_1',
        skippedReason: 'already_ready',
      });
    });

    it('cleans up newly created processed files when post is deleted mid-processing', async () => {
      const prisma = createMockPrisma();
      prisma.post.findUnique
        .mockResolvedValueOnce({ id: 'post_reel_1', authorId: 'user_1', deletedAt: null, processingStatus: 'PROCESSING' })
        .mockResolvedValueOnce({ id: 'post_reel_1', deletedAt: new Date(), processingStatus: 'PROCESSING' });

      const deleteMedia = jest.fn().mockResolvedValue(true);

      const res = await processVideoJob(baseJob, {
        prisma,
        ffmpegBin: 'ffmpeg',
        ffprobeBin: 'ffprobe',
        downloadMedia: jest.fn(async (_k, dest) => {
          fs.writeFileSync(dest, 'raw');
          return 'local';
        }),
        probeVideo: jest.fn(async () => ({
          durationSec: 10,
          durationMs: 10000,
          width: 1080,
          height: 1920,
          hasAudio: true,
        })),
        transcodeVideo: jest.fn(async (_bin, _in, out) => fs.writeFileSync(out, 'mp4')),
        extractPoster: jest.fn(async (_bin, _in, out) => fs.writeFileSync(out, 'jpg')),
        storeArtifact: jest.fn(async ({ fileKey }) => ({
          publicUrl: `http://localhost:4000/api/storage/files/${fileKey}`,
          path: fileKey,
          size: 500,
        })),
        deleteMedia,
      });

      expect(res.skippedReason).toBe('changed_mid_processing');
      expect(deleteMedia).toHaveBeenCalledWith(
        'users/user_1/processed/post_reel_1-media_1.mp4',
        expect.any(Object),
      );
      expect(deleteMedia).toHaveBeenCalledWith(
        'users/user_1/processed/post_reel_1-media_1-poster.jpg',
        expect.any(Object),
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('only marks FAILED on final retry attempt for transient errors', async () => {
      const prisma = createMockPrisma();
      prisma.post.findUnique.mockResolvedValue({
        id: 'post_reel_1',
        authorId: 'user_1',
        deletedAt: null,
        processingStatus: 'PROCESSING',
      });
      prisma.post.updateMany.mockResolvedValue({ count: 1 });

      // Attempt 1 of 3: transient ffmpeg crash should NOT mark post FAILED yet
      await expect(
        processVideoJob(
          { ...baseJob, attemptsMade: 0, opts: { attempts: 3 } },
          {
            prisma,
            ffmpegBin: 'ffmpeg',
            ffprobeBin: 'ffprobe',
            downloadMedia: jest.fn(async (_k, dest) => {
              fs.writeFileSync(dest, 'raw');
              return 'local';
            }),
            probeVideo: jest.fn(async () => ({
              durationSec: 10,
              durationMs: 10000,
              width: 1080,
              height: 1920,
              hasAudio: true,
            })),
            transcodeVideo: jest.fn().mockRejectedValue(new Error('TRANSIENT_IO')),
            deleteMedia: jest.fn().mockResolvedValue(true),
          },
        ),
      ).rejects.toThrow('TRANSIENT_IO');
      expect(prisma.post.updateMany).not.toHaveBeenCalled();

      // Attempt 3 of 3: marks FAILED
      await expect(
        processVideoJob(
          { ...baseJob, attemptsMade: 2, opts: { attempts: 3 } },
          {
            prisma,
            ffmpegBin: 'ffmpeg',
            ffprobeBin: 'ffprobe',
            downloadMedia: jest.fn(async (_k, dest) => {
              fs.writeFileSync(dest, 'raw');
              return 'local';
            }),
            probeVideo: jest.fn(async () => ({
              durationSec: 10,
              durationMs: 10000,
              width: 1080,
              height: 1920,
              hasAudio: true,
            })),
            transcodeVideo: jest.fn().mockRejectedValue(new Error('TRANSIENT_IO')),
            deleteMedia: jest.fn().mockResolvedValue(true),
          },
        ),
      ).rejects.toThrow('TRANSIENT_IO');
      expect(prisma.post.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ processingStatus: 'FAILED' }),
        }),
      );
    });
  });

  describe('handleFailStuckProcessingJob & handleCleanupOrphansJob', () => {
    it('marks stuck PROCESSING posts older than cutoff as FAILED', async () => {
      const prisma = createMockPrisma();
      prisma.post.findMany.mockResolvedValue([
        { id: 'stuck_1', authorId: 'user_1', type: 'REEL' },
      ]);
      prisma.post.findUnique.mockResolvedValue({
        id: 'stuck_1',
        authorId: 'user_1',
        deletedAt: null,
        processingStatus: 'PROCESSING',
      });
      prisma.post.updateMany.mockResolvedValue({ count: 1 });
      const enqueueNotification = jest.fn().mockResolvedValue(undefined);

      const res = await handleFailStuckProcessingJob({ prisma, enqueueNotification });
      expect(res).toEqual({ status: 'checked', failedCount: 1 });
      expect(enqueueNotification).toHaveBeenCalledWith(
        'notification:post_failed',
        expect.objectContaining({ postId: 'stuck_1' }),
      );
    });

    it('orphan sweeper runs dry-run by default and respects 24h age & DB references when enabled', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-orphan-test-'));
      try {
        const oldOrphan = path.join(tmpDir, 'users', 'u1', 'posts', 'images', 'old-orphan.jpg');
        const youngFile = path.join(tmpDir, 'users', 'u1', 'posts', 'images', 'young.jpg');
        const referencedFile = path.join(tmpDir, 'users', 'u1', 'reels', 'videos', 'in-flight.mp4');

        for (const p of [oldOrphan, youngFile, referencedFile]) {
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, 'data');
        }

        const oldDate = new Date(Date.now() - 48 * 3600 * 1000);
        fs.utimesSync(oldOrphan, oldDate, oldDate);
        fs.utimesSync(referencedFile, oldDate, oldDate);

        const prisma = createMockPrisma();
        prisma.postMedia.findMany
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            {
              path: 'users/u1/reels/videos/in-flight.mp4',
              url: 'http://localhost:4000/api/storage/files/users/u1/reels/videos/in-flight.mp4',
              thumbnailUrl: null,
              thumbnailPath: null,
            },
          ]);
        prisma.story.findMany.mockResolvedValue([]);
        prisma.user.findMany.mockResolvedValue([]);

        // Dry run by default
        const dryRes = await handleCleanupOrphansJob({
          prisma,
          baseUploadDir: tmpDir,
        });
        expect(dryRes.dryRun).toBe(true);
        expect(dryRes.orphanCount).toBe(1);
        expect(dryRes.deletedCount).toBe(0);
        expect(fs.existsSync(oldOrphan)).toBe(true);

        // Re-mock findMany for enabled run
        prisma.postMedia.findMany
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            {
              path: 'users/u1/reels/videos/in-flight.mp4',
              url: 'http://localhost:4000/api/storage/files/users/u1/reels/videos/in-flight.mp4',
              thumbnailUrl: null,
              thumbnailPath: null,
            },
          ]);

        const prevDir = process.env.LOCAL_STORAGE_DIR;
        process.env.LOCAL_STORAGE_DIR = tmpDir;
        try {
          const realRes = await handleCleanupOrphansJob({
            prisma,
            baseUploadDir: tmpDir,
            enableOrphanDelete: true,
          });
          expect(realRes.dryRun).toBe(false);
          expect(realRes.orphanCount).toBe(1);
          expect(realRes.deletedCount).toBe(1);
          expect(fs.existsSync(oldOrphan)).toBe(false);
          expect(fs.existsSync(youngFile)).toBe(true);
          expect(fs.existsSync(referencedFile)).toBe(true);
        } finally {
          if (prevDir === undefined) delete process.env.LOCAL_STORAGE_DIR;
          else process.env.LOCAL_STORAGE_DIR = prevDir;
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
