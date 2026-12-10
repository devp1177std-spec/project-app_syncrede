import { UnrecoverableError } from 'bullmq';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { markPostFailed, markPostReady } from '@social/database';
import {
  extractPosterThumbnail,
  probeVideoFile,
  resolveFfmpegBinary,
  resolveFfprobeBinary,
  transcodeVideoToMp4,
  VideoProbeResult,
} from '../media/ffmpeg';
import {
  createWorkerStorageClient,
  deleteWorkerMediaKey,
  downloadMediaToTemp,
  storeProcessedArtifact,
  WorkerS3Config,
} from '../media/storage-client';

export interface VideoProcessJobData {
  postId: string;
  mediaId: string;
  userId: string;
  fileKey: string;
  type: 'VIDEO' | 'REEL';
  requestedLimitSec?: number;
  maxDurationSec?: number;
}

export interface VideoProcessorDeps {
  prisma?: PrismaClient;
  s3?: WorkerS3Config;
  ffmpegBin?: string;
  ffprobeBin?: string;
  probeVideo?: typeof probeVideoFile;
  transcodeVideo?: typeof transcodeVideoToMp4;
  extractPoster?: typeof extractPosterThumbnail;
  downloadMedia?: typeof downloadMediaToTemp;
  storeArtifact?: typeof storeProcessedArtifact;
  deleteMedia?: typeof deleteWorkerMediaKey;
  invalidatePopularCache?: (authorId: string) => Promise<void>;
  enqueueNotification?: (name: string, payload: Record<string, unknown>) => Promise<void>;
  enqueuePurgeMedia?: (postId: string, fileKeys: string[]) => Promise<void>;
  timeoutMs?: number;
}

function toSafeUserErrorMessage(code: string): string {
  switch (code) {
    case 'NO_VIDEO_STREAM':
      return 'Uploaded file does not contain a valid video stream.';
    case 'INVALID_DIMENSIONS':
      return 'Video has invalid frame dimensions.';
    case 'RESOLUTION_TOO_HIGH':
      return 'Video resolution exceeds maximum supported size (4096px).';
    case 'INVALID_DURATION':
      return 'Video duration could not be determined or is invalid.';
    case 'DURATION_EXCEEDED':
      return 'Video exceeds the maximum allowed duration.';
    case 'MISSING_SOURCE_MEDIA':
    case 'INVALID_STORAGE_KEY':
      return 'Uploaded source video could not be found.';
    default:
      return 'Video processing failed. Please try uploading again.';
  }
}

export async function processVideoJob(
  job: {
    id?: string;
    data: VideoProcessJobData;
    attemptsMade?: number;
    opts?: { attempts?: number };
  },
  deps: VideoProcessorDeps = {},
): Promise<{ status: string; postId: string; skippedReason?: string }> {
  const { postId, mediaId, userId, fileKey, type, requestedLimitSec } = job.data;
  const prisma = deps.prisma ?? (await import('@social/database')).prisma;
  const s3 = deps.s3 ?? createWorkerStorageClient();
  const deleteMedia = deps.deleteMedia ?? deleteWorkerMediaKey;

  const existingPost = await prisma.post.findUnique({
    where: { id: postId },
    select: {
      id: true,
      authorId: true,
      deletedAt: true,
      processingStatus: true,
    },
  });

  if (!existingPost || existingPost.deletedAt !== null) {
    return { status: 'skipped', postId, skippedReason: 'post_deleted_or_missing' };
  }

  if (existingPost.processingStatus === 'READY' || existingPost.processingStatus === 'FAILED') {
    return { status: 'skipped', postId, skippedReason: `already_${existingPost.processingStatus.toLowerCase()}` };
  }

  const timeoutMs =
    deps.timeoutMs ?? Number(process.env.FFMPEG_TIMEOUT_MS || 300000);
  const maxReelSec = Number(process.env.MAX_REEL_DURATION_SEC || 30);
  const maxVideoSec = Number(process.env.MAX_VIDEO_DURATION_SEC || 180);

  const ffmpegBin = deps.ffmpegBin ?? resolveFfmpegBinary() ?? 'ffmpeg';
  const ffprobeBin = deps.ffprobeBin ?? resolveFfprobeBinary() ?? 'ffprobe';
  const probe = deps.probeVideo ?? probeVideoFile;
  const transcode = deps.transcodeVideo ?? transcodeVideoToMp4;
  const extractPoster = deps.extractPoster ?? extractPosterThumbnail;
  const download = deps.downloadMedia ?? downloadMediaToTemp;
  const store = deps.storeArtifact ?? storeProcessedArtifact;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-video-'));
  const ext = path.posix.extname(fileKey || '') || '.mp4';
  const inputPath = path.join(tmpDir, `input${ext}`);
  const outputPath = path.join(tmpDir, 'output.mp4');
  const posterPath = path.join(tmpDir, 'poster.jpg');

  let uploadedVideoKey: string | null = null;
  let uploadedPosterKey: string | null = null;

  try {
    const sourceLocation = await download(fileKey, inputPath, s3);

    const inputProbe: VideoProbeResult = await probe(ffprobeBin, inputPath, timeoutMs);

    const maxAllowedMs =
      type === 'REEL'
        ? (Math.min(requestedLimitSec || maxReelSec, maxReelSec) + 1) * 1000
        : (job.data.maxDurationSec ? Math.min(job.data.maxDurationSec, maxVideoSec) : maxVideoSec) *
          1000;

    if (inputProbe.durationMs > maxAllowedMs) {
      throw new UnrecoverableError('DURATION_EXCEEDED');
    }

    await transcode(ffmpegBin, inputPath, outputPath, inputProbe.hasAudio, timeoutMs);
    await extractPoster(ffmpegBin, outputPath, posterPath, inputProbe.durationSec, timeoutMs);

    let finalProbe = inputProbe;
    try {
      finalProbe = await probe(ffprobeBin, outputPath, timeoutMs);
    } catch {
      // Fall back to input probe metrics if output probe unavailable in mocked scenarios
    }

    const videoKey = path.posix.join('users', userId, 'processed', `${postId}-${mediaId}.mp4`);
    const posterKey = path.posix.join(
      'users',
      userId,
      'processed',
      `${postId}-${mediaId}-poster.jpg`,
    );

    const storedVideo = await store({
      fileKey: videoKey,
      srcPath: outputPath,
      contentType: 'video/mp4',
      sourceLocation,
      s3,
    });
    uploadedVideoKey = storedVideo.path;

    const storedPoster = await store({
      fileKey: posterKey,
      srcPath: posterPath,
      contentType: 'image/jpeg',
      sourceLocation,
      s3,
    });
    uploadedPosterKey = storedPoster.path;

    // Re-check post state right before atomic DB commit in case deleted/completed mid-transcode
    const latestPost = await prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, deletedAt: true, processingStatus: true },
    });

    if (!latestPost || latestPost.deletedAt !== null || latestPost.processingStatus === 'READY') {
      await deleteMedia(storedVideo.path, s3).catch(() => {});
      await deleteMedia(storedPoster.path, s3).catch(() => {});
      return { status: 'skipped', postId, skippedReason: 'changed_mid_processing' };
    }

    const transition = await markPostReady(prisma, {
      postId,
      durationMs: finalProbe.durationMs,
      mediaUpdates: [
        {
          mediaId,
          url: storedVideo.publicUrl,
          path: storedVideo.path,
          thumbnailUrl: storedPoster.publicUrl,
          thumbnailPath: storedPoster.path,
          mimeType: 'video/mp4',
          size: storedVideo.size,
          width: finalProbe.width,
          height: finalProbe.height,
          durationMs: finalProbe.durationMs,
        },
      ],
    });

    if (!transition.transitioned) {
      await deleteMedia(storedVideo.path, s3).catch(() => {});
      await deleteMedia(storedPoster.path, s3).catch(() => {});
      return { status: 'skipped', postId, skippedReason: 'not_transitioned' };
    }

    if (deps.invalidatePopularCache) {
      await deps.invalidatePopularCache(userId).catch(() => {});
    }

    if (deps.enqueueNotification) {
      await deps
        .enqueueNotification('notification:post_ready', {
          postId,
          userId,
          type,
          timestamp: new Date().toISOString(),
        })
        .catch(() => {});
    }

    // Only delete the raw upload AFTER markPostReady succeeds; on failure leave for orphan sweeper
    if (fileKey && fileKey !== storedVideo.path) {
      await deleteMedia(fileKey, s3).catch((err) => {
        console.warn(`[Worker] Raw cleanup failed for ${fileKey} (leaving for orphan sweeper): ${err?.message}`);
      });
    }

    return { status: 'completed', postId };
  } catch (err: any) {
    // Clean up any partial processed files created during this failed run
    if (uploadedVideoKey) {
      await deleteMedia(uploadedVideoKey, s3).catch(() => {});
    }
    if (uploadedPosterKey) {
      await deleteMedia(uploadedPosterKey, s3).catch(() => {});
    }

    const errCode = typeof err?.message === 'string' ? err.message : 'UNKNOWN';
    const isValidationUnrecoverable =
      err instanceof UnrecoverableError ||
      [
        'NO_VIDEO_STREAM',
        'INVALID_DIMENSIONS',
        'RESOLUTION_TOO_HIGH',
        'INVALID_DURATION',
        'DURATION_EXCEEDED',
        'INVALID_STORAGE_KEY',
        'MISSING_SOURCE_MEDIA',
      ].includes(errCode);

    const maxAttempts = job.opts?.attempts ?? 1;
    const currentAttempt = (job.attemptsMade ?? 0) + 1;
    const isFinalAttempt = isValidationUnrecoverable || currentAttempt >= maxAttempts;

    if (isFinalAttempt) {
      const safeError = toSafeUserErrorMessage(errCode);
      await markPostFailed(prisma, postId, safeError).catch(() => {});

      if (deps.enqueueNotification) {
        await deps
          .enqueueNotification('notification:post_failed', {
            postId,
            userId,
            type,
            reason: safeError,
            timestamp: new Date().toISOString(),
          })
          .catch(() => {});
      }

      if (fileKey && deps.enqueuePurgeMedia) {
        await deps.enqueuePurgeMedia(postId, [fileKey]).catch(() => {});
      }
    }

    if (isValidationUnrecoverable && !(err instanceof UnrecoverableError)) {
      throw new UnrecoverableError(errCode);
    }
    throw err;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp dir cleanup failure
    }
  }
}
